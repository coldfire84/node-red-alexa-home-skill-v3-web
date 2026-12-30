'use strict';
// Account linking conformance: Amazon Alexa's and Google's account linking
// requirements, as this web app (the OAuth authorisation server, token
// endpoint and resource server) meets them over HTTP. Each test name starts
// with its requirement ID (AL-...). A requirement the app does not meet yet
// is marked todo with the gap in one line: it runs and reports without
// failing the run; CONFORMANCE_STRICT=1 runs it as an ordinary test.
const assert = require('assert/strict');
const path = require('path');
const fs = require('fs');
const request = require('supertest');

const ALEXA_REDIRECT =
  'https://pitangui.amazon.com/api/skill/link/M2AAAAAAAAAAAA';
const GOOGLE_REDIRECT =
  'https://oauth-redirect.googleusercontent.com/r/test-project';
const SCOPE = 'access_devices';

const unescapeHtml = (s) =>
  s
    .replace(/&#39;/g, "'")
    .replace(/&#34;/g, '"')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
const escapeRe = (s) => s.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');

// The linking form's fields, as a browser sends them
function formFields(html) {
  const form =
    /<form action="\/auth\/finish" method="post">([\s\S]*?)<\/form>/.exec(html);
  assert.ok(form, 'the sign-in form');
  const fields = {};
  for (const m of form[1].matchAll(/<input\b[^>]*>/g)) {
    const name = /\sname="([^"]*)"/.exec(m[0]);
    const value = /\svalue="([^"]*)"/.exec(m[0]);
    if (name) fields[name[1]] = value ? unescapeHtml(value[1]) : '';
  }
  return fields;
}
// Every link on a page (a href), without the skip link to the content
const links = (html) =>
  [...html.matchAll(/<a\b[^>]*\shref="([^"]*)"/g)]
    .map((m) => unescapeHtml(m[1]))
    .filter((h) => h !== '#main');
// What a page loads: scripts, styles, images, fonts, frames
function loaded(html) {
  const out = [];
  for (const [, tag, attrs] of html.matchAll(
    /<(script|link|img|iframe|frame|source|video|audio|embed|object|image|use)\b([^>]*)>/gi
  )) {
    for (const m of attrs.matchAll(
      /\s(src|href|xlink:href|data|srcset)\s*=\s*"([^"]*)"/gi
    )) {
      if (m[1].toLowerCase() === 'href' && !/^(link|use|image)$/i.test(tag))
        continue;
      out.push(
        ...m[2]
          .split(',')
          .map((s) => s.trim().split(/\s+/)[0])
          .filter(Boolean)
      );
    }
  }
  for (const m of html.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi))
    out.push(m[1]);
  return out;
}
const fromThisSite = (u) =>
  (u.startsWith('/') && !u.startsWith('//')) ||
  u.startsWith('data:') ||
  u.startsWith('#');
