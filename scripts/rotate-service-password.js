///////////////////////////////////////////////////////////////////////////
// A new password for the service account (MQTT_USER): the web app's own
// broker login (docs/operations/admin-role.md). Start-up never changes it
// (src/services/func-services.js sets the password only when it creates
// the account), so changing MQTT_PASSWORD in .env alone would break the
// web's broker login. This script changes both together.
///////////////////////////////////////////////////////////////////////////
// (Not --env-file: Node reads that option itself, even after the script
// name.)
//
// Usage, in a one-off container with the web app's .env and network, the
// directory holding .env mounted (a rename cannot replace a file mounted
// on its own):
//
//   node scripts/rotate-service-password.js --env-path <path to .env>
//   node scripts/rotate-service-password.js --env-path <path to .env> --apply
//
// Without --apply it checks what it needs and changes nothing. With
// --apply it makes a new random secret, sets it as the account's website
// password and broker password (one database write), writes .env through
// a temporary file renamed over it (mode 0600), then connects to the
// broker with the new secret and subscribes to availability/platform. If
// any step fails it puts back the database credential and .env and exits
// with status 1. Restart the web app afterwards (docker compose up -d red):
// the running process keeps its broker connection until then.
//
// The secret is never printed: output names a short hash of the old and
// new value only. Exit status: 0 done (or the test run passed); 1 failed
// (anything changed was put back); 2 usage error.
'use strict';
const path = require('path');
const { parseArgs, errorLine, UsageError } = require('./lib/args');

const USAGE =
  'Usage: node scripts/rotate-service-password.js --env-path <path> [--apply]';
const CHECK_TOPIC = 'availability/platform';
const CONNECT_TIMEOUT_MS = 10000;

function parse(argv) {
  const o = parseArgs(argv, {
    flags: ['--apply'],
    options: { '--env-path': 'file' },
  });
  if (!o['env-path']) throw new UsageError('give --env-path');
  return o;
}

class Failure extends Error {
  constructor(message) {
    super(message);
    this.operatorMessage = true;
  }
}

/** A short hash of a secret, to tell two values apart without showing them. */
function fingerprint(secret) {
  return require('crypto')
    .createHash('sha256')
    .update(String(secret), 'utf8')
    .digest('hex')
    .slice(0, 8);
}

// .env with MQTT_PASSWORD set to secret: the one line replaced, everything
// else as it was. Refuses a file with no such line, or more than one
const LINE = /^(\s*(?:export\s+)?MQTT_PASSWORD\s*=\s*).*$/;
function withSecret(text, secret) {
  const lines = text.split('\n');
  const at = lines.map((l, i) => (LINE.test(l) ? i : -1)).filter((i) => i >= 0);
  if (at.length !== 1)
    throw new Failure('the env file must have exactly one MQTT_PASSWORD line');
  lines[at[0]] = lines[at[0]].replace(LINE, (m, start) => start + secret);
  return lines.join('\n');
}

// Writes text to file through a temporary file in the same directory,
// renamed over it, mode 0600
function writeAtomic(fs, file, text) {
  const tmp = path.join(
    path.dirname(file),
    '.' + path.basename(file) + '.rotate-' + process.pid
  );
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  fs.chmodSync(file, 0o600);
}

// Connects as the service account with secret and subscribes to the
// check topic; resolves on a granted subscription, rejects otherwise
function brokerCheckAsync(username, secret) {
  const mqtt = require('mqtt');
  const url =
    process.env.MQTT_URL || 'mqtt://mosquitto:' + (process.env.MQTT_PORT || '1883');
  return new Promise((resolve, reject) => {
    let done = false;
    const client = mqtt.connect(url, {
      username,
      password: secret,
      clientId: 'rotate-' + require('crypto').randomBytes(6).toString('hex'),
      reconnectPeriod: 0,
      connectTimeout: CONNECT_TIMEOUT_MS,
      clean: true,
    });
    const finish = (error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      client.end(true, () => (error ? reject(error) : resolve()));
    };
    const timer = setTimeout(
      () => finish(new Failure('the broker did not answer')),
      CONNECT_TIMEOUT_MS + 2000
    );
    client.on('error', () =>
      finish(new Failure('the broker refused the new password'))
    );
    client.on('close', () =>
      finish(new Failure('the broker closed the connection'))
    );
    client.on('connect', () => {
      client.subscribe(CHECK_TOPIC, { qos: 0 }, (err, granted) => {
        if (err || !granted || !granted[0] || granted[0].qos === 128)
          return finish(new Failure('the broker refused the check subscription'));
        finish();
      });
    });
  });
}

