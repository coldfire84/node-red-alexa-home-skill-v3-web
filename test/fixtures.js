'use strict';
const path = require('path');
const request = require('supertest');

const PASSWORD = 'Correct-Horse-42';
const SITE_ORIGIN = 'https://red.example.test';
const OTHER_ORIGIN = 'https://other-site.example';

module.exports = function fixtures(SRC) {
  const model = (name) => require(path.join(SRC, 'models', name));
  const Account = model('account');
  const Devices = model('devices');
  const oauthModels = model('oauth');
  let counter = 0;

  /** Create a verified, active account with a working MQTT password. */
  async function createUser(overrides = {}) {
    counter += 1;
    const username =
      overrides.username || 'user' + counter + Date.now().toString(36).slice(-4);
    const account = await Account.register(
      new Account(
        Object.assign(
          {
            username,
            email: username + '@example.test',
            country: 'GB',
            region: 'Europe',
            active: true,
            isVerified: true,
          },
          overrides
        )
      ),
      overrides.passwordText || PASSWORD
    );
    const withHash = await Account.findByUsername(account.username, true);
    // An admin account has no broker password (services/admin-role.js)
    const mqttPass =
      overrides.admin === true
        ? ''
        : 'PBKDF2$sha256$901$' + withHash.salt + '$' + withHash.hash;
    await Account.updateOne(
      { _id: account._id },
      { $set: { mqttPass, password: mqttPass } }
    );
    return Account.findById(account._id);
  }

  /** Create a device for account. */
  async function createDevice(account, overrides = {}) {
    counter += 1;
    return Devices.create(
      Object.assign(
        {
          username: account.username,
          friendlyName: 'Lamp ' + counter,
          description: 'Test lamp',
          capabilities: ['PowerController'],
          displayCategories: ['LIGHT'],
          reportState: true,
          state: { power: 'OFF', time: new Date().toISOString() },
          attributes: {},
        },
        overrides
      )
    );
  }

  /** A supertest agent with a logged-in browser session. */
  async function login(app, account, password = PASSWORD) {
    const agent = request.agent(app);
    const res = await agent
      .post('/login')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username: account.username, password });
    if (res.status !== 302 || res.headers.location === '/login')
      throw new Error('login failed for ' + account.username);
    return withCsrfToken(agent);
  }

  // Changes from a signed-in session need its CSRF token (services/
  // csrf.js): the agent sends it as the pages do, except to the routes
  // that do not take it (csrf.EXEMPT), unless the test set its own header
  // or turned it off (agent.csrf = false)
  function withCsrfToken(agent) {
    let EXEMPT = [];
    try {
      EXEMPT = require(path.join(SRC, 'services', 'csrf')).EXEMPT || [];
    } catch (e) {
      // An older revision: no token
    }
    let token = null;
    for (const method of ['post', 'put', 'patch', 'delete', 'del']) {
      const send = agent[method].bind(agent);
      const verb = method === 'del' ? 'DELETE' : method.toUpperCase();
      agent[method] = (url, ...rest) => {
        const test = send(url, ...rest);
        if (agent.csrf === false || typeof url !== 'string') return test;
        const bare = url.split('?')[0].replace(/^\/(da|de|es|fi|fr|it|ja|lt|lv|nb|pl|pt|sv|en-US|es-MX|pt-PT)(?=\/|$)/, '') || '/';
        if (EXEMPT.some((e) => e.method === verb && e.path === bare)) return test;
        const then = test.then.bind(test);
        test.then = (ok, bad) =>
          (token ? Promise.resolve(token) : csrfToken(agent).then((t) => (token = t))).then((t) => {
            if (!test._header['x-csrf-token']) test.set('X-CSRF-Token', t);
            return then(ok, bad);
          }, bad);
        return test;
      };
    }
    return agent;
  }
  const withAdminToken = withCsrfToken;

  // The session's CSRF token, from the sign-out form every signed-in page has
  async function csrfToken(agent) {
    const res = await agent.get('/').redirects(3);
    const token = (/name="_csrf" value="([^"]+)"/.exec(res.text) || /<meta name="csrf-token" content="([^"]+)">/.exec(res.text) || [])[1];
    if (!token) throw new Error('no CSRF token on the page');
    return token;
  }

  /** DELETE /account/:id as the page sends it, with the session's token. */
  async function deleteAccount(agent, id, origin = SITE_ORIGIN) {
    const token = await csrfToken(agent);
    return agent.delete('/account/' + id).set('Origin', origin).set('X-CSRF-Token', token);
  }

  /**
   * An OAuth application (Alexa/ Google skill) with a known secret, and
   * optionally its exact redirect URLs (none: redirects match by host).
   */
  // The redirect URLs a client gets when a test names none: the ones the
  // tests link with, as a client registered on Admin, OAuth services has
  // its exact list (a client with no list cannot link). Pass [] for a
  // client with no list
  const TEST_REDIRECTS = [
    'https://pitangui.amazon.com/api/skill/link/M2AAAAAAAAAAAA',
    'https://layla.amazon.com/api/skill/link/M2AAAAAAAAAAAA',
    'https://alexa.amazon.co.jp/api/skill/link/M2AAAAAAAAAAAA',
    'https://pitangui.amazon.com/api/skill/link/M2PN',
    'https://oauth-redirect.googleusercontent.com/r/test-project',
    'https://oauth-redirect.googleusercontent.com/r/test',
  ];
  const defaultRedirects = (domain) =>
    TEST_REDIRECTS.concat(['https://' + domain + '/cb', 'https://' + domain + '/callback']);
  async function createApplication(domain = 'example.test', redirectUris) {
    counter += 1;
    return oauthModels.Application.create({
      title: 'Test Skill ' + counter,
      domains: [domain],
      redirect_uris: redirectUris !== undefined ? redirectUris : defaultRedirects(domain),
    });
  }

  /** An access token for account, as issued after account linking. */
  async function bearerToken(account) {
    const application = await createApplication();
    const grant = await oauthModels.GrantCode.create({
      user: account._id,
      application: application._id,
      active: true,
    });
    const token = await oauthModels.AccessToken.create({
      user: account._id,
      application: application._id,
      grant: grant._id,
    });
    return token.token;
  }

  /**
   * A view fragment's markup in English, as a page shows it (rendered with
   * the English messages); the template itself in revisions without them.
   */
  // The icon helper the app gives every view, on revisions that have it
  function iconHelper() {
    const file = path.join(SRC, 'services', 'icons.js');
    const helpers = require('fs').existsSync(file) ? { icon: require(file).icon } : {};
    // And the versioned address of a static file, on revisions that have it
    const assets = path.join(SRC, 'services', 'assets.js');
    if (require('fs').existsSync(assets)) helpers.asset = require(assets).asset;
    return helpers;
  }

  function view(name, locals = {}) {
    const fs = require('fs');
    const file = path.join(SRC, 'interfaces', 'views', name + '.ejs');
    const source = fs.readFileSync(file, 'utf8');
    // Revisions before the message files: the template as it is
    if (!fs.existsSync(path.join(SRC, 'services', 'i18n.js'))) return source;
    const i18n = require(path.join(SRC, 'services', 'i18n'));
    const ejs = require(require.resolve('ejs', { paths: [SRC] }));
    const text = i18n.translator('en');
    return ejs.render(
      source,
      Object.assign({ t: text.t, tHtml: text.tHtml, locale: 'en', href: (url) => url }, iconHelper(), locals),
      { filename: file }
    );
  }

  /** Give accounts the indexes production has: username_1 and email_1, neither unique. */
  async function productionAccountIndexes() {
    await Account.init();
    const existing = await Account.collection.indexes();
    for (const field of ['username', 'email']) {
      const name = field + '_1';
      const index = existing.find((i) => i.name === name);
      if (index && !index.unique) continue;
      if (index) await Account.collection.dropIndex(name);
      await Account.collection.createIndex({ [field]: 1 }, { name });
    }
  }

  /**
   * Waits for the mail work sign-up, lost password and verification resend
   * do after answering (services/account-mail.js, 0.60). Nothing to wait
   * for on revisions before it.
   */
  async function mailSettled() {
    let accountMail;
    try {
      accountMail = require(path.join(SRC, 'services', 'account-mail'));
    } catch (e) {
      if (e.code === 'MODULE_NOT_FOUND') return;
      throw e;
    }
    await accountMail.whenIdle();
  }

  const basicAuth = (account, password = PASSWORD) =>
    'Basic ' + Buffer.from(account.username + ':' + password).toString('base64');

  return {
    PASSWORD,
    SITE_ORIGIN,
    OTHER_ORIGIN,
    Account,
    Devices,
    oauthModels,
    model,
    createUser,
    createDevice,
    login,
    createApplication,
    bearerToken,
    csrfToken,
    withAdminToken,
    withCsrfToken,
    deleteAccount,
    view,
    basicAuth,
    productionAccountIndexes,
    mailSettled,
  };
};