const bodyText = (html) =>
  unescapeHtml(
    html.replace(/<script\b[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ')
  ).replace(/\s+/g, ' ');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { SITE_ORIGIN, OTHER_ORIGIN, PASSWORD, oauthModels } = fixtures;
  const AlexaAuth = require(path.join(SRC, 'models', 'alexa-auth'));
  const i18n = require(path.join(SRC, 'services', 'i18n'));
  const en = i18n.translator('en');
  const alexa = await fixtures.createApplication('pitangui.amazon.com', [
    ALEXA_REDIRECT,
  ]);
  const google = await fixtures.createApplication(
    'oauth-redirect.googleusercontent.com',
    [GOOGLE_REDIRECT]
  );

  const startUrl = (application, redirect, extra = '') =>
    '/auth/start?client_id=' +
    application.oauth_id +
    '&response_type=code&scope=' +
    SCOPE +
    '&state=' +
    encodeURIComponent('st-' + application.oauth_id) +
    '&redirect_uri=' +
    encodeURIComponent(redirect) +
    extra;
  // The consent page, in a browser (a supertest agent keeps its session)
  async function consent(
    application,
    redirect,
    { browser = request.agent(app), extra = '', lang } = {}
  ) {
    const url = startUrl(application, redirect, extra);
    const req = browser.get(url);
    if (lang) req.set('Accept-Language', lang);
    const page = await req;
    return { browser, url, page };
  }
  const finish = (browser, fields) =>
    browser
      .post('/auth/finish')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send(fields);
  // Link an account: the consent page, sign in, and the code in the redirect
  async function authorize(
    user,
    application = alexa,
    redirect = ALEXA_REDIRECT,
    options = {}
  ) {
    const { browser, url, page } = await consent(
      application,
      redirect,
      options
    );
    assert.equal(page.status, 200, url);
    const res = await finish(
      browser,
      Object.assign(formFields(page.text), {
        username: user.username,
        password: PASSWORD,
      })
    );
    assert.equal(res.status, 302);
    const back = new URL(res.headers.location);
    return { back, code: back.searchParams.get('code'), browser, url };
  }
  const exchange = (fields, application = alexa) =>
    request(app)
      .post('/auth/exchange')
      .type('form')
      .send(
        Object.assign(
          {
            client_id: String(application.oauth_id),
            client_secret: application.oauth_secret,
          },
          fields
        )
      );
  const exchangeCode = (
    code,
    application = alexa,
    redirect = ALEXA_REDIRECT,
    extra = {}
  ) =>
    exchange(
      Object.assign(
        { grant_type: 'authorization_code', code, redirect_uri: redirect },
        extra
      ),
      application
    );
  async function link(user, application = alexa, redirect = ALEXA_REDIRECT) {
    const { code } = await authorize(user, application, redirect);
    const res = await exchangeCode(code, application, redirect);
    assert.equal(res.status, 200);
    return res.body;
  }
  const devices = (token) =>
    request(app)
      .get('/api/v1/devices')
      .set('Authorization', 'Bearer ' + token);

  /////////////////////////////////////////////////////////////////////////
  // Authorisation endpoint
  /////////////////////////////////////////////////////////////////////////
  await t.test(
    'AL-AUTHZ-02: only response_type=code shows the consent page',
    async () => {
      for (const type of ['token', 'id_token', 'code token', '']) {
        const url =
          '/auth/start?client_id=' +
          alexa.oauth_id +
          '&response_type=' +
          encodeURIComponent(type) +
          '&state=s&redirect_uri=' +
          encodeURIComponent(ALEXA_REDIRECT);
        const res = await request(app).get(url).set('Accept', 'text/html');
        assert.ok(res.status >= 400, type + ': ' + res.status);
        assert.doesNotMatch(res.text, /action="\/auth\/finish"/, type);
      }
    }
  );

  await t.test(
    'AL-AUTHZ-03: an unknown or missing client_id does not redirect the browser',
    async () => {
      for (const client of ['999999', '', 'not-a-number']) {
        const res = await request(app)
          .get(
            '/auth/start?client_id=' +
              client +
              '&response_type=code&state=s&redirect_uri=' +
              encodeURIComponent(ALEXA_REDIRECT)
          )
          .set('Accept', 'text/html');
        assert.equal(res.headers.location, undefined, client);
        assert.ok(
          res.status >= 400 && res.status < 500,
          client + ': ' + res.status
        );
      }
    }
  );

  await t.test(
    'AL-AUTHZ-04: an invalid request is explained on a page, with what to do',
    async () => {
      for (const url of [
        '/auth/start?client_id=999999&response_type=code&state=s&redirect_uri=' +
          encodeURIComponent(ALEXA_REDIRECT),
        startUrl(alexa, 'https://evil.example/cb'),
      ]) {
        const res = await request(app)
          .get(url)
          .set('Accept', 'text/html')
          .set('Accept-Language', 'en');
        assert.equal(res.status, 400, url);
        assert.match(res.headers['content-type'], /text\/html/);
        const text = bodyText(res.text);
        assert.ok(
          text.includes(en.t('linking.invalidHeading')),
          'says the request cannot be used'
        );
        assert.ok(
          text.includes(en.t('linking.invalidHelp')),
          'says what to do'
        );
        assert.deepEqual(
          links(res.text).filter((h) => !['/privacy', '/tos'].includes(h)),
          [],
          'no links away from linking'
        );
      }
    }
  );

  await t.test(
    'AL-AUTHZ-05: redirect_uri must match a registered redirect URL exactly',
    async () => {
      const { page } = await consent(
        alexa,
        'https://pitangui.amazon.com/some/other/path'
      );
      assert.notEqual(page.status, 200);
    }
  );

  await t.test(
    'AL-AUTHZ-06: an http redirect URL is refused',
    async () => {
      const { page } = await consent(
        alexa,
        'http://pitangui.amazon.com/api/skill/link/M2AAAAAAAAAAAA'
      );
      assert.notEqual(page.status, 200);
    }
  );

  await t.test(
    'AL-AUTHZ-07: a request with no redirect_uri or an unregistered one is refused',
    async () => {
      const none = await request(app)
        .get(
          '/auth/start?client_id=' +
            alexa.oauth_id +
            '&response_type=code&state=s'
        )
        .set('Accept', 'text/html');
      assert.equal(none.status, 400);
      assert.equal(none.headers.location, undefined);
      for (const redirect of [
        'https://evil.example/cb',
        'https://pitangui.amazon.com.evil.example/cb',
        GOOGLE_REDIRECT,
      ]) {
        const { page } = await consent(alexa, redirect);
        assert.equal(page.status, 400, redirect);
        assert.equal(page.headers.location, undefined, redirect);
      }
    }
  );

  await t.test('AL-AUTHZ-08: state comes back unchanged', async () => {
    const user = await fixtures.createUser();
    const state = 'opaque-' + 'aZ09_-.~+/=&%?#\'"<>'.repeat(20);
    const url =
      '/auth/start?client_id=' +
      alexa.oauth_id +
      '&response_type=code&scope=' +
      SCOPE +
      '&redirect_uri=' +
      encodeURIComponent(ALEXA_REDIRECT) +
      '&state=' +
      encodeURIComponent(state);
    const browser = request.agent(app);
    const page = await browser.get(url);
    const res = await finish(
      browser,
      Object.assign(formFields(page.text), {
        username: user.username,
        password: PASSWORD,
      })
    );
    assert.equal(
      new URL(res.headers.location).searchParams.get('state'),
      state
    );
  });

  await t.test(
    'AL-AUTHZ-09: the redirect goes to the given redirect_uri with code and state in the query',
    async () => {
      const user = await fixtures.createUser();
      for (const [application, redirect] of [
        [alexa, ALEXA_REDIRECT],
        [google, GOOGLE_REDIRECT],
      ]) {
        const { back } = await authorize(user, application, redirect);
        assert.equal(back.origin + back.pathname, redirect);
        assert.ok(back.searchParams.get('code'));
        assert.equal(
          back.searchParams.get('state'),
          'st-' + application.oauth_id
        );
        assert.equal(back.hash, '');
      }
    }
  );

  await t.test(
    'AL-AUTHZ-10: a code can be used once, and each authorisation gets a new code',
    async () => {
      const user = await fixtures.createUser();
      const first = await authorize(user);
      assert.equal((await exchangeCode(first.code)).status, 200);
      assert.notEqual(
        (await exchangeCode(first.code)).status,
        200,
        'a second exchange of the same code'
      );
      const second = await authorize(user);
      assert.notEqual(
        second.code,
        first.code,
        'a new code for a new authorisation'
      );
    }
  );

  await t.test(
    'AL-AUTHZ-11: a code expires within 10 minutes of being issued',
    async () => {
      const user = await fixtures.createUser();
      const { code } = await authorize(user);
      const grant = await oauthModels.GrantCode.findOne({ code }).lean();
      const expires = grant.codeExpires || grant.expires || grant.expiresAt;
      assert.ok(expires, 'the code has an expiry');
      assert.ok(new Date(expires).getTime() - Date.now() <= 10 * 60 * 1000);
    }
  );

  await t.test(
    'AL-AUTHZ-12: a code can be exchanged only by the client it was issued to',
    async () => {
      const user = await fixtures.createUser();
      const { code } = await authorize(user);
      const other = await fixtures.createApplication('layla.amazon.com');
      const res = await exchangeCode(code, other, ALEXA_REDIRECT);
      assert.notEqual(res.status, 200);
      assert.equal(res.body.access_token, undefined);
    }
  );

  await t.test(
    'AL-AUTHZ-13: the token request redirect_uri must be the one in the authorisation request',
    async () => {
      const user = await fixtures.createUser();
      const { code } = await authorize(user);
      // A different one, or none, is refused with invalid_grant and leaves
      // the code unused
      for (const redirect of [
        'https://pitangui.amazon.com/api/skill/link/OTHER',
        ALEXA_REDIRECT + '/',
        ALEXA_REDIRECT.toUpperCase(),
        '',
        null,
      ]) {
        // null: no redirect_uri field at all
        const res =
          redirect === null
            ? await exchange({ grant_type: 'authorization_code', code })
            : await exchangeCode(code, alexa, redirect);
        assert.equal(res.status, 400, String(redirect));
        assert.equal(res.body.error, 'invalid_grant', String(redirect));
        assert.equal(res.body.access_token, undefined, String(redirect));
      }
      // The one the code was issued for is answered
      const res = await exchangeCode(code, alexa, ALEXA_REDIRECT);
      assert.equal(res.status, 200);
      assert.ok(res.body.access_token);
      // Google the same way
      const other = await fixtures.createUser();
      const g = await authorize(other, google, GOOGLE_REDIRECT);
      assert.equal(
        (await exchangeCode(g.code, google, ALEXA_REDIRECT)).status,
        400
      );
      assert.equal(
        (await exchangeCode(g.code, google, GOOGLE_REDIRECT)).status,
        200
      );
    }
  );

  await t.test(
    'AL-AUTHZ-13: OAUTH_REDIRECT_CHECK=log answers a different redirect_uri and logs it, without the username',
    async () => {
      const logger = require(path.join(SRC, 'loaders', 'logger'));
      const lines = [];
      const real = logger.log;
      const before = process.env.OAUTH_REDIRECT_CHECK;
      logger.log = function (level, message, ...rest) {
        lines.push(level + ' ' + message);
        return real.call(this, level, message, ...rest);
      };
      const user = await fixtures.createUser();
      try {
        const { code } = await authorize(user);
        process.env.OAUTH_REDIRECT_CHECK = 'log';
        const res = await exchangeCode(
          code,
          alexa,
          'https://pitangui.amazon.com/api/skill/link/OTHER'
        );
        assert.equal(res.status, 200);
        // Any other value refuses, as the default does
        process.env.OAUTH_REDIRECT_CHECK = 'LOG';
        const next = await authorize(user);
        assert.equal(
          (await exchangeCode(next.code, alexa, 'https://pitangui.amazon.com/api/skill/link/OTHER')).status,
          400
        );
      } finally {
        logger.log = real;
        if (before === undefined) delete process.env.OAUTH_REDIRECT_CHECK;
        else process.env.OAUTH_REDIRECT_CHECK = before;
      }
      const differs = lines.filter((l) =>
        /Code exchange redirect_uri differs/.test(l)
      );
      assert.equal(differs.length, 2, lines.join(' | '));
      assert.ok(differs.every((l) => l.startsWith('warn ')));
      assert.match(differs[0], /log only, answered/);
      assert.match(differs[1], /\(refused\)/);
      assert.ok(differs.every((l) => !l.includes(user.username)));
    }
  );

  await t.test(
    'AL-AUTHZ-13: a client with no redirect URLs cannot start linking',
    async () => {
      const bare = await fixtures.createApplication('pitangui.amazon.com', []);
      const res = await request(app)
        .get(startUrl(bare, ALEXA_REDIRECT))
        .set('Accept', 'text/html');
      assert.equal(res.status, 400);
      assert.equal(res.headers.location, undefined);
      assert.doesNotMatch(res.text, /action="\/auth\/finish"/);
      assert.match(res.text, /<main id="main" class="auth-page">/);
    }
  );

  await t.test(
    'AL-AUTHZ-14: codes are unique and cannot be guessed',
    async () => {
      const codes = new Set();
      for (let i = 0; i < 5; i++) {
        const { code } = await authorize(await fixtures.createUser());
        assert.match(
          code,
          /^[A-Za-z0-9_-]{24,}$/,
          'at least 24 random characters (144 bits)'
        );
        codes.add(code);
      }
      assert.equal(codes.size, 5);
    }
  );

  const CHALLENGE =
    '&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=S256';
  await t.test(
    'AL-AUTHZ-15: PKCE: a wrong code_verifier gets invalid_grant',
    async () => {
      const user = await fixtures.createUser();
      const { code } = await authorize(user, alexa, ALEXA_REDIRECT, {
        extra: CHALLENGE,
      });
      const res = await exchangeCode(code, alexa, ALEXA_REDIRECT, {
        code_verifier: 'not-the-verifier-for-this-challenge-000000000',
      });
      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'invalid_grant');
    }
  );

  await t.test(
    'AL-AUTHZ-16: a code_verifier for a code issued without code_challenge is refused',
    async () => {
      const user = await fixtures.createUser();
      const { code } = await authorize(user);
      const res = await exchangeCode(code, alexa, ALEXA_REDIRECT, {
        code_verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
      });
      assert.notEqual(res.status, 200);
    }
  );

  await t.test(
    'AL-AUTHZ-17: the decision cannot be posted from another site or another browser',
    async () => {
      const user = await fixtures.createUser();
      const { browser, page } = await consent(alexa, ALEXA_REDIRECT);
      const fields = Object.assign(formFields(page.text), {
        username: user.username,
        password: PASSWORD,
      });
      const cross = await browser
        .post('/auth/finish')
        .set('Origin', OTHER_ORIGIN)
        .type('form')
        .send(fields);
      assert.equal(cross.status, 403);
      // The transaction lives in the browser's session: another browser has none
      const elsewhere = await finish(request.agent(app), fields);
      const location = elsewhere.headers.location || '';
      assert.ok(
        !location.startsWith(ALEXA_REDIRECT) ||
          !new URL(location).searchParams.get('code'),
        location
      );
    }
  );

  await t.test(
    'AL-AUTHZ-18: Cancel goes back with error=access_denied and the state',
    async () => {
      const { browser, page } = await consent(alexa, ALEXA_REDIRECT);
      assert.match(
        page.text,
        /<button[^>]*type="submit"[^>]*name="cancel"[^>]*formnovalidate/,
        'a Cancel button that needs no password'
      );
      const res = await finish(
        browser,
        Object.assign(formFields(page.text), { cancel: 'deny' })
      );
      assert.equal(res.status, 302);
      const back = new URL(res.headers.location);
      assert.equal(back.origin + back.pathname, ALEXA_REDIRECT);
      assert.equal(back.searchParams.get('error'), 'access_denied');
      assert.equal(back.searchParams.get('state'), 'st-' + alexa.oauth_id);
      assert.equal(back.searchParams.get('code'), null);
      // Only the redirect address checked at the start is used: one sent
      // with the Cancel is ignored
      const again = await consent(alexa, ALEXA_REDIRECT);
      const tampered = await finish(
        again.browser,
        Object.assign(formFields(again.page.text), {
          cancel: 'deny',
          redirect_uri: 'https://evil.example/cb',
        })
      );
      assert.equal(tampered.status, 302);
      const other = new URL(tampered.headers.location);
      assert.equal(other.origin + other.pathname, ALEXA_REDIRECT);
      assert.equal(other.searchParams.get('error'), 'access_denied');
    }
  );

  await t.test(
    'AL-AUTHZ-19: no CORS at the authorisation endpoint',
    async () => {
      const get = await request(app)
        .get(startUrl(alexa, ALEXA_REDIRECT))
        .set('Origin', OTHER_ORIGIN);
      assert.equal(get.headers['access-control-allow-origin'], undefined);
      const preflight = await request(app)
        .options('/auth/finish')
        .set('Origin', OTHER_ORIGIN)
        .set('Access-Control-Request-Method', 'POST');
      assert.equal(preflight.headers['access-control-allow-origin'], undefined);
    }
  );

  await t.test(
    'AL-AUTHZ-20: the authorisation page cannot be framed, with an enforced Content-Security-Policy',
    async () => {
      const { page } = await consent(alexa, ALEXA_REDIRECT);
      assert.equal(page.headers['x-frame-options'], 'DENY');
      const csp = page.headers['content-security-policy'];
      assert.ok(csp, 'an enforced policy, not only report-only');
      assert.match(csp, /frame-ancestors 'none'/);
      assert.match(csp, /script-src 'self' 'nonce-[A-Za-z0-9+/=]+'/);
      assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
      // every inline script on the page carries the nonce; data blocks are not run
      const nonce = /'nonce-([^']+)'/.exec(csp)[1];
      for (const m of page.text.matchAll(/<script\b([^>]*)>/g)) {
        if (/\ssrc=/.test(m[1]) || /type="application\/json"/.test(m[1]))
          continue;
        assert.ok(
          m[1].includes('nonce="' + nonce + '"'),
          'inline script without the nonce: ' + m[0]
        );
      }
      assert.doesNotMatch(
        page.text,
        /\son[a-z]+="/,
        'no inline event handlers'
      );
    }
  );

  await t.test(
    'AL-AUTHZ-21: linking again asks for the password, also with a website session',
    async () => {
      const user = await fixtures.createUser();
      const browser = await fixtures.login(app, user);
      const { page } = await consent(alexa, ALEXA_REDIRECT, { browser });
      assert.equal(page.status, 200);
      assert.match(
        page.text,
        /<input type="password" id="password" name="password"[^>]*required/
      );
      const fields = formFields(page.text);
      assert.equal(
        fields.username,
        user.username,
        'who is signed in, filled in'
      );
      const without = await finish(
        browser,
        Object.assign({}, fields, { password: '' })
      );
      assert.equal(without.status, 302);
      assert.ok(
        !without.headers.location.startsWith('https://'),
        'no code without the password: ' + without.headers.location
      );
      const again = await consent(alexa, ALEXA_REDIRECT, { browser });
      const done = await finish(
        browser,
        Object.assign(formFields(again.page.text), { password: PASSWORD })
      );
      assert.ok(new URL(done.headers.location).searchParams.get('code'));
    }
  );

  /////////////////////////////////////////////////////////////////////////
  // Token endpoint
  /////////////////////////////////////////////////////////////////////////
  const tokenUser = await fixtures.createUser();
  const issued = await link(tokenUser);

  await t.test(
    'AL-TOKEN-01: client credentials in the request body are accepted',
    async () => {
      const res = await exchange({
        grant_type: 'refresh_token',
        refresh_token: issued.refresh_token,
      });
      assert.equal(res.status, 200);
    }
  );

  await t.test(
    'AL-TOKEN-02: client credentials in an HTTP Basic header are accepted',
    async () => {
      const res = await request(app)
        .post('/auth/exchange')
        .type('form')
        .set(
          'Authorization',
          'Basic ' +
            Buffer.from(alexa.oauth_id + ':' + alexa.oauth_secret).toString(
              'base64'
            )
        )
        .send({
          grant_type: 'refresh_token',
          refresh_token: issued.refresh_token,
        });
      assert.equal(res.status, 200);
    }
  );

  await t.test(
    'AL-TOKEN-03: wrong client credentials get invalid_client with HTTP 401',
    async () => {
      const res = await request(app)
        .post('/auth/exchange')
        .type('form')
        .send({
          grant_type: 'refresh_token',
          refresh_token: issued.refresh_token,
          client_id: String(alexa.oauth_id),
          client_secret: 'wrong',
        });
      assert.equal(res.body.access_token, undefined);
      assert.equal(res.status, 401);
      assert.equal(res.body.error, 'invalid_client');
    }
  );

  await t.test(
    'AL-TOKEN-04: a successful exchange answers 200 JSON with access_token, token_type Bearer, expires_in and refresh_token',
    async () => {
      const res = await exchangeCode(
        (await authorize(await fixtures.createUser())).code
      );
      assert.equal(res.status, 200);
      assert.match(res.headers['content-type'], /application\/json/);
      assert.equal(typeof res.body.access_token, 'string');
      assert.equal(res.body.token_type, 'Bearer');
      assert.ok(
        Number.isInteger(res.body.expires_in) && res.body.expires_in > 0
      );
      assert.equal(typeof res.body.refresh_token, 'string');
    }
  );

  await t.test(
    'AL-TOKEN-05: token responses send Cache-Control: no-store and Pragma: no-cache',
    async () => {
      for (const res of [
        await exchangeCode((await authorize(await fixtures.createUser())).code),
        await exchange({
          grant_type: 'refresh_token',
          refresh_token: issued.refresh_token,
        }),
      ]) {
        assert.equal(res.status, 200);
        assert.match(res.headers['cache-control'], /no-store/);
        assert.equal(res.headers.pragma, 'no-cache');
      }
    }
  );

  await t.test(
    'AL-TOKEN-06: scope, when returned, is a space-separated string',
    async () => {
      const res = await exchangeCode(
        (await authorize(await fixtures.createUser())).code
      );
      if (res.body.scope !== undefined)
        assert.equal(typeof res.body.scope, 'string');
      const refreshed = await exchange({
        grant_type: 'refresh_token',
        refresh_token: issued.refresh_token,
      });
      if (refreshed.body.scope !== undefined)
        assert.equal(typeof refreshed.body.scope, 'string');
    }
  );

  await t.test(
    'AL-TOKEN-07: an unknown code or refresh token gets HTTP 400 invalid_grant',
    async () => {
      for (const fields of [
        {
          grant_type: 'authorization_code',
          code: 'no-such-code',
          redirect_uri: ALEXA_REDIRECT,
        },
        { grant_type: 'refresh_token', refresh_token: 'no-such-token' },
      ]) {
        const res = await exchange(fields);
        assert.equal(res.body.error, 'invalid_grant', fields.grant_type);
        assert.equal(res.status, 400, fields.grant_type);
      }
    }
  );

  await t.test(
    'AL-TOKEN-08: an unsupported grant_type gets HTTP 400 unsupported_grant_type',
    async () => {
      const res = await exchange({
        grant_type: 'password',
        username: tokenUser.username,
        password: PASSWORD,
      });
      assert.equal(res.body.access_token, undefined);
      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'unsupported_grant_type');
    }
  );

  await t.test(
    'AL-TOKEN-09: a malformed request gets HTTP 400 invalid_request',
    async () => {
      for (const fields of [
        { grant_type: 'authorization_code', redirect_uri: ALEXA_REDIRECT },
        { grant_type: 'refresh_token' },
      ]) {
        const res = await exchange(fields);
        assert.equal(res.status, 400, fields.grant_type);
        assert.equal(res.body.error, 'invalid_request', fields.grant_type);
      }
    }
  );

  await t.test(
    'AL-TOKEN-10: a server fault is a 5xx, never invalid_grant',
    async () => {
      const original = oauthModels.RefreshToken.findOne;
      oauthModels.RefreshToken.findOne = function () {
        const failed = () => Promise.reject(new Error('database unavailable'));
        return {
          exec: failed,
          then: (ok, ko) => failed().then(ok, ko),
          catch: (ko) => failed().catch(ko),
        };
      };
      try {
        const res = await exchange({
          grant_type: 'refresh_token',
          refresh_token: issued.refresh_token,
        });
        assert.ok(res.status >= 500, String(res.status));
        assert.notEqual(res.body.error, 'invalid_grant');
      } finally {
        oauthModels.RefreshToken.findOne = original;
      }
    }
  );

  await t.test(
    'AL-TOKEN-11: a refresh returns a new access token',
    async () => {
      const res = await exchange({
        grant_type: 'refresh_token',
        refresh_token: issued.refresh_token,
      });
      assert.equal(res.status, 200);
      assert.ok(res.body.access_token);
      assert.notEqual(res.body.access_token, issued.access_token);
      assert.equal((await devices(res.body.access_token)).status, 200);
    }
  );

  await t.test(
    'AL-TOKEN-12: a refresh token works only for the client it was issued to',
    async () => {
      const res = await exchange(
        { grant_type: 'refresh_token', refresh_token: issued.refresh_token },
        google
      );
      assert.notEqual(res.status, 200);
      assert.equal(res.body.access_token, undefined);
    }
  );

  await t.test(
    "AL-TOKEN-13: a refresh checks the account's own grant for that client",
    async () => {
      const a = await fixtures.createUser();
      const b = await fixtures.createUser();
      const ta = await link(a);
      const tb = await link(b);
      await oauthModels.GrantCode.updateOne(
        { user: a._id, application: alexa._id },
        { $set: { active: false } }
      );
      assert.notEqual(
        (
          await exchange({
            grant_type: 'refresh_token',
            refresh_token: ta.refresh_token,
          })
        ).status,
        200,
        "A's grant is revoked"
      );
      assert.equal(
        (
          await exchange({
            grant_type: 'refresh_token',
            refresh_token: tb.refresh_token,
          })
        ).status,
        200,
        "B's grant still decides B's refresh"
      );
    }
  );

  await t.test(
    'AL-TOKEN-14: token requests are answered well within 4.5 seconds',
    async () => {
      const started = Date.now();
      const res = await exchange({
        grant_type: 'refresh_token',
        refresh_token: issued.refresh_token,
      });
      assert.equal(res.status, 200);
      assert.ok(
        Date.now() - started < 1500,
        Date.now() - started + ' ms (production latency is a manual check)'
      );
    }
  );

  await t.test(
    'AL-TOKEN-15: an access token keeps working until it expires, after new ones are issued',
    async () => {
      const user = await fixtures.createUser();
      const first = await link(user);
      const refreshed = await exchange({
        grant_type: 'refresh_token',
        refresh_token: first.refresh_token,
      });
      assert.equal(refreshed.status, 200);
      assert.equal(
        (await devices(first.access_token)).status,
        200,
        'the earlier token'
      );
      assert.equal(
        (await devices(refreshed.body.access_token)).status,
        200,
        'the new token'
      );
    }
  );

  await t.test(
    'AL-TOKEN-16: refresh tokens do not expire; access tokens expire before them',
    async () => {
      const refresh = await oauthModels.RefreshToken.findOne({
        token: issued.refresh_token,
      }).lean();
      assert.equal(
        refresh.expires,
        undefined,
        'no expiry on the refresh token'
      );
      const access = await oauthModels.AccessToken.findOne({
        token: issued.access_token,
      }).lean();
      assert.ok(
        access.expires instanceof Date && access.expires.getTime() > Date.now()
      );
    }
  );

  await t.test(
    'AL-TOKEN-17: access tokens last at least 6 minutes (expires_in >= 360)',
    async () => {
      const res = await exchange({
        grant_type: 'refresh_token',
        refresh_token: issued.refresh_token,
      });
      assert.ok(res.body.expires_in >= 360, String(res.body.expires_in));
    }
  );

  await t.test(
    'AL-TOKEN-17 (recommended): access tokens last an hour (expires_in >= 3600)',
    async () => {
      const res = await exchange({
        grant_type: 'refresh_token',
        refresh_token: issued.refresh_token,
      });
      assert.ok(res.body.expires_in >= 3600, String(res.body.expires_in));
    }
  );

  await t.test(
    'AL-TOKEN-18: an expired access token is answered 401',
    async () => {
      const user = await fixtures.createUser();
      const tokens = await link(user);
      assert.equal((await devices(tokens.access_token)).status, 200);
      await oauthModels.AccessToken.updateOne(
        { token: tokens.access_token },
        { $set: { expires: new Date(Date.now() - 1000) } }
      );
      assert.equal((await devices(tokens.access_token)).status, 401);
    }
  );

  await t.test('AL-TOKEN-19: access tokens are opaque, not JWTs', async () => {
    assert.doesNotMatch(issued.access_token, /^[\w-]+\.[\w-]+\.[\w-]*$/);
    assert.ok(issued.access_token.length >= 32);
  });

  await t.test(
    'AL-TOKEN-20: refresh tokens are not rotated: the one held keeps working',
    async () => {
      const res = await exchange({
        grant_type: 'refresh_token',
        refresh_token: issued.refresh_token,
      });
      assert.equal(res.status, 200);
      if (res.body.refresh_token !== undefined)
        assert.equal(res.body.refresh_token, issued.refresh_token);
      assert.equal(
        (
          await exchange({
            grant_type: 'refresh_token',
            refresh_token: issued.refresh_token,
          })
        ).status,
        200
      );
    }
  );

  await t.test(
    'AL-TOKEN-21: one account can link Alexa and Google at the same time',
    async () => {
      const user = await fixtures.createUser();
      const a = await link(user, alexa, ALEXA_REDIRECT);
      const g = await link(user, google, GOOGLE_REDIRECT);
      assert.equal((await devices(a.access_token)).status, 200, 'Alexa');
      assert.equal((await devices(g.access_token)).status, 200, 'Google');
    }
  );

  /////////////////////////////////////////////////////////////////////////
  // Resource server and unlinking
  /////////////////////////////////////////////////////////////////////////
  await t.test(
    'AL-RS-02: an invalid token gets 401 with a WWW-Authenticate: Bearer challenge',
    async () => {
      for (const res of [
        await devices('not-a-valid-token'),
        await request(app)
          .post('/api/ghome/action')
          .set('Authorization', 'Bearer not-a-valid-token')
          .send({
            requestId: 'r1',
            inputs: [{ intent: 'action.devices.SYNC' }],
          }),
      ]) {
        assert.equal(res.status, 401);
        assert.match(res.headers['www-authenticate'] || '', /Bearer/);
      }
    }
  );

  const DISCONNECT = {
    requestId: 'r-disconnect',
    inputs: [{ intent: 'action.devices.DISCONNECT' }],
  };
  await t.test(
    'AL-UNLINK-02: unlinking Google leaves Alexa linked',
    async () => {
      const user = await fixtures.createUser();
      const a = await link(user, alexa, ALEXA_REDIRECT);
      const g = await link(user, google, GOOGLE_REDIRECT);
      const res = await request(app)
        .post('/api/ghome/action')
        .set('Authorization', 'Bearer ' + g.access_token)
        .send(DISCONNECT);
      assert.equal(res.status, 200);
      assert.equal(
        (await devices(a.access_token)).status,
        200,
        'Alexa still works'
      );
      assert.equal(
        (
          await exchange({
            grant_type: 'refresh_token',
            refresh_token: a.refresh_token,
          })
        ).status,
        200,
        'and still refreshes'
      );
    }
  );

  // An account with stored Alexa event gateway tokens (from AcceptGrant)
  async function withGatewayTokens(user) {
    const grant = await AlexaAuth.AlexaAuthGrantCode.create({
      code: 'lwa-code-' + user._id,
      user: user._id,
    });
    await AlexaAuth.AlexaAuthAccessToken.create({
      token: 'lwa-access-' + user._id,
      user: user._id,
      grant: grant._id,
    });
    await AlexaAuth.AlexaAuthRefreshToken.create({
      token: 'lwa-refresh-' + user._id,
      user: user._id,
    });
  }
  const gatewayTokens = async (user) =>
    (await AlexaAuth.AlexaAuthGrantCode.countDocuments({ user: user._id })) +
    (await AlexaAuth.AlexaAuthAccessToken.countDocuments({ user: user._id })) +
    (await AlexaAuth.AlexaAuthRefreshToken.countDocuments({ user: user._id }));

  await t.test(
    'AL-UNLINK-03: My Account unlinks: our tokens stop working and the stored Amazon tokens are deleted',
    async () => {
      const user = await fixtures.createUser();
      const a = await link(user, alexa, ALEXA_REDIRECT);
      const g = await link(user, google, GOOGLE_REDIRECT);
      await withGatewayTokens(user);
      const browser = await fixtures.login(app, user);
      const account = await browser.get('/my-account');
      assert.match(
        account.text,
        /deleteOAuthTokens\(/,
        'the account page offers to unlink'
      );
      const res = await browser
        .delete('/tokens/' + user._id)
        .set('Origin', SITE_ORIGIN);
      assert.equal(res.status, 202);
      assert.equal(
        (await devices(a.access_token)).status,
        401,
        'Alexa token revoked'
      );
      assert.equal(
        (await devices(g.access_token)).status,
        401,
        'Google token revoked'
      );
      assert.notEqual(
        (
          await exchange({
            grant_type: 'refresh_token',
            refresh_token: a.refresh_token,
          })
        ).status,
        200,
        'refresh refused'
      );
      assert.equal(
        await gatewayTokens(user),
        0,
        'Login with Amazon tokens deleted'
      );
    }
  );

  await t.test(
    'AL-UNLINK-05: deleting the account deletes all its linking data, the Alexa event gateway tokens too',
    async () => {
      const user = await fixtures.createUser();
      const a = await link(user, alexa, ALEXA_REDIRECT);
      await withGatewayTokens(user);
      const browser = await fixtures.login(app, user);
      const res = await fixtures.deleteAccount(browser, user._id);
      assert.equal(res.status, 202);
      assert.equal((await devices(a.access_token)).status, 401);
      for (const model of [
        oauthModels.GrantCode,
        oauthModels.AccessToken,
        oauthModels.RefreshToken,
      ]) {
        assert.equal(
          await model.countDocuments({ user: user._id }),
          0,
          model.modelName
        );
      }
      assert.equal(await gatewayTokens(user), 0, 'Login with Amazon tokens');
    }
  );

  /////////////////////////////////////////////////////////////////////////
  // Sign-in and consent page
  /////////////////////////////////////////////////////////////////////////
  const alexaPage = (await consent(alexa, ALEXA_REDIRECT, { lang: 'en' })).page;
  const googlePage = (await consent(google, GOOGLE_REDIRECT, { lang: 'en' }))
    .page;
  const signedInUser = await fixtures.createUser();
  const signedInPage = (
    await consent(alexa, ALEXA_REDIRECT, {
      browser: await fixtures.login(app, signedInUser),
      lang: 'en',
    })
  ).page;
  const pages = [
    ['Alexa', alexaPage],
    ['Google', googlePage],
    ['signed in', signedInPage],
  ];
  // The site's own scripts a linking page loads
  const ownScripts = (html) =>
    [...html.matchAll(/<script\b[^>]*\ssrc="(\/static\/js\/[^"]+)"/g)].map(
      (m) => m[1]
    );
  const STATIC = path.join(SRC, 'interfaces', 'static');

  await t.test(
    'AL-PAGE-01: the page is built for a phone: device-width viewport, no fixed widths, large tap targets',
    async () => {
      for (const [name, page] of pages) {
        assert.equal(page.status, 200, name);
        assert.match(
          page.text,
          /<meta name="viewport" content="width=device-width, initial-scale=1/,
          name
        );
        assert.doesNotMatch(
          page.text,
          /style="[^"]*\bwidth:\s*\d{3,}px/,
          name + ': no fixed pixel widths'
        );
        assert.match(
          page.text,
          /class="btn-pill btn-ink" type="submit"/,
          name + ': the main button is a full-width pill'
        );
      }
      // The pill buttons are at least 44 px high and full width in the site's styles
      const css = fs.readFileSync(path.join(STATIC, 'css', 'site.css'), 'utf8');
      assert.match(css, /\.btn-pill\{[^}]*min-height:48px/);
      assert.match(css, /\.auth \.auth-actions \.btn-pill\{width:100%\}/);
    }
  );

  await t.test(
    'AL-PAGE-02: no pop-up windows, new tabs or JavaScript alerts',
    async () => {
      for (const [name, page] of pages) {
        assert.doesNotMatch(
          page.text,
          /target="_blank"|window\.open\(|\balert\(|\bconfirm\(|\bprompt\(/,
          name
        );
        // The site's dialogs (site.js) use the browser's confirm and alert
        // boxes only in a browser without showModal(), and only when a page
        // opens one: no page in the linking flow does
        assert.doesNotMatch(page.text, /siteDialog/, name);
        for (const src of ownScripts(page.text)) {
          let code = fs.readFileSync(
            path.join(STATIC, src.replace(/^\/static\//, '')),
            'utf8'
          );
          if (/site\.js$/.test(src)) {
            const fallback =
              /if \(typeof dialog\.showModal !== 'function'\) \{[^}]*\}/.exec(code);
            assert.ok(fallback, 'the dialog fallback in site.js');
            code = code.replace(fallback[0], '');
          } else {
            assert.doesNotMatch(code, /siteDialog/, name + ': ' + src);
          }
          assert.doesNotMatch(
            code,
            /window\.open\(|\balert\(|\bconfirm\(|\bprompt\(|_blank/,
            name + ': ' + src
          );
        }
      }
    }
  );

  await t.test(
    'AL-PAGE-03: a wrong password is shown on the page, next to the form',
    async () => {
      const user = await fixtures.createUser();
      const { browser, url, page } = await consent(alexa, ALEXA_REDIRECT, {
        lang: 'en',
      });
      const wrong = await finish(
        browser,
        Object.assign(formFields(page.text), {
          username: user.username,
          password: 'Wrong-Password-1',
        })
      );
      assert.equal(wrong.status, 302);
      assert.equal(wrong.headers.location, url, 'back to the same request');
      const again = await browser.get(url).set('Accept-Language', 'en');
      const message = en.t('linking.signInFailed').replace(/'/g, '&#39;');
      assert.match(
        again.text,
        new RegExp(
          '<p class="auth-message" id="linking-error" role="alert">' +
            escapeRe(message)
        )
      );
      assert.match(
        again.text,
        /id="password"[^>]*aria-describedby="linking-error"[^>]*autofocus/,
        'the password field is focused and names the error'
      );
    }
  );

  await t.test(
    'AL-PAGE-04: the page loads nothing from other domains',
    async () => {
      for (const [name, page] of pages) {
        const urls = loaded(page.text);
        assert.ok(urls.length > 3, name + ': found what it loads');
        assert.deepEqual(
          urls.filter((u) => !fromThisSite(u)),
          [],
          name
        );
      }
    }
  );

  await t.test('AL-PAGE-05: the brand is shown', async () => {
    for (const [name, page] of pages) {
      assert.match(
        page.text,
        /<span class="navbar-brand" translate="no">[\s\S]*?<span>Test Brand<\/span>/,
        name
      );
      assert.match(page.text, /<title>[^<]*Test Brand<\/title>/, name);
    }
  });

  await t.test(
    'AL-PAGE-06: the consent page names Google and says "By signing in, you are authorizing Google to control your devices."',
    async () => {
      const text = bodyText(googlePage.text);
      assert.ok(
        text.includes(
          'By signing in, you are authorizing Google to control your devices.'
        ),
        'the statement'
      );
      assert.ok(text.includes('Link your account to Google'), 'names Google');
      assert.doesNotMatch(
        text,
        /Google Home|Google Assistant/,
        'names Google only'
      );
      // Alexa: the account is being linked to Amazon Alexa
      const alexaText = bodyText(alexaPage.text);
      assert.ok(alexaText.includes('Link your account to Amazon Alexa'));
      assert.ok(
        alexaText.includes(
          'By signing in, you are authorizing Amazon Alexa to control your devices.'
        )
      );
      // The client's title (data) does not replace the platform's name
      assert.ok(!text.includes(google.title));
    }
  );

  await t.test(
    'AL-PAGE-07: our own sign-in form, no Google Sign-In',
    async () => {
      for (const [name, page] of pages) {
        assert.match(
          page.text,
          /<form action="\/auth\/finish" method="post">/,
          name
        );
        assert.match(
          page.text,
          /<input type="text" id="username" name="username"/,
          name
        );
        assert.match(
          page.text,
          /<input type="password" id="password" name="password"/,
          name
        );
        assert.doesNotMatch(
          page.text,
          /accounts\.google\.com|gsi\/client|g_id_onload|apis\.google\.com/,
          name
        );
      }
    }
  );

  await t.test(
    "AL-PAGE-08: the page says to use this service's account, not Amazon or Google",
    async () => {
      const help = en.t('linking.signInHelp', { brand: 'Test Brand' });
      assert.match(help, /Your Amazon or Google account does not work here\./);
      for (const [name, page] of pages)
        assert.ok(bodyText(page.text).includes(help), name);
    }
  );

  await t.test(
    'AL-PAGE-09: account recovery is offered and comes back to linking',
    async () => {
      const { url, page } = await consent(alexa, ALEXA_REDIRECT, {
        lang: 'en',
      });
      const recover = links(page.text).find((h) =>
        h.startsWith('/lost-password')
      );
      assert.ok(recover, 'a Forgot your password? link');
      assert.equal(new URL(recover, SITE_ORIGIN).searchParams.get('next'), url);
      const lost = await request(app).get(recover).set('Accept-Language', 'en');
      assert.equal(lost.status, 200);
      assert.ok(
        links(lost.text).includes(url),
        'the reset page links back to the same linking request'
      );
      assert.doesNotMatch(lost.text, /\balert\(/);
      // only paths on this site's linking endpoint are kept
      const elsewhere = await request(app).get(
        '/lost-password?next=' + encodeURIComponent('https://evil.example/')
      );
      assert.ok(!links(elsewhere.text).includes('https://evil.example/'));
    }
  );

  await t.test('AL-PAGE-10: a visible Cancel', async () => {
    for (const [name, page] of pages) {
      assert.match(
        page.text,
        /<button class="btn-pill btn-quiet" type="submit" name="cancel" value="deny" formnovalidate>Cancel<\/button>/,
        name
      );
    }
  });

  await t.test('AL-PAGE-11: the privacy policy is linked', async () => {
    for (const [name, page] of pages) {
      assert.ok(links(page.text).includes('/privacy'), name);
      assert.ok(links(page.text).includes('/tos'), name);
    }
    assert.equal((await request(app).get('/privacy')).status, 200);
  });

  await t.test(
    'AL-PAGE-12: no auto-correct or auto-capitalisation on the username; spaces around it are ignored',
    async () => {
      for (const [name, page] of pages) {
        const input = /<input type="text" id="username"[^>]*>/.exec(
          page.text
        )[0];
        for (const attribute of [
          'autocapitalize="none"',
          'autocorrect="off"',
          'spellcheck="false"',
          'autocomplete="username"',
        ])
          assert.ok(input.includes(attribute), name + ': ' + attribute);
      }
      const user = await fixtures.createUser();
      const { browser, page } = await consent(alexa, ALEXA_REDIRECT);
      const res = await finish(
        browser,
        Object.assign(formFields(page.text), {
          username: '  ' + user.username + ' ',
          password: PASSWORD,
        })
      );
      assert.ok(
        new URL(res.headers.location).searchParams.get('code'),
        'signed in with spaces around the username'
      );
    }
  );

  await t.test(
    'AL-PAGE-13: response headers stay under 2,000 characters',
    async () => {
      for (const [name, page] of pages) {
        const size = Object.entries(page.headers).reduce(
          (n, [k, v]) => n + k.length + 2 + String(v).length + 2,
          0
        );
        assert.ok(size < 2000, name + ': ' + size);
      }
    }
  );

  await t.test(
    'AL-PAGE-14: switching account stays in the linking flow',
    async () => {
      const user = await fixtures.createUser();
      const browser = await fixtures.login(app, user);
      const { url, page } = await consent(alexa, ALEXA_REDIRECT, {
        browser,
        lang: 'en',
      });
      assert.match(
        bodyText(page.text),
        new RegExp(
          'You are signed in on this website as ' + user.username + ' ?\.'
        )
      );
      // "Use a different account": a button for a sign-out form (POST
      // with the session's token) that comes back to this request
      const signOut = /<form id="link-sign-out" method="post" action="\/logout" hidden>([\s\S]*?)<\/form>/.exec(page.text);
      assert.ok(signOut, 'Use a different account');
      assert.match(page.text, /<button class="link-button" type="submit" form="link-sign-out" formnovalidate>Use a different account<\/button>/);
      const field = (name) => unescapeHtml(new RegExp('name="' + name + '" value="([^"]*)"').exec(signOut[1])[1]);
      assert.equal(field('next'), url);
      const out = await browser
        .post('/logout')
        .set('Origin', SITE_ORIGIN)
        .type('form')
        .send({ _csrf: field('_csrf'), next: field('next') });
      assert.equal(out.status, 302);
      assert.equal(
        out.headers.location,
        url,
        'signed out, back to the same request'
      );
      const back = await browser.get(url);
      assert.equal(back.status, 200);
      assert.equal(
        formFields(back.text).username,
        '',
        'signed out: an empty form'
      );
      // other places are not reachable this way
      const again = await fixtures.login(app, user);
      const token = /name="_csrf" value="([^"]+)"/.exec((await again.get('/my-account')).text)[1];
      const away = await again
        .post('/logout')
        .set('Origin', SITE_ORIGIN)
        .type('form')
        .send({ _csrf: token, next: 'https://evil.example/' });
      assert.equal(away.headers.location, '/');
    }
  );

  await t.test(
    'AL-PAGE-15: the page is in the language of the app (Accept-Language)',
    async () => {
      const de = i18n.translator('de');
      const { page } = await consent(google, GOOGLE_REDIRECT, {
        lang: 'de-DE,de;q=0.9',
      });
      assert.match(page.text, /<html lang="de"/);
      assert.ok(bodyText(page.text).includes(de.t('linking.statementGoogle')));
      assert.ok(bodyText(page.text).includes(de.t('linking.submit')));
    }
  );

  await t.test('AL-PAGE-16: only links related to linking', async () => {
    for (const [name, page] of pages) {
      const url =
        name === 'Google'
          ? startUrl(google, GOOGLE_REDIRECT)
          : startUrl(alexa, ALEXA_REDIRECT);
      const related = (h) => {
        if (h === '/privacy' || h === '/tos') return true;
        const target = new URL(h, SITE_ORIGIN);
        if (target.origin !== SITE_ORIGIN) return false;
        if (
          target.pathname === '/lost-password' ||
          target.pathname === '/logout'
        )
          return target.searchParams.get('next') === url;
        return false;
      };
      assert.deepEqual(
        links(page.text).filter((h) => !related(h)),
        [],
        name
      );
      assert.doesNotMatch(
        page.text,
        /class="navbar-nav|id="navbar"|href="\/new-user"|href="\/devices"|href="\/help/,
        name + ': no site navigation'
      );
    }
  });

  await t.test(
    'AL-PAGE-17: sign-in errors say what went wrong and how to fix it',
    async () => {
      const cases = [
        [
          await fixtures.createUser({ isVerified: false }),
          PASSWORD,
          'linking.signInNotVerified',
        ],
        [
          await fixtures.createUser({ active: false }),
          PASSWORD,
          'linking.signInDisabled',
        ],
        [
          await fixtures.createUser(),
          'Wrong-Password-1',
          'linking.signInFailed',
        ],
      ];
      for (const [user, password, key] of cases) {
        const { browser, url, page } = await consent(alexa, ALEXA_REDIRECT, {
          lang: 'en',
        });
        await finish(
          browser,
          Object.assign(formFields(page.text), {
            username: user.username,
            password,
          })
        );
        const again = await browser.get(url).set('Accept-Language', 'en');
        assert.ok(bodyText(again.text).includes(en.t(key)), key);
      }
      assert.match(
        en.t('linking.signInNotVerified'),
        /Open the link in the email/
      );
      assert.match(
        en.t('linking.signInFailed'),
        /Check both and try again, or reset your password/
      );
    }
  );

  await t.test(
    'AL-PAGE-18: back and forward keep working: an earlier copy of the page still links',
    async () => {
      const user = await fixtures.createUser();
      const browser = request.agent(app);
      const url = startUrl(alexa, ALEXA_REDIRECT);
      const first = await browser.get(url);
      const second = await browser.get(url); // a reload, or forward again
      assert.equal(second.status, 200);
      const res = await finish(
        browser,
        Object.assign(formFields(first.text), {
          username: user.username,
          password: PASSWORD,
        })
      );
      assert.ok(
        new URL(res.headers.location).searchParams.get('code'),
        'the copy from before the reload'
      );
    }
  );

  await t.test(
    'AL-PAGE-19: the sign-in form posts to this site (HTTPS and the certificate are a hosting check)',
    async () => {
      for (const [name, page] of pages) {
        assert.match(
          page.text,
          /<form action="\/auth\/finish" method="post">/,
          name
        );
        assert.doesNotMatch(page.text, /<form[^>]*action="https?:/, name);
      }
    }
  );
};
