'use strict';
// The notice about a change to the Privacy Policy (services/privacy-notice.js,
// header.ejs): shown on every page to signed-in users from 30 days before the
// effective date until 30 days after it, to accounts created before it was
// published, until they dismiss it in that browser (a cookie holding the
// effective date, set only by the CSRF-checked form; nothing is stored on
// the account); not on the policy page itself; never
// to visitors who are signed out, nor while linking an account. The policy
// shows the date and the list of changes under it.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const notice = require(path.join(SRC, 'services', 'privacy-notice'));
  const { Account } = fixtures;
  const ORIGIN = 'https://' + process.env.WEB_HOSTNAME;
  const page = (agent, url) => agent.get(url).set('Accept', 'text/html').set('Accept-Language', 'en');
  const shown = (html) => html.includes('id="privacy-notice-title"');
  const csrfOf = (html) => /name="_csrf" value="([^"]+)"/.exec(html)[1];
  const placeholder = notice.EFFECTIVE;
  const realNow = notice.now;
  let now = new Date('2027-01-10T12:00:00Z');
  // As the release sets it, on a day inside the notice's window
  async function withDate(fn) {
    notice.EFFECTIVE = '2027-01-27';
    now = new Date('2027-01-10T12:00:00Z');
    notice.now = () => now;
    try {
      await fn();
    } finally {
      notice.EFFECTIVE = placeholder;
      notice.now = realNow;
    }
  }
  // An account from before the notice was published (28 Dec 2026)
  const oldUser = () => fixtures.createUser({ created: new Date('2026-11-01T00:00:00Z') });
  // Writes to accounts made while fn runs
  async function accountWrites(fn) {
    const names = ['updateOne', 'updateMany', 'findOneAndUpdate', 'findByIdAndUpdate', 'bulkWrite', 'replaceOne'];
    const saved = {};
    const calls = [];
    for (const n of names) {
      saved[n] = Account[n];
      Account[n] = function (...args) {
        calls.push(n + ' ' + JSON.stringify(args.slice(0, 2)));
        return saved[n].apply(this, args);
      };
    }
    const save = Account.prototype.save;
    Account.prototype.save = function (...args) {
      calls.push('save');
      return save.apply(this, args);
    };
    try {
      await fn();
    } finally {
      Object.assign(Account, saved);
      Account.prototype.save = save;
    }
    return calls;
  }

  await t.test('until the release sets the date: no notice, and a dash for the date', async (st) => {
    if (notice.effectiveDate() !== null) return st.skip('the release has set the date');
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    assert.equal(shown((await page(agent, '/devices')).text), false);
    assert.match((await page(request(app), '/privacy')).text, /Effective date: -/);
  });

  await t.test('signed in: the notice names the date and links to the policy, on every page', async () => {
    await withDate(async () => {
      const user = await oldUser();
      const agent = await fixtures.login(app, user);
      for (const url of ['/', '/devices', '/my-account', '/help']) {
        const html = (await page(agent, url)).text;
        assert.ok(shown(html), url);
        assert.match(html, /<p class="site-notice-title" id="privacy-notice-title">Our Privacy Policy changes on 27 Jan(uary)? 2027<\/p>/, url);
        assert.match(html, /From that date we delete accounts not used for 1 year/, url);
        assert.match(html, /a record of the Node-RED bridges on your account and 30 days of your account(&#39;|')s activity/, url);
        assert.match(html, /<a href="\/privacy">Read the Privacy Policy<\/a>/, url);
        assert.match(html, /<form method="post" action="\/privacy\/notice" class="site-notice-dismiss">/, url);
      }
      // In the page's language
      const de = (await agent.get('/de/devices').set('Accept', 'text/html')).text;
      assert.ok(shown(de));
      assert.match(de, /<a href="\/de\/privacy">/);
    });
  });

  await t.test('signed out, and while linking an account: no notice', async () => {
    await withDate(async () => {
      assert.equal(shown((await page(request(app), '/')).text), false);
      assert.equal(shown((await page(request(app), '/help')).text), false);
      const user = await oldUser();
      const agent = await fixtures.login(app, user);
      const application = await fixtures.createApplication('pitangui.amazon.com');
      const linking = await page(agent, '/auth/start').query({
        client_id: application.oauth_id,
        response_type: 'code',
        scope: 'access_devices',
        state: 'pn',
        redirect_uri: 'https://pitangui.amazon.com/api/skill/link/M2PN',
      });
      assert.equal(linking.status, 200);
      assert.equal(shown(linking.text), false);
    });
  });

  await t.test('Dismiss hides it in this browser, until the date changes; nothing is written to the account', async () => {
    await withDate(async () => {
      const user = await oldUser();
      const agent = await fixtures.login(app, user);
      const html = (await page(agent, '/devices')).text;
      // Without the token nothing is recorded
      let res = await agent.post('/privacy/notice').set('Origin', ORIGIN).type('form').send({ next: '/devices' });
      assert.equal(res.status, 303);
      assert.ok(shown((await page(agent, '/devices')).text));
      const writes = await accountWrites(async () => {
        res = await agent.post('/privacy/notice').set('Origin', ORIGIN).type('form').send({ _csrf: csrfOf(html), next: '/devices' });
      });
      assert.equal(res.status, 303);
      assert.equal(res.headers.location, '/devices');
      assert.deepEqual(writes, [], 'nothing written to the account');
      // A cookie holding the effective date and the revision, for this site only
      const cookie = res.headers['set-cookie'].find((c) => c.startsWith('privacy_notice='));
      assert.match(cookie, /^privacy_notice=2027-01-27\.3; Max-Age=34560000; Path=\/; Expires=[^;]+; HttpOnly; SameSite=Lax$/);
      assert.equal(shown((await page(agent, '/devices')).text), false);
      assert.equal('privacyNoticeSeen' in (await Account.findById(user._id).lean()), false);
      // Another browser of the same user, and another user: still shown
      assert.ok(shown((await page(await fixtures.login(app, user), '/')).text));
      assert.ok(shown((await page(await fixtures.login(app, await oldUser()), '/')).text));
      // A correction of the same policy before it takes effect shows it
      // again to whoever closed it, with the same date
      const revision = notice.REVISION;
      notice.REVISION = revision + 1;
      try {
        assert.ok(shown((await page(agent, '/devices')).text), 'shown again after a correction');
      } finally {
        notice.REVISION = revision;
      }
      assert.equal(shown((await page(agent, '/devices')).text), false);
      // A new policy version shows it again to whoever closed the old one
      notice.EFFECTIVE = '2027-06-01';
      now = new Date('2027-05-15T00:00:00Z');
      assert.ok(shown((await page(agent, '/')).text));
    });
  });

  await t.test('Dismiss goes back only to a page on this site', async () => {
    await withDate(async () => {
      const agent = await fixtures.login(app, await oldUser());
      const html = (await page(agent, '/devices')).text;
      const res = await agent.post('/privacy/notice').set('Origin', ORIGIN).type('form').send({ _csrf: csrfOf(html), next: '//evil.example/x' });
      assert.equal(res.status, 303);
      assert.equal(res.headers.location, '/');
    });
  });

  await t.test('the Privacy Policy does not show it, and lists what changed', async () => {
    await withDate(async () => {
      const user = await oldUser();
      const agent = await fixtures.login(app, user);
      const policy = (await page(agent, '/privacy')).text;
      assert.equal(shown(policy), false);
      assert.match(policy, /Effective date: 27 Jan(uary)? 2027/);
      for (const text of [
        'We delete accounts that have not been used for 1 year. Before this, it was 2 years. We send a warning email 30 days before and a reminder email 7 days before.',
        'We store the version of the add-in each of your Node-RED installs uses and when each was last online.',
        'We may email you about problems with your account or its Node-RED, at most once a week for each kind of problem.',
        'When you change your email address, we email your previous address and keep it until you verify the new one.',
      ])
        assert.ok(policy.includes('<li>' + text + '</li>'), text);
      assert.match(policy, /<li>We keep a history of your account(&#39;|')s activity for up to 30 days/);
      // Account activity history: what, why and how long, never monitoring
      assert.match(policy, /Never the content of your flows or messages\./);
      assert.match(policy, /Account activity history<\/t[dh]>\s*<td[^>]*>Up to 30 days, then only as part of anonymous daily totals/);
      // Only Dismiss hides it on the other pages
      assert.equal(shown((await page(agent, '/devices')).text), true);
      assert.equal('privacyNoticeSeen' in (await Account.findById(user._id).lean()), false);
    });
  });

  await t.test('opening the policy writes nothing to the account and sets no cookie', async () => {
    await withDate(async () => {
      const agent = await fixtures.login(app, await oldUser());
      await page(agent, '/devices');
      let res;
      const writes = await accountWrites(async () => {
        res = await page(agent, '/privacy');
      });
      assert.equal(writes.filter((w) => /privacy/i.test(w)).length, 0, writes.join('\n'));
      assert.ok(!(res.headers['set-cookie'] || []).some((c) => c.startsWith('privacy_notice=')));
    });
  });

  await t.test('shown from 30 days before the effective date until 30 days after it', async () => {
    await withDate(async () => {
      const agent = await fixtures.login(app, await oldUser());
      const at = async (iso) => {
        now = new Date(iso);
        return shown((await page(agent, '/devices')).text);
      };
      assert.equal(await at('2026-12-27T23:59:59Z'), false, 'before it is published');
      assert.equal(await at('2026-12-28T00:00:00Z'), true, 'from the publish date');
      assert.equal(await at('2027-01-27T00:00:00Z'), true, 'on the effective date');
      assert.equal(await at('2027-02-25T23:59:59Z'), true, 'until 30 days after');
      assert.equal(await at('2027-02-26T00:00:00Z'), false, 'then no longer');
    });
  });

  await t.test('a first notice is never shown to accounts created after it was published; a correction is shown to everyone', async () => {
    await withDate(async () => {
      const revision = notice.REVISION;
      notice.REVISION = 1;
      try {
        const newer = await fixtures.login(app, await fixtures.createUser({ created: new Date('2027-01-02T00:00:00Z') }));
        assert.equal(shown((await page(newer, '/devices')).text), false);
        const atPublish = await fixtures.login(app, await fixtures.createUser({ created: new Date('2026-12-28T00:00:00Z') }));
        assert.ok(shown((await page(atPublish, '/devices')).text));
      } finally {
        notice.REVISION = revision;
      }
      assert.ok(notice.REVISION > 1);
      const newer = await fixtures.login(app, await fixtures.createUser({ created: new Date('2027-01-02T00:00:00Z') }));
      assert.ok(shown((await page(newer, '/devices')).text), 'revision 3 is shown to every signed-in user');
    });
  });

  await t.test('the notice says what changes: bridge records and account activity, in every language', async () => {
    const fs = require('fs');
    const dir = path.join(SRC, 'locales');
    const en = JSON.parse(fs.readFileSync(path.join(dir, 'en.json'), 'utf8')).privacyNotice.text;
    assert.match(en, /Node-RED bridges/);
    assert.match(en, /30 days of your account's activity/);
    for (const name of fs.readdirSync(dir).filter((f) => /^[a-z]{2}(-[A-Z]{2})?\.json$/.test(f))) {
      const text = (JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')).privacyNotice || {}).text;
      if (text === undefined) continue;
      assert.match(text, /Node-RED/, name);
      assert.match(text, /30/, name);
    }
  });
};
