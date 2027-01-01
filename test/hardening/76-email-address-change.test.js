'use strict';
// Changing the email address on the account page: the current password is
// needed, the last verified address is told first (with the new address
// masked), the new address is unverified until the link sent to it is
// opened, and links are bound to the account, the address and the change.
// The account keeps signing in, and its Alexa and Google links keep
// working, while the new address is unverified.
const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, mail, fixtures, SRC }) => {
  const linkTokens = require(path.join(SRC, 'services', 'link-tokens'));
  const { SITE_ORIGIN, oauthModels } = fixtures;
  const PASSWORD = 'Correct-Horse-42';
  const Account = require(path.join(SRC, 'models', 'account'));
  const VerifyEmail = require(path.join(SRC, 'models', 'verifyEmail'));
  const emailChange = require(path.join(SRC, 'services', 'email-change'));
  const templates = require(path.join(SRC, 'services', 'email-templates'));
  const i18n = require(path.join(SRC, 'services', 'i18n'));
  const limiterFile = require.resolve(path.join(SRC, 'loaders', 'limiter'));
  const limiters = require(limiterFile);

  let n = 0;
  const unique = (name) => name + '-' + ++n + '-' + Date.now().toString(36) + '@new.example';
  const save = (agent, account, email, extra = {}) =>
    agent
      .post('/account/' + account._id)
      .set('Origin', SITE_ORIGIN)
      .send(Object.assign({ email, country: 'GB', currentPassword: PASSWORD }, extra))
      // The link is made and sent from the mail queue, after the answer
      .then(async (res) => {
        await fixtures.mailSettled();
        return res;
      });
  const verify = (token) =>
    request(app).post('/verify').set('Origin', SITE_ORIGIN).type('form').send({ token });
  const mailTo = (address, since) => mail.slice(since).filter((m) => m.to === address);
  // The verification email's one-time code (test/run.js: token)
  const linkTo = (address, since) => {
    const found = mailTo(address, since).filter((m) => /^Verify/.test(m.subject));
    return found.length ? found[found.length - 1].token : undefined;
  };
  const noticesTo = (address, since) =>
    mailTo(address, since).filter((m) => /was changed$/.test(m.subject));
  async function signedIn(overrides) {
    const user = await fixtures.createUser(overrides);
    const agent = await fixtures.login(app, user);
    return { user, agent };
  }
  // Mail to addresses matching fail is refused for good while fn runs
  async function failingMail(fail, fn) {
    mail.respond = (m) => (fail.test(m.to) ? { outcome: 'refused', code: 554 } : { outcome: 'sent' });
    try {
      const res = await fn();
      await fixtures.mailSettled();
      return res;
    } finally {
      mail.respond = () => ({ outcome: 'sent' });
    }
  }

  await t.test('a new address clears the verified flag and gets a bound link', async () => {
    const { user, agent } = await signedIn();
    const to = unique('jane.doe');
    const since = mail.length;
    assert.equal((await save(agent, user, to)).status, 201);
    const account = await Account.findById(user._id);
    assert.equal(account.email, to);
    assert.equal(account.isVerified, false);
    assert.equal(account.emailChange.previous, user.email);
    assert.equal(account.emailRevision, undefined, 'raised only when a new address is verified');
    const sent = mailTo(to, since);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].subject, 'Verify the new email address for your Test Brand account');
    const tokens = await VerifyEmail.find({ user: user._id }).lean();
    assert.equal(tokens.length, 1);
    assert.deepEqual([tokens[0].token, tokens[0].email, tokens[0].revision], [linkTokens.hashOf(sent[0].token), to, 0]);
  });

  await t.test('the current password is needed; no admin changes another account\'s address', async () => {
    const { user, agent } = await signedIn();
    const since = mail.length;
    assert.equal((await save(agent, user, unique('nopass'), { currentPassword: undefined })).status, 400);
    const wrong = await save(agent, user, unique('wrong'), { currentPassword: 'Not-The-Password-1' });
    assert.equal(wrong.status, 400);
    assert.match(wrong.text, /The current password is not right\./);
    const unchanged = await Account.findById(user._id);
    assert.equal(unchanged.email, user.email);
    assert.equal(unchanged.isVerified, true);
    assert.equal(mail.length, since);
    // A country change needs no password
    assert.equal((await save(agent, user, user.email, { country: 'FR', currentPassword: undefined })).status, 201);
    const admin = await signedIn({ admin: true });
    const before = mail.length;
    for (const currentPassword of [undefined, 'Not-The-Password-1'])
      assert.equal((await save(admin.agent, user, unique('by-admin'), { currentPassword })).status, 403);
    const kept = await Account.findById(user._id);
    assert.equal(kept.email, user.email, 'the owner\'s address is kept');
    assert.equal(kept.isVerified, true);
    assert.equal(kept.emailChange && kept.emailChange.previous, undefined);
    assert.equal(mail.length, before, 'no email to the new address');
    // The country of another account is still theirs to set
    assert.equal((await save(admin.agent, user, user.email, { country: 'DE', currentPassword: undefined })).status, 201);
    // A superuser changing their own address gives the password
    assert.equal((await save(admin.agent, admin.user, unique('admin-own'), { currentPassword: undefined })).status, 400);
  });

  await t.test('the old address is told first, with the whole local part masked', async () => {
    const { user, agent } = await signedIn();
    const to = unique('jane.doe');
    const since = mail.length;
    await save(agent, user, to);
    const mine = mail.slice(since);
    assert.equal(mine[0].to, user.email, 'the notice goes first');
    const notice = noticesTo(user.email, since);
    assert.equal(notice.length, 1);
    assert.equal(notice[0].subject, 'The email address for your Test Brand account was changed');
    assert.match(notice[0].text, /The new address is \*\*\*@new\.example\./);
    assert.doesNotMatch(notice[0].text, /jane/);
    assert.match(notice[0].text, new RegExp('username ' + user.username + ', was changed on \\d{1,2} \\w{3} \\d{4}, \\d{2}:\\d{2} UTC\\.'));
    assert.match(notice[0].text, /If you did not make this change, email us at support@cb-net\.co\.uk\./);
  });

  await t.test('the support address is one setting, SUPPORT_EMAIL', async () => {
    assert.equal(emailChange.DEFAULT_SUPPORT_EMAIL, 'support@cb-net.co.uk');
    const { user, agent } = await signedIn();
    process.env.SUPPORT_EMAIL = 'help@example.test';
    try {
      const since = mail.length;
      await save(agent, user, unique('setting'));
      assert.match(noticesTo(user.email, since)[0].text, /email us at help@example\.test\./);
    } finally {
      delete process.env.SUPPORT_EMAIL;
    }
  });

  await t.test('the notice in HTML masks the address and links the support address', () => {
    const words = i18n.translator('en');
    const html = templates.render(
      'emailChanged',
      {
        brand: 'Test Brand',
        subject: 'S',
        username: 'someone',
        date: words.formatDateTime(new Date('2026-12-28T15:10:00Z')),
        masked: emailChange.maskAddress('jane.doe@new.example'),
        contact: emailChange.supportEmail(),
        fqdn: 'red.example.test',
      },
      words
    ).html;
    assert.match(html, /was changed on 28 Dec 2026, 15:10 UTC\./);
    assert.match(html, /\*\*\*@new\.example/);
    assert.doesNotMatch(html, /jane/);
    assert.match(html, /<a href="mailto:support@cb-net\.co\.uk">support@cb-net\.co\.uk<\/a>/);
  });

  await t.test('addresses are masked up to the @', () => {
    assert.equal(emailChange.maskAddress('jane@example.com'), '***@example.com');
    assert.equal(emailChange.maskAddress('j@example.com'), '***@example.com');
    assert.equal(emailChange.maskAddress('no-at-sign'), '***');
  });

  await t.test('the verification email for a change says so', () => {
    const words = i18n.translator('en');
    const values = { token: 'tok', username: 'someone', fqdn: 'red.example.test', brand: 'Test Brand' };
    const body = templates.render('verifyEmail', Object.assign({ change: true }, values), words);
    assert.match(body.text, /The email address for your Test Brand account was changed to this address\./);
    assert.match(body.text, /The link works once, for the next 12 hours\./);
    assert.doesNotMatch(body.text, /Thanks for creating/);
    assert.match(body.html, /<title>Verify the new email address for your Test Brand account<\/title>/);
    assert.match(templates.render('verifyEmail', values, words).text, /Thanks for creating a Test Brand account\./);
  });

  await t.test('when the notice cannot be sent, nothing changes and the user is asked to try again', async () => {
    const { user, agent } = await signedIn();
    const to = unique('notice-fails');
    const res = await failingMail(new RegExp('^' + user.email + '$'), () => save(agent, user, to));
    assert.equal(res.status, 503);
    assert.match(res.text, /Try again\./);
    const account = await Account.findById(user._id);
    assert.equal(account.email, user.email);
    assert.equal(account.isVerified, true);
    assert.equal(await VerifyEmail.countDocuments({ user: user._id }), 0);
  });

  await t.test('when the link cannot be sent, the page shows the pending address and a resend link', async () => {
    const { user, agent } = await signedIn();
    const to = unique('link-fails');
    const res = await failingMail(/^link-fails/, () => save(agent, user, to));
    assert.equal(res.status, 201);
    const account = await Account.findById(user._id);
    assert.equal(account.email, to);
    assert.equal(account.isVerified, false);
    const page = await agent.get('/my-account');
    assert.match(page.text, /This address is not verified\. Open the link in the email we sent to it\./);
    assert.match(page.text, /href="\/verify-resend">Send a new link</);
    const since = mail.length;
    const resend = await request(app).post('/verify-resend').set('Origin', SITE_ORIGIN).type('form').send({ email: to });
    assert.equal(resend.status, 202);
    await fixtures.mailSettled();
    assert.equal((await verify(linkTo(to, since))).status, 202);
  });

  await t.test('links from before the change are refused; the new one verifies once', async () => {
    const { user, agent } = await signedIn();
    // An unused sign-up link for the old address, and one from before
    // links held an address
    const old = await VerifyEmail.create({ user: user._id, email: user.email, token: 'old-' + user._id });
    const older = await VerifyEmail.create({ user: user._id, token: 'older-' + user._id });
    const to = unique('refused-old');
    const since = mail.length;
    await save(agent, user, to);
    // Made after the change, for the old address (a resend that crossed
    // it), and one with no address
    const crossed = await VerifyEmail.create({ user: user._id, email: user.email, revision: 0, token: 'crossed-' + user._id });
    const bare = await VerifyEmail.create({ user: user._id, token: 'bare-' + user._id });
    for (const token of [old.token, older.token, crossed.token, bare.token]) {
      assert.equal((await verify(token)).status, 400, token);
      assert.equal((await Account.findById(user._id)).isVerified, false);
    }
    const link = linkTo(to, since);
    assert.equal((await verify(link)).status, 202);
    const account = await Account.findById(user._id);
    assert.equal(account.isVerified, true);
    assert.equal(account.emailChange && account.emailChange.previous, undefined);
    // Used up
    assert.equal(await VerifyEmail.countDocuments({ token: linkTokens.hashOf(link) }), 0);
    assert.equal((await verify(link)).status, 400);
  });

  await t.test('an expired link still in the database is refused', async () => {
    const { user, agent } = await signedIn();
    const to = unique('expired');
    await save(agent, user, to);
    const link = await VerifyEmail.findOne({ user: user._id });
    await VerifyEmail.updateOne({ _id: link._id }, { $set: { createdAt: new Date(Date.now() - emailChange.LINK_LIFETIME_MS - 60000) } });
    assert.equal((await verify(link.token)).status, 400);
    assert.equal((await Account.findById(user._id)).isVerified, false);
    // Within its lifetime a link works
    const fresh = await VerifyEmail.create({ user: user._id, email: to, revision: 0, token: crypto.randomBytes(16).toString('hex'), createdAt: new Date(Date.now() - emailChange.LINK_LIFETIME_MS + 60000) });
    assert.equal((await verify(fresh.token)).status, 202);
  });

  await t.test('a sign-up link with no address still verifies an account never changed', async () => {
    const user = await fixtures.createUser({ isVerified: false });
    const legacy = await VerifyEmail.create({ user: user._id, token: crypto.randomBytes(16).toString('hex') });
    assert.equal((await verify(legacy.token)).status, 202);
    assert.equal((await Account.findById(user._id)).isVerified, true);
  });

  await t.test('a change and a verify at the same moment never verify the other address', async () => {
    for (let i = 0; i < 5; i++) {
      const { user, agent } = await signedIn();
      const first = unique('race-first');
      const since = mail.length;
      await save(agent, user, first);
      const link = linkTo(first, since);
      const second = unique('race-second');
      const [changed, verified] = await Promise.all([save(agent, user, second), verify(link)]);
      const account = await Account.findById(user._id);
      if (account.isVerified) {
        // Verified first: the change must have been refused or come after
        assert.equal(account.email, first);
        assert.equal(verified.status, 202);
      } else {
        assert.equal(changed.status, 201);
        assert.equal(account.email, second);
      }
      assert.ok(!(account.isVerified && account.email === second));
    }
  });

  await t.test('two changes at once: one is saved, and only its address can be verified', async () => {
    const { user, agent } = await signedIn();
    const a = unique('both-a');
    const b = unique('both-b');
    const since = mail.length;
    const results = await Promise.all([save(agent, user, a), save(agent, user, b)]);
    const account = await Account.findById(user._id);
    const other = account.email === a ? b : a;
    assert.ok(results.some((r) => r.status === 201));
    const otherLink = linkTo(other, since);
    if (otherLink) assert.equal((await verify(otherLink)).status, 400);
    assert.equal((await verify(linkTo(account.email, since))).status, 202);
  });

  await t.test('only the exact address is the same address; a change of case is verified too', async () => {
    const { user, agent } = await signedIn();
    const since = mail.length;
    assert.equal((await save(agent, user, user.email, { country: 'DE', currentPassword: undefined })).status, 201);
    let account = await Account.findById(user._id);
    assert.equal(account.isVerified, true);
    assert.equal(account.country, 'DE');
    assert.equal(mail.length, since);
    assert.equal(await VerifyEmail.countDocuments({ user: user._id }), 0);
    const upper = user.email.toUpperCase();
    assert.equal((await save(agent, user, upper)).status, 201);
    account = await Account.findById(user._id);
    assert.equal(account.email, upper);
    assert.equal(account.isVerified, false);
    assert.equal(noticesTo(user.email, since).length, 1);
    assert.equal((await verify(linkTo(upper, since))).status, 202);
  });

  await t.test('a second change before verifying: only the latest link works', async () => {
    const { user, agent } = await signedIn();
    const since = mail.length;
    const one = unique('first');
    const two = unique('second');
    await save(agent, user, one);
    const first = linkTo(one, since);
    await save(agent, user, two);
    const second = linkTo(two, since);
    assert.equal(mailTo(one, since).length, 1);
    const notices = noticesTo(user.email, since);
    assert.equal(notices.length, 2);
    assert.equal((await Account.findById(user._id)).emailChange.previous, user.email);
    assert.equal(await VerifyEmail.countDocuments({ user: user._id }), 1);
    assert.equal((await verify(first)).status, 400);
    assert.equal((await verify(second)).status, 202);
  });

  await t.test('back to an earlier address: a new link there, and its old links stay refused', async () => {
    const { user, agent } = await signedIn();
    const signUp = await VerifyEmail.create({ user: user._id, email: user.email, token: 'signup-' + user._id });
    const typo = unique('typo');
    await save(agent, user, typo);
    const since = mail.length;
    await save(agent, user, user.email);
    assert.equal(noticesTo(user.email, since).length, 0);
    assert.equal(mailTo(typo, since).length, 0);
    const account = await Account.findById(user._id);
    assert.equal(account.isVerified, false);
    assert.equal(await VerifyEmail.countDocuments({ _id: signUp._id }), 0, 'removed by the change');
    assert.equal((await verify(signUp.token)).status, 400);
    assert.equal((await verify(linkTo(user.email, since))).status, 202);
  });

  await t.test('sign-in keeps working while the new address is unverified', async () => {
    const { user, agent } = await signedIn();
    await save(agent, user, unique('still-signs-in'));
    const again = await fixtures.login(app, user);
    assert.equal((await again.get('/devices').redirects(0)).status, 200);
    const basic = await request(app).get('/api/v1/devices').auth(user.username, PASSWORD);
    assert.equal(basic.status, 200);
    const never = await fixtures.createUser({ isVerified: false });
    await assert.rejects(fixtures.login(app, never), /login failed/);
  });

  await t.test('existing Alexa and Google links refresh while the new address is unverified', async () => {
    for (const domain of ['pitangui.amazon.com', 'oauth-redirect.googleusercontent.com']) {
      const { user, agent } = await signedIn();
      const application = await fixtures.createApplication(domain);
      await oauthModels.GrantCode.create({ user: user._id, application: application._id, scope: ['access_devices'], active: true });
      const refresh = await oauthModels.RefreshToken.create({ user: user._id, application: application._id });
      await save(agent, user, unique('oauth'));
      assert.equal((await Account.findById(user._id)).isVerified, false);
      const res = await request(app)
        .post('/auth/exchange')
        .type('form')
        .send({ grant_type: 'refresh_token', refresh_token: refresh.token, client_id: String(application.oauth_id), client_secret: application.oauth_secret });
      assert.equal(res.status, 200, domain);
      const issued = await oauthModels.AccessToken.findOne({ token: res.body.access_token });
      assert.equal(String(issued.user), String(user._id), domain);
      // The new access token works for discovery
      const discovery = await request(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + res.body.access_token);
      assert.equal(discovery.status, 200, domain);
    }
  });

  await t.test('password reset uses the last verified address while a change is pending', async () => {
    const { user, agent } = await signedIn();
    const to = unique('reset-pending');
    await save(agent, user, to);
    // The same answer for every address (109-email-enumeration): what was
    // sent tells which address can reset
    const reset = async (email) => {
      const res = await request(app).post('/lost-password').set('Origin', SITE_ORIGIN).type('form').send({ email });
      await fixtures.mailSettled();
      return res;
    };
    let since = mail.length;
    assert.equal((await reset(to)).status, 202);
    assert.equal(mail.length, since);
    assert.equal((await reset(user.email)).status, 202);
    assert.equal(mailTo(user.email, since).length, 1);
    // Once verified, the new address resets the password
    since = mail.length;
    const resend = await request(app).post('/verify-resend').set('Origin', SITE_ORIGIN).type('form').send({ email: to });
    assert.equal(resend.status, 202);
    await fixtures.mailSettled();
    assert.equal((await verify(linkTo(to, since))).status, 202);
    since = mail.length;
    assert.equal((await reset(to)).status, 202);
    assert.equal(mailTo(to, since).length, 1);
    since = mail.length;
    assert.equal((await reset(user.email)).status, 202);
    assert.equal(mailTo(user.email, since).length, 0);
  });

  await t.test('the address an account is changing from stays reserved', async () => {
    const { user, agent } = await signedIn();
    await save(agent, user, unique('reserve'));
    const other = await signedIn();
    assert.equal((await save(other.agent, other.user, user.email)).status, 400);
  });

  await t.test('pages that need a verified address show it as unverified', async () => {
    const { user, agent } = await signedIn();
    await save(agent, user, unique('pages'));
    assert.match((await agent.get('/devices')).text, /\/verify-resend/);
    assert.match((await agent.get('/my-account')).text, /id="email-note"/);
    const other = await signedIn();
    assert.doesNotMatch((await other.agent.get('/my-account')).text, /id="email-note"/);
  });

  await t.test('an account never verified gets the link and no notice', async () => {
    // Signed in, then marked never verified (such an account cannot sign
    // in); only its owner can change its address
    const { user: never, agent } = await signedIn();
    await Account.updateOne({ _id: never._id }, { $set: { isVerified: false } });
    const to = unique('never');
    const since = mail.length;
    assert.equal((await save(agent, never, to)).status, 201);
    assert.equal(mailTo(to, since).length, 1);
    assert.equal(mailTo(never.email, since).length, 0);
    await assert.rejects(fixtures.login(app, never), /login failed/);
  });

  await t.test('3 changes a day for each account, with the real limiter', async () => {
    // The runner stubs the limiters: load the real module for this check
    const saved = require.cache[limiterFile];
    delete require.cache[limiterFile];
    let real;
    try {
      real = require(limiterFile);
    } finally {
      require.cache[limiterFile] = saved;
    }
    assert.deepEqual(real.EMAIL_CHANGE_LIMITS, { perAccount: 3, windowMs: 24 * 60 * 60 * 1000 });
    const stub = limiters.emailChangeAccountLimiter;
    limiters.emailChangeAccountLimiter = real.emailChangeAccountLimiter;
    try {
      const { user, agent } = await signedIn();
      for (let i = 0; i < 3; i++) assert.equal((await save(agent, user, unique('limit'))).status, 201);
      const since = mail.length;
      const refused = await save(agent, user, unique('limit'));
      assert.equal(refused.status, 429);
      assert.equal(mail.length, since);
      // A country change is not counted
      const current = await Account.findById(user._id);
      assert.equal((await save(agent, user, current.email, { country: 'FR' })).status, 201);
      // Another account has its own count
      const other = await signedIn();
      assert.equal((await save(other.agent, other.user, unique('limit-other'))).status, 201);
    } finally {
      limiters.emailChangeAccountLimiter = stub;
    }
  });

  await t.test('a change uses the sign-up limit by address too', async () => {
    const { user, agent } = await signedIn();
    const original = limiters.restrictiveLimiter;
    limiters.restrictiveLimiter = (req, res) => res.status(429).type('text/plain').send('Too many requests');
    try {
      const since = mail.length;
      assert.equal((await save(agent, user, unique('ip-limited'))).status, 429);
      assert.equal((await Account.findById(user._id)).email, user.email);
      assert.equal(mail.length, since);
    } finally {
      limiters.restrictiveLimiter = original;
    }
  });

  await t.test('the notice and the link use the account language', async () => {
    const { user, agent } = await signedIn({ language: 'de' });
    const to = unique('sprache');
    const since = mail.length;
    await save(agent, user, to);
    assert.equal(mailTo(user.email, since)[0].subject, 'Die E-Mail-Adresse Ihres Test Brand-Kontos wurde geändert');
    assert.equal(mailTo(to, since)[0].subject, 'Neue E-Mail-Adresse für Ihr Test Brand-Konto bestätigen');
  });
};
