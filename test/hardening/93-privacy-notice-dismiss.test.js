'use strict';
// The cookie that hides the notice about a Privacy Policy change is set
// only by its Dismiss form, which checks the CSRF token. Opening the
// policy, from this site or from a link or image on another one, does not
// set it.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  const notice = require(path.join(SRC, 'services', 'privacy-notice'));
  const { OTHER_ORIGIN, SITE_ORIGIN } = fixtures;
  const placeholder = notice.EFFECTIVE;
  const realNow = notice.now;
  const noticeCookie = (res) => (res.headers['set-cookie'] || []).find((c) => c.startsWith('privacy_notice='));

  await t.test('a GET of the policy sets no cookie; a POST without the CSRF token neither', async () => {
    notice.EFFECTIVE = '2027-01-27';
    notice.now = () => new Date('2027-01-10T12:00:00Z');
    try {
      const agent = await fixtures.login(app, await fixtures.createUser({ created: new Date('2026-11-01T00:00:00Z') }));
      for (const origin of [OTHER_ORIGIN, SITE_ORIGIN]) {
        const res = await agent.get('/privacy').set('Referer', origin + '/page').set('Sec-Fetch-Site', origin === OTHER_ORIGIN ? 'cross-site' : 'same-origin').set('Accept', 'text/html');
        assert.equal(res.status, 200);
        assert.equal(noticeCookie(res), undefined, origin);
      }
      const forged = await agent.post('/privacy/notice').set('Origin', SITE_ORIGIN).type('form').send({ next: '/devices' });
      assert.equal(noticeCookie(forged), undefined);
      const page = (await agent.get('/devices').set('Accept', 'text/html')).text;
      assert.ok(page.includes('id="privacy-notice-title"'), 'still shown');
      const token = /name="_csrf" value="([^"]+)"/.exec(page)[1];
      const dismissed = await agent.post('/privacy/notice').set('Origin', SITE_ORIGIN).type('form').send({ _csrf: token, next: '/devices' });
      assert.match(noticeCookie(dismissed), /^privacy_notice=2027-01-27\.2;/);
    } finally {
      notice.EFFECTIVE = placeholder;
      notice.now = realNow;
    }
  });
};
