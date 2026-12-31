'use strict';
// Sign-in, registration, password and account linking pages load their
// styles and scripts from this site only: Amazon requires every other
// domain the linking page uses in the skill's domain list, and RFC 9700
// advises against third-party resources on an authorisation page.
const assert = require('assert/strict');
const request = require('supertest');

const ALEXA_REDIRECT = 'https://pitangui.amazon.com/api/skill/link/M2AAAAAAAAAAAA';

// The URLs of what the page loads: scripts, stylesheets, images, frames,
// media and objects (src, href on link, srcset, data, poster), and CSS
// url() and @import in style blocks and attributes. Either quote. A page's
// canonical address and its language versions (link rel canonical and
// alternate) name pages, nothing is loaded from them.
function loaded(html) {
  const out = [];
  const tags = /<(script|link|img|iframe|frame|source|video|audio|track|embed|object|image|use|input)\b([^>]*)>/gi;
  for (const [, tag, attrs] of html.matchAll(tags)) {
    if (/^link$/i.test(tag) && /\srel="(canonical|alternate)"/i.test(attrs)) continue;
    for (const m of attrs.matchAll(/\s(src|href|xlink:href|data|poster|srcset)\s*=\s*("([^"]*)"|'([^']*)')/gi)) {
      const name = m[1].toLowerCase();
      if (name === 'href' && !/^(link|use|image)$/i.test(tag)) continue;
      const value = m[3] !== undefined ? m[3] : m[4];
      if (name === 'srcset') out.push(...value.split(',').map((s) => s.trim().split(/\s+/)[0]).filter(Boolean));
      else out.push(value);
    }
  }
  const css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1])
    .concat([...html.matchAll(/\sstyle\s*=\s*("([^"]*)"|'([^']*)')/gi)].map((m) => m[2] || m[3] || ''));
  for (const block of css) {
    for (const m of block.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)|@import\s+(['"])([^'"]+)\3/gi)) out.push(m[2] || m[4]);
  }
  return out;
}
const fromThisSite = (url) =>
  (url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\')) || url.startsWith('data:') || url.startsWith('#');

module.exports = async (t, { app, fixtures }) => {
  const application = await fixtures.createApplication('pitangui.amazon.com');
  const linking =
    '/auth/start?client_id=' + application.oauth_id +
    '&response_type=code&scope=access_devices&state=s1&redirect_uri=' +
    encodeURIComponent(ALEXA_REDIRECT);

  await t.test('Bootstrap is served by the app', async () => {
    for (const file of ['/static/vendor/bootstrap/css/bootstrap.min.css', '/static/vendor/bootstrap/js/bootstrap.bundle.min.js']) {
      const res = await request(app).get(file);
      assert.equal(res.status, 200, file);
    }
    const html = (await request(app).get('/login')).text;
    assert.match(html, /href="\/static\/vendor\/bootstrap\/css\/bootstrap.min.css\?v=[0-9a-f]{12}"/);
    assert.match(html, /src="\/static\/vendor\/bootstrap\/js\/bootstrap.bundle.min.js(?:\?v=[0-9a-f]{12})?"/);
    assert.doesNotMatch(html, /cdn\.jsdelivr\.net/);
  });

  await t.test('the account linking page loads Bootstrap from this site', async () => {
    const res = await request(app).get(linking);
    assert.equal(res.status, 200);
    const bootstrap = loaded(res.text).filter((u) => /bootstrap/.test(u));
    assert.equal(bootstrap.length, 2);
    assert.ok(bootstrap.every(fromThisSite), bootstrap.join(', '));
  });

  await t.test('sign-in, registration, password and linking pages load nothing from other sites', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const pages = [
      [request(app), '/login'], [request(app), '/new-user'], [request(app), '/lost-password'],
      [request(app), '/verify-resend'], [request(app), '/verify'], [request(app), '/change-password'],
      [request(app), linking], [agent, linking], [agent, '/change-password'], [agent, '/my-account'],
    ];
    for (const [who, url] of pages) {
      const res = await who.get(url);
      assert.equal(res.status, 200, url);
      const urls = loaded(res.text);
      assert.ok(urls.length > 3, url + ': found what it loads');
      assert.deepEqual(urls.filter((u) => !fromThisSite(u)), [], url);
    }
  });
  await t.test('the resource scan finds the usual ways of loading from elsewhere', () => {
    const found = loaded(
      "<img srcset='https://a.example/x.png 1x, /y.png 2x'><link rel=stylesheet href='https://b.example/s.css'>" +
      '<style>@import "https://c.example/i.css"; body{background:url(https://d.example/b.png)}</style>' +
      '<div style="background-image:url(\'https://e.example/e.png\')"></div><object data="https://f.example/o"></object>' +
      '<a href="https://not-loaded.example/">link</a>'
    );
    assert.deepEqual(found.filter((u) => !fromThisSite(u)).sort(), ['https://a.example/x.png', 'https://b.example/s.css', 'https://c.example/i.css', 'https://d.example/b.png', 'https://e.example/e.png', 'https://f.example/o']);
  });
};
module.exports.loaded = loaded;
module.exports.fromThisSite = fromThisSite;
