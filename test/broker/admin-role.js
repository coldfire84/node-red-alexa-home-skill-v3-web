'use strict';
// Checks outside the matrix for the admin role and the service password
// (docs/operations/admin-role.md), run last by run.js on the real broker:
// - an ordinary account connects; once scripts/grant-admin.js has made it
//   an admin it is refused (no broker password), and still refused after
//   --legacy-superuser (the superuser flag with an empty password);
// - scripts/rotate-service-password.js: a failed broker check puts back
//   the database credential and the env file, byte for byte, and the old
//   password still connects; a rotation then gives a password that
//   connects, the old one is refused once the auth cache has expired, and
//   neither secret appears in its output.
const fs = require('fs');
const path = require('path');
const { open, close } = require('./probe');
const { byId, GRANT_CANDIDATE } = require('./principals');

async function connects(url, identity) {
  const c = await open(url, identity);
  const code = c.connackCode;
  await close(c);
  return code === 0;
}

async function adminRoleChecksAsync({ url, db, judge, log, node, scriptPath, appEnv, workDir, cacheWait }) {
  const grant = (...argv) => node(scriptPath('grant-admin.js'), argv);
  const email = GRANT_CANDIDATE.username + '@example.test';
  judge('admin role: an ordinary account connects before the grant', await connects(url, GRANT_CANDIDATE));
  const granted = await grant('--email', email, '--apply');
  judge('admin role: grant-admin.js --apply', granted.status === 0, 'exit ' + granted.status);
  judge(
    'admin role: grant-admin.js output names no account or address',
    !granted.out.includes(GRANT_CANDIDATE.username) && !granted.out.includes(email)
  );
  await cacheWait();
  judge('admin role: the admin account is refused by the broker', !(await connects(url, GRANT_CANDIDATE)));
  const legacy = await grant('--email', email, '--legacy-superuser', '--apply');
  judge('admin role: grant-admin.js --legacy-superuser --apply', legacy.status === 0, 'exit ' + legacy.status);
  await cacheWait();
  judge(
    'admin role: with the superuser flag and no broker password it is still refused',
    !(await connects(url, GRANT_CANDIDATE))
  );
  judge('admin role: the service account still connects', await connects(url, 'service'));

  log('Service password rotation (scripts/rotate-service-password.js)');
  const service = byId.service;
  const envFile = path.join(workDir, 'rotate', '.env');
  fs.mkdirSync(path.dirname(envFile), { recursive: true });
  const original = '# test .env\nMQTT_USER=' + service.username + '\nMQTT_PASSWORD=' + service.password + '\nOTHER=kept\n';
  fs.writeFileSync(envFile, original, { mode: 0o600 });
  const credential = async () => {
    const a = await db.collection('accounts').findOne({ username: service.username });
    return [a.salt, a.hash, a.password, a.mqttPass].join('|');
  };
  const before = await credential();
  const rotate = (env, ...argv) => node(scriptPath('rotate-service-password.js'), ['--env-path', envFile].concat(argv), Object.assign({}, appEnv(), env));

  const dry = await rotate({});
  judge('rotation: a test run changes nothing', dry.status === 0 && fs.readFileSync(envFile, 'utf8') === original && (await credential()) === before, 'exit ' + dry.status);

  // A broker that does not answer: everything is put back
  const failed = await rotate({ MQTT_URL: 'mqtt://127.0.0.1:1' }, '--apply');
  judge('rotation: a failed broker check exits 1', failed.status === 1, 'exit ' + failed.status);
  judge('rotation: after a failure the env file is as it was', fs.readFileSync(envFile, 'utf8') === original);
  judge('rotation: after a failure the database credential is as it was', (await credential()) === before);
  judge('rotation: after a failure the old password still connects', await connects(url, service));
  judge('rotation: a failed run prints no password', !failed.out.includes(service.password));

  const done = await rotate({}, '--apply');
  const text = fs.readFileSync(envFile, 'utf8');
  const found = (/^MQTT_PASSWORD=(.*)$/m.exec(text) || [])[1];
  // A new value, or none: every check below then fails
  const secret = found && found !== service.password ? found : '';
  judge('rotation: --apply', done.status === 0, 'exit ' + done.status + (done.status ? ': ' + done.out.split('\n').filter((l) => /Failed|refused|rotation/.test(l)).join(' | ') : ''));
  judge('rotation: only the password line changed', Boolean(secret) && secret !== service.password && text === original.replace(service.password, secret));
  judge('rotation: the env file is mode 0600', (fs.statSync(envFile).mode & 0o777) === 0o600);
  judge('rotation: no password in the output', Boolean(secret) && !done.out.includes(secret) && !done.out.includes(service.password));
  const digest = (s) => require('crypto').createHash('sha256').update(String(s), 'utf8').digest('hex');
  const quiet = (out) => [service.password, secret].every((s) => !out.includes(digest(s).slice(0, 8)) && !out.includes(String(s).slice(0, 6))) && !/\b[0-9a-f]{8,}\b/.test(out);
  judge('rotation: no hash or part of either password in any output', Boolean(secret) && quiet(done.out) && quiet(failed.out) && quiet(dry.out));
  judge('rotation: the output says the password changed', /Password changed/.test(done.out));
  judge('rotation: the new password connects', Boolean(secret) && (await connects(url, Object.assign({}, service, { password: secret }))));
  await cacheWait();
  judge('rotation: the old password is refused once the auth cache has expired', !(await connects(url, service)));
}

module.exports = { adminRoleChecksAsync };
