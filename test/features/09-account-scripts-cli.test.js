'use strict';
// scripts/inactive-accounts.js and scripts/export-account.js run as an
// operator runs them: arguments checked before connecting, a dry run by
// default, refused in preview mode and without mail settings for --apply,
// output counts only; the export is JSON alone on standard output.
const assert = require('assert/strict');
const { tempDir, scriptDatabase, runScript } = require('../script-cli');

module.exports = async (t, { SRC }) => {
  const cwd = tempDir('account-scripts-');
  const connects = (r) => /Connecting to MongoDB/.test(r.stdout + r.stderr);

  await t.test('mistakes in the arguments stop both scripts before they connect', async () => {
    const cases = [
      ['inactive-accounts.js', ['--limit'], /--limit needs a value/],
      ['inactive-accounts.js', ['--limit', '0'], /--limit takes a whole number/],
      ['inactive-accounts.js', ['--apply', '--apply'], /given more than once/],
      ['inactive-accounts.js', ['--all'], /unknown option/],
      ['export-account.js', [], /give either --username or --email/],
      ['export-account.js', ['--username', 'a', '--email', 'b@example.test'], /give either/],
      ['export-account.js', ['--username', 'a\nb'], /one line/],
    ];
    for (const [script, args, message] of cases) {
      const r = await runScript(script, args, { cwd });
      assert.equal(r.status, 2, script + ' ' + args.join(' '));
      assert.match(r.stderr, message);
      assert.ok(!connects(r));
    }
  });

  await t.test('the job refuses in preview mode, and --apply without mail settings', async () => {
    let r = await runScript('inactive-accounts.js', [], { cwd, env: { PREVIEW_MODE: '1' } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /refused in preview mode/);
    assert.ok(!connects(r));
    r = await runScript('inactive-accounts.js', ['--apply'], { cwd, env: { PREVIEW_MODE: '1', MAIL_SERVER: 'mail.invalid', MAIL_USER: 'x' } });
    assert.match(r.stderr, /refused in preview mode/);
    r = await runScript('inactive-accounts.js', ['--apply'], { cwd });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /--apply needs the mail settings/);
    assert.ok(!connects(r));
  });

  const db = await scriptDatabase(SRC);
  try {
    const accounts = db.db.collection('accounts');
    const devices = db.db.collection('devices');
    const old = { username: 'cli-unused-owner', email: 'cli-unused@example.test', country: 'GB', created: new Date('2020-01-01'), hash: 'secret-hash-value', salt: 'secret-salt-value', mqttPass: 'secret-mqtt-pass' };
    await accounts.insertOne(old);
    await devices.insertOne({ username: old.username, endpointId: 424242, friendlyName: 'CLI lamp', capabilities: ['PowerController'], displayCategories: ['LIGHT'], state: { power: 'ON' } });
    // Tracking moved back to 2020 so the account is due now
    const env = Object.assign({ INACTIVE_TRACKING_START: '2020-01-01' }, db.env);
    const noPii = (r) => {
      const all = r.stdout + r.stderr;
      for (const value of [old.username, old.email]) assert.ok(!all.includes(value), 'no personal data in the output');
    };

    await t.test('a dry run by default: counts what is due, changes nothing', async () => {
      const before = await accounts.findOne({ username: old.username });
      const r = await runScript('inactive-accounts.js', [], { cwd, env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Dry run: nothing changed, no email sent/);
      assert.match(r.stdout, /First warnings due: 1/);
      assert.match(r.stdout, /Deletions due: 0/);
      noPii(r);
      assert.deepEqual(await accounts.findOne({ username: old.username }), before);
    });

    await t.test('--apply: a warning that cannot be sent is a failure, not recorded, and logged without the address', async () => {
      // Nothing listens on this port: the real mailer fails at once
      const r = await runScript('inactive-accounts.js', ['--apply'], {
        cwd,
        env: Object.assign({ MAIL_SERVER: '127.0.0.1', MAIL_USER: 'sender@example.test', MAIL_PASSWORD: 'x' }, env),
      });
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stdout, /Failed: 1 warnings/);
      assert.match(r.stdout + r.stderr, /Error sending email/);
      noPii(r);
      assert.equal((await accounts.findOne({ username: old.username })).inactivity, undefined);
    });

    await t.test('the export is JSON alone on standard output, without secrets', async () => {
      const r = await runScript('export-account.js', ['--username', old.username], { cwd, env: db.env });
      assert.equal(r.status, 0, r.stderr);
      const data = JSON.parse(r.stdout);
      assert.equal(data.account.username, old.username);
      assert.equal(data.devices[0].friendlyName, 'CLI lamp');
      for (const secret of [old.hash, old.salt, old.mqttPass]) assert.ok(!r.stdout.includes(secret));
      const byEmail = await runScript('export-account.js', ['--email', 'CLI-Unused@Example.test'], { cwd, env: db.env });
      assert.equal(JSON.parse(byEmail.stdout).account.email, old.email);
    });

    await t.test('no match: status 1, and the name given is not repeated', async () => {
      const r = await runScript('export-account.js', ['--username', 'cli-nobody-here'], { cwd, env: db.env });
      assert.equal(r.status, 1);
      assert.equal(r.stdout, '');
      assert.match(r.stderr, /no account matches/);
      assert.ok(!r.stderr.includes('cli-nobody-here'));
    });
  } finally {
    await db.stop();
  }
};