async function main(o, writeOut) {
  const fs = require('fs');
  const envFile = path.resolve(o['env-path']);
  // The env file is the one to change: read it before anything connects,
  // and load the settings from it
  let original;
  try {
    original = fs.readFileSync(envFile, 'utf8');
  } catch (e) {
    throw new Failure('the env file cannot be read');
  }
  try {
    fs.accessSync(path.dirname(envFile), fs.constants.W_OK);
  } catch (e) {
    throw new Failure('the directory of the env file is not writable');
  }
  require('dotenv').config({ path: envFile, quiet: true, override: true });
  const username = process.env.MQTT_USER;
  const current = process.env.MQTT_PASSWORD;
  if (!username || !current)
    throw new Failure('MQTT_USER and MQTT_PASSWORD must be set in the env file');
  withSecret(original, 'x'); // the line can be replaced
  const mongoose = require('mongoose');
  const db = require('../src/loaders/db');
  const Account = require('../src/models/account');
  const lines = [];
  const out = (line) => lines.push(line);
  db.connect();
  try {
    await mongoose.connection.asPromise();
    const account = await Account.findByUsername(username, true);
    if (!account) throw new Failure('the service account does not exist');
    const before = {
      salt: account.salt,
      hash: account.hash,
      password: account.password,
      mqttPass: account.mqttPass,
    };
    out('Current password: ' + fingerprint(current));
    if (!o.apply) {
      out('Test run (nothing changed): the env file and the service account can be updated');
      return 0;
    }
    const secret = require('crypto').randomBytes(24).toString('base64url');
    await account.setPassword(secret);
    const broker = 'PBKDF2$sha256$901$' + account.salt + '$' + account.hash;
    // Each side is put back even if the other cannot be
    const restoreAsync = async () => {
      let failed = false;
      try {
        writeAtomic(fs, envFile, original);
      } catch (e) {
        failed = true;
      }
      try {
        await Account.updateOne({ _id: account._id }, { $set: before });
      } catch (e) {
        failed = true;
      }
      if (failed) throw new Error('restore incomplete');
    };
    try {
      await Account.updateOne(
        { _id: account._id },
        {
          $set: {
            salt: account.salt,
            hash: account.hash,
            password: broker,
            mqttPass: broker,
          },
        }
      );
      writeAtomic(fs, envFile, withSecret(original, secret));
      await brokerCheckAsync(username, secret);
    } catch (e) {
      try {
        await restoreAsync();
        out('Put back: the database credential and the env file (' + fingerprint(current) + ')');
      } catch (restoreError) {
        out('Could not put everything back: restore .env from its backup and run this script again');
      }
      throw e instanceof Failure ? e : new Failure('rotation failed (' + ((e && e.name) || 'error') + ')');
    }
    out('New password: ' + fingerprint(secret) + ' (set in the database and the env file, checked at the broker)');
    out('Now restart the web app: docker compose up -d red');
    return 0;
  } finally {
    if (lines.length)
      await new Promise((resolve) => writeOut(lines.join('\n') + '\n', resolve));
    await mongoose.disconnect();
  }
}

module.exports = { parse, withSecret, fingerprint };

if (require.main === module) {
  // Standard output is the script's alone: the app's log lines go to
  // standard error
  const writeOut = process.stdout.write.bind(process.stdout);
  process.stdout.write = process.stderr.write.bind(process.stderr);
  let options;
  try {
    options = parse(process.argv.slice(2));
  } catch (e) {
    console.error(errorLine(e));
    console.error(USAGE);
    process.exit(e instanceof UsageError ? 2 : 1);
  }
  main(options, writeOut).then(
    (status) => process.exit(status),
    (e) => {
      console.error(errorLine(e));
      process.exit(1);
    }
  );
}
