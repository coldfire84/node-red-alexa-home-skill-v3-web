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
    const address = require(path.join(SRC, 'services', 'site-address'));
  // A page at its address in a language (site-address.js)
  const html = (agent, url, lang) => agent.get(lang ? address.localPath(lang, url) : url).set('Accept', 'text/html');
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
    // How it works: the four set-up steps, then the command and its message
    const steps = [...res.text.matchAll(/<ol class="steps steps-4">([\s\S]*?)<\/ol>/g)][0][1];
    assert.deepEqual([...steps.matchAll(/<h3>([\s\S]*?)<\/h3>/g)].map((m) => m[1].replace(/<[^>]+>/g, '')), ['Create an account', 'Add your devices', 'Link Alexa or Google Home', 'Connect Node-RED']);
    assert.match(steps, /<h3><a href="\/new-user">Create an account<\/a><\/h3>/);
    assert.match(res.text, /<span class="example-then">Then say<\/span><q>Alexa, set Bedroom Light to 80%<\/q>/);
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

  await t.test('the landing page tells one story: no carousel, no hero cards or time stamps, no package name', async () => {
    for (const { code } of i18n.LANGUAGES) {
      const res = await html(request(app), '/', code);
      const main = res.text.slice(res.text.indexOf('<main'), res.text.indexOf('</main>'));
      // Sections in order: hero, where devices come from, Customisable devices, How it works, Get started
      const order = ['id="hero-h"', 'id="works-with"', 'id="devices"', 'id="how"', 'id="close-h"'].map((s) => main.indexOf(s));
      assert.ok(order.every((i, n) => i > 0 && (n === 0 || i > order[n - 1])), code + ' section order ' + order);
      // Removed: the day carousel, the hero voice and message cards, the
      // separate message section, the copyable package name and time stamps
      assert.doesNotMatch(main, /class="(rail|day-controls|moment|hero-cards|say-card|msg-card|same|install)"|id="(day|message)"/, code);
      assert.doesNotMatch(main, /node-red-contrib-alexa-smart-home/, code);
      assert.doesNotMatch(main, /\b\d{2}:\d{2}\b/, code + ': no time stamps');
      // One worked example: the spoken phrase and the message the node sends
      assert.equal(main.split('id="msgjson"').length - 1, 1, code);
      assert.match(main, /<figure class="example"[\s\S]*<q>[^<]+<\/q>/, code);
      // Customisable devices: example devices with their capabilities, and the type list
      assert.equal(main.split('<li class="type-row">').length - 1, 4, code);
      assert.equal(main.split('<span class="chip">').length - 1, 9, code + ': capability chips');
      assert.doesNotMatch(main, /\{\{|>landing\.[a-z]|>deviceForm\.[a-z]/, code);
    }
    const en = (await html(request(app), '/', 'en')).text;
    assert.match(en, /<h1 id="hero-h">Link your smart home to Alexa and Google Home<\/h1>/);
    assert.match(en, /<p class="lead"><span class="text-nowrap">Node-RED<\/span> is the bridge\./);
    assert.ok(en.includes('Alexa, set Bedroom Light to 80%'));
    assert.ok(en.includes('“Hey Google, set Bedroom Light to 80%” sends the same message.'));
    assert.match(en, /<h2 id="dev-h">Customisable devices<\/h2>/);
    assert.match(en, /<h2 id="close-h">Get started<\/h2>/);
    // Signed in, the buttons lead to My Devices instead of registering
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const mine = (await html(agent, '/')).text;
    assert.doesNotMatch(mine.slice(mine.indexOf('<main')), /href="\/new-user"/);
    assert.match(mine, /class="btn-pill btn-ink" href="\/devices"/);
    const de = (await html(request(app), '/', 'de')).text;
    assert.ok(de.includes('Schlafzimmerlicht') && de.includes('Haustür'));
  });

  await t.test('every landing message is used by a view, and no view names a missing one', () => {
    const en = i18n.readMessages('en');
    const views = [];
    const walk = (dir) => {
      for (const f of fs.readdirSync(dir)) {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (/\.(ejs|js)$/.test(f)) views.push(fs.readFileSync(p, 'utf8'));
      }
    };
    walk(path.join(SRC, 'interfaces'));
    const text = views.join('\n');
    const leaves = (o, p) => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? leaves(v, p + k + '.') : [p + k]));
    const unused = leaves(en.landing, 'landing.').filter((key) => {
      if (text.includes("'" + key + "'")) return false;
      // Keys built in a view, such as 'landing.types.' + type
      const parts = key.split('.');
      for (let i = parts.length - 1; i > 0; i--) if (text.includes("'" + parts.slice(0, i).join('.') + ".' +")) return false;
      return true;
    });
    assert.deepEqual(unused, []);
  });

  await t.test('photo credits: every photo is served from static, listed in image-credits.json and on /credits', async () => {
    const credits = JSON.parse(fs.readFileSync(path.join(SRC, 'content', 'image-credits.json'), 'utf8'));
    const list = Array.isArray(credits) ? credits : credits.images || Object.values(credits);
    assert.equal(list.length, 9);
    const page = await html(request(app), '/credits');
    assert.equal(page.status, 200);
    const photos = fs.readdirSync(path.join(STATIC, 'images', 'photos'));
    const en = i18n.readMessages('en');
    const label = (c) => en.landing.photos[c.key.replace(/-([a-z])/g, (m, ch) => ch.toUpperCase())];
    for (const c of list) {
      assert.ok(c.photographer && c.page && c.licence, c.key + ' credit fields');
      assert.ok(photos.some((f) => f.startsWith(c.key + '-')), c.key + ' file');
      // The credits page lists the photos the site shows; the ones kept for
      // later stay credited in the file but are left off the page
      if (c.shown === false) assert.ok(!page.text.includes(label(c)), c.key + ' not on /credits');
      else assert.ok(page.text.includes(c.photographer) && page.text.includes(label(c)), c.key + ' on /credits');
    }
    assert.deepEqual(list.filter((c) => c.shown === false).map((c) => c.key), ['evening', 'heating', 'door']);
    // Every photo file belongs to a credited photo
    for (const f of photos) assert.ok(list.some((c) => f.startsWith(c.key + '-')), f + ' is credited');
    for (const url of ['/', '/help']) {
      const page = await html(request(app), url);
      // Every address in src and srcset (each candidate), served from static
      for (const m of page.text.matchAll(/(?:src|srcset)="([^"]+)"/g)) {
        for (const candidate of m[1].split(',')) {
          const file = candidate.trim().split(' ')[0];
          if (!file.startsWith('/static/images/photos/')) continue;
          assert.ok(fs.existsSync(path.join(SRC, 'interfaces', file)), url + ' ' + file);
        }
      }
      // Each photo: an 800 px width, a size for its aspect ratio, and lazy
      // loading unless it is the page's main picture
      const imgs = [...page.text.matchAll(/<picture>[\s\S]*?<img ([^>]+)>/g)].map((m) => m[1]);
      assert.ok(imgs.length > 0, url + ' photos');
      for (const img of imgs) {
        assert.match(img, /-800\.jpg 800w/, url + ' 800 px fallback');
        assert.match(img, / width="\d+" height="\d+"/, url + ' width and height');
        assert.match(img, /fetchpriority="high"|loading="lazy"/, url + ' loading');
      }
      assert.equal(imgs.filter((i) => i.includes('fetchpriority="high"')).length, 1, url + ' one main picture');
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
    for (const m of page.text.matchAll(/<use href="\/static\/icons\.svg\?v=[0-9a-f]+#([\w-]+)"/g)) {
      assert.ok(sprite.text.includes('id="' + m[1] + '"'), 'icon ' + m[1]);
    }
  });

  await t.test('the icon sprite has a new address whenever its icons change', async () => {
    // A copy of the sprite kept by a browser or Cloudflare must never be used
    // for icons it does not have: the My Devices menu button once showed no
    // dots because a kept copy from before the dots icon was added was used.
    const icons = require(path.join(SRC, 'services', 'icons'));
    const text = fs.readFileSync(path.join(STATIC, 'icons.svg'));
    const hash = require('crypto').createHash('sha256').update(text).digest('hex').slice(0, 12);
    assert.equal(icons.URL, '/static/icons.svg?v=' + hash);
    assert.match(icons.icon('dots-three'), /<use href="\/static\/icons\.svg\?v=[0-9a-f]{12}#i-dots-three">/);
    // Every icon on a page points at the sprite's current address, and the
    // sprite served there has it
    const page = await html(request(app), '/');
    const uses = [...page.text.matchAll(/<use href="([^"#]+)#([\w-]+)"/g)];
    assert.ok(uses.length > 0, 'icons on the landing page');
    const res = await request(app)
      .get(icons.URL)
      .buffer(true)
      .parse((r, done) => {
        let body = '';
        r.setEncoding('utf8');
        r.on('data', (chunk) => (body += chunk));
        r.on('end', () => done(null, body));
      });
    assert.equal(res.status, 200);
    for (const [, url, id] of uses) {
      assert.equal(url, icons.URL, 'icon ' + id + ' address');
      assert.ok(res.body.includes('id="' + id + '"'), 'icon ' + id + ' in the served sprite');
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

  await t.test('no article shows a raw [[...]] or {{...}} placeholder, in any language, signed out or in', async () => {
    // Placeholders, not code such as a function returning [[...]]
    const RAW = /\[\[\s*[a-z]+(\|[^\]]*)?\]\]|\[\[(device|username|topic)|\{\{\s*[\w.]+\s*\}\}/i;
    const articleOf = (text) => {
      const start = text.indexOf('<article');
      return text.slice(start, text.indexOf('</article>', start)).replace(/<script\b[\s\S]*?<\/script>/gi, '');
    };
    const user = await fixtures.createUser();
    await fixtures.createDevice(user, { friendlyName: 'Desk Lamp', capabilities: ['PowerController', 'BrightnessController', 'ColorController'] });
    await fixtures.createDevice(user, { friendlyName: 'Study Blind', capabilities: ['RangeController'], displayCategories: ['INTERIOR_BLIND'] });
    const agent = await fixtures.login(app, user);
    const problems = [];
    for (const [lang, articles] of Object.entries(store.byLang)) {
      for (const a of Object.values(articles)) {
        if (RAW.test(a.html)) problems.push(lang + ' ' + a.url + ' (stored)');
        for (const who of [request(app), agent]) {
          const res = await html(who, a.url, lang);
          assert.equal(res.status, 200, lang + ' ' + a.url);
          const body = articleOf(res.text);
          const m = RAW.test(body) && body.match(new RegExp('.{0,40}(' + RAW.source + ').{0,40}', 'i'));
          if (m) problems.push(lang + ' ' + a.url + ': ' + m[0]);
        }
      }
    }
    assert.deepEqual([...new Set(problems)], []);
  });

  await t.test('articles name only a device that suits them, and otherwise keep their example name', async () => {
    const user = await fixtures.createUser();
    await fixtures.createDevice(user, { friendlyName: 'Bedroom Blinds', capabilities: ['RangeController'], displayCategories: ['INTERIOR_BLIND'] });
    await fixtures.createDevice(user, { friendlyName: 'Hall Bulb', capabilities: ['PowerController', 'ColorTemperatureController'] });
    const agent = await fixtures.login(app, user);
    const page = async (url) => (await html(agent, url)).text;
    // No light with brightness: the light articles keep their example lamp
    for (const url of ['/help/guides/home-assistant', '/help/guides/zigbee2mqtt', '/help/recipes/lights']) {
      const text = await page(url);
      assert.doesNotMatch(text, /Bedroom Blinds|Hall Bulb/, url);
      assert.match(text, /Lounge Lamp/, url);
    }
    // Colour words need a device with colour, not only shades of white
    assert.doesNotMatch(await page('/help/recipes/colour-lights'), /Hall Bulb<\/span>/);
    // The blinds recipe names the blind; the first flow names a device that turns on
    assert.match(await page('/help/recipes/blinds-and-fans'), /Bedroom Blinds<\/span>/);
    const first = await page('/help/start/first-flow');
    assert.match(first, /Hall Bulb<\/span>/);
    assert.doesNotMatch(first, /Bedroom Blinds<\/span>/);
    // A matching device is used, in the text and in the flow
    await fixtures.createDevice(user, { friendlyName: 'Reading Lamp', capabilities: ['PowerController', 'BrightnessController'] });
    const ha = await page('/help/guides/home-assistant');
    assert.match(ha, /Reading Lamp<\/span>/);
    assert.doesNotMatch(ha, /Bedroom Blinds/);
    const lights = await page('/help/recipes/lights');
    assert.match(lights, /Reading Lamp<\/span>/);
    assert.match(lights, /data-you="topic"[^>]*>reading-lamp</);
  });

  await t.test('the landing page offers the setup guide in plain words', async () => {
    const res = await html(request(app), '/');
    assert.match(res.text, />Read the setup guide</);
    assert.doesNotMatch(res.text, /Read Get started/);
  });
  await t.test('a username or device name with $ patterns shows as written in the articles', async () => {
    const user = await fixtures.createUser({ username: 'team$&ops$1$$', email: 'dollar-team@example.test' });
    await fixtures.createDevice(user, { friendlyName: 'Lamp $& $1 $$', capabilities: ['PowerController', 'BrightnessController'] });
    const agent = await fixtures.login(app, user);
    const install = (await html(agent, '/help/start/install-nodes')).text;
    assert.ok(install.includes('<strong class="help-you" translate="no">team$&amp;ops$1$$</strong>'), 'username kept');
    assert.doesNotMatch(install, /teamamp;ops/);
    // A name with "$" breaks the device rules, so the pages leave such a
    // device out; the filling in keeps one as written all the same
    const { parts } = require(path.join(SRC, 'routes', 'help'));
    const lights = store.byLang.en['recipes/lights'];
    const filled = parts(lights, { username: 'team$&ops$1$$' }, { friendlyName: 'Lamp $& $1 $$' }, {}).map((p) => p.html || '').join('');
    assert.ok(filled.includes('<span class="help-you" translate="no">Lamp $&amp; $1 $$</span>'), 'device name kept');
    assert.doesNotMatch(filled, /data-you="device"/);
  });

  await t.test('help search stays in the page\'s language; ?lang= moves to the language\'s address', async () => {
    const ja = await request(app).get('/help/search-index.json?lang=ja');
    assert.ok(ja.body.some((e) => e.l === 'ja'), 'the ja index');
    const en = await request(app).get('/help/search-index.json?lang=en');
    assert.equal(en.status, 200);
    assert.ok(en.body.length && en.body.every((e) => e.l === 'en'), 'English entries with ?lang=en');
    // The box searches the page's language, at that language's address
    const article = (await html(request(app), '/help/start/first-device', 'ja')).text;
    assert.match(article, /action="\/ja\/help\/search" method="get" data-help-search data-help-lang="ja"/);
    assert.doesNotMatch(article, /type="hidden" name="lang"/);
    const results = (await html(request(app), '/help/search?q=device', 'ja')).text;
    assert.match(results, /<html[^>]*lang="ja"/);
    assert.match(results, /class="help-result-title"/);
    assert.match(results, /href="\/ja\/help\/[a-z]+\/[a-z0-9-]+/);
    // The old ?lang= addresses move to the language's own address
    const old = await request(app).get('/help/start/first-device?lang=ja');
    assert.equal(old.status, 301);
    assert.equal(old.headers.location, '/ja/help/start/first-device');
    const english = await request(app).get('/ja/help/search?q=device&lang=en');
    assert.equal(english.status, 301);
    assert.equal(english.headers.location, '/help/search?q=device');
    const js = fs.readFileSync(path.join(STATIC, 'js', 'help.js'), 'utf8');
    assert.match(js, /search-index\.json' \+ \(pageLang \? '\?lang='/);
  });

  await t.test('as-you-type results start with no active option each time they are rebuilt', () => {
    const js = fs.readFileSync(path.join(STATIC, 'js', 'help.js'), 'utf8');
    const show = js.slice(js.indexOf('function show('), js.indexOf("box.innerHTML = ''"));
    assert.match(show, /active = -1;/);
    assert.match(show, /removeAttribute\('aria-activedescendant'\)/);
    assert.match(js, /e\.key === 'Enter' && active >= 0 && options\[active\]/);
  });

  await t.test('each device choice for a flow carries the picture description for that device', async () => {
    const { describe } = require(path.join(SRC, 'services', 'flow-picture'));
    const user = await fixtures.createUser();
    await fixtures.createDevice(user, { friendlyName: 'Porch Light', capabilities: ['PowerController', 'BrightnessController'] });
    await fixtures.createDevice(user, { friendlyName: 'Attic Lamp', capabilities: ['PowerController', 'BrightnessController'] });
    const agent = await fixtures.login(app, user);
    const text = (await html(agent, '/help/recipes/lights')).text;
    const options = [...text.matchAll(/<option value="[^"]*"[^>]*data-fp-desc="([^"]*)"[^>]*>([^<]*)<\/option>/g)];
    const names = options.map((m) => m[2]);
    assert.ok(names.includes('Porch Light') && names.includes('Attic Lamp'), names.join(', '));
    for (const [, desc, name] of options) {
      assert.ok(desc.includes(name), name + ' in its description');
      for (const other of names.filter((n) => n !== name)) assert.ok(!desc.includes(other), other + ' not in ' + name);
    }
    // The served picture describes the selected device the same way
    const served = text.match(/<desc id="fp-desc-[^"]*">([^<]*)<\/desc>/)[1];
    assert.equal(served, options.find((m) => /selected/.test(m[0]))[1]);
    assert.equal(typeof describe, 'function');
    const js = fs.readFileSync(path.join(STATIC, 'js', 'help.js'), 'utf8');
    assert.match(js, /data-fp-desc/);
  });

  await t.test('flow files are only the flows themselves', async () => {
    for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      assert.equal(help.flow(name), undefined, name);
      const res = await request(app).get('/help/flows/' + name + '.json');
      assert.equal(res.status, 404, name);
    }
    assert.equal((await request(app).get('/help/flows/lights.json')).status, 200);
  });
  await t.test('one picture of where devices come from, on the landing page, the help home and How it works', async () => {
    for (const url of ['/', '/help', '/help/start/how-it-works']) {
      const res = await html(request(app), url);
      const fig = res.text.slice(res.text.indexOf('<figure class="wf">'), res.text.indexOf('</figure>', res.text.indexOf('<figure class="wf">')));
      assert.ok(fig.length > 0, url + ': the picture');
      assert.equal((fig.match(/class="wf-node /g) || []).length, 8, url + ': eight nodes');
      assert.equal((fig.match(/<a class="wf-node /g) || []).length, 3, url + ': each source links to its guide');
      assert.match(fig, /<figcaption class="visually-hidden">/, url + ': a text description');
      assert.equal((fig.match(/<svg class="wf-wire [^"]*" [^>]*aria-hidden="true"/g) || []).length, 10, url + ': wires, hidden from screen readers');
    }
  });

  await t.test('My Devices: view and sort controls, and the data the page sorts by', async () => {
    const user = await fixtures.createUser();
    await fixtures.createDevice(user, { friendlyName: 'Desk Lamp', attributes: { roomHint: 'Office' } });
    await fixtures.createDevice(user, { friendlyName: 'Kettle', displayCategories: ['SMARTPLUG'], attributes: { roomHint: 'Kitchen' }, capabilities: ['PowerController', 'BrightnessController', 'ColorController', 'ColorTemperatureController'] });
    const agent = await fixtures.login(app, user);
    const page = (await html(agent, '/devices')).text;
    // A segmented Cards / List control of icons with names, Cards pressed
    // until the browser says otherwise
    assert.match(page, /<div class="seg seg-icons" role="group" aria-label="View" data-device-views>/);
    assert.match(page, /<button type="button" data-view="cards" aria-pressed="true" title="Cards">.*?<span class="vh">Cards<\/span><\/button>/);
    assert.match(page, /<button type="button" data-view="list" aria-pressed="false" title="List">.*?<span class="vh">List<\/span><\/button>/);
    // Type: one labelled select with a count for each type there is
    assert.match(page, /<label class="sort-pill type-pill" for="dev-type"><span>Type<\/span>/);
    const select = (id) => [...page.split('<select id="' + id + '"')[1].split('</select>')[0].matchAll(/<option value="([a-z]+)">([^<]*)<\/option>/g)].map((m) => m[1] + ':' + m[2]);
    assert.deepEqual(select('dev-type'), ['all:All (2)', 'lights:Lights (1)', 'plugs:Plugs and switches (1)']);
    // Sort: a labelled select, Room first
    assert.match(page, /<label class="sort-pill" for="dev-sort">/);
    assert.deepEqual(select('dev-sort').map((o) => o.split(':')[0]), ['room', 'name', 'type', 'newest']);
    // While filtered: how many are shown, and one way to clear the filters
    assert.match(page, /<p class="dev-count" data-device-count data-of="\{\{shown\}\} of 2 devices" hidden><span data-device-count-text><\/span> <button type="button" class="link-btn" data-device-clear>Clear filters<\/button><\/p>/);
    assert.doesNotMatch(page, /data-f=|class="filters"/);
    // One control a device: its name, the button that opens the Edit form,
    // with a hit area over the whole tile; no menu and no Delete on the tile
    assert.equal((page.match(/<h3 class="dev-name"><button type="button" class="dev-open" data-device-edit="[0-9a-f]{24}"/g) || []).length, 2);
    assert.doesNotMatch(page, /data-device-menu|class="row-menu"/);
    assert.match(page, /aria-label="Edit Kettle"><span id="dev-[0-9a-f]{24}" translate="no">Kettle<\/span><\/button><\/h3>/);
    // Delete is in the Edit form, at the start of its footer, in the danger
    // style: hidden until a device is edited, and it asks in the footer first
    const footer = page.split('<div class="modal-footer">')[1];
    assert.match(footer, /^\s*<div class="del-confirm" id="deviceDeleteConfirm" hidden><p id="deviceDeleteText" role="alert"><\/p>/);
    assert.match(footer, /<button type="button" class="btn btn-danger" id="deviceFormDelete" hidden>.*?<span>Delete<\/span><\/button>/s);
    assert.match(page, /\$\('#deviceFormDelete'\)\.attr\('data-device-delete', device\._id\)\.prop\('hidden', false\)/);
    assert.match(page, /\$\('#deviceFormDelete'\)\.prop\('hidden', true\)\.removeAttr\('data-device-delete'\)/);
    // Hover and press shade the tile as a menu item is shaded; keyboard focus
    // is a ring round the tile; no border marks a tile
    const css = fs.readFileSync(path.join(STATIC, 'css', 'site.css'), 'utf8');
    assert.match(css, /@media \(hover:hover\) and \(pointer:fine\)\{\.dev:hover\{background:var\(--well\)\}\}/);
    assert.match(css, /\.dev:has\(\.dev-open:active\)\{background:var\(--well\)\}/);
    assert.match(css, /\.dev-open:focus-visible::after\{outline:2px solid var\(--arrive\)/);
    assert.doesNotMatch(css, /\.dev:focus-within/);
    // The rooms note and the donation line are gone from this page
    assert.doesNotMatch(page, /paypal|Rooms come from/i);
    // Each device carries its name, room, type and when it was added
    const rows = [...page.matchAll(/<li data-k="[a-z]+" data-name="[^"]*" data-sort-name="([^"]*)" data-room="([^"]*)" data-type="([^"]*)" data-created="(\d+)">/g)];
    assert.equal(rows.length, 2);
    const kettle = rows.find((r) => r[1] === 'Kettle');
    assert.deepEqual(kettle.slice(2, 4), ['Kitchen', 'Smart plug / socket']);
    assert.ok(Math.abs(Number(kettle[4]) - Date.now() / 1000) < 600, 'created time from the ObjectId');
    // The one list used by the other orders, and the list's column names
    assert.match(page, /<section class="room room-flat" aria-labelledby="room-all" hidden data-device-flat>/);
    assert.match(page, /class="dev-list-head" aria-hidden="true"/);
    // Past two capabilities, the list shows a count; every name stays in the page
    assert.match(page, /<span class="chip cap-more" aria-hidden="true">\+2<\/span>/);
    // The stored view is applied by the header's theme script, before the page is drawn
    assert.match(page, /localStorage\.getItem\('site-devices-view'\) === 'list'\) root\.setAttribute\('data-devices-view', 'list'\)/);
    const js = fs.readFileSync(path.join(STATIC, 'js', 'site.js'), 'utf8');
    assert.match(js, /'site-devices-sort'/);
    assert.match(js, /client\.sortedBy/);
    // The type is kept in the address
    assert.match(js, /params\.set\('type', kind\)/);
    assert.equal((await html(agent, '/devices?type=lights')).status, 200);
    // Every language names the controls
    for (const { code } of i18n.LANGUAGES) {
      const res = await html(agent, '/devices', code);
      assert.equal(res.status, 200, code);
    }
  });

  await t.test('support: a footer link to About, a note on My Account', async () => {
    const about = (await html(request(app), '/about')).text;
    assert.match(about, /<h2 id="support">Support the service<\/h2>/);
    assert.match(about, /<li><a href="\/about#support">Support the service<\/a><\/li>/);
    const de = (await html(request(app), '/help', 'de')).text;
    assert.match(de, /<li><a href="\/de\/about#support">[^<]+<\/a><\/li>/);
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const account = (await html(agent, '/my-account')).text;
    assert.match(account, /<section class="account-card account-support" aria-labelledby="acc-support-h">/);
    assert.match(account, /href="https:\/\/www\.paypal\.com\/cgi-bin\/webscr\?cmd=_donations&amp;business=A2F2KF4GKKXT6&amp;currency_code=GBP&amp;source=url"/);
    assert.match(account, /href="https:\/\/github\.com\/sponsors\/coldfire84"/);
  });

  await t.test('the privacy notice: who runs the service, the contact address, no generator text', async () => {
    const page = (await html(request(app), '/privacy')).text;
    assert.match(page, /Chris Bradford is the controller/);
    assert.match(page, /<a href="mailto:privacy@cb-net\.co\.uk">privacy@cb-net\.co\.uk<\/a>/);
    // The effective date is set by the release; a dash until then
    const effective = require(path.join(SRC, 'services', 'privacy-notice')).effectiveDate();
    assert.match(page, effective ? /Effective date: \d{1,2} [A-Z][a-z]+ \d{4}/ : /Effective date: -/);
    assert.match(page, /<li>We delete accounts that have not been used for 1 year\. Before this, it was 2 years\./);
    assert.doesNotMatch(page, /freeprivacypolicy|Free Privacy Policy|postmaster@|Google Analytics/i);
    for (const h of ['Who we are', 'What we hold and why', 'Emails we send', 'Cookies and browser storage', 'Who else handles your data', 'Transfers outside the UK', 'How long we keep it', 'Your rights', 'Complaints', 'Age']) {
      assert.match(page, new RegExp('<h2 id="section-\\d+">' + h + '</h2>'), h);
    }
    // Tables name their columns for narrow screens, where rows stack
    assert.match(page, /<td data-label="Lawful basis">Contract \(to provide the service you signed up for\)<\/td>/);
    assert.match(page, /<h3>Unused accounts<\/h3>/);
    assert.match(page, /no account is deleted before 24 Dec 2027/);
    // Every language has the notice, with the English version linked
    for (const { code } of i18n.LANGUAGES) {
      const res = await html(request(app), '/privacy', code);
      assert.equal(res.status, 200, code);
      assert.match(res.text, /mailto:privacy@cb-net\.co\.uk/, code);
    }
  });

  await t.test('the site icon: new file names, every one served', async () => {
    const res = await html(request(app), '/about');
    const hrefs = [...res.text.matchAll(/<link rel="(?:icon|apple-touch-icon|manifest)" href="([^"]+)"/g)].map((m) => m[1]);
    // Static files at their version (services/assets.js)
    assert.deepEqual(hrefs.map((h) => h.replace(/\?v=[0-9a-f]{12}$/, '')), ['/static/favicon-v2-32.png', '/static/favicon-v2.svg', '/static/apple-touch-icon-v2.png', '/manifest-v2.webmanifest']);
    for (const href of hrefs.slice(0, 3)) assert.match(href, /\?v=[0-9a-f]{12}$/, href);
    for (const href of hrefs) assert.equal((await request(app).get(href)).status, 200, href);
    const manifest = JSON.parse((await request(app).get('/manifest-v2.webmanifest')).text);
    for (const i of manifest.icons) assert.equal((await request(app).get(i.src)).status, 200, i.src);
    assert.equal((await request(app).get('/favicon.ico')).status, 200);
  });
  // The declarations of every rule for a selector in site.css, in order
  const CSS = fs.readFileSync(path.join(STATIC, 'css', 'site.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = (selector) =>
    [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => m[1].split(',').map((s) => s.trim()).includes(selector))
      .map((m) => m[2]);
  const last = (selector, prop) => {
    let value = null;
    for (const body of rules(selector)) {
      for (const d of body.split(';')) {
        const i = d.indexOf(':');
        if (i > 0 && d.slice(0, i).trim() === prop) value = d.slice(i + 1).trim();
      }
    }
    return value;
  };

  await t.test('the landing photo fills the screen less a peek of the next section, under the usual header', async () => {
    // 100svh less --peek, and never shorter than its text (min-height, text in the flow)
    const peek = parseInt(last(':root', '--peek'), 10);
    assert.equal(peek, 80);
    assert.equal(last(':root', '--hero-h'), 'calc(100svh - var(--peek))');
    assert.equal(last('.hero-photo', 'min-height'), 'var(--hero-h)');
    assert.equal(last('.hero-photo', 'height'), 'auto');
    assert.equal(last('.hero', 'padding'), '0');
    // The next heading starts inside the peek, so its top shows
    assert.ok(parseInt(last('.hero+.section', 'padding-top'), 10) < peek);
    // The header over the photo is where the sticky header is on every other page
    assert.equal(last('.nav-slot', 'top'), 'var(--nav-top)');
    assert.equal(last('.nav-slot', 'position'), 'absolute');
    assert.match(last('.nav-sticky', 'padding'), /^var\(--nav-top\) /);
    const home = await html(request(app), '/');
    const about = await html(request(app), '/about');
    assert.match(home.text, /<header class="nav-slot">/);
    assert.match(about.text, /<header class="nav-sticky">/);
  });

  await t.test('each screen fetches the landing photo at the size it is drawn', async () => {
    const res = await html(request(app), '/');
    const picture = res.text.match(/<div class="hero-photo">[\s\S]*?(<picture>[\s\S]*?<\/picture>)/)[1];
    const attr = (tag, name) => (tag.match(new RegExp('\\s' + name + '="([^"]*)"')) || [])[1];
    const sources = [...picture.matchAll(/<source [^>]+>/g)].map((m) => m[0]);
    const peek = parseInt(last(':root', '--peek'), 10);
    // The media and sizes forms used here, worked out as a browser would
    const media = (q, v) => {
      if (!q) return true;
      const not = q.startsWith('not all and ');
      const m = q.replace('not all and ', '').match(/^\(max-aspect-ratio: (\d+)\/(\d+)\)$/);
      assert.ok(m, q);
      return (v.w / v.h <= m[1] / m[2]) !== not;
    };
    const size = (s, v) => {
      const m = s.match(/^max\(100vw, calc\((\d+)vh - (\d+)px\)\)$/);
      assert.ok(m, s);
      return Math.max(v.w, (m[1] / 100) * v.h - m[2]);
    };
    const pick = (srcset, sizes, v) => {
      const set = srcset.split(', ').map((c) => ({ url: c.split(' ')[0], w: parseInt(c.split(' ')[1], 10) })).sort((a, b) => a.w - b.w);
      const need = size(sizes, v) * v.dpr;
      return (set.find((c) => c.w >= need) || set[set.length - 1]).url;
    };
    const choose = (v) => {
      const s = sources.find((tag) => attr(tag, 'type') === 'image/avif' && media(attr(tag, 'media'), v));
      // sizes is the width the photo is drawn at: the window's width, or the
      // photo box's height (the window less the peek) times the crop's shape
      const img = picture.match(/<img [^>]+>/)[0];
      const shape = (attr(s, 'width') || attr(img, 'width')) / (attr(s, 'height') || attr(img, 'height'));
      assert.ok(Math.abs(size(attr(s, 'sizes'), v) - Math.max(v.w, (v.h - peek) * shape)) < 1, JSON.stringify(v));
      return pick(attr(s, 'srcset'), attr(s, 'sizes'), v);
    };
    const DIR = '/static/images/photos/';
    assert.equal(choose({ w: 390, h: 844, dpr: 3 }), DIR + 'hero-v2-portrait-1280.avif');
    assert.equal(choose({ w: 768, h: 1024, dpr: 2 }), DIR + 'hero-v2-portrait-1280.avif');
    assert.equal(choose({ w: 1440, h: 900, dpr: 1 }), DIR + 'hero-v2-1920.avif');
    // The preload asks for the same file: one link per crop, never both
    const links = [...res.text.matchAll(/<link rel="preload" as="image"[^>]+>/g)].map((m) => m[0]);
    assert.equal(links.length, 2);
    for (const v of [{ w: 390, h: 844, dpr: 3 }, { w: 768, h: 1024, dpr: 2 }, { w: 1440, h: 900, dpr: 1 }, { w: 844, h: 390, dpr: 3 }]) {
      const on = links.filter((l) => media(attr(l, 'media'), v));
      assert.equal(on.length, 1, JSON.stringify(v));
      assert.equal(pick(attr(on[0], 'imagesrcset'), attr(on[0], 'imagesizes'), v), choose(v), JSON.stringify(v));
    }
    // The JPEG fallback stays, and every file is on disk
    assert.match(picture, /<img src="\/static\/images\/photos\/hero-v2-1280\.jpg"/);
    assert.ok(sources.some((tag) => attr(tag, 'type') === 'image/jpeg'));
    for (const m of picture.matchAll(/(\/static\/images\/photos\/[^ ",]+)/g)) {
      assert.ok(fs.existsSync(path.join(STATIC, m[1].replace('/static/', ''))), m[1]);
    }
  });
};
