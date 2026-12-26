'use strict';
// Account pages found wanting when walking the sign-up, sign-in and device
// journeys in a browser: a change sent after the session ended, the words
// of a failed sign-in, and the username kept after a failed linking sign-in.
const assert = require('assert/strict');
const request = require('supertest');

const ALEXA_REDIRECT =
  'https://pitangui.amazon.com/api/skill/link/M2AAAAAAAAAAAA';

module.exports = async (t, { app, fixtures }) => {
  const { SITE_ORIGIN } = fixtures;

  await t.test(
    'a change sent after the session ended gets a short message, not the sign-in page',
    async () => {
      const sends = [
        request(app).put('/devices'),
        request(app).post('/account/000000000000000000000000'),
        request(app).delete('/account/000000000000000000000000'),
        request(app).delete('/tokens/000000000000000000000000'),
        request(app).post('/device/1'),
        request(app).delete('/device/1'),
      ];
      for (const send of sends) {
        const res = await send
          .set('Origin', SITE_ORIGIN)
          .set('Accept-Language', 'de')
          .send({});
        assert.equal(res.status, 401);
        assert.match(res.headers['content-type'], /^text\/plain/);
        assert.match(res.text, /Sitzung ist abgelaufen/);
        assert.doesNotMatch(res.text, /<html/);
      }
    }
  );

  await t.test(
    'opening a page without a session still goes to the sign-in page',
    async () => {
      for (const page of ['/devices', '/my-account']) {
        const res = await request(app).get(page);
        assert.equal(res.status, 302);
        assert.equal(res.headers.location, '/login');
      }
    }
  );

  await t.test(
    'a failed sign-in says what to do next, as the linking page does',
    async () => {
      const user = await fixtures.createUser({ username: 'journeyuser' });
      const agent = request.agent(app);
      await agent
        .post('/login')
        .set('Origin', SITE_ORIGIN)
        .type('form')
        .send({ username: user.username, password: 'Not-The-Password-1' });
      const res = await agent.get('/login');
      assert.match(
        res.text,
        /That username and password do not match\. Check both and try again, or reset your password\./
      );
      assert.match(res.text, /id="login-error" role="alert"/);
      assert.match(
        res.text,
        /id="username"[^>]*aria-describedby="login-error"/
      );
    }
  );

  await t.test(
    'after a failed linking sign-in the username stays filled in',
    async () => {
      const application = await fixtures.createApplication(
        'pitangui.amazon.com'
      );
      const agent = request.agent(app);
      const start = await agent
        .get('/auth/start')
        .query({
          client_id: application.oauth_id,
          response_type: 'code',
          scope: 'access_devices',
          state: 's1',
          redirect_uri: ALEXA_REDIRECT,
        });
      assert.equal(start.status, 200);
      const field = (name) =>
        /value="([^"]*)"/
          .exec(
            new RegExp('<input[^>]*name="' + name + '"[^>]*>').exec(
              start.text
            )[0]
          )[1]
          .replace(/&amp;/g, '&');
      const user = await fixtures.createUser({ username: 'linkkeeper' });
      const fail = await agent
        .post('/auth/finish')
        .set('Origin', SITE_ORIGIN)
        .type('form')
        .send({
          transaction_id: field('transaction_id'),
          auth_url: field('auth_url'),
          username: user.username,
          password: 'Wrong-Password-9',
        });
      assert.equal(fail.status, 302);
      assert.match(fail.headers.location, /^\/auth\/start\?/);
      const again = await agent.get(fail.headers.location);
      assert.match(again.text, /id="username"[^>]*value="linkkeeper"/);
      assert.doesNotMatch(again.text, /value="Wrong-Password-9"/);
    }
  );
};
