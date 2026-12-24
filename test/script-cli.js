'use strict';
// Runs a maintenance script (scripts/*.js) as a real child process, as an
// operator would, in a temporary working directory. With a database, the
// script gets its own in-memory MongoDB (a user and password, as the app's
// db loader connects with), separate from the one the app's tests use.
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SCRIPTS = path.join(__dirname, '..', 'scripts');

/** A new empty directory; removed by cleanup(). */
function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** Start a separate MongoDB for scripts: { env, db, stop }. */
async function scriptDatabase(SRC) {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const server = await MongoMemoryServer.create({
    binary: { version: process.env.MONGOMS_VERSION || '6.0.19' },
  });
  const user = 'script-user';
  const password = crypto.randomBytes(12).toString('hex');
  const connection = await mongoose
    .createConnection(server.getUri('users'))
    .asPromise();
  await connection.db.command({
    createUser: user,
    pwd: password,
    roles: [{ role: 'readWrite', db: 'users' }],
  });
  const url = new URL(server.getUri());
  return {
    env: {
      MONGO_USER: user,
      MONGO_PASSWORD: password,
      MONGO_HOST: url.hostname,
      MONGO_PORT: url.port,
    },
    db: connection.db,
    async stop() {
      await connection.close();
      await server.stop();
    },
  };
}

/**
 * Run scripts/<name> with args in cwd. Resolves { status, stdout, stderr }.
 * The environment holds only what the script needs: no Alexa client
 * credentials, and no Home Graph key in cwd, so nothing is sent.
 */
function runScript(name, args, { cwd, env = {} } = {}) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [path.join(SCRIPTS, name)].concat(args),
      {
        cwd,
        env: Object.assign(
          { PATH: process.env.PATH, NODE_ENV: 'production' },
          env
        ),
        timeout: 60000,
      },
      (error, stdout, stderr) => {
        resolve({
          status: error ? (typeof error.code === 'number' ? error.code : -1) : 0,
          stdout: String(stdout),
          stderr: String(stderr),
        });
      }
    );
  });
}

/** Bytes of a file, or null when it does not exist. */
const bytesOf = (file) =>
  fs.existsSync(file) ? fs.readFileSync(file).toString('base64') : null;

module.exports = { tempDir, scriptDatabase, runScript, bytesOf };
