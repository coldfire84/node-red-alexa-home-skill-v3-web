'use strict';
// scripts/rotate-service-password.js: its arguments, the env file it
// refuses, and the one line it changes. The rotation itself (the broker
// check and putting everything back on a failure) runs on the real broker
// in npm run test:broker (test/broker/admin-role.js).
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { tempDir, runScript } = require('../script-cli');

module.exports = async (t) => {
  const SCRIPT = 'rotate-service-password.js';
  const { parse, withSecret, fingerprint } = require(path.join(__dirname, '..', '..', 'scripts', SCRIPT));
  const cwd = tempDir('rotate-');

  await t.test('mistakes in the arguments stop it before it reads anything', async () => {
    for (const args of [[], ['--apply'], ['--env-path'], ['--env-path', 'a', '--apply', '--apply'], ['x']]) {
      const r = await runScript(SCRIPT, args, { cwd });
      assert.equal(r.status, 2, args.join(' '));
      assert.equal(r.stdout, '');
    }
    assert.equal(parse(['--env-path', 'x']).apply, false);
    assert.equal(parse(['--env-path', 'x', '--apply']).apply, true);
  });

  await t.test('an env file it cannot use: exit 1, nothing changed, no password shown', async () => {
    const missing = await runScript(SCRIPT, ['--env-path', path.join(cwd, 'none'), '--apply'], { cwd });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /cannot be read/);
    for (const text of ['MQTT_USER=svc\n', 'MQTT_USER=svc\nMQTT_PASSWORD=Old-Secret-1\nMQTT_PASSWORD=Old-Secret-2\n']) {
      const file = path.join(cwd, '.env');
      fs.writeFileSync(file, text);
      const r = await runScript(SCRIPT, ['--env-path', file, '--apply'], { cwd });
      assert.equal(r.status, 1);
      assert.equal(fs.readFileSync(file, 'utf8'), text, 'unchanged');
      assert.ok(!r.stdout.includes('Old-Secret') && !r.stderr.includes('Old-Secret'));
    }
  });

  await t.test('only the MQTT_PASSWORD line changes, whatever the secret holds', () => {
    const text = '# x\nMQTT_USER=svc\nexport MQTT_PASSWORD = old\nMQTT_PASSWORD_HINT=keep\nOTHER=1';
    assert.equal(withSecret(text, 'a$&b$1'), '# x\nMQTT_USER=svc\nexport MQTT_PASSWORD = a$&b$1\nMQTT_PASSWORD_HINT=keep\nOTHER=1');
    assert.throws(() => withSecret('MQTT_USER=svc', 'x'), /exactly one MQTT_PASSWORD line/);
    assert.equal(fingerprint('a').length, 8);
    assert.notEqual(fingerprint('a'), fingerprint('b'));
  });
};
