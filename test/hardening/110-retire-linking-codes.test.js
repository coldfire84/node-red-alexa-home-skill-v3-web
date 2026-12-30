'use strict';
// Rolling the image back to 0.59 (docs/operations/account-linking-0.60.md):
// 0.59 hands out the code stored on each grant again, with no expiry, no
// single use and no PKCE. scripts/retire-linking-codes.js, run before 0.59
// serves, replaces every stored code with a new random one nobody holds,
// marked used, so no code 0.60 issued (or spent) can be exchanged under
// 0.59. Grant ids and refresh tokens stay, so existing links keep
// refreshing. A dry run by default, --apply to change; counts only.
const assert = require('assert/strict');
const path = require('path');
const { tempDir, scriptDatabase, runScript } = require('../script-cli');

module.exports = async (t, { SRC }) => {
  const cwd = tempDir('retire-codes-');
  const SCRIPT = 'retire-linking-codes.js';

  await t.test('mistakes in the arguments stop it before it connects', async () => {
    for (const args of [['--all'], ['--apply', '--apply'], ['--apply=1'], ['x']]) {
      const r = await runScript(SCRIPT, args, { cwd });
      assert.equal(r.status, 2, args.join(' '));
    }
  });

  const db = await scriptDatabase(SRC);
  try {
    const grants = db.db.collection('grantcodes');
    const refresh = db.db.collection('refreshtokens');
    const soon = new Date(Date.now() + 5 * 60 * 1000);
    await grants.insertMany([
      { code: 'codeissuedby060aaaaaaaaa', user: 'u1', application: 'a1', active: true, codeExpires: soon, codeUsedAt: null, codeChallenge: 'c' },
      { code: 'codespentby060bbbbbbbbbb', user: 'u2', application: 'a1', active: true, codeExpires: soon, codeUsedAt: new Date() },
      { code: 'codefrombefore060cccccc', user: 'u3', application: 'a2', active: true },
    ]);
    await refresh.insertMany([
      { token: 'refresh-one', user: 'u1', application: 'a1' },
      { token: 'refresh-two', user: 'u3', application: 'a2' },
    ]);
    const before = await grants.find({}).sort({ _id: 1 }).toArray();
    const tokensBefore = await refresh.find({}).sort({ _id: 1 }).toArray();
    const env = db.env;
    const noCodes = (r) => {
      for (const g of before) assert.ok(!(r.stdout + r.stderr).includes(g.code), 'counts only');
    };

    await t.test('a dry run counts the grants and changes nothing', async () => {
      const r = await runScript(SCRIPT, [], { cwd, env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Dry run: nothing changed/);
      assert.match(r.stdout, /Grants with a stored code: 3/);
      noCodes(r);
      assert.deepEqual(await grants.find({}).sort({ _id: 1 }).toArray(), before);
    });

    await t.test('--apply replaces every stored code; grant ids and refresh tokens stay', async () => {
      const r = await runScript(SCRIPT, ['--apply'], { cwd, env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Codes replaced: 3/);
      noCodes(r);
      const after = await grants.find({}).sort({ _id: 1 }).toArray();
      assert.deepEqual(after.map((g) => String(g._id)), before.map((g) => String(g._id)));
      const codes = new Set();
      after.forEach((g, i) => {
        assert.notEqual(g.code, before[i].code);
        assert.match(g.code, /^[A-Za-z0-9_-]{24,}$/);
        assert.ok(g.codeUsedAt instanceof Date, 'marked used for 0.60 too');
        assert.equal(g.user, before[i].user);
        assert.equal(g.active, true);
        codes.add(g.code);
      });
      assert.equal(codes.size, 3, 'each one new');
      assert.deepEqual(await refresh.find({}).sort({ _id: 1 }).toArray(), tokensBefore);
      // None of the earlier codes is on a grant any more
      assert.equal(await grants.countDocuments({ code: { $in: before.map((g) => g.code) } }), 0);
    });

    await t.test('a code issued while it runs (a 0.60 process still serving) fails the run', async () => {
      const script = require(path.join(__dirname, '..', '..', 'scripts', SCRIPT));
      const counts = await script.retireAsync(db.db, {
        apply: true,
        // A 0.60 worker answering a linking request after the sweep passed
        beforeCheck: () =>
          grants.insertOne({ code: 'codeissuedduringrundddd', user: 'u4', application: 'a1', active: true, codeExpires: soon, codeUsedAt: null }),
      });
      assert.equal(counts.unused, 1);
      assert.equal(script.exitStatus(counts, true), 1);
      const text = script.report(counts, true);
      assert.match(text, /still issuing codes/);
      assert.ok(!text.includes('codeissuedduringrundddd'), 'counts only');
      // Run again once nothing issues codes: it succeeds and says so
      const r = await runScript(SCRIPT, ['--apply'], { cwd, env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /No usable code is left/);
      await grants.deleteOne({ user: 'u4' });
    });

    await t.test('running it again replaces the codes again, and nothing else', async () => {
      const first = await grants.find({}).sort({ _id: 1 }).toArray();
      const r = await runScript(SCRIPT, ['--apply'], { cwd, env });
      assert.equal(r.status, 0, r.stderr);
      const again = await grants.find({}).sort({ _id: 1 }).toArray();
      again.forEach((g, i) => assert.notEqual(g.code, first[i].code));
      assert.equal(await refresh.countDocuments({}), 2);
    });
  } finally {
    await db.stop();
  }
};
