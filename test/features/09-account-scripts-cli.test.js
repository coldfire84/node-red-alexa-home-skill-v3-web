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
    // A deletion by the job that stopped part way (its devices are left)
    const stopped = { username: 'cli-stopped-owner', email: 'cli-stopped@example.test', created: new Date('2020-01-01'), deleting: { at: new Date('2026-01-01'), reason: 'inactive' } };
    await accounts.insertOne(stopped);
    await devices.insertOne({ username: stopped.username, endpointId: 434343, friendlyName: 'Stranded lamp' });
    // An earlier tracking start is ignored: nothing is due before 2028
    const env = Object.assign({ INACTIVE_TRACKING_START: '2020-01-01' }, db.env);
    const noPii = (r) => {
      const all = r.stdout + r.stderr;
      for (const value of [old.username, old.email, stopped.username, stopped.email]) assert.ok(!all.includes(value), 'no personal data in the output');
    };

    await t.test('a dry run by default: counts what is due, changes nothing; tracking cannot start before 2026-12-24', async () => {
      const before = await accounts.find({}).sort({ _id: 1 }).toArray();
      const r = await runScript('inactive-accounts.js', [], { cwd, env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Dry run: nothing changed, no email sent/);
      assert.match(r.stdout, /First warnings due: 0/, 'created in 2020, but tracking started 2026-12-24');
      assert.match(r.stdout, /Deletions due: 0/);
      assert.match(r.stdout, /Deletions stopped part way, to finish: 1/);
      noPii(r);
      assert.deepEqual(await accounts.find({}).sort({ _id: 1 }).toArray(), before);
    });

    await t.test('--apply finishes a stopped deletion; a confirmation that cannot be sent is a failure, logged without the address or server text', async () => {
      // Nothing listens on the mail port here: the real mailer fails at once
      const r = await runScript('inactive-accounts.js', ['--apply'], {
        cwd,
        env: Object.assign({ MAIL_SERVER: '127.0.0.1', MAIL_USER: 'sender@example.test', MAIL_PASSWORD: 'x' }, env),
      });
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stdout, /Deletions stopped part way, finished: 1/);
      assert.match(r.stdout, /Failed: 0 warnings, 0 reminders, 0 deletions, 1 confirmations/);
      assert.match(r.stdout + r.stderr, /Error sending email, subject: [^\n]*, error: (E[A-Z]+|Error)/);
      noPii(r);
      assert.equal(await accounts.countDocuments({ username: stopped.username }), 0);
      assert.equal(await devices.countDocuments({ username: stopped.username }), 0);
      assert.equal(await accounts.countDocuments({ username: old.username }), 1, 'not due: kept');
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
