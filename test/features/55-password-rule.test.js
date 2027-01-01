'use strict';
// The rule for every new password (services/password-policy.js), from NIST
// SP 800-63B-4 and the OWASP Authentication Cheat Sheet: 15 to 128
// characters counted as Unicode code points, no composition rules, any
// printable character and the space, control characters refused, and a
// breached-password check that fails open. Sign-up, reset by link, the
// change on My Account and the admin reset script use it; sign-in does
// not, so an older shorter password still works.
const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');
const request = require('supertest');

const MIN = 15;
const MAX = 128;
const ACCEPTED = [
  'a'.repeat(MIN),
  'x'.repeat(MAX),
  'correct horse battery',
  'ünïcode pässwörd ok',
  '密码密码密码密码密码密码密码密码',
  '🐎'.repeat(MIN),
  ' leading and trailing ',
];
const REFUSED = {
  'api.passwordMissing': ['', undefined, ['a'.repeat(MIN)]],
  'api.passwordLength': [
    'a'.repeat(MIN - 1),
    'x'.repeat(MAX + 1),
    '🐎'.repeat(MIN - 1),
  ],
  'api.passwordCharacters': [
    'correct horse\nbattery',
    'correct horse\rbattery',
    'correct\thorse battery',
    'correct horse battery\x00',
    'correct horse battery\x85',
  ],
};

module.exports = async (t, { app, fixtures, SRC, breachVerdicts }) => {
  const { SITE_ORIGIN } = fixtures;
  const policy = require(path.join(SRC, 'services', 'password-policy'));
  const script = require(
    path.join(SRC, '..', 'scripts', 'reset-admin-password')
  );
  const logger = require(path.join(SRC, 'loaders', 'logger'));
  const tag = Date.now().toString(36).slice(-4);
  let n = 0;

  await t.test(
    'the lengths, counted in code points, and the characters',
    () => {
      assert.equal(policy.PASSWORD_MIN_CHARS, MIN);
      assert.equal(policy.PASSWORD_MAX_CHARS, MAX);
      for (const p of ACCEPTED)
        assert.equal(policy.problemOf(p), null, JSON.stringify(p));
      for (const [key, list] of Object.entries(REFUSED))
        for (const p of list)
          assert.equal(policy.problemOf(p), key, JSON.stringify(p));
    }
  );

  await t.test(
    'a breached password is refused; an unavailable check accepts it and logs nothing about it',
    async () => {
      const breached = 'a breached password ' + tag;
      const unavailable = 'an unchecked password ' + tag;
      breachVerdicts.set(breached, 'breached');
      breachVerdicts.set(unavailable, 'unavailable');
      const lines = [];
      const original = logger.log;
      logger.log = function () {
        lines.push(JSON.stringify(Array.from(arguments)));
        return original.apply(this, arguments);
      };
      try {
        assert.equal(
          await policy.problemAsync(breached),
          'api.passwordBreached'
        );
        assert.equal(await policy.problemAsync(unavailable), null);
      } finally {
        logger.log = original;
        breachVerdicts.clear();
      }
      const sha1 = crypto
        .createHash('sha1')
        .update(unavailable)
        .digest('hex')
        .toUpperCase();
      const text = lines.join('\n');
      assert.equal(
        lines.filter((l) => /breached-password check was unavailable/.test(l))
          .length,
        1
      );
      assert.ok(
        !text.includes(unavailable) &&
          !text.toUpperCase().includes(sha1.slice(0, 5)),
        'no password, hash or prefix'
      );
    }
  );

  await t.test('the change on My Account, and reset by link', async () => {
    const user = await fixtures.createUser({ username: 'pwrule' + tag });
    const agent = await fixtures.login(app, user);
    const change = (currentPassword, password) =>
      agent
        .post('/change-password')
        .set('Origin', SITE_ORIGIN)
        .type('form')
        .send({ currentPassword, password });
    const short = await change(fixtures.PASSWORD, 'Short-Pass-14c');
    assert.equal(short.status, 400);
    assert.equal(short.text, 'Use 15 to 128 characters for the password.');
    breachVerdicts.set('a well known password', 'breached');
    const breached = await change(fixtures.PASSWORD, 'a well known password');
    breachVerdicts.clear();
    assert.equal(breached.status, 400);
    assert.equal(
      breached.text,
      'This password has appeared in a data breach. Choose a different one.'
    );
    const phrase = 'four words with spaces';
    assert.equal((await change(fixtures.PASSWORD, phrase)).status, 202);
    await fixtures.login(app, user, phrase);
    // By link
    const LostPassword = require(path.join(SRC, 'models', 'lostPassword'));
    const emailChange = require(path.join(SRC, 'services', 'email-change'));
    const fresh = await fixtures.Account.findById(user._id);
    const link = await new LostPassword({
      user: fresh,
      revision: emailChange.revisionOf(fresh),
      passwordRevision: emailChange.passwordRevisionOf(fresh),
    }).save();
    const reset = (password) =>
      request(app)
        .post('/change-password')
        .set('Origin', SITE_ORIGIN)
        .type('form')
        .send({ token: link.uuid, password });
    assert.equal((await reset('tiny')).status, 400);
    assert.equal((await reset('line\nbreak in the password')).status, 400);
    assert.equal((await reset('another passphrase here')).status, 202);
  });

  await t.test('the admin reset script checks the same rule', async () => {
    assert.equal(await script.passwordProblemAsync('a'.repeat(MIN)), null);
    assert.equal(
      await script.passwordProblemAsync('Short-Pass1'),
      'Use 15 to 128 characters for the password.'
    );
  });

  await t.test('an existing shorter password still signs in', async () => {
    const user = await fixtures.createUser({
      username: 'oldpw' + tag + ++n,
      passwordText: 'Abcdefghijk1',
    });
    const agent = await fixtures.login(app, user, 'Abcdefghijk1');
    assert.equal((await agent.get('/my-account')).status, 200);
  });

  await t.test('the password fields name the rule', async () => {
    const page = await request(app).get('/change-password');
    assert.match(page.text, /Use at least 15 characters/);
    assert.match(page.text, /minlength="15"/);
    assert.doesNotMatch(page.text, /pattern=/);
  });
};
