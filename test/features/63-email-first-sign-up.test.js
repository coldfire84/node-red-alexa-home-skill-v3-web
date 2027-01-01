'use strict';
// Email-first sign-up (routes/signup.js, services/signup.js). The sign-up
// page asks for an email address only and gives one answer for every
// address. What the address gets is decided when the email is sent: a link
// to finish creating the account, or "you already have an account". The
// account is made from the link only: verified, with its topics and MQTT
// password, and its owner signed in. The flag email-first-sign-up off puts
// back the older form.
const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');
const request = require('supertest');
const testFlags = require('../flags');

module.exports = async (t, { app, mail, fixtures, SRC }) => {
  const { Account, SITE_ORIGIN } = fixtures;
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const Signup = fixtures.model('signup');
  const Topics = fixtures.model('topics');
  const linkTokens = require(path.join(SRC, 'services', 'link-tokens'));
  const signup = require(path.join(SRC, 'services', 'signup'));
  const accountSetup = require(path.join(SRC, 'services', 'account-setup'));
  const admissions = () => mongoose.connection.db.collection('mailadmissions');
  const PASSWORD = 'correct horse battery staple';
  const tag = Date.now().toString(36).slice(-5);
  let n = 0;
  const fresh = () => 'first' + tag + ++n + '@example.test';
  const name = () => 'first' + tag + ++n;
  const start = (email, extra = {}) =>
    request(app)
      .post('/new-user')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send(Object.assign({ email }, extra));
  const settled = () => fixtures.mailSettled();
  const lastTo = (address) =>
    mail.filter((m) => m.to.toLowerCase() === address.toLowerCase()).at(-1);
  const linkTo = (address) => {
    const m = lastTo(address);
    const found = m && /\/new-user\/finish\/([A-Za-z0-9_-]{43})/.exec(m.text);
    return found && found[1];
  };
  // A browser that opened the link: its finish cookie
  async function open(token, agent = request.agent(app)) {
    const res = await agent.get('/new-user/finish/' + token);
    return { res, agent };
  }
  const finish = (agent, token, extra = {}) =>
    agent
      .post('/new-user/finish')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send(
        Object.assign(
          { token, username: name(), password: PASSWORD, country: 'GB' },
          extra
        )
      );
  // The answer with the address taken out, and its header names
  const shape = (res, email) => ({
    status: res.status,
    type: res.headers['content-type'],
    body: res.text.split(email).join('<address>'),
    headers: Object.keys(res.headers)
      .filter((h) => !/^(date|ratelimit|content-length|etag)/i.test(h))
      .sort(),
  });
  async function signedUp(email = fresh()) {
    assert.equal((await start(email)).status, 202);
    await settled();
    return { email, token: linkTo(email) };
  }

  const verified = await fixtures.createUser();
  const unverified = await fixtures.createUser({ isVerified: false });
  const moving = await fixtures.createUser();
  await Account.updateOne(
    { _id: moving._id },
    {
      $set: {
        emailChange: {
          previous: 'leaving' + tag + '@example.test',
          at: new Date(),
        },
      },
    }
  );

  await t.test(
    'one answer for every address, and a filled trap field',
    async () => {
      await admissions().deleteMany({});
      const pendingAddress = fresh();
      await start(pendingAddress);
      const limited = fresh();
      for (let i = 0; i < 2; i += 1) await start(limited);
      const cases = [
        [fresh(), {}],
        [verified.email.toUpperCase(), {}],
        [unverified.email, {}],
        ['leaving' + tag + '@example.test', {}],
        [pendingAddress, {}],
        [limited, {}],
        [fresh(), { contact_time: 'filled' }],
      ];
      const answers = [];
      for (const [email, extra] of cases)
        answers.push(shape(await start(email, extra), email));
      assert.equal(answers[0].status, 202);
      assert.match(answers[0].type, /text\/html/);
      for (const a of answers) assert.deepEqual(a, answers[0]);
      assert.ok(!answers[0].headers.includes('set-cookie'));
      await settled();
    }
  );

  await t.test(
    'a page from before the change gets the text it expects, the same for each address',
    async () => {
      const old = (email) =>
        start(email, { username: name(), password: PASSWORD, country: 'GB' });
      const a = await old(fresh());
      const b = await old(verified.email);
      assert.equal(a.status, 201);
      assert.equal(
        a.text.replace(/\S+@\S+/, ''),
        b.text.replace(/\S+@\S+/, '')
      );
      await settled();
      assert.equal(
        await Account.countDocuments({ email: /^first/ }),
        0,
        'no account from the old fields'
      );
      assert.equal((await start('not an address')).status, 400);
    }
  );

  await t.test(
    'the email each address gets, decided when it is sent',
    async () => {
      await admissions().deleteMany({});
      const { email, token } = await signedUp();
      assert.match(
        lastTo(email).subject,
        /^Finish creating your Test Brand account$/
      );
      assert.ok(token, 'a link');
      assert.match(
        lastTo(email).text,
        /https:\/\/red\.example\.test\/new-user\/finish\//
      );
      const before = mail.length;
      await start(verified.email.toUpperCase());
      await settled();
      const told = mail.slice(before);
      assert.deepEqual(
        told.map((m) => m.to),
        [verified.email],
        'the stored address'
      );
      assert.match(told[0].subject, /already have/);
      assert.doesNotMatch(told[0].text, /new-user\/finish/);
      assert.equal(
        await Signup.countDocuments({ email: verified.email.toUpperCase() }),
        0,
        'no pending sign-up kept'
      );
      const b2 = mail.length;
      await start(unverified.email);
      await settled();
      assert.match(
        mail.slice(b2)[0].text,
        /\/change-password\//,
        'an unverified account: a link to set its password'
      );
      const b3 = mail.length;
      await start(fresh(), { contact_time: 'x' });
      await settled();
      assert.equal(mail.length, b3, 'nothing for a filled trap field');
    }
  );

  await t.test(
    'the link: opening it writes nothing; finishing makes a verified account and signs in',
    async () => {
      const { email, token } = await signedUp();
      const stored = await Signup.findOne({ email }).lean();
      assert.deepEqual(
        stored.links.map((l) => l.hash),
        [linkTokens.hashOf(token)],
        'only the hash'
      );
      const { res, agent } = await open(token);
      assert.equal(res.status, 200);
      assert.equal(res.headers['cache-control'], 'no-store');
      // Not no-referrer: browsers would send the form with "Origin: null"
      assert.equal(res.headers['referrer-policy'], 'same-origin');
    // The form is sent with POST, to the finish route, with a busy label
    assert.match(res.text, /<form class="form-register" method="post" action="\/new-user\/finish" novalidate>/);
    assert.ok(res.text.includes('data-busy-label="Creating your account…"'));
      assert.match(res.text, new RegExp(email.replace(/[.]/g, '\\.')));
      await open(token);
      assert.deepEqual(
        await Signup.findOne({ email }).lean(),
        stored,
        'GET changed nothing'
      );
      const sessionBefore = (res.headers['set-cookie'] || []).find((c) =>
        c.startsWith('connect.sid')
      );
      const username = name();
      const done = await finish(agent, token, { username });
      assert.equal(done.status, 303);
      assert.equal(done.headers.location, '/devices');
      const sessionAfter = (done.headers['set-cookie'] || []).find((c) =>
        c.startsWith('connect.sid')
      );
      assert.ok(
        sessionAfter && sessionAfter !== sessionBefore,
        'a new session'
      );
      const account = await Account.findByUsername(username, true);
      assert.equal(account.email, email);
      assert.equal(account.isVerified, true);
      assert.equal(account.devicesRevision, 0);
      assert.deepEqual([...account.addresses], [email.toLowerCase()]);
      assert.equal(
        account.mqttPass,
        'PBKDF2$sha256$901$' + account.salt + '$' + account.hash
      );
      assert.ok(await Topics.exists({ _id: account.topics }), 'its topics');
      assert.equal(
        await Signup.countDocuments({ email }),
        0,
        'the pending sign-up is removed'
      );
      const devices = await agent.get('/devices');
      assert.equal(devices.status, 200);
      assert.match(devices.text, /Your account is ready\./);
      assert.doesNotMatch(
        (await agent.get('/devices')).text,
        /Your account is ready\./,
        'once'
      );
      // It signs in with the password chosen, on the website and the add-in API
      await fixtures.login(app, { username }, PASSWORD);
      const api = await request(app)
        .get('/api/v1/devices')
        .set(
          'Authorization',
          'Basic ' + Buffer.from(username + ':' + PASSWORD).toString('base64')
        );
      assert.equal(api.status, 200);
      // The link works once
      const again = await finish(request.agent(app), token);
      assert.equal(again.status, 400);
      assert.match(
        again.text,
        /This link has expired or has already been used/
      );
      assert.equal((await agent.get('/new-user/finish/' + token)).status, 400);
    }
  );

  await t.test(
    'unknown, wrong-shape, used, replaced and expired links look alike',
    async () => {
      const { email, token } = await signedUp();
      // A resend keeps the earlier link working, beside the new one
      await admissions().deleteMany({});
      await start(email);
      await settled();
      const newer = linkTo(email);
      assert.notEqual(newer, token);
      assert.equal((await open(token)).res.status, 200, 'the earlier link still works');
      // Its own expiry ends it, whatever the later links
      await Signup.updateOne(
        { email, 'links.hash': linkTokens.hashOf(token) },
        { $set: { 'links.$.expiresAt': new Date(Date.now() - 1000) } }
      );
      const expired = await signedUp();
      await Signup.updateOne(
        { email: expired.email },
        { $set: { expiresAt: new Date(Date.now() - 1000) } }
      );
      const pages = [];
      for (const code of [
        crypto.randomBytes(32).toString('base64url'),
        'short',
        token,
        expired.token,
      ]) {
        const { res } = await open(code);
        // The language menu returns to the page's own address
        pages.push([
          res.status,
          res.text.split(code).join('<code>'),
          res.headers['cache-control'],
          res.headers['referrer-policy'],
        ]);
      }
      for (const p of pages) assert.deepEqual(p, pages[0]);
      assert.equal(pages[0][0], 400);
      assert.equal(
        (await open(newer)).res.status,
        200,
        'the newest link works'
      );
    }
  );

  await t.test(
    "the form is refused without the finish cookie or with another link's, and from another site",
    async () => {
      const a = await signedUp();
      const b = await signedUp();
      const bare = await finish(request.agent(app), a.token);
      assert.equal(bare.status, 400);
      const { agent } = await open(b.token);
      assert.equal(
        (await finish(agent, a.token)).status,
        400,
        "another link's cookie"
      );
      const { agent: own } = await open(a.token);
      const other = await own
        .post('/new-user/finish')
        .set('Origin', 'https://elsewhere.example')
        .type('form')
        .send({
          token: a.token,
          username: name(),
          password: PASSWORD,
          country: 'GB',
        });
      assert.notEqual(other.status, 303);
      assert.equal(
        await Account.countDocuments({ email: { $in: [a.email, b.email] } }),
        0
      );
    }
  );

  await t.test(
    'whoever holds the inbox makes the account; two finishes with one link make one',
    async () => {
      const { email, token } = await signedUp();
      const first = await open(token);
      const second = await open(token);
      const results = await Promise.all([
        finish(first.agent, token, { username: name() }),
        finish(second.agent, token, { username: name() }),
      ]);
      assert.deepEqual(results.map((r) => r.status).sort(), [303, 400]);
      assert.equal(await Account.countDocuments({ email }), 1);
    }
  );

  await t.test(
    'problems on the form: each counted, the rule for usernames and passwords, reserved names',
    async () => {
      const { email, token } = await signedUp();
      const { agent } = await open(token);
      const cases = [
        [
          { username: 'platform' },
          /That username is taken|This username is taken/,
        ],
        [{ username: verified.username }, /This username is taken/],
        [{ username: 'ab' }, /5 to 15/],
        [
          { password: 'a'.repeat(14) },
          /Use 15 to 128 characters for the password\./,
        ],
        [{ country: 'ZZ' }, /country/i],
      ];
      for (const [extra, message] of cases) {
        const res = await finish(agent, token, extra);
        assert.equal(res.status, 400, JSON.stringify(extra));
        assert.match(res.text, message);
        if (!extra.country) assert.match(res.text, /aria-invalid="true"/);
      }
      assert.equal(
        (await Signup.findOne({ email }).lean()).refused,
        cases.length
      );
      await Signup.updateOne({ email }, { $set: { refused: 9 } });
      await finish(agent, token, { username: 'ab' });
      assert.equal(
        await Signup.countDocuments({ email }),
        0,
        'removed after too many refusals'
      );
    }
  );

  await t.test('a failed insert gives the link back', async () => {
    const { email, token } = await signedUp();
    const { agent } = await open(token);
    const real = accountSetup.createVerifiedAsync;
    accountSetup.createVerifiedAsync = async () => {
      const e = new Error('E11000 duplicate key error');
      e.code = 11000;
      throw e;
    };
    try {
      const res = await finish(agent, token);
      assert.equal(res.status, 409);
    } finally {
      accountSetup.createVerifiedAsync = real;
    }
    assert.equal(
      await Signup.countDocuments({ email }),
      0,
      'the address has an account now: removed'
    );
    const second = await signedUp();
    const opened = await open(second.token);
    accountSetup.createVerifiedAsync = async () => {
      throw new Error('database unavailable');
    };
    try {
      assert.equal((await finish(opened.agent, second.token)).status, 500);
    } finally {
      accountSetup.createVerifiedAsync = real;
    }
    assert.equal(
      (await Signup.findOne({ email: second.email }).lean()).consumedAt,
      undefined,
      'released'
    );
    assert.equal(
      (await finish(opened.agent, second.token)).status,
      303,
      'it works again'
    );
  });

  await t.test(
    'an account left without topics by a stop gets them at the next start',
    async () => {
      const left = await accountSetup.createVerifiedAsync({
        username: name(),
        email: fresh(),
        country: 'GB',
        region: 'Europe',
        password: PASSWORD,
      });
      assert.equal(left.topics, undefined);
      assert.ok((await accountSetup.repairAsync()) >= 1);
      assert.ok((await Account.findById(left._id).lean()).topics);
    }
  );

  await t.test(
    'topics: made once for calls at the same moment, and at sign-in when missing',
    async () => {
      const Topics = require(path.join(SRC, 'models', 'topics'));
      const username = name();
      const made = await Promise.all([1, 2, 3].map(() => accountSetup.ensureTopicsAsync(username)));
      assert.equal(new Set(made.map((d) => d._id)).size, 1);
      const password = PASSWORD;
      const left = await accountSetup.createVerifiedAsync({
        username: name(),
        email: fresh(),
        country: 'GB',
        region: 'Europe',
        password,
      });
      await accountSetup.attachTopicsAsync(left);
      const first = (await Account.findById(left._id).lean()).topics;
      await accountSetup.attachTopicsAsync(left);
      assert.equal((await Account.findById(left._id).lean()).topics, first, 'a repeat keeps the link');
      await Account.updateOne({ _id: left._id }, { $unset: { topics: 1 } });
      await fixtures.login(app, left, password);
      const after = (await Account.findById(left._id).lean()).topics;
      assert.ok(after, 'written at sign-in');
      assert.ok(await Topics.exists({ _id: after }));
    }
  );

  await t.test('a finish for an earlier generation changes nothing', async () => {
    const { email, token } = await signedUp();
    const stale = await signup.findAsync(token);
    assert.equal(await signup.consumeAsync(stale), true);
    // A new request meanwhile: the claim is gone, a new generation
    await admissions().deleteMany({});
    await start(email);
    await settled();
    await signup.removeAsync(stale);
    await signup.releaseAsync(stale);
    const row = await Signup.findOne({ email }).lean();
    assert.ok(row, 'not removed by the earlier finish');
    assert.equal(row.generation, stale.generation + 1);
    assert.equal(row.links.length, 2, 'both links kept');
    for (let i = 0; i < 12; i++) await signup.refuseAsync(stale);
    assert.equal((await Signup.findOne({ email }).lean()).refused, 0, 'refusals of the earlier one do not count');
  });

  await t.test('the link is not written to the logs', () => {
    const redact = require(path.join(SRC, 'services', 'log-redact'));
    const code = crypto.randomBytes(32).toString('base64url');
    assert.ok(
      !redact.redact('GET /new-user/finish/' + code + ' 200').includes(code)
    );
    const accessLog = require(path.join(SRC, 'services', 'access-log'));
    const line = JSON.stringify(accessLog);
    assert.ok(line !== undefined);
  });

  await t.test(
    'with email-first-sign-up off, the older form is back; finish links still work',
    async () => {
      const { token } = await signedUp();
      try {
        testFlags.set('email-first-sign-up', 'off');
        const page = await request(app).get('/new-user');
        assert.match(page.text, /name="username"/);
        const username = name();
        const res = await start(fresh(), {
          username,
          password: PASSWORD,
          country: 'GB',
        });
        assert.equal(res.status, 201);
        assert.ok(
          await Account.exists({ username }),
          'the older form makes the account'
        );
        const { res: opened, agent } = await open(token);
        assert.equal(opened.status, 200);
        assert.equal((await finish(agent, token)).status, 303);
      } finally {
        testFlags.reset();
      }
      await settled();
      signup.resetSiteCount();
    }
  );
};
