'use strict';
// The notice about a change to the Privacy Policy (services/privacy-notice.js,
// header.ejs): shown on every page to signed-in users once the release sets
// the effective date, until they dismiss it or open the policy; never to
// visitors who are signed out, nor while linking an account. The policy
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
  // As the release sets it
  async function withDate(fn) {
    notice.EFFECTIVE = '2027-01-27';
    try {
      await fn();
    } finally {
      notice.EFFECTIVE = placeholder;
    }
  }

  await t.test('until the release sets the date: no notice, and a dash for the date', async () => {
    assert.equal(notice.effectiveDate(), null);
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    assert.equal(shown((await page(agent, '/devices')).text), false);
    assert.match((await page(request(app), '/privacy')).text, /Effective date: -/);
  });

  await t.test('signed in: the notice names the date and links to the policy, on every page', async () => {
    await withDate(async () => {
      const user = await fixtures.createUser();
      const agent = await fixtures.login(app, user);
      for (const url of ['/', '/devices', '/my-account', '/help']) {
        const html = (await page(agent, url)).text;
        assert.ok(shown(html), url);
        assert.match(html, /<p class="site-notice-title" id="privacy-notice-title">Our Privacy Policy changes on 27 Jan(uary)? 2027<\/p>/, url);
        assert.match(html, /From that date we delete accounts that have not been used for 1 year/, url);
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
      const user = await fixtures.createUser();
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

  await t.test('Dismiss hides it for this user, until the date changes', async () => {
    await withDate(async () => {
      const user = await fixtures.createUser();
      const agent = await fixtures.login(app, user);
      const html = (await page(agent, '/devices')).text;
      // Without the token nothing is recorded
      let res = await agent.post('/privacy/notice').set('Origin', ORIGIN).type('form').send({ next: '/devices' });
      assert.equal(res.status, 303);
      assert.ok(shown((await page(agent, '/devices')).text));
      res = await agent.post('/privacy/notice').set('Origin', ORIGIN).type('form').send({ _csrf: csrfOf(html), next: '/devices' });
      assert.equal(res.status, 303);
      assert.equal(res.headers.location, '/devices');
      assert.equal(shown((await page(agent, '/devices')).text), false);
      assert.equal((await Account.findById(user._id).lean()).privacyNoticeSeen, '2027-01-27');
      // Another session of the same user: still hidden
      const again = await fixtures.login(app, user);
      assert.equal(shown((await page(again, '/')).text), false);
      // Another user still sees it
      const other = await fixtures.login(app, await fixtures.createUser());
      assert.ok(shown((await page(other, '/')).text));
      // A new effective date shows it again
      notice.EFFECTIVE = '2027-06-01';
      assert.ok(shown((await page(again, '/')).text));
    });
  });

  await t.test('Dismiss goes back only to a page on this site', async () => {
    await withDate(async () => {
      const agent = await fixtures.login(app, await fixtures.createUser());
      const html = (await page(agent, '/devices')).text;
      const res = await agent.post('/privacy/notice').set('Origin', ORIGIN).type('form').send({ _csrf: csrfOf(html), next: '//evil.example/x' });
      assert.equal(res.status, 303);
      assert.equal(res.headers.location, '/');
    });
  });

  await t.test('opening the Privacy Policy hides it; the policy lists what changed', async () => {
    await withDate(async () => {
      const user = await fixtures.createUser();
      const agent = await fixtures.login(app, user);
      const policy = (await page(agent, '/privacy')).text;
      assert.equal(shown(policy), false);
      assert.match(policy, /Effective date: 27 Jan(uary)? 2027/);
      for (const text of [
        'We delete accounts that have not been used for 1 year. Before this, it was 2 years. We send a warning email 30 days before and a reminder email 7 days before.',
        'We store the version group of your Node-RED add-in and the time your Node-RED last said it was connected.',
        'We may email you about problems with your account or its Node-RED, at most once a week for each kind of problem.',
        'When you change your email address, we email your previous address and keep it until you verify the new one.',
      ])
        assert.ok(policy.includes('<li>' + text + '</li>'), text);
      assert.equal(shown((await page(agent, '/devices')).text), false);
      assert.equal((await Account.findById(user._id).lean()).privacyNoticeSeen, '2027-01-27');
    });
  });
};
