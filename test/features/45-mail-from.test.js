'use strict';
// MAIL_FROM: the From address of the service's email, separate from
// MAIL_USER (the SMTP login). Unset or blank: From is MAIL_USER, as before.
// Through the app (a password reset email) and through the real mailer
// (services/mail/smtp.js, with the SMTP transport replaced).
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, mail, fixtures, SRC }) => {
  const { fromAddress } = require(path.join(SRC, 'services', 'mail-from'));
  const env = { MAIL_USER: process.env.MAIL_USER, MAIL_FROM: process.env.MAIL_FROM, MAIL_SERVER: process.env.MAIL_SERVER };
  const restore = () => {
    for (const [k, v] of Object.entries(env)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };

  await t.test('From is MAIL_FROM when set, MAIL_USER otherwise', () => {
    assert.equal(fromAddress({ MAIL_USER: 'login@example.test' }), 'login@example.test');
    assert.equal(fromAddress({ MAIL_USER: 'login@example.test', MAIL_FROM: '' }), 'login@example.test');
    assert.equal(fromAddress({ MAIL_USER: 'login@example.test', MAIL_FROM: '  ' }), 'login@example.test');
    assert.equal(fromAddress({ MAIL_USER: 'login@example.test', MAIL_FROM: ' support@example.test ' }), 'support@example.test');
  });

  await t.test('every email the service sends takes its From from MAIL_FROM or MAIL_USER', () => {
    // No caller passes MAIL_USER as the From address any more
    const services = path.join(SRC, 'services');
    for (const f of fs.readdirSync(services).filter((x) => x.endsWith('.js'))) {
      const text = fs.readFileSync(path.join(services, f), 'utf8');
      assert.ok(!/\.send\(\s*[^,]+,\s*process\.env\.MAIL_USER\s*,/.test(text), f);
    }
  });

  const reset = async (user) => {
    const before = mail.length;
    const res = await request(app).post('/lost-password').set('Origin', 'https://red.example.test').type('form').send({ email: user.email });
    assert.ok(res.status < 500, String(res.status));
    for (let i = 0; i < 100 && mail.length === before; i += 1) await new Promise((r) => setTimeout(r, 10));
    return mail.slice(before).find((m) => m.to === user.email);
  };

  await t.test('through the app: MAIL_FROM unset sends from MAIL_USER, as today', async () => {
    try {
      process.env.MAIL_USER = 'login@example.test';
      delete process.env.MAIL_FROM;
      const user = await fixtures.createUser();
      const sent = await reset(user);
      assert.ok(sent, 'a reset email was sent');
      assert.equal(sent.from, 'login@example.test');
    } finally {
      restore();
    }
  });

  await t.test('through the app: MAIL_FROM set sends from it', async () => {
    try {
      process.env.MAIL_USER = 'login@example.test';
      process.env.MAIL_FROM = 'support@example.test';
      const user = await fixtures.createUser();
      const sent = await reset(user);
      assert.ok(sent, 'a reset email was sent');
      assert.equal(sent.from, 'support@example.test');
    } finally {
      restore();
    }
  });

  await t.test('the real mailer logs in as MAIL_USER and sends From the address given', async () => {
    const file = require.resolve(path.join(SRC, 'services', 'mail', 'smtp.js'));
    const nodemailerPath = require.resolve('nodemailer', { paths: [SRC] });
    const stubbed = require.cache[file];
    const realNodemailer = require.cache[nodemailerPath];
    const seen = {};
    try {
      process.env.MAIL_USER = 'login@example.test';
      process.env.MAIL_SERVER = 'smtp.example.test';
      process.env.MAIL_FROM = 'support@example.test';
      delete require.cache[file];
      require.cache[nodemailerPath] = {
        id: nodemailerPath,
        filename: nodemailerPath,
        loaded: true,
        exports: {
          createTransport: (options) => {
            seen.options = options;
            return { sendMail: (message, cb) => ((seen.message = message), cb(null, {})), close() {} };
          },
        },
      };
      const smtp = require(file);
      const result = await smtp.send({ to: 'person@example.test', from: fromAddress(), subject: 'Subject', text: 'text', html: '<p>html</p>' });
      smtp.close();
      assert.equal(result.outcome, 'sent');
      assert.equal(seen.options.port, 465, 'TLS on port 465 unless set');
      assert.equal(seen.options.secure, true);
      assert.equal(seen.options.auth.user, 'login@example.test', 'MAIL_USER stays the login');
      assert.equal(seen.message.from.address, 'support@example.test');
    } finally {
      require.cache[file] = stubbed;
      if (realNodemailer) require.cache[nodemailerPath] = realNodemailer;
      else delete require.cache[nodemailerPath];
      restore();
    }
  });

  await t.test('MAIL_FROM is documented with the other settings', () => {
    const doc = fs.readFileSync(path.join(SRC, '..', 'docs', 'operations', 'settings.md'), 'utf8');
    assert.match(doc, /MAIL_FROM/);
  });
};
