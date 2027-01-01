'use strict';
// Usernames may have hyphens: 5 to 15 lower-case letters, numbers and
// hyphens, starting and ending with a letter or number, with no two
// hyphens in a row. A hyphenated name signs up, verifies, signs in and
// links like any other, and is still one MQTT topic level. The add-in's
// client ID (<username>-nrash-<installId>) is read from its end, so a
// hyphen in the username does not change which account it names.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const request = require('supertest');

const ALEXA_REDIRECT =
  'https://pitangui.amazon.com/api/skill/link/M2AAAAAAAAAAAA';
const INSTALL = '0f1e2d3c-4b5a-4978-8a6b-5c4d3e2f1a0b';

module.exports = async (t, { app, mail, fixtures, SRC }) => {
  // The sign-up form of earlier releases, kept behind the flag
  // email-first-sign-up (63-email-first-sign-up tests the new one)
  const legacyForm = require('../flags');
  legacyForm.set('email-first-sign-up', 'off');
  const { SITE_ORIGIN, PASSWORD } = fixtures;
  const accountMail = require(path.join(SRC, 'services', 'account-mail'));
  const topics = require(path.join(SRC, 'services', 'mqtt-topics'));
  const format = require(path.join(SRC, 'services', 'presence-format'));
  const tag = Date.now().toString(36).slice(-4);
  let n = 0;
  const signUp = (username) =>
    request(app)
      .post('/new-user')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({
        username,
        email: 'hyphen' + tag + ++n + '@example.test',
        country: 'GB',
        password: PASSWORD,
      });
  const field = (html, name) =>
    /value="([^"]*)"/
      .exec(new RegExp('<input[^>]*name="' + name + '"[^>]*>').exec(html)[0])[1]
      .replace(/&amp;/g, '&');

  await t.test('the rule is checked in one place, on the server', () => {
    const html = fs.readFileSync(
      path.join(SRC, 'interfaces', 'views', 'fragments', 'register.ejs'),
      'utf8'
    );
    assert.doesNotMatch(html, /id="username"[^>]*pattern=/);
    const rule = fs.readFileSync(
      path.join(SRC, 'services', 'username-rule.js'),
      'utf8'
    );
    assert.ok(
      rule.includes('/^(?=.{5,15}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;'),
      'USERNAME_PATTERN'
    );
  });

  const name = 'hy-' + tag + '-x';
  await t.test(
    'a hyphenated username signs up, verifies, signs in and links',
    async () => {
      const before = mail.length;
      const res = await signUp(name);
      assert.equal(res.status, 201, res.text);
      await accountMail.whenIdle();
      const sent = mail.slice(before);
      assert.equal(sent.length, 1);
      const verified = await request(app)
        .post('/verify')
        .set('Origin', SITE_ORIGIN)
        .type('form')
        .send({ token: sent[0].token });
      assert.equal(verified.status, 202, verified.text);
      const account = await fixtures.Account.findOne({ username: name });
      assert.equal(account.isVerified, true);
      assert.ok(account.mqttPass.startsWith('PBKDF2$'));

      // Sign in
      const browser = request.agent(app);
      const login = await browser
        .post('/login')
        .set('Origin', SITE_ORIGIN)
        .type('form')
        .send({ username: name, password: PASSWORD });
      assert.equal(login.status, 302);
      assert.notEqual(login.headers.location, '/login');
      const page = await browser.get('/my-account');
      assert.equal(page.status, 200);
      assert.ok(page.text.includes('value="' + name + '"'));

      // Link (Alexa): consent page, sign in, code, token, devices
      const application = await fixtures.createApplication(
        'pitangui.amazon.com'
      );
      const linking = request.agent(app);
      const start = await linking.get('/auth/start').query({
        client_id: application.oauth_id,
        response_type: 'code',
        scope: 'access_devices',
        state: 'hy',
        redirect_uri: ALEXA_REDIRECT,
      });
      assert.equal(start.status, 200);
      const finish = await linking
        .post('/auth/finish')
        .set('Origin', SITE_ORIGIN)
        .type('form')
        .send({
          transaction_id: field(start.text, 'transaction_id'),
          auth_url: field(start.text, 'auth_url'),
          username: name,
          password: PASSWORD,
        });
      assert.equal(finish.status, 302);
      const code = new URL(finish.headers.location).searchParams.get('code');
      assert.ok(code, finish.headers.location);
      const token = await request(app).post('/auth/exchange').type('form').send({
        client_id: String(application.oauth_id),
        client_secret: application.oauth_secret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: ALEXA_REDIRECT,
      });
      assert.equal(token.status, 200, token.text);
      const devices = await request(app)
        .get('/api/v1/devices')
        .set('Authorization', 'Bearer ' + token.body.access_token);
      assert.equal(devices.status, 200);
    }
  );

  await t.test('a hyphenated username is one topic level', () => {
    assert.equal(topics.isSafeLevel(name), true);
    for (const topic of topics.userTopics(name)) {
      assert.equal(topic.split('/')[1], name, topic);
    }
  });

  await t.test(
    'the client ID names the account before -nrash-, hyphens and all',
    () => {
      assert.deepEqual(format.readClientId('alice-x-nrash-' + INSTALL), {
        installId: INSTALL,
        username: 'alice-x',
      });
      assert.deepEqual(format.readClientId('my-nrash-nrash-' + INSTALL), {
        installId: INSTALL,
        username: 'my-nrash',
      });
      // On alice's topic, a client ID with alice-x is another account's
      assert.equal(
        format.namesOtherAccount('alice-x-nrash-' + INSTALL, 'alice'),
        true
      );
      assert.equal(
        format.namesOtherAccount('alice-nrash-' + INSTALL, 'alice-x'),
        true
      );
      assert.equal(
        format.namesOtherAccount('alice-x-nrash-' + INSTALL, 'alice-x'),
        false
      );
    }
  );

  // Valid at the limits of the rule
  for (const username of ['a-b-c', 'ab-' + tag, 'abcde-fghij-' + tag.slice(0, 3)]) {
    await t.test('sign-up accepts ' + JSON.stringify(username), async () => {
      const res = await signUp(username);
      assert.equal(res.status, 201, res.text);
      assert.equal(await fixtures.Account.countDocuments({ username }), 1);
    });
  }
  const refused = [
    ['a leading hyphen', '-alice' + tag],
    ['a trailing hyphen', 'alice' + tag + '-'],
    ['two hyphens in a row', 'ali--ce' + tag],
    ['only hyphens', '-----'],
    ['4 characters', 'ab-c'],
    ['16 characters', 'abcdefgh-ijklmno'],
    ['an upper-case letter', 'Alice-' + tag],
    ['an underscore', 'alice_' + tag],
    ['a dot', 'alice.' + tag],
  ];
  for (const [why, username] of refused) {
    await t.test(
      'sign-up refuses ' + why + ' (' + JSON.stringify(username) + ')',
      async () => {
        const res = await signUp(username);
        assert.equal(res.status, 400);
        assert.equal(res.text, 'The username is not in the right format.');
        assert.equal(
          await fixtures.Account.countDocuments({
            username: { $in: [username, username.toLowerCase()] },
          }),
          0
        );
      }
    );
  }
  legacyForm.reset();
};
