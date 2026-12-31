'use strict';
// The account linking redirect check (routes/auth.js): an application's
// redirect address must be on one of its domains. Read with the WHATWG URL
// parser; the result is the same as the earlier url.parse() check for every
// address below except one malformed address, now refused.
const assert = require('assert/strict');
const path = require('path');
const url = require('url');
const request = require('supertest');

// The check as it was, for comparison
function legacyMatch(uri, domains) {
  const parsed = url.parse(uri || '');
  return domains.some((d) => parsed.host == d || (parsed.protocol == d && parsed.protocol != 'http' && parsed.protocol != 'https'));
}

const DOMAINS = ['pitangui.amazon.com', 'layla.amazon.com', 'alexa.amazon.co.jp', 'oauth-redirect.googleusercontent.com', 'myapp:', 'localhost:3000', '[::1]:3000'];
const SAME = [
  'https://pitangui.amazon.com/api/skill/link/M2X',
  'https://layla.amazon.com/api/skill/link/M2X?a=1',
  'https://alexa.amazon.co.jp/api/skill/link/M2X',
  'https://oauth-redirect.googleusercontent.com/r/project',
  'https://PITANGUI.amazon.com/x',
  'HTTPS://pitangui.amazon.com/x',
  'http://pitangui.amazon.com/x',
  'https://user:pw@pitangui.amazon.com/x',
  ' https://pitangui.amazon.com/x',
  // an explicit port, the default one included, is part of the host
  'https://pitangui.amazon.com:443/x',
  'https://pitangui.amazon.com:8443/x',
  'http://localhost:3000/cb',
  'https://[::1]:3000/x',
  // other hosts, however written
  'https://pitangui.amazon.com.evil.example/x',
  'https://evil.example\\@pitangui.amazon.com/x',
  'https://evil.example\\pitangui.amazon.com',
  'https://evil.example#@pitangui.amazon.com',
  'https://evil.example?@pitangui.amazon.com',
  'https://evil.example/https://pitangui.amazon.com',
  // no host
  'https:pitangui.amazon.com/x',
  '//pitangui.amazon.com/x',
  'pitangui.amazon.com/x',
  '',
  'javascript:alert(1)',
  // app links by scheme
  'myapp://callback',
  'myapp:/callback',
  'otherapp://callback',
];

module.exports = async (t, { app, fixtures, SRC }) => {
  const { redirectMatchesDomains, redirectAuthority } = require(path.join(SRC, 'services', 'web-utils'));

  await t.test('the same answer as the earlier check', async () => {
    for (const uri of SAME) assert.equal(redirectMatchesDomains(uri, DOMAINS), legacyMatch(uri, DOMAINS), JSON.stringify(uri));
    // and the expected answers themselves
    assert.equal(redirectMatchesDomains('https://pitangui.amazon.com/x', DOMAINS), true);
    assert.equal(redirectMatchesDomains('https://pitangui.amazon.com:443/x', DOMAINS), false);
    assert.equal(redirectMatchesDomains('https://evil.example\\@pitangui.amazon.com/x', DOMAINS), false);
    assert.equal(redirectMatchesDomains('https:pitangui.amazon.com/x', DOMAINS), false);
    assert.equal(redirectMatchesDomains('myapp://callback', DOMAINS), true);
    assert.deepEqual(redirectAuthority('https://pitangui.amazon.com:443/x'), { host: 'pitangui.amazon.com:443', protocol: 'https:' });
  });

  await t.test('a malformed address (a space in the host part) is now refused', async () => {
    const uri = 'https://pitangui.amazon.com /x';
    assert.equal(legacyMatch(uri, DOMAINS), true, 'the earlier check read the host before the space');
    assert.equal(redirectMatchesDomains(uri, DOMAINS), false);
  });

  await t.test('anything but a string has no host', async () => {
    for (const v of [undefined, null, 42, ['https://pitangui.amazon.com/x'], {}]) assert.equal(redirectMatchesDomains(v, DOMAINS), false);
  });

  await t.test('the linking page: a registered redirect starts, another does not', async () => {
    const application = await fixtures.createApplication('layla.amazon.com', ['https://layla.amazon.com/api/skill/link/M2X']);
    const start = (redirect) => '/auth/start?client_id=' + application.oauth_id + '&response_type=code&scope=access_devices&state=r1&redirect_uri=' + encodeURIComponent(redirect);
    assert.equal((await request(app).get(start('https://layla.amazon.com/api/skill/link/M2X'))).status, 200);
    for (const redirect of ['https://layla.amazon.com:443/api/skill/link/M2X', 'https://layla.amazon.com.evil.example/x', 'https://evil.example\\@layla.amazon.com/x', 'https://layla.amazon.com /x']) {
      const res = await request(app).get(start(redirect));
      assert.notEqual(res.status, 200, redirect);
      assert.notEqual(res.status, 302, redirect);
    }
  });
};
