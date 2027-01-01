'use strict';
// The mail queue (services/mail): every email is written to one queue and
// sent from it by one sender, through one SMTP adapter, within the hourly
// limits, with bounded retries and back-off. A message is sent at most its
// kind's attempts times; one whose send was cut short is tried again. A
// permanent refusal suppresses the address; a poison record fails at once.
// Final records hold no address or parameters. No admin route or script
// can queue, retarget or retry a message.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

module.exports = async (t, { mail, fixtures, SRC }) => {
  const MailMessage = fixtures.model('mail-message');
  const MailSuppression = fixtures.model('mail-suppression');
  const MailLock = fixtures.model('mail-lock');
  const MailDailyTotal = fixtures.model('mail-daily-total');
  const queue = require(path.join(SRC, 'services', 'mail', 'queue'));
  const kinds = require(path.join(SRC, 'services', 'mail', 'kinds'));
  const appMail = require(path.join(SRC, 'services', 'mail'));
  const { createSender, retryDelay } = require(
    path.join(SRC, 'services', 'mail', 'sender')
  );
  const mailBudget = require(path.join(SRC, 'services', 'mail-budget'));
  const defaults = require(path.join(SRC, 'config', 'mail-defaults'));
  const admission = require(path.join(SRC, 'services', 'mail', 'admission'));
  const tag = Date.now().toString(36).slice(-5);
  let n = 0;
  const address = () => 'queue' + tag + ++n + '@example.test';

  // A kind of the tests' own, with a body from its parameters
  const bodies = new Map();
  kinds.define('test-kind', {
    lane: 'account',
    attempts: 3,
    maxAgeMs: defaults.HOUR_MS,
    honoursSuppression: true,
    params: ['label'],
    prepare: async (m) => {
      const how = bodies.get(m.params.label);
      if (how === 'throw') throw new Error('poison');
      if (how === 'not needed') return kinds.NOT_NEEDED;
      return {
        to: m.to,
        subject: 'Test ' + m.params.label,
        text: 'text',
        html: '<p>html</p>',
      };
    },
  });
  const sentTo = (to) => mail.filter((m) => m.to === to);

  // The app's sender is stopped, so each test drives its own
  await appMail.stopAsync();
  await MailLock.deleteMany({});
  const senders = [];
  function sender(options = {}) {
    const s = createSender(
      Object.assign(
        { notifications: () => ({ notify() {}, resolve() {} }) },
        options
      )
    );
    senders.push(s);
    return s;
  }
  const enqueue = (to, label, extra = {}) =>
    queue.enqueueAsync(
      'test-kind',
      kinds.get('test-kind'),
      Object.assign({ to, params: { label } }, extra)
    );

  try {
    await t.test(
      'only the SMTP adapter uses nodemailer, and no admin route or script reaches the queue',
      () => {
        const files = [];
        const walk = (dir) => {
          for (const name of fs.readdirSync(dir)) {
            const full = path.join(dir, name);
            if (fs.statSync(full).isDirectory()) walk(full);
            else if (name.endsWith('.js')) files.push(full);
          }
        };
        walk(SRC);
        walk(path.join(SRC, '..', 'scripts'));
        for (const file of files) {
          const text = fs.readFileSync(file, 'utf8');
          if (!file.endsWith(path.join('mail', 'smtp.js')))
            assert.doesNotMatch(text, /require\(['"]nodemailer['"]\)/, file);
          const admin =
            /routes[\\/]admin[^\\/]*\.js$/.test(file) ||
            file.includes(path.sep + 'scripts' + path.sep);
          if (admin)
            assert.doesNotMatch(
              text,
              /services\/mail['"/]|\.\/mail['"/]|mail\/(queue|sender|index)/,
              file
            );
        }
      }
    );

    await t.test(
      'a logical key joins a second enqueue; a stale claim changes nothing',
      async () => {
        const to = address();
        const first = await enqueue(to, 'join', { key: 'join' + tag });
        const second = await enqueue(to, 'join', { key: 'join' + tag });
        assert.equal(first.joined, false);
        assert.equal(second.joined, true);
        assert.equal(String(second.message._id), String(first.message._id));
        const claimed = await queue.claimAsync(['account']);
        assert.ok(claimed);
        const stale = Object.assign({}, claimed, { claim: 'not-the-claim' });
        assert.equal(await queue.finishAsync(stale, 'sent'), false);
        assert.equal(
          (await MailMessage.findById(claimed._id).lean()).state,
          'sending'
        );
        assert.equal(await queue.finishAsync(claimed, 'cancelled'), true);
      }
    );

    await t.test(
      'one sender holds the lease; a message is never claimed twice',
      async () => {
        const a = sender();
        const b = sender();
        const held = await Promise.all([a.leaseAsync(), b.leaseAsync()]);
        assert.deepEqual(held.sort(), [false, true]);
        await a.stopAsync();
        await b.stopAsync();
        await enqueue(address(), 'once');
        const claims = await Promise.all([
          queue.claimAsync(['account']),
          queue.claimAsync(['account']),
        ]);
        assert.equal(claims.filter(Boolean).length, 1);
        await queue.finishAsync(claims.find(Boolean), 'cancelled');
      }
    );

    await t.test(
      'sent, with the address and parameters removed at the finish, and counted for the day',
      async () => {
        const to = address();
        const s = sender();
        const { message } = await enqueue(to, 'plain');
        await s.whenIdle();
        await s.nudge();
        assert.equal(sentTo(to).length, 1);
        const done = await MailMessage.findById(message._id).lean();
        assert.equal(done.state, 'sent');
        assert.equal(done.to, undefined);
        assert.equal(done.params, undefined);
        assert.equal(done.live, undefined);
        assert.ok(
          done.purgeAt >
            new Date(Date.now() + defaults.MAIL_RECORD_KEEP_MS - 60000)
        );
        const day = new Date().toISOString().slice(0, 10);
        assert.ok(
          (await MailDailyTotal.findById(day + '|test-kind|sent').lean())
            .count >= 1
        );
        await s.stopAsync();
      }
    );

    await t.test(
      'retry backs off within bounds; refused fails and suppresses; a poison record fails at once',
      async () => {
        for (let attempt = 1; attempt <= 6; attempt += 1) {
          const base =
            defaults.RETRY_DELAYS_MS[
              Math.min(attempt - 1, defaults.RETRY_DELAYS_MS.length - 1)
            ];
          for (const r of [0, 0.5, 0.999]) {
            const d = retryDelay(attempt, defaults, () => r);
            assert.ok(
              d >= base * (1 - defaults.RETRY_JITTER) - 1 &&
                d <= base * (1 + defaults.RETRY_JITTER) + 1,
              attempt + ' ' + d
            );
          }
        }
        const s = sender();
        const retried = address();
        const gone = address();
        mail.respond = (m) =>
          m.to === retried
            ? { outcome: 'limit', code: 421 }
            : m.to === gone
              ? { outcome: 'limit', code: 550, recipientGone: true }
              : { outcome: 'sent' };
        try {
          const one = await enqueue(retried, 'retry');
          const two = await enqueue(gone, 'gone');
          bodies.set('poison', 'throw');
          const three = await enqueue(address(), 'poison');
          await s.nudge();
          await s.whenIdle();
          s.clearHold();
          await s.nudge();
          const r = await MailMessage.findById(one.message._id).lean();
          assert.equal(r.state, 'queued');
          assert.equal(r.attempts, 1);
          assert.ok(
            r.nextAttemptAt >
              new Date(Date.now() + defaults.RETRY_DELAYS_MS[0] * 0.7),
            'backed off'
          );
          const g = await MailMessage.findById(two.message._id).lean();
          assert.equal(g.state, 'failed');
          assert.equal(g.outcome, 'refused');
          assert.ok(
            await MailSuppression.exists({ _id: admission.keyOf(gone) }),
            'suppressed'
          );
          const p = await MailMessage.findById(three.message._id).lean();
          assert.equal(p.state, 'failed');
          assert.equal(p.attempts, 1, 'not tried again');
          // A suppressed address is not mailed
          mail.respond = () => ({ outcome: 'sent' });
          const four = await enqueue(gone.toUpperCase(), 'again');
          await s.nudge();
          assert.equal(
            (await MailMessage.findById(four.message._id).lean()).state,
            'suppressed'
          );
          assert.equal(sentTo(gone.toUpperCase()).length, 0);
          await queue.finishAsync(
            Object.assign(await MailMessage.findById(one.message._id).lean(), {
              claim: undefined,
            }),
            'cancelled'
          );
        } finally {
          mail.respond = () => ({ outcome: 'sent' });
          await s.stopAsync();
        }
      }
    );

    await t.test(
      'recovery: a send cut short is tried again, and at its last attempt it is failed',
      async () => {
        const a = await enqueue(address(), 'cut');
        const b = await enqueue(address(), 'cut');
        const past = new Date(Date.now() - 1000);
        await MailMessage.updateOne(
          { _id: a.message._id },
          {
            $set: {
              state: 'sending',
              claim: 'x',
              claimedUntil: past,
              attempts: 1,
            },
          }
        );
        await MailMessage.updateOne(
          { _id: b.message._id },
          {
            $set: {
              state: 'sending',
              claim: 'y',
              claimedUntil: past,
              attempts: 3,
            },
          }
        );
        await queue.recoverAsync();
        const ra = await MailMessage.findById(a.message._id).lean();
        const rb = await MailMessage.findById(b.message._id).lean();
        assert.equal(ra.state, 'queued');
        assert.equal(
          ra.attempts,
          1,
          'the attempt that may have been sent counts'
        );
        assert.equal(rb.state, 'failed');
        assert.equal(rb.outcome, 'interrupted');
        const s = sender();
        await s.nudge();
        assert.equal(
          (await MailMessage.findById(a.message._id).lean()).state,
          'sent'
        );
        assert.equal(
          (await MailMessage.findById(a.message._id).lean()).attempts,
          2
        );
        await s.stopAsync();
      }
    );

    await t.test(
      'the hourly limit is never passed, and a restart counts the hour again',
      async () => {
        // Earlier sends of this file are counted when a sender takes the
        // lease: moved out of the hour
        await MailMessage.updateMany(
          { state: { $in: ['sent', 'failed'] } },
          { $set: { finishedAt: new Date(Date.now() - 2 * defaults.HOUR_MS) } }
        );
        const small = mailBudget.create({
          perHour: 2,
          operationalPerHour: 1,
          warn() {},
        });
        const s = sender({ budget: () => small });
        const list = [address(), address(), address()];
        for (const to of list) await enqueue(to, 'limit');
        await s.nudge();
        await s.whenIdle();
        assert.equal(list.filter((to) => sentTo(to).length === 1).length, 2);
        await s.stopAsync();
        // A new process: the hour's sends are counted from the queue
        const fresh = mailBudget.create({
          perHour: 2,
          operationalPerHour: 1,
          warn() {},
        });
        const again = sender({ budget: () => fresh });
        await again.startAsync();
        assert.equal(
          fresh.room(Date.now(), { lane: 'account' }),
          false,
          'no fresh hour'
        );
        await again.stopAsync();
        const left = await MailMessage.findOne({
          to: list.find((to) => !sentTo(to).length),
        }).lean();
        assert.equal(left.state, 'queued');
        assert.equal(left.attempts, 0, 'waiting for room is not an attempt');
        await queue.finishAsync(left, 'cancelled');
      }
    );

    await t.test(
      'past its age limit it is expired; not needed is cancelled; nothing is sent',
      async () => {
        const s = sender();
        const old = address();
        const unneeded = address();
        const a = await enqueue(old, 'old');
        await MailMessage.updateOne(
          { _id: a.message._id },
          { $set: { expiresAt: new Date(Date.now() - 1) } }
        );
        bodies.set('skip', 'not needed');
        const b = await enqueue(unneeded, 'skip');
        await s.nudge();
        await s.whenIdle();
        assert.equal(
          (await MailMessage.findById(a.message._id).lean()).state,
          'expired'
        );
        assert.equal(
          (await MailMessage.findById(b.message._id).lean()).state,
          'cancelled'
        );
        assert.equal(sentTo(old).length + sentTo(unneeded).length, 0);
        await s.stopAsync();
      }
    );

    await t.test(
      'expired mail is swept even when no lane has room',
      async () => {
        const full = mailBudget.create({
          perHour: 1,
          operationalPerHour: 0,
          warn() {},
        });
        full.take(Date.now(), { lane: 'account' });
        const s = sender({ budget: () => full });
        const old = address();
        const a = await enqueue(old, 'old-full');
        await MailMessage.updateOne(
          { _id: a.message._id },
          { $set: { expiresAt: new Date(Date.now() - 1) } }
        );
        await s.startAsync();
        const row = await MailMessage.findById(a.message._id).lean();
        assert.equal(row.state, 'expired');
        assert.equal(row.to, undefined, 'its address removed');
        assert.equal(sentTo(old).length, 0);
        await s.stopAsync();
      }
    );

    await t.test(
      'a sender that lost the lease sends nothing; one that takes it over counts the hour',
      async () => {
        // Earlier sends of this file are counted when a sender takes the
        // lease: moved out of the hour
        await MailMessage.updateMany(
          { state: { $in: ['sent', 'failed'] } },
          { $set: { finishedAt: new Date(Date.now() - 2 * defaults.HOUR_MS) } }
        );
        await MailLock.deleteMany({});
        const first = mailBudget.create({
          perHour: 2,
          operationalPerHour: 1,
          warn() {},
        });
        const s1 = sender({ budget: () => first });
        assert.equal(await s1.leaseAsync(), true);
        const to = address();
        await enqueue(to, 'lease');
        await s1.nudge();
        await s1.whenIdle();
        assert.equal(sentTo(to).length, 1);
        // Another process takes the lease once it has run out
        await MailLock.updateOne(
          { _id: 'sender' },
          { $set: { until: new Date(Date.now() - 1) } }
        );
        const second = mailBudget.create({
          perHour: 2,
          operationalPerHour: 1,
          warn() {},
        });
        const s2 = sender({ budget: () => second });
        assert.equal(await s2.leaseAsync(), true);
        assert.equal(second.room(Date.now(), { lane: 'account' }), true);
        second.take(Date.now(), { lane: 'account' });
        assert.equal(
          second.room(Date.now(), { lane: 'account' }),
          false,
          'the earlier send was counted at takeover'
        );
        // The first, claiming before it knows, puts the message back unsent
        const other = address();
        const m = await enqueue(other, 'lease-lost');
        const claimed = await queue.claimAsync(['account'], new Date());
        assert.equal(String(claimed._id), String(m.message._id));
        assert.equal(await s1.processAsync(claimed), 'lost');
        assert.equal(sentTo(other).length, 0);
        const back = await MailMessage.findById(m.message._id).lean();
        assert.deepEqual([back.state, back.attempts], ['queued', 0]);
        await queue.finishAsync(back, 'cancelled');
        await s1.stopAsync();
        await s2.stopAsync();
      }
    );

    await t.test(
      'plain SMTP must upgrade to TLS, except for a local test server',
      () => {
        // The runner stubs the adapter: load the real module for this check
        const smtpFile = require.resolve(
          path.join(SRC, 'services', 'mail', 'smtp')
        );
        const saved = require.cache[smtpFile];
        delete require.cache[smtpFile];
        let smtp;
        try {
          smtp = require(smtpFile);
        } finally {
          require.cache[smtpFile] = saved;
        }
        assert.equal(smtp.optionsFrom({ MAIL_SECURE: false }).requireTLS, true);
        assert.equal(smtp.optionsFrom({}).requireTLS, true);
        for (const host of ['localhost', '127.0.0.2', '::1', 'mailpit'])
          assert.equal(
            smtp.optionsFrom({
              MAIL_SERVER: host,
              MAIL_SECURE: false,
              MAIL_PLAINTEXT_LOCAL: true,
            }).requireTLS,
            false,
            host
          );
        // Plain SMTP to any other host: TLS still required, and mail does
        // not start
        const plaintext = require(
          path.join(SRC, 'services', 'mail', 'plaintext')
        );
        for (const host of [
          'smtp.example.com',
          '10.0.0.5',
          '127.example.com',
          undefined,
        ]) {
          const env = {
            MAIL_SERVER: host,
            MAIL_SECURE: false,
            MAIL_PLAINTEXT_LOCAL: true,
          };
          assert.equal(smtp.optionsFrom(env).requireTLS, true, String(host));
          assert.equal(plaintext.refused(env), true, String(host));
        }
        assert.equal(
          plaintext.refused({ MAIL_SERVER: 'smtp.example.com' }),
          false
        );
      }
    );

    await t.test(
      'the queue bound: no new message past it, except reset and verification in the reserve',
      async () => {
        const d = Object.assign({}, defaults, {
          MAIL_QUEUE_MAX: 0,
          MAIL_QUEUE_RESERVED: 1,
        });
        await assert.rejects(
          queue.enqueueAsync(
            'test-kind',
            kinds.get('test-kind'),
            { to: address(), params: { label: 'x' } },
            new Date(),
            d
          ),
          queue.QueueFull
        );
        const reserved = await queue.enqueueAsync(
          'reset',
          kinds.get('reset'),
          { to: address() },
          new Date(),
          d
        );
        assert.equal(reserved.joined, false);
        await queue.finishAsync(reserved.message, 'cancelled');
      }
    );

    await t.test(
      'every account kind renders in every language, with both parts and a subject on one line',
      async () => {
        const i18n = require(path.join(SRC, 'services', 'i18n'));
        const user = await fixtures.createUser({ isVerified: false });
        const verified = await fixtures.createUser();
        const locales = i18n.LANGUAGES.map((l) => l.locale || l.code || l);
        assert.ok(locales.length >= 17, 'the site languages');
        for (const locale of locales) {
          const cases = [
            ['verify', { account: user._id, to: user.email }],
            ['signup-existing', { account: verified._id, to: verified.email }],
            ['reset', { to: verified.email }],
            [
              'deleted',
              { to: 'gone@example.test', params: { username: 'gone' } },
            ],
          ];
          for (const [kind, input] of cases) {
            require(
              path.join(SRC, 'services', 'account-mail')
            ).resetSiteCount();
            const email = await kinds
              .get(kind)
              .prepare(
                Object.assign(
                  { locale, createdAt: new Date(), params: {} },
                  input
                )
              );
            assert.notEqual(email, kinds.NOT_NEEDED, kind + ' ' + locale);
            assert.ok(
              email.text && email.html,
              kind + ' ' + locale + ': both parts'
            );
            assert.doesNotMatch(email.subject, /[\r\n]/);
            assert.doesNotMatch(
              email.text + email.html,
              /email\.[a-zA-Z]+\.[a-zA-Z]+/,
              kind + ' ' + locale + ': no missing key'
            );
          }
        }
      }
    );
  } finally {
    for (const s of senders) await s.stopAsync();
    await appMail.start();
  }
};
