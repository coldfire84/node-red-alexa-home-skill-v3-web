'use strict';
// The help pages (/help): Markdown in src/content/help rendered on the
// server and sanitised, a local search, flows to copy (set up for the
// person's own device when signed in), translations with an English
// fallback, and the site's links into the help.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const help = require(path.join(SRC, 'services', 'help'));
  const search = require(path.join(SRC, 'interfaces', 'static', 'js', 'help-search.js'));
  const store = help.load();
  const english = store.byLang.en;
    const address = require(path.join(SRC, 'services', 'site-address'));
  // A page at its address in a language (site-address.js)
  const html = async (agent, url, lang) => agent.get(lang ? address.localPath(lang, url) : url).set('Accept', 'text/html');

  await t.test('the help home, every section and every article render', async () => {
    const home = await html(request(app), '/help');
    assert.equal(home.status, 200);
    assert.match(home.text, /<h1[^>]*>How can we help\?<\/h1>/);
    for (const s of help.SECTION_IDS) {
      const res = await html(request(app), '/help/' + s);
      assert.equal(res.status, 200, s);
    }
    for (const a of Object.values(english)) {
      const res = await html(request(app), a.url);
      assert.equal(res.status, 200, a.url);
      assert.ok(res.text.includes(a.title.replace(/"/g, '&#34;')) || res.text.includes(a.title), a.url + ' title');
    }
    assert.equal((await html(request(app), '/help/devices/no-such-article')).status, 404);
    assert.equal((await html(request(app), '/help/no-such-section')).status, 404);
  });

  await t.test('every article has a title, a summary, a known section and related pages that exist', () => {
    for (const [lang, articles] of Object.entries(store.byLang)) {
      for (const a of Object.values(articles)) {
        assert.ok(a.title && a.summary, lang + ' ' + a.url);
        assert.ok(help.SECTION_IDS.includes(a.section), a.url);
        for (const r of a.related) assert.ok(english[r], a.url + ' related ' + r);
      }
    }
  });

  await t.test('sanitising: no script, no event handlers, no javascript: links, images only from /static/help', () => {
    const md = help.markdown();
    const out = { html: help.sanitize(md.render('# Hi\n\n<script>alert(1)</script>\n\n[x](javascript:alert(1)) <img src=x onerror=alert(1)>\n\n![a](https://evil.example/a.png) ![b](/static/help/install-nodes.webp)', { t: (k) => k, toc: [], flows: [] })) };
    assert.doesNotMatch(out.html, /<script/i);
    assert.doesNotMatch(out.html, /<[^>]+onerror/i);
    assert.doesNotMatch(out.html, /href="javascript:/i);
    assert.doesNotMatch(out.html, /evil\.example/);
    assert.match(out.html, /<img[^>]+src="\/static\/help\/install-nodes\.webp"/);
    const raw = help.sanitize('<a href="https://example.test" onclick="x()">a</a><iframe src="https://example.test"></iframe><p style="color:red">p</p>');
    assert.doesNotMatch(raw, /onclick|iframe|style=/);
    for (const a of Object.values(english)) assert.doesNotMatch(a.html, /<script|<[^>]+\son\w+=|href="javascript:/i, a.url);
  });

  await t.test('images in articles exist and links into the help resolve, anchors included', () => {
    for (const [lang, articles] of Object.entries(store.byLang)) {
      for (const a of Object.values(articles)) {
        for (const m of a.html.matchAll(/src="(\/static\/help\/[^"]+)"/g)) {
          assert.ok(fs.existsSync(path.join(SRC, 'interfaces', m[1].replace(/\?v=[0-9a-f]{12}$/, ''))), a.url + ' ' + m[1]);
        }
        for (const m of a.html.matchAll(/href="(\/help[^"]*)"/g)) assert.ok(help.exists(m[1]), lang + ' ' + a.url + ' -> ' + m[1]);
      }
    }
  });

  await t.test('the site links into the help, and every such link resolves', () => {
    const files = [];
    const walk = (dir) => {
      for (const f of fs.readdirSync(dir)) {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (/\.(ejs|js|json)$/.test(f)) files.push(p);
      }
    };
    for (const d of ['interfaces/views', 'interfaces/static/js', 'locales', 'routes', 'loaders']) walk(path.join(SRC, d));
    const found = new Set();
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      assert.doesNotMatch(text, /docs\.cb-net\.co\.uk/, path.relative(SRC, file));
      for (const m of text.matchAll(/["'(](\/help\/[a-z-]+(?:\/[a-z0-9-]+)?(?:#[A-Za-z-]+)?)/g)) {
        if (/^\/help\/(flows|search)/.test(m[1])) continue;
        found.add(m[1]);
        assert.ok(help.exists(m[1]), path.relative(SRC, file) + ': ' + m[1]);
      }
    }
    for (const must of ['/help/devices/naming', '/help/devices/types', '/help/state/report-state', '/help/start/connect-alexa', '/help/start/install-nodes', '/help/troubleshoot/limits', '/help/devices/needs-review']) {
      assert.ok([...found].some((u) => u.startsWith(must)), 'a link to ' + must);
    }
    // Each field the device checks name has its own section in Needs review
    const rulesText = fs.readFileSync(path.join(SRC, 'services', 'device-rules.js'), 'utf8');
    const fields = ['friendlyName', 'description', 'displayCategories', 'capabilities', 'thermostatModes', 'temperatureScale', 'temperatureRange', 'colorTemperatureRange'];
    for (const f of fields) assert.ok(rulesText.includes("'" + f + "'"), 'device-rules names ' + f);
    for (const f of fields) assert.ok(help.exists('/help/devices/needs-review#' + f), f);
  });

  await t.test('search finds articles by title, heading and body, needs every word, and handles accents', () => {
    const index = help.searchIndex('en');
    const top = (q) => search.search(index, q, 5).map((r) => r.entry.u);
    assert.equal(top('not responding')[0], '/help/troubleshoot/not-responding');
    assert.equal(top('thermostat')[0], '/help/recipes/thermostats');
    assert.ok(top('Tasmota').includes('/help/guides/mqtt-tasmota'));
    assert.deepEqual(top('thermostat zzzzqqq'), []);
    assert.deepEqual(top(''), []);
    const de = search.search(help.searchIndex('de'), 'Gerät', 5);
    assert.ok(de.length > 0, 'German words find German articles');
    assert.equal(search.normalise('Ça Gérät'), 'ca gerat');
  });

  await t.test('the search page and the index', async () => {
    const res = await html(request(app), '/help/search?q=' + encodeURIComponent('linking'));
    assert.equal(res.status, 200);
    const evil = await html(request(app), '/help/search?q=' + encodeURIComponent('<script>x</script>'));
    assert.equal(evil.status, 200);
    assert.doesNotMatch(evil.text, /<script>x<\/script>/);
    assert.match(res.text, /\/help\/troubleshoot\/linking-fails/);
    // An article not yet translated is indexed in English: take one out of
    // the Japanese store for the length of this check
    const keptJa = store.byLang.ja['recipes/lights'];
    delete store.byLang.ja['recipes/lights'];
    store.indexes.clear();
    try {
      const index = await request(app).get('/help/search-index.json?lang=ja');
      assert.equal(index.status, 200);
      assert.ok(index.body.some((e) => e.u === '/help/start/first-device' && e.l === 'ja'), 'Japanese article');
      assert.ok(index.body.some((e) => e.u === '/help/recipes/lights' && e.l === 'en'), 'English for an untranslated article');
    } finally {
      store.byLang.ja['recipes/lights'] = keptJa;
      store.indexes.clear();
    }
  });

  await t.test('Get started is in every language; an untranslated article falls back to English and says so', async () => {
    const { LANGUAGES } = require(path.join(SRC, 'services', 'i18n'));
    for (const l of LANGUAGES) {
      // US English reads the (UK) English help
      if (l.code === 'en-US') continue;
      for (const slug of Object.keys(english).filter((k) => k.startsWith('start/'))) {
        assert.ok(store.byLang[l.code] && store.byLang[l.code][slug], l.code + ' ' + slug);
      }
    }
    const de = await html(request(app), '/help/start/first-flow', 'de');
    assert.match(de.text, /<html lang="de"/);
    assert.doesNotMatch(de.text, /class="help-notice"/);
    const keptDe = store.byLang.de['recipes/lights'];
    delete store.byLang.de['recipes/lights'];
    store.indexes.clear();
    try {
      const fallback = await html(request(app), '/help/recipes/lights', 'de');
      assert.equal(fallback.status, 200);
      assert.match(fallback.text, /class="help-notice"/);
      assert.match(fallback.text, /<article[^>]* lang="en"/);
    } finally {
      store.byLang.de['recipes/lights'] = keptDe;
      store.indexes.clear();
    }
    const both = help.article('es-MX', 'start', 'first-device');
    assert.equal(both.article.lang, 'es-MX');
    assert.equal(help.chain('pt-PT')[0], 'pt-PT');
    assert.equal(help.chain('pt-PT').at(-1), 'en');
  });

  await t.test('a translation behind the English revision says so', () => {
    for (const [lang, articles] of Object.entries(store.byLang)) {
      if (lang === 'en') continue;
      for (const [key, a] of Object.entries(articles)) {
        assert.ok(english[key], lang + ' ' + key + ' has an English original');
        assert.ok(Number(a.source) >= 1, lang + ' ' + key + ' names the revision it translates');
      }
    }
    const a = help.article('de', 'start', 'account');
    const outdated = Number(a.article.source) < Number(a.english.revision);
    assert.equal(outdated, false);
  });

  await t.test('translations keep the English headings ids, fences, flows and placeholders', () => {
    const shape = (dir, key) => {
      const text = fs.readFileSync(path.join(help.CONTENT_DIR, dir, key + '.md'), 'utf8');
      return {
        ids: [...text.matchAll(/\{#([\w-]+)\}/g)].map((m) => m[1]),
        fences: [...text.matchAll(/^```(\w+)/gm)].map((m) => m[1]),
        you: [...text.matchAll(/\[\[(\w+)(?:\|[^\]]*)?\]\]/g)].map((m) => m[1]).sort(),
      };
    };
    for (const [lang, articles] of Object.entries(store.byLang)) {
      if (lang === 'en') continue;
      for (const key of Object.keys(articles)) assert.deepEqual(shape(lang, key), shape('en', key), lang + ' ' + key);
    }
  });

  await t.test('flows: valid Node-RED JSON, known node types, wires to real nodes, function code that compiles', () => {
    const TYPES = new Set(['alexa-smart-home-v3', 'alexa-smart-home-v3-state', 'alexa-smart-home-v3-resp', 'alexa-smart-home-v3-conf', 'function', 'change', 'switch', 'debug', 'mqtt in', 'mqtt out', 'mqtt-broker', 'comment', 'inject', 'template', 'json', 'rbe']);
    for (const [id, flow] of Object.entries(store.flows)) {
      const ids = new Set(flow.nodes.map((n) => n.id));
      assert.equal(ids.size, flow.nodes.length, id + ' unique ids');
      for (const n of flow.nodes) {
        assert.ok(TYPES.has(n.type), id + ': ' + n.type);
        assert.match(n.id, /^[0-9a-f]{16}$/, id + ' id');
        for (const out of n.wires || []) for (const to of out) assert.ok(ids.has(to), id + ' wire to ' + to);
        if (n.type === 'function') assert.doesNotThrow(() => new vm.Script('(async function () {' + n.func + '\n})'), id + ' ' + n.name);
        assert.doesNotMatch(JSON.stringify(n), /password|passwd|token/i, id + ' no secrets');
      }
    }
    for (const a of Object.values(english)) for (const f of a.flows) assert.ok(store.flows[f], a.url + ' flow ' + f);
  });

  await t.test('signed out: flows show the example device; download works', async () => {
    const page = await html(request(app), '/help/recipes/lights');
    assert.match(page.text, /data-copy="#flow-json-lights"/);
    assert.match(page.text, /Lounge Lamp/);
    const file = await request(app).get('/help/flows/lights.json');
    assert.equal(file.status, 200);
    assert.match(file.headers['content-disposition'], /attachment; filename="?lights\.json"?/);
    assert.ok(Array.isArray(JSON.parse(file.text)));
    assert.equal((await request(app).get('/help/flows/..%2Fsecrets.json')).status, 404);
    assert.equal((await request(app).get('/help/flows/nope.json')).status, 404);
  });

  await t.test('signed in: flows use the person\'s own devices, safely, and never another person\'s', async () => {
    const user = await fixtures.createUser();
    const other = await fixtures.createUser();
    const mine = await fixtures.createDevice(user, { friendlyName: 'Desk Light', capabilities: ['PowerController', 'BrightnessController'] });
    await fixtures.createDevice(user, { friendlyName: 'Bad name!!' });
    const theirs = await fixtures.createDevice(other, { friendlyName: 'Their Lamp', capabilities: ['PowerController', 'BrightnessController'] });
    const agent = await fixtures.login(app, user);
    const page = await html(agent, '/help/recipes/lights');
    assert.equal(page.status, 200);
    assert.match(page.text, /Desk Light/);
    assert.doesNotMatch(page.text, /Their Lamp|Bad name!!/);
    assert.match(page.text, new RegExp(user.username));
    const file = await agent.get('/help/flows/lights.json?device=' + theirs.endpointId);
    const nodes = JSON.parse(file.text);
    const command = nodes.find((n) => n.type === 'alexa-smart-home-v3');
    assert.equal(String(command.device), String(mine.endpointId), 'falls back to their own device');
    assert.doesNotMatch(file.text, /Their Lamp/);
    const home = await html(agent, '/help');
    assert.match(home.text, /2 devices/);
    assert.match(home.text, /1 device needs review/);
  });

  await t.test('the old documentation path moves here, and help pages are in the sitemap', async () => {
    const res = await request(app).get('/docs');
    assert.equal(res.status, 301);
    assert.equal(res.headers.location, '/help');
    const map = await request(app).get('/sitemap.xml');
    assert.match(map.text, /\/help\/troubleshoot\/not-responding</);
  });

  await t.test('help search: "color" and "colour" find the same articles', () => {
    const helpSearch = require(path.join(SRC, 'interfaces', 'static', 'js', 'help-search'));
    const index = require(path.join(SRC, 'services', 'help')).searchIndex('en');
    const titles = (q) => helpSearch.search(index, q, 10).map((r) => r.entry.t);
    assert.ok(titles('colour').length > 0);
    assert.deepEqual(titles('color'), titles('colour'));
    assert.deepEqual(titles('color temperature'), titles('colour temperature'));
    assert.deepEqual(helpSearch.spellings('payload'), ['payload']);
  });
};
