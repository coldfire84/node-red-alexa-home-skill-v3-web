'use strict';
// Versioned static files (services/assets.js): every page names its CSS,
// scripts and images with a hash of the file's contents, a file asked for
// at its current version may be kept for a year (immutable), and anything
// else is checked on each visit as before. A changed file gets a new
// address, so Cloudflare and browsers never serve an old copy for it.
const assert = require('assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const request = require('supertest');

const YEAR = 'public, max-age=31536000, immutable';
const hashOf = (content) => crypto.createHash('sha256').update(content).digest('hex').slice(0, 12);
const addresses = (html) =>
  [...html.matchAll(/(?:src|href)="(\/static\/[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));

module.exports = async (t, { app, SRC, fixtures }) => {
  const assets = require(path.join(SRC, 'services', 'assets'));
  const STATIC = path.join(SRC, 'interfaces', 'static');

  await t.test('pages name every static file except fonts at its version', async () => {
    const session = await fixtures.login(app, await fixtures.createUser());
    const pages = [
      await request(app).get('/'),
      await request(app).get('/login'),
      await request(app).get('/new-user'),
      await request(app).get('/help'),
      await session.get('/devices'),
      await session.get('/my-account'),
    ];
    let seen = 0;
    for (const page of pages) {
      assert.equal(page.status, 200);
      for (const address of addresses(page.text)) {
        // Fonts (named in site.css) and photos (photos.js) change their
        // file names instead
        if (/^\/static\/(fonts|images\/photos)\//.test(address)) continue;
        seen++;
        assert.match(address, /\?v=[0-9a-f]{12}(#|$)/, address);
      }
    }
    assert.ok(seen > 20, 'versioned addresses found: ' + seen);
  });

  await t.test('a file at its current version: the same content, kept for a year', async () => {
    const page = await request(app).get('/login');
    const list = addresses(page.text).filter((a) => !/^\/static\/(fonts|images\/photos)\//.test(a));
    for (const address of list) {
      const url = address.split('#')[0];
      const res = await request(app).get(url).buffer(true).parse((r, cb) => {
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
      assert.equal(res.status, 200, url);
      assert.equal(res.headers['cache-control'], YEAR, url);
      assert.equal(url.split('?v=')[1], hashOf(res.body), 'the version is the hash of what is served: ' + url);
    }
  });

  await t.test('without a version, or at an old one: checked on each visit', async () => {
    for (const url of ['/static/css/site.css', '/static/css/site.css?v=000000000000', '/static/css/site.css?v=', '/static/js/site.js?v=abc']) {
      const res = await request(app).get(url);
      assert.equal(res.status, 200, url);
      assert.equal(res.headers['cache-control'], 'public, max-age=0', url);
    }
    const missing = await request(app).get('/static/css/missing.css?v=000000000000');
    assert.equal(missing.status, 404);
    assert.notEqual(missing.headers['cache-control'], YEAR);
  });

  await t.test('the built device rules, the vendor files and the icon sprite are versioned too', async () => {
    const icons = require(path.join(SRC, 'services', 'icons'));
    for (const address of [
      assets.asset('/static/js/device-rules.js'),
      assets.asset('/static/vendor/bootstrap/css/bootstrap.min.css'),
      assets.asset('/static/vendor/jquery/jquery.min.js'),
      icons.URL,
    ]) {
      assert.match(address, /\?v=[0-9a-f]{12}$/, address);
      const res = await request(app).get(address);
      assert.equal(res.status, 200, address);
      assert.equal(res.headers['cache-control'], YEAR, address);
    }
  });

  await t.test('a changed file gets a new address', () => {
    const name = 'js/zz-assets-test-' + process.pid + '.js';
    const file = path.join(STATIC, name);
    try {
      fs.writeFileSync(file, 'one');
      const first = assets.asset('/static/' + name);
      assert.equal(first, '/static/' + name + '?v=' + hashOf('one'));
      fs.writeFileSync(file, 'two, longer');
      const second = assets.asset('/static/' + name);
      assert.equal(second, '/static/' + name + '?v=' + hashOf('two, longer'));
      assert.notEqual(first, second);
    } finally {
      fs.rmSync(file, { force: true });
    }
  });

  await t.test('a miss at a hashed-looking address carries no year-long header', async () => {
    const v = assets.versionOf('/static/css/site.css');
    for (const url of ['/static/css/missing.css?v=' + v, '/static/js/zz-none.js?v=0123456789ab', '/static/vendor/bootstrap/css/none.css?v=' + v, '/static/css?v=' + v]) {
      const res = await request(app).get(url);
      assert.ok(res.status === 404 || res.status === 301, url + ': ' + res.status);
      assert.notEqual(res.headers['cache-control'], YEAR, url);
      assert.doesNotMatch(String(res.headers['cache-control'] || ''), /immutable|max-age=31536000/, url);
    }
  });

  await t.test('a file the static handler does not serve (a dotfile): a 404 with no year-long header', async () => {
    const name = 'js/.zz-hidden-' + process.pid + '.js';
    const file = path.join(STATIC, name);
    try {
      fs.writeFileSync(file, 'hidden');
      const res = await request(app).get('/static/' + name + '?v=' + hashOf('hidden'));
      assert.equal(res.status, 404);
      assert.doesNotMatch(String(res.headers['cache-control'] || ''), /immutable|max-age=31536000/);
    } finally {
      fs.rmSync(file, { force: true });
    }
  });

  await t.test('a file changed in place is not kept for a year under its old version', async () => {
    const name = 'js/zz-assets-served-' + process.pid + '.js';
    const file = path.join(STATIC, name);
    try {
      fs.writeFileSync(file, 'first');
      const old = assets.asset('/static/' + name);
      const first = await request(app).get(old);
      assert.equal(first.headers['cache-control'], YEAR);
      fs.writeFileSync(file, 'second, changed');
      const after = await request(app).get(old);
      assert.equal(after.status, 200);
      assert.equal(after.headers['cache-control'], 'public, max-age=0', 'the old version no longer matches what is sent');
      const now = await request(app).get(assets.asset('/static/' + name));
      assert.equal(now.headers['cache-control'], YEAR);
    } finally {
      fs.rmSync(file, { force: true });
    }
  });

  await t.test('an in-place edit that keeps the size and time never puts new bytes under the old hash', async () => {
    const name = 'js/zz-assets-same-' + process.pid + '.js';
    const file = path.join(STATIC, name);
    const body = (r) => r.buffer(true).parse((res, cb) => { const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
    try {
      fs.writeFileSync(file, 'one-one');
      const when = new Date('2026-01-01T00:00:00Z');
      fs.utimesSync(file, when, when);
      const url = assets.asset('/static/' + name);
      assert.equal(url.split('?v=')[1], hashOf('one-one'));
      // Edited in place: the same size and modification time, so the
      // file's stat cannot tell
      fs.writeFileSync(file, 'two-two');
      fs.utimesSync(file, when, when);
      const res = await body(request(app).get(url));
      assert.equal(res.status, 200);
      if (res.headers['cache-control'] === YEAR) assert.equal(hashOf(res.body), url.split('?v=')[1], 'kept for a year only with the bytes that were hashed');
      assert.equal(res.body.toString(), 'one-one');
    } finally {
      fs.rmSync(file, { force: true });
    }
  });

  await t.test('other spellings of one address share one cache entry and one hash', async () => {
    const v = assets.versionOf('/static/css/site.css');
    const before = assets.known.size;
    for (let i = 1; i <= 50; i++) {
      const spelt = '/static/' + './'.repeat(i) + 'css/site.css';
      assert.equal(assets.versionOf(spelt), v, spelt);
    }
    assert.equal(assets.versionOf('/static/js/../css/site.css'), v);
    assert.equal(assets.known.size, before, 'no new entries');
  });

  await t.test('no version for an address outside the static folders or with no file', () => {
    for (const address of ['/static/../app.js', '/static/js/../../../app.js', '/static/js/missing.js', '/static/js', '/other/site.js', '/static/vendor/bootstrap/../../../../../../etc/passwd']) {
      assert.equal(assets.versionOf(address), null, address);
      assert.equal(assets.asset(address), address, address);
    }
  });

  await t.test('help images are versioned', () => {
    const help = require(path.join(SRC, 'services', 'help'));
    const found = help.article('en', 'start', 'install-nodes');
    const html = found ? found.article.html : '';
    const images = [...html.matchAll(/<img [^>]*src="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(images.length > 0, 'the article has images');
    for (const src of images) assert.match(src, /^\/static\/help\/[a-z0-9-]+\.[a-z]+\?v=[0-9a-f]{12}$/, src);
  });
};
