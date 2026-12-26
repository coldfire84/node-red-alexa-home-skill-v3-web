'use strict';
// The 0.57 site design: the landing page with its Works with section, the
// photo credits page, self-hosted fonts, icons and photos, the guides for
// Home Assistant and Zigbee2MQTT in every help language, and articles that
// show the person's own MQTT topic.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const help = require(path.join(SRC, 'services', 'help'));
  const i18n = require(path.join(SRC, 'services', 'i18n'));
  const store = help.load();
  const html = (agent, url, lang) => {
    const req = agent.get(url).set('Accept', 'text/html');
    if (lang) req.set('Cookie', 'lang=' + lang);
    return req;
  };
  const STATIC = path.join(SRC, 'interfaces', 'static');

  await t.test('the landing page links Works with to the guides, and asks no one to put a device on the service broker', async () => {
    const res = await html(request(app), '/');
    assert.equal(res.status, 200);
    assert.match(res.text, /<section[^>]*id="works-with"/);
    for (const url of ['/help/guides/home-assistant', '/help/guides/zigbee2mqtt', '/help/guides/mqtt-tasmota']) {
      assert.ok(res.text.includes('href="' + url + '"'), url);
      assert.ok(help.exists(url), url + ' exists');
    }
    assert.match(res.text, /Home Assistant/);
    assert.match(res.text, /Zigbee2MQTT/);
    assert.match(res.text, /Tasmota, ESPHome or your own firmware/);
    assert.doesNotMatch(res.text, /free and open source|Raspberry Pi/i);
    // No third-party logos: product names are text
    assert.doesNotMatch(res.text, /<img[^>]+(home-assistant|zigbee|tasmota|esphome)/i);
    // The landing page adds no inline scripts beyond the header's theme script
    const inline = [...res.text.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*application\/json)[^>]*>/g)];
    assert.ok(inline.length <= 1, 'inline scripts: ' + inline.length);
  });

  await t.test('the landing page renders in every language', async () => {
    for (const { code } of i18n.LANGUAGES) {
      const res = await html(request(app), '/', code);
      assert.equal(res.status, 200, code);
      assert.match(res.text, /id="works-with"/, code);
    }
    const de = await html(request(app), '/', 'de');
    assert.match(de.text, /<html[^>]* lang="de"/);
  });

  await t.test('photo credits: every photo is served from static, listed in image-credits.json and on /credits', async () => {
    const credits = JSON.parse(fs.readFileSync(path.join(SRC, 'content', 'image-credits.json'), 'utf8'));
    const list = Array.isArray(credits) ? credits : credits.images || Object.values(credits);
    assert.equal(list.length, 9);
    const page = await html(request(app), '/credits');
    assert.equal(page.status, 200);
    const photos = fs.readdirSync(path.join(STATIC, 'images', 'photos'));
    for (const c of list) {
      assert.ok(c.photographer && c.page && c.licence, c.key + ' credit fields');
      assert.ok(photos.some((f) => f.startsWith(c.key + '-')), c.key + ' file');
      assert.ok(page.text.includes(c.photographer), c.key + ' on /credits');
    }
    // Every photo file belongs to a credited photo
    for (const f of photos) assert.ok(list.some((c) => f.startsWith(c.key + '-')), f + ' is credited');
    const landing = await html(request(app), '/');
    for (const m of landing.text.matchAll(/(?:src|srcset)="(\/static\/images\/photos\/[^" ]+)/g)) {
      assert.ok(fs.existsSync(path.join(SRC, 'interfaces', m[1])), m[1]);
    }
  });

  await t.test('fonts and icons are self-hosted', async () => {
    const css = fs.readFileSync(path.join(STATIC, 'css', 'site.css'), 'utf8');
    for (const m of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
      assert.doesNotMatch(m[1], /^https?:|^\/\//, 'no remote asset in site.css: ' + m[1]);
    }
    for (const family of ['Funnel Display', 'Funnel Sans', 'Red Hat Mono']) assert.ok(css.includes(family), family);
    assert.equal((await request(app).get('/static/icons.svg')).status, 200);
    const sprite = { text: fs.readFileSync(path.join(STATIC, 'icons.svg'), 'utf8') };
    const page = await html(request(app), '/help');
    for (const m of page.text.matchAll(/<use href="\/static\/icons\.svg#([\w-]+)"/g)) {
      assert.ok(sprite.text.includes('id="' + m[1] + '"'), 'icon ' + m[1]);
    }
  });

  await t.test('the Home Assistant and Zigbee2MQTT guides exist in every help language', async () => {
    const langs = Object.keys(store.byLang);
    assert.equal(langs.length, 16);
    for (const lang of langs) {
      for (const key of ['guides/home-assistant', 'guides/zigbee2mqtt']) {
        assert.ok(store.byLang[lang][key], lang + ' ' + key);
      }
    }
    const res = await html(request(app), '/help/guides/home-assistant', 'ja');
    assert.equal(res.status, 200);
    assert.match(res.text, /<article[^>]* lang="ja"|<html[^>]* lang="ja"/);
    assert.doesNotMatch(res.text, /class="help-notice"/);
    const tasmota = store.byLang.en['guides/mqtt-tasmota'].html;
    assert.match(tasmota, /href="\/help\/guides\/home-assistant/);
    assert.match(tasmota, /href="\/help\/guides\/zigbee2mqtt/);
  });

  await t.test('the lights recipe only asks Alexa to dim, and steps do not repeat "Check it worked"', async () => {
    const text = fs.readFileSync(path.join(help.CONTENT_DIR, 'en', 'recipes', 'lights.md'), 'utf8');
    assert.doesNotMatch(text, /Hey Google, dim/);
    for (const a of Object.values(store.byLang.en)) {
      assert.doesNotMatch(a.html, /Check it worked<\/h2>\s*(?:<[^>]+>\s*)*Check it worked/, a.url);
    }
  });

  await t.test('signed in, an article shows the MQTT topic of the person\'s device', async () => {
    const signedOut = await html(request(app), '/help/guides/zigbee2mqtt');
    assert.match(signedOut.text, /data-you="topic"[^>]*>lounge-lamp</);
    const user = await fixtures.createUser();
    await fixtures.createDevice(user, { friendlyName: 'Café Lamp', capabilities: ['PowerController', 'BrightnessController'] });
    const agent = await fixtures.login(app, user);
    const page = await html(agent, '/help/guides/zigbee2mqtt');
    assert.match(page.text, /data-you="topic"[^>]*>cafe-lamp</);
    const flow = await agent.get('/help/flows/zigbee2mqtt.json');
    assert.match(flow.text, /zigbee2mqtt\/cafe-lamp\/set/);
    assert.doesNotMatch(flow.text, /lounge-lamp/);
  });
};
