'use strict';
// Account pages found wanting when walking the sign-up, sign-in and device
// journeys in a browser: a change sent after the session ended, the words
// of a failed sign-in, and the username kept after a failed linking sign-in.
const assert = require('assert/strict');
const path = require('path');
const express = require('express');
const request = require('supertest');

const ALEXA_REDIRECT =
  'https://pitangui.amazon.com/api/skill/link/M2AAAAAAAAAAAA';

// The linking page's error paragraph
const linkingError = (html) =>
  (/<p class="auth-message" id="linking-error" role="alert">([\s\S]*?)<\/p>/.exec(
    html
  ) || [])[1];
const field = (html, name) =>
  /value="([^"]*)"/
    .exec(new RegExp('<input[^>]*name="' + name + '"[^>]*>').exec(html)[0])[1]
    .replace(/&amp;/g, '&');

module.exports = async (t, { app, fixtures, SRC }) => {
  // The sign-up form of earlier releases, kept behind the flag
  // email-first-sign-up (63-email-first-sign-up checks the new one)
  const legacyForm = require('../flags');
  legacyForm.set('email-first-sign-up', 'off');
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
          // sent from a German page
          .set('Referer', SITE_ORIGIN + '/de/devices')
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
      const start = await agent.get('/auth/start').query({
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

  // Start linking, then sign in on the consent page; the page shown after
  async function failedLinking(application, username, password, browser) {
    const agent = browser || request.agent(app);
    const start = await agent.get('/auth/start').query({
      client_id: application.oauth_id,
      response_type: 'code',
      scope: 'access_devices',
      state: 's2',
      redirect_uri: ALEXA_REDIRECT,
    });
    assert.equal(start.status, 200);
    const fail = await agent
      .post('/auth/finish')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({
        transaction_id: field(start.text, 'transaction_id'),
        auth_url: field(start.text, 'auth_url'),
        username,
        password,
      });
    assert.equal(fail.status, 302);
    return agent.get(fail.headers.location).set('Accept-Language', 'en');
  }

  await t.test(
    'linking: a client_id must be all digits; anything else gets the error page',
    async () => {
      const { Application } = require(path.join(SRC, 'models', 'oauth'));
      await Application.deleteMany({ oauth_id: 42 });
      const application = await fixtures.createApplication(
        'pitangui.amazon.com'
      );
      await Application.updateOne({ _id: application._id }, { oauth_id: 42 });
      const query = (client_id) => ({
        client_id,
        response_type: 'code',
        scope: 'access_devices',
        state: 's3',
        redirect_uri: ALEXA_REDIRECT,
      });
      const ok = await request(app).get('/auth/start').query(query('42'));
      assert.equal(ok.status, 200, 'client 42 itself');
      for (const id of ['42junk', ' 42', '4.2e1', '']) {
        const res = await request(app)
          .get('/auth/start')
          .query(query(id))
          .set('Accept', 'text/html')
          .set('Accept-Language', 'en');
        assert.equal(res.status, 400, JSON.stringify(id));
        assert.equal(res.headers.location, undefined, JSON.stringify(id));
        assert.match(
          res.text,
          /This link request cannot be used/,
          JSON.stringify(id)
        );
        assert.doesNotMatch(
          res.text,
          /action="\/auth\/finish"/,
          JSON.stringify(id)
        );
      }
      await Application.deleteOne({ _id: application._id });
    }
  );

  await t.test(
    'linking: a wrong password, an unknown username and a locked account get the same words',
    async () => {
      const Account = require(path.join(SRC, 'models', 'account'));
      const application = await fixtures.createApplication(
        'pitangui.amazon.com'
      );
      const wrong = await fixtures.createUser();
      const locked = await fixtures.createUser();
      // passport-local-mongoose: locked while the last failure is recent
      await Account.updateOne(
        { _id: locked._id },
        { attempts: 12, last: new Date() }
      );
      const texts = [];
      for (const [username, password] of [
        [wrong.username, 'Wrong-Password-1'],
        ['nobody-' + Date.now(), 'Wrong-Password-1'],
        [locked.username, fixtures.PASSWORD],
      ]) {
        const page = await failedLinking(application, username, password);
        texts.push(linkingError(page.text));
      }
      assert.ok(texts[0], 'an error is shown');
      assert.match(
        texts[0],
        /Check both and try again, or reset your password/
      );
      assert.equal(texts[1], texts[0], 'unknown username');
      assert.equal(texts[2], texts[0], 'locked account');
    }
  );

  await t.test(
    'linking: after a failed attempt the username typed is shown, not the signed-in one',
    async () => {
      const application = await fixtures.createApplication(
        'pitangui.amazon.com'
      );
      const signedIn = await fixtures.createUser();
      const browser = await fixtures.login(app, signedIn);
      const page = await failedLinking(
        application,
        'typed-other-name',
        'Wrong-Password-1',
        browser
      );
      assert.match(page.text, /id="username"[^>]*value="typed-other-name"/);
      assert.doesNotMatch(
        page.text,
        new RegExp('id="username"[^>]*value="' + signedIn.username + '"')
      );
    }
  );

  await t.test(
    'rate limit: the error page only for a browser asking for HTML first',
    async () => {
      const { tooManyRequests } = require(
        path.join(SRC, 'services', 'too-many-requests')
      );
      const limited = express();
      limited.get('/x', (req, res, next) =>
        tooManyRequests(req, res, next, {
          statusCode: 429,
          message: 'Too many requests, please try again later.',
        })
      );
      limited.use((err, req, res, next) =>
        res.status(err.status).type('html').send('<p>error page</p>')
      );
      const browser = await request(limited)
        .get('/x')
        .set(
          'Accept',
          'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        );
      assert.equal(browser.status, 429);
      assert.match(browser.text, /error page/);
      for (const accept of [
        null,
        'application/json, text/plain, */*',
        '*/*',
        '*/*, text/html',
        'application/json',
      ]) {
        const req = request(limited).get('/x');
        if (accept !== null) req.set('Accept', accept);
        else req.unset('Accept');
        const res = await req;
        assert.equal(res.status, 429, String(accept));
        assert.equal(
          res.text,
          'Too many requests, please try again later.',
          String(accept)
        );
      }
    }
  );

  await t.test(
    'register: a "Check your email" state replaces the pop-up, in the page language',
    async () => {
      const fs = require('fs');
      for (const lang of ['en', 'de']) {
        const i18n = require(path.join(SRC, 'services', 'i18n'));
        const tr = i18n.translator(lang);
        const res = await request(app).get(
          lang === 'en' ? '/new-user' : '/' + lang + '/new-user'
        );
        assert.equal(res.status, 200);
        const html = res.text;
        assert.match(
          html,
          /<section id="register-done"[^>]*aria-labelledby="register-done-heading"[^>]*hidden>/
        );
        assert.match(html, /<h2 id="register-done-heading" tabindex="-1">/);
        assert.ok(
          html.includes(tr.t('registerDone.heading')),
          lang + ' heading'
        );
        assert.ok(
          html.includes(tr.t('registerDone.openLink')),
          lang + ' next step'
        );
        assert.match(
          tr.t('registerDone.openLink'),
          /12/,
          'says how long the link works'
        );
        assert.match(
          html,
          /<div id="register-done-status" role="status" aria-live="polite"><\/div>/
        );
        // Problems: a summary at the top of the form, with an alert
        assert.match(html, /<div class="problem-summary" id="register-problems"[^>]*hidden>\s*<div role="alert">/);
        assert.match(
          html,
          /<button[^>]*id="register-resend"[^>]*type="button"/
        );
        assert.match(html, new RegExp('<a class="btn-pill btn-ink" href="' + (lang === 'en' ? '' : '/' + lang) + '/login">'));
        assert.match(
          html,
          /<script src="\/static\/js\/register\.js(?:\?v=[0-9a-f]{12})?"><\/script>/
        );
        assert.doesNotMatch(
          html,
          /\balert\(/,
          'no pop-up on the register page'
        );
      }
      const script = fs.readFileSync(
        path.join(SRC, 'interfaces', 'static', 'js', 'register.js'),
        'utf8'
      );
      assert.doesNotMatch(script, /\balert\(|\bconfirm\(/);
      assert.doesNotMatch(
        script,
        /innerHTML|insertAdjacentHTML|\.html\(/,
        'text is set as text'
      );
      assert.match(
        script,
        /getElementById\('register-done-email'\)\.textContent = email/
      );
      // The resend uses the existing route, so it tells no more than before
      const posts = [...script.matchAll(/post\(\s*'([^']+)'/g)].map(
        (m) => m[1]
      );
      assert.deepEqual(posts.sort(), ['/new-user', '/verify-resend']);
      assert.match(script, /heading\.focus\(\)/, 'focus moves to the heading');
      assert.match(
        script,
        /createElement\('h1'\)/,
        'the heading becomes the h1 when shown'
      );
    }
  );

  await t.test(
    'register: the resend on the done state answers as the resend page does',
    async () => {
      const user = await fixtures.createUser({ isVerified: false });
      const res = await request(app)
        .post('/verify-resend')
        .set('Origin', SITE_ORIGIN)
        .type('form')
        .send({ email: user.email });
      assert.equal(res.status, 202);
      assert.match(res.headers['content-type'], /^text\/plain/);
      assert.ok(res.text.includes(user.email));
    }
  );

  await t.test(
    'footer: names the trademarks, except while linking (Google is named alone there)',
    async () => {
      const home = await request(app).get('/').set('Accept-Language', 'en');
      assert.match(
        home.text,
        /is an independent service run by CB-Net\. Amazon, Google and the Node-RED project do not make or endorse it\. Alexa is a trademark of Amazon, Google Home is a trademark of Google, and Node-RED is a trademark of the OpenJS Foundation\./
      );
      const application = await fixtures.createApplication(
        'oauth-redirect.googleusercontent.com'
      );
      const linking = await request(app)
        .get('/auth/start')
        .query({
          client_id: application.oauth_id,
          response_type: 'code',
          scope: 'access_devices',
          state: 's4',
          redirect_uri: 'https://oauth-redirect.googleusercontent.com/r/test',
        })
        .set('Accept-Language', 'en');
      assert.equal(linking.status, 200);
      assert.match(
        linking.text,
        /is an independent service run by CB-Net\. Amazon, Google and the Node-RED project do not make or endorse it\./
      );
      assert.doesNotMatch(linking.text, /trademark|Google Home|OpenJS/);
    }
  );
  legacyForm.reset();
};
