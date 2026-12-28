'use strict';
// Changing the email address on the account page: the new address is
// unverified until the link sent to it is opened, the last verified
// address is told about the change (with the new address masked), and
// earlier verification links stop working. The account keeps signing in.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, mail, fixtures, SRC }) => {
  const { SITE_ORIGIN } = fixtures;
  const Account = require(path.join(SRC, 'models', 'account'));
  const VerifyEmail = require(path.join(SRC, 'models', 'verifyEmail'));
  const emailChange = require(path.join(SRC, 'services', 'email-change'));
  const templates = require(path.join(SRC, 'services', 'email-templates'));
  const i18n = require(path.join(SRC, 'services', 'i18n'));
  const limiters = require(path.join(SRC, 'loaders', 'limiter'));

  const save = (agent, account, email, country = 'GB') =>
    agent
      .post('/account/' + account._id)
      .set('Origin', SITE_ORIGIN)
      .send({ email, country });
  const verify = (token) =>
    request(app)
      .post('/verify')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ token });
  const mailTo = (address, since) =>
    mail.slice(since).filter((m) => m.to === address);
  // The verification email's text is its token (test/run.js FakeMailer)
  const linkTo = (address, since) => {
    const found = mailTo(address, since).filter((m) => /^Verify/.test(m.subject));
    return found.length ? found[found.length - 1].text : undefined;
  };

  async function signedIn() {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    return { user, agent };
  }

  await t.test('a new address clears the verified flag and gets a link', async () => {
    const { user, agent } = await signedIn();
    const since = mail.length;
    const res = await save(agent, user, 'jane.doe@new.example');
    assert.equal(res.status, 201);
    const account = await Account.findById(user._id);
    assert.equal(account.email, 'jane.doe@new.example');
    assert.equal(account.isVerified, false);
    assert.equal(account.emailChange.previous, user.email);
    assert.ok(account.emailChange.at instanceof Date);
    const sent = mailTo('jane.doe@new.example', since);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].subject, 'Verify the new email address for your Test Brand account');
    const tokens = await VerifyEmail.find({ user: user._id }).lean();
    assert.equal(tokens.length, 1);
    assert.equal(tokens[0].token, sent[0].text);
    assert.equal(tokens[0].email, 'jane.doe@new.example');
    // Same lifetime as the sign-up links (12 hours)
    const ttl = VerifyEmail.schema.path('createdAt').options.expires;
    assert.equal(ttl, 43200);
  });

  await t.test('the old address is told, with the new address masked', async () => {
    const { user, agent } = await signedIn();
    const since = mail.length;
    await save(agent, user, 'jane.doe@masked.example');
    const notices = mailTo(user.email, since);
    assert.equal(notices.length, 1);
    const notice = notices[0];
    assert.equal(notice.subject, 'The email address for your Test Brand account was changed');
    assert.match(notice.text, /The new address is j\*\*\*@masked\.example\./);
    assert.doesNotMatch(notice.text, /jane\.doe/);
    assert.match(notice.text, new RegExp('username ' + user.username + ', was changed on \\d{1,2} \\w{3} \\d{4}, \\d{2}:\\d{2} UTC\\.'));
    assert.match(notice.text, /If you did not make this change, email us at privacy@cb-net\.co\.uk\./);
    // Nothing else goes to the old address
    assert.equal(mailTo(user.email, since).filter((m) => /^Verify/.test(m.subject)).length, 0);
  });

  await t.test('the notice in HTML masks the address too and links the contact address', async () => {
    const words = i18n.translator('en');
    const html = templates.render(
      'emailChanged',
      {
        brand: 'Test Brand',
        subject: words.t('email.changed.subject', { brand: 'Test Brand' }),
        username: 'someone',
        date: words.formatDateTime(new Date('2026-12-28T15:10:00Z')),
        masked: emailChange.maskAddress('jane.doe@new.example'),
        contact: emailChange.CONTACT_EMAIL,
        fqdn: 'red.example.test',
      },
      words
    ).html;
    assert.match(html, /was changed on 28 Dec 2026, 15:10 UTC\./);
    assert.match(html, /j\*\*\*@new\.example/);
    assert.doesNotMatch(html, /jane\.doe/);
    assert.match(html, /<a href="mailto:privacy@cb-net\.co\.uk">privacy@cb-net\.co\.uk<\/a>/);
  });

  await t.test('addresses are masked after their first character', () => {
    assert.equal(emailChange.maskAddress('jane@example.com'), 'j***@example.com');
    assert.equal(emailChange.maskAddress('j@example.com'), 'j***@example.com');
    assert.equal(emailChange.maskAddress('no-at-sign'), '***');
    assert.equal(emailChange.maskAddress(''), '***');
  });

  await t.test('the verification email for a change says so', () => {
    const words = i18n.translator('en');
    const body = templates.render(
      'verifyEmail',
      { token: 'tok', username: 'someone', fqdn: 'red.example.test', brand: 'Test Brand', change: true },
      words
    );
    assert.match(body.text, /The email address for your Test Brand account was changed to this address\./);
    assert.match(body.text, /Verify this address to finish the change\./);
    assert.match(body.text, /The link works once, for the next 12 hours\./);
    assert.doesNotMatch(body.text, /Thanks for creating/);
    assert.match(body.html, /<title>Verify the new email address for your Test Brand account<\/title>/);
    // Sign-up keeps its own words
    const signUp = templates.render(
      'verifyEmail',
      { token: 'tok', username: 'someone', fqdn: 'red.example.test', brand: 'Test Brand' },
      words
    );
    assert.match(signUp.text, /Thanks for creating a Test Brand account\./);
  });

  await t.test('a link from before the change is refused; the new one verifies', async () => {
    const { user, agent } = await signedIn();
    // An unused link from sign-up, for the old address
    const old = await VerifyEmail.create({ user: user._id, email: user.email, token: 'old-signup-link-' + user._id });
    // A link from before links held their address
    const older = await VerifyEmail.create({ user: user._id, token: 'older-link-' + user._id });
    const since = mail.length;
    await save(agent, user, 'refused-old@new.example');
    for (const token of [old.token, older.token]) {
      const res = await verify(token);
      assert.equal(res.status, 400, token);
      assert.equal((await Account.findById(user._id)).isVerified, false);
    }
    const res = await verify(linkTo('refused-old@new.example', since));
    assert.equal(res.status, 202);
    const account = await Account.findById(user._id);
    assert.equal(account.isVerified, true);
    assert.equal(account.emailChange && account.emailChange.previous, undefined);
    // Used once: the account is verified now
    assert.equal((await verify(linkTo('refused-old@new.example', since))).status, 400);
  });

  await t.test('a link for another address is refused, even when it exists', async () => {
    const { user, agent } = await signedIn();
    await save(agent, user, 'bound@new.example');
    // Made after the change, for the old address (a resend that crossed it)
    const crossed = await VerifyEmail.create({ user: user._id, email: user.email, token: 'crossed-' + user._id });
    assert.equal((await verify(crossed.token)).status, 400);
    assert.equal((await Account.findById(user._id)).isVerified, false);
  });

  await t.test('sign-in keeps working while the new address is unverified', async () => {
    const { user, agent } = await signedIn();
    await save(agent, user, 'still-signs-in@new.example');
    // Website
    const again = await fixtures.login(app, user);
    assert.equal((await again.get('/devices').redirects(0)).status, 200);
    // The Node-RED add-in (HTTP basic authentication)
    const basic = await request(app)
      .get('/api/v1/devices')
      .auth(user.username, 'Correct-Horse-42');
    assert.equal(basic.status, 200);
    // An account never verified still cannot sign in
    const never = await fixtures.createUser({ isVerified: false });
    await assert.rejects(fixtures.login(app, never), /login failed/);
  });

  await t.test('pages that need a verified address show it as unverified', async () => {
    const { user, agent } = await signedIn();
    await save(agent, user, 'pages@new.example');
    const devices = await agent.get('/devices');
    assert.match(devices.text, /\/verify-resend/);
    const page = await agent.get('/my-account');
    assert.match(page.text, /id="email-note"/);
    assert.match(page.text, /This address is not verified\. Open the link in the email we sent to it\./);
    // A verified account has no note
    const other = await signedIn();
    assert.doesNotMatch((await other.agent.get('/my-account')).text, /id="email-note"/);
    // A new link goes to the new address
    const since = mail.length;
    const res = await request(app)
      .post('/verify-resend')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ email: 'pages@new.example' });
    assert.equal(res.status, 202);
    assert.equal(mailTo('pages@new.example', since).length, 1);
    assert.equal(mailTo(user.email, since).length, 0);
    assert.equal((await verify(linkTo('pages@new.example', since))).status, 202);
  });

  await t.test('the same address changes nothing and sends nothing', async () => {
    const { user, agent } = await signedIn();
    const since = mail.length;
    const res = await save(agent, user, user.email, 'DE');
    assert.equal(res.status, 201);
    const account = await Account.findById(user._id);
    assert.equal(account.isVerified, true);
    assert.equal(account.country, 'DE');
    assert.equal(mail.length, since);
    assert.equal(await VerifyEmail.countDocuments({ user: user._id }), 0);
    // The same address in other case: saved as typed, still verified
    const upper = user.email.toUpperCase();
    assert.equal((await save(agent, user, upper)).status, 201);
    const cased = await Account.findById(user._id);
    assert.equal(cased.email, upper);
    assert.equal(cased.isVerified, true);
    assert.equal(mail.length, since);
  });

  await t.test('a second change before verifying: only the latest address gets a working link', async () => {
    const { user, agent } = await signedIn();
    const since = mail.length;
    await save(agent, user, 'first@new.example');
    const first = linkTo('first@new.example', since);
    await save(agent, user, 'second@new.example');
    const second = linkTo('second@new.example', since);
    assert.ok(first && second && first !== second);
    // Nothing more to the first address
    assert.equal(mailTo('first@new.example', since).length, 1);
    // The verified address is told about each change
    const notices = mailTo(user.email, since);
    assert.equal(notices.length, 2);
    assert.match(notices[1].text, /s\*\*\*@new\.example/);
    const account = await Account.findById(user._id);
    assert.equal(account.emailChange.previous, user.email);
    assert.equal(await VerifyEmail.countDocuments({ user: user._id }), 1);
    assert.equal((await verify(first)).status, 400);
    assert.equal((await Account.findById(user._id)).isVerified, false);
    assert.equal((await verify(second)).status, 202);
    assert.equal((await Account.findById(user._id)).isVerified, true);
  });

  await t.test('back to the verified address before verifying: a link to it, no notice', async () => {
    const { user, agent } = await signedIn();
    await save(agent, user, 'typo@new.example');
    const since = mail.length;
    await save(agent, user, user.email);
    assert.equal(mailTo(user.email, since).length, 1);
    assert.match(mailTo(user.email, since)[0].subject, /^Verify/);
    assert.equal(mailTo('typo@new.example', since).length, 0);
    assert.equal((await verify(linkTo(user.email, since))).status, 202);
  });

  await t.test('an account never verified gets the link and no notice', async () => {
    const never = await fixtures.createUser({ isVerified: false });
    const admin = await fixtures.createUser({ superuser: true });
    const agent = await fixtures.login(app, admin);
    const since = mail.length;
    assert.equal((await save(agent, never, 'never@new.example')).status, 201);
    assert.equal(mailTo('never@new.example', since).length, 1);
    assert.equal(mailTo(never.email, since).length, 0);
    const account = await Account.findById(never._id);
    assert.equal(account.isVerified, false);
    assert.equal(account.emailChange && account.emailChange.previous, undefined);
    // Still cannot sign in until verified
    await assert.rejects(fixtures.login(app, never), /login failed/);
  });

  await t.test('a change uses the sign-up limit; other saves do not', async () => {
    const { user, agent } = await signedIn();
    const original = limiters.restrictiveLimiter;
    let calls = 0;
    limiters.restrictiveLimiter = (req, res) => {
      calls += 1;
      res.status(429).type('text/plain').send('Too many requests');
    };
    try {
      const since = mail.length;
      const refused = await save(agent, user, 'limited@new.example');
      assert.equal(refused.status, 429);
      assert.equal(calls, 1);
      const account = await Account.findById(user._id);
      assert.equal(account.email, user.email);
      assert.equal(account.isVerified, true);
      assert.equal(mail.length, since);
      // A country change sends no email and is not limited
      assert.equal((await save(agent, user, user.email, 'FR')).status, 201);
      assert.equal(calls, 1);
    } finally {
      limiters.restrictiveLimiter = original;
    }
  });

  await t.test('the notice and the link use the account language', async () => {
    const user = await fixtures.createUser({ language: 'de' });
    const agent = await fixtures.login(app, user);
    const since = mail.length;
    await save(agent, user, 'sprache@new.example');
    assert.equal(mailTo(user.email, since)[0].subject, 'Die E-Mail-Adresse Ihres Test Brand-Kontos wurde geändert');
    assert.equal(mailTo('sprache@new.example', since)[0].subject, 'Neue E-Mail-Adresse für Ihr Test Brand-Konto bestätigen');
  });
};
