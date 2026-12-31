'use strict';
// The language in the address (services/site-address.js,
// services/request-language.js): English (UK) at the site's own addresses,
// every other language under its code, the address deciding the page's
// language, a remembered choice moving people to their language, a link
// (never a switch) for the browser's language, the links for search
// engines, and nothing that lets a prefix reach the APIs or another site.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const htmlLang = (html) => (/<html lang="([^"]+)"/.exec(html) || [])[1];
const HOST = 'https://red.example.test';

module.exports = async (t, { app, fixtures, SRC }) => {
  const i18n = require(path.join(SRC, 'services', 'i18n'));
  const address = require(path.join(SRC, 'services', 'site-address'));
  const preview = require(path.join(SRC, 'services', 'preview'));
  const help = require(path.join(SRC, 'services', 'help'));
  const { SITE_ORIGIN, PASSWORD } = fixtures;
  const choose = (agent, lang, next) =>
    agent.post('/language').set('Origin', SITE_ORIGIN).type('form').send({ lang, next });
  const others = i18n.LANGUAGES.filter((l) => l.code !== 'en');

  await t.test('every language but English (UK) has its pages under its code', async () => {
    assert.equal(others.length, 16);
    for (const { code } of others) {
      const prefix = '/' + code.toLowerCase();
      for (const page of ['/', '/about', '/help', '/help/start', '/login', '/privacy']) {
        const url = prefix + (page === '/' ? '/' : page);
        const res = await request(app).get(url).set('Accept', 'text/html');
        assert.equal(res.status, 200, url);
        assert.equal(htmlLang(res.text), i18n.htmlLang(code), url);
      }
    }
    assert.equal(address.prefixFor('en'), '');
    assert.equal(address.prefixFor('es-MX'), '/es-mx');
    assert.equal(address.prefixFor('pt-BR'), '/pt-br');
  });

  await t.test('an address without a code is English (UK), whatever the browser says', async () => {
    for (const lang of ['de', 'ja', 'en-US', 'es-419']) {
      const res = await request(app).get('/about').set('Accept-Language', lang);
      assert.equal(res.status, 200, lang);
      assert.equal(htmlLang(res.text), 'en-GB', lang);
    }
  });

  await t.test('unknown codes, English with a code and non-pages under a code are not found', async () => {
    for (const url of ['/xx/about', '/en/about', '/en-gb/about', '/zh/', '/de/api/v1/devices', '/de/auth/start', '/DE/auth/exchange', '/de/admin/analytics', '/de/static/css/site.css', '/de/language', '/de/sitemap.xml', '/de/robots.txt', '/de/help/search-index.json', '/de/help/flows/zigbee2mqtt.json', '/de/de/about']) {
      const res = await request(app).get(url).set('Accept', 'text/html');
      assert.equal(res.status, 404, url);
    }
  });

  await t.test('a code in another letter case, or without its slash, moves permanently', async () => {
    const cases = [['/DE/about', '/de/about'], ['/Pt-BR/help?x=1', '/pt-br/help?x=1'], ['/de', '/de/'], ['/es-MX', '/es-mx/'], ['/EN-us/help/start', '/en-us/help/start']];
    for (const [from, to] of cases) {
      const res = await request(app).get(from);
      assert.equal(res.status, 301, from);
      assert.equal(res.headers.location, to, from);
    }
  });

  await t.test('a remembered choice moves an address without a code; the browser language never does', async () => {
    const chosen = await request(app).get('/help/start?x=1').set('Cookie', 'lang=fr');
    assert.equal(chosen.status, 302);
    assert.equal(chosen.headers.location, '/fr/help/start?x=1');
    assert.match(chosen.headers.vary || '', /Cookie/);
    assert.equal(chosen.headers['cache-control'], 'private, no-store');
    for (const [name, req] of [
      ['English chosen', request(app).get('/about').set('Cookie', 'lang=en')],
      ['browser only', request(app).get('/about').set('Accept-Language', 'fr')],
      ['a link on this site', request(app).get('/about').set('Cookie', 'lang=fr').set('Referer', SITE_ORIGIN + '/fr/about')],
      ['already there', request(app).get('/fr/about').set('Cookie', 'lang=de')],
    ]) {
      assert.equal((await req).status, 200, name);
    }
    const posted = await request(app).post('/lost-password').set('Origin', SITE_ORIGIN).set('Cookie', 'lang=fr').type('form').send({ email: 'nobody@example.test' });
    assert.equal(posted.status, 202, 'forms are never moved');
    // The account's language, signed in
    const user = await fixtures.createUser();
    await fixtures.Account.updateOne({ _id: user._id }, { $set: { language: 'ja' } });
    const agent = await fixtures.login(app, user);
    const moved = await agent.get('/my-account');
    assert.equal(moved.headers.location, '/ja/my-account');
  });

  await t.test('the browser\'s language: a link to this page in it, in it, and a way to close it', async () => {
    const page = await request(app).get('/about?x=1').set('Accept-Language', 'de-AT,de;q=0.9');
    const notice = /<aside class="lang-notice" aria-label="([^"]+)" lang="de">([\s\S]*?)<\/aside>/.exec(page.text);
    assert.ok(notice, 'the notice');
    assert.equal(notice[1], i18n.translator('de').t('language.label'));
    assert.ok(notice[2].includes('href="/de/about?x=1" hreflang="de"'));
    assert.ok(notice[2].includes(i18n.translator('de').t('languageNotice.link')));
    assert.match(notice[2], /<form method="post" action="\/language"[\s\S]*name="next" value="\/about\?x=1"[\s\S]*name="lang" value="en"/);
    // From another language's page: to the browser's
    const french = await request(app).get('/fr/help').set('Accept-Language', 'de');
    assert.ok(french.text.includes('href="/de/help" hreflang="de"'));
    // None for English, a page already in that language, or a choice made
    for (const [name, url, headers] of [
      ['English (US)', '/about', { 'Accept-Language': 'en-US,en;q=0.9' }],
      ['English (UK)', '/about', { 'Accept-Language': 'en-GB' }],
      ['a language the site lacks', '/about', { 'Accept-Language': 'ko' }],
      ['no browser language (search engines)', '/about', {}],
      ['the same language', '/de/about', { 'Accept-Language': 'de' }],
      ['a choice made', '/de/about', { 'Accept-Language': 'fr', Cookie: 'lang=de' }],
      ['English chosen', '/about', { 'Accept-Language': 'fr', Cookie: 'lang=en' }],
    ]) {
      const res = await request(app).get(url).set(headers);
      assert.equal(res.status, 200, name);
      assert.doesNotMatch(res.text, /class="lang-notice"/, name);
    }
    // Closing it keeps this page's language, and it stays closed
    const agent = request.agent(app);
    const closed = await choose(agent, 'en', '/about?x=1');
    assert.equal(closed.headers.location, '/about?x=1');
    const after = await agent.get('/about').set('Accept-Language', 'de');
    assert.equal(after.status, 200);
    assert.doesNotMatch(after.text, /class="lang-notice"/);
  });

  await t.test('the language menu goes to the same page in the chosen language', async () => {
    const page = await request(app).get('/de/help/start?x=1');
    assert.match(page.text, /<details class="lang-menu"[\s\S]*?name="next" value="\/de\/help\/start\?x=1"/);
    for (const [lang, next, location] of [
      ['fr', '/de/help/start?x=1', '/fr/help/start?x=1'],
      ['en', '/de/help/start', '/help/start'],
      ['pt-BR', '/', '/pt-br/'],
      ['de', '/auth/start?client_id=1', '/auth/start?client_id=1'],
      ['de', '/admin/analytics', '/admin/analytics'],
    ]) {
      const res = await choose(request(app), lang, next);
      assert.equal(res.headers.location, location, lang + ' ' + next);
    }
  });

  await t.test('no way out to another site through a language change or a code', async () => {
    for (const next of ['//evil.example', '/\\evil.example', '/de//evil.example', '/de/\\evil.example', '/%2F%2Fevil.example', 'https://evil.example/', '/de/%2F%2Fevil.example']) {
      for (const lang of ['fr', 'en']) {
        const res = await choose(request(app), lang, next);
        const location = res.headers.location;
        assert.ok(location.startsWith('/') && !location.startsWith('//') && !location.startsWith('/\\'), next + ' -> ' + location);
      }
    }
    for (const url of ['/DE//evil.example', '/de//evil.example', '/de/%2F%2Fevil.example', '/De/%5Cevil.example']) {
      const res = await request(app).get(url);
      assert.notEqual(res.status, 301, url);
      assert.notEqual(res.status, 302, url);
    }
    for (const bad of ['javascript:alert(1)', '/de/x\r\nSet-Cookie: a=b']) {
      assert.equal(address.swapLanguage(bad, 'fr'), bad, 'left as it is (refused later)');
    }
  });

  await t.test('pages for search engines: canonical and every language version', async () => {
    const links = (html) => [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map((m) => [m[1], m[2]]);
    const canonical = (html) => (/<link rel="canonical" href="([^"]+)">/.exec(html) || [])[1];
    const about = (await request(app).get('/about')).text;
    assert.equal(canonical(about), HOST + '/about');
    const all = links(about);
    assert.equal(all.length, 20, 'seventeen languages, and es, pt and x-default as catch-alls');
    const by = Object.fromEntries(all);
    assert.equal(by.en, HOST + '/about');
    assert.equal(by['x-default'], HOST + '/about');
    assert.equal(by['en-US'], HOST + '/en-us/about');
    assert.equal(by['es-ES'], HOST + '/es-es/about');
    assert.equal(by['es-MX'], HOST + '/es-mx/about');
    assert.equal(by.es, HOST + '/es-mx/about');
    assert.equal(by['pt-BR'], HOST + '/pt-br/about');
    assert.equal(by.pt, HOST + '/pt-br/about');
    assert.equal(by['pt-PT'], HOST + '/pt-pt/about');
    assert.equal(by.ja, HOST + '/ja/about');
    assert.equal(by['en-GB'], undefined, 'generic English');
    const deHelp = (await request(app).get('/de/help/')).text;
    assert.equal(canonical(deHelp), HOST + '/de/help', 'its own language, without the slash');
    assert.equal(links(deHelp).length, 20);
    // None on personal pages, links with a code, search results and errors
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    for (const [who, url] of [[agent, '/devices'], [agent, '/my-account'], [request(app), '/verify/abc'], [request(app), '/change-password/abc'], [request(app), '/help/search?q=lamp'], [request(app), '/help/no-such-section'], [request(app), '/de/no-such-page']]) {
      const html = (await who.get(url).set('Accept', 'text/html')).text;
      assert.equal(canonical(html), undefined, url);
      assert.equal(links(html).length, 0, url);
    }
  });

  await t.test('an article shown in English on another language\'s page points to the English one', async () => {
    const store = help.load();
    const kept = store.byLang.de['recipes/lights'];
    delete store.byLang.de['recipes/lights'];
    try {
      const html = (await request(app).get('/de/help/recipes/lights')).text;
      assert.match(html, /<link rel="canonical" href="https:\/\/red\.example\.test\/help\/recipes\/lights">/);
      assert.doesNotMatch(html, /rel="alternate" hreflang/);
      const english = (await request(app).get('/help/recipes/lights')).text;
      assert.doesNotMatch(english, /hreflang="de" href="[^"]*recipes\/lights"/, 'no German version listed');
      assert.match(english, /hreflang="fr" href="https:\/\/red\.example\.test\/fr\/help\/recipes\/lights"/);
    } finally {
      store.byLang.de['recipes/lights'] = kept;
    }
  });

  await t.test('the sitemap lists every language\'s address with its alternates', async () => {
    const res = await request(app).get('/sitemap.xml').buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks).toString('utf8')));
    });
    assert.equal(res.status, 200);
    const xml = res.body;
    assert.match(xml, /xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml"/);
    for (const loc of ['/', '/de/', '/about', '/es-mx/about', '/pt-br/help', '/en-us/tos', '/ja/help/start']) {
      assert.ok(xml.includes('<loc>' + HOST + loc + '</loc>'), loc);
    }
    assert.ok(xml.includes('<xhtml:link rel="alternate" hreflang="x-default" href="' + HOST + '/about"/>'));
    assert.ok(xml.includes('<xhtml:link rel="alternate" hreflang="es" href="' + HOST + '/es-mx/about"/>'));
    assert.ok(xml.includes('<xhtml:link rel="alternate" hreflang="pt" href="' + HOST + '/pt-br/about"/>'));
    assert.doesNotMatch(xml, /<loc>https:\/\/red\.example\.test(\/[a-z]{2}(-[a-z]{2})?)?\/(devices|my-account|admin|auth|api|verify\/|change-password)/);
  });

  await t.test('links in pages, articles, scripts and emails keep the language', async () => {
    const page = (await request(app).get('/de/help/start/first-device')).text;
    // A translation behind the English links to the English article on
    // purpose (hreflang="en"); every other link stays in German
    const article = page
      .slice(page.indexOf('<article'), page.indexOf('</article>'))
      .replace(/<a href="[^"]*" hreflang="en">/g, '');
    assert.match(article, /href="\/de\/help\//, 'article links');
    assert.doesNotMatch(article, /href="\/help\/(?!flows\/)/, 'no English page links in a German article');
    const header = page.slice(page.indexOf('<header'), page.indexOf('</header>'));
    assert.match(header, /href="\/de\/help"/);
    assert.match(header, /href="\/de\/login"/);
    assert.match(page, /id="site-text" data-base="\/de"/, 'for the scripts');
    const english = (await request(app).get('/help/start/first-device')).text;
    assert.match(english, /id="site-text" data-base=""/);
    const templates = require(path.join(SRC, 'services', 'email-templates'));
    const values = { brand: 'Brand', fqdn: 'red.example.test', username: 'someone', token: 'tok', uuid: 'uuid' };
    const de = templates.render('verifyEmail', values, i18n.translator('de'));
    assert.ok(de.html.includes(HOST + '/de/verify/tok') && de.text.includes(HOST + '/de/verify/tok'));
    assert.ok(de.html.includes(HOST + '/de/verify-resend'));
    const reset = templates.render('resetPassword', values, i18n.translator('pt-BR'));
    assert.ok(reset.text.includes(HOST + '/pt-br/change-password/uuid'));
    const en = templates.render('verifyEmail', values, i18n.translator('en'));
    assert.ok(en.text.includes(HOST + '/verify/tok'));
  });

  await t.test('forms answer in the language of the page they were sent from', async () => {
    const t = (lang) => i18n.translator(lang).t('api.resetMaybeSent', { email: 'nobody@example.test' });
    const send = (referer) => {
      const req = request(app).post('/lost-password').set('Origin', SITE_ORIGIN).set('Accept-Language', 'fr').type('form');
      if (referer) req.set('Referer', referer);
      return req.send({ email: 'nobody@example.test' });
    };
    assert.equal((await send(SITE_ORIGIN + '/de/lost-password')).text, t('de'));
    assert.equal((await send(SITE_ORIGIN + '/lost-password')).text, t('en'));
    assert.equal((await send()).text, t('en'), 'no page named: English, never the browser language alone');
    const chosen = await request(app).post('/lost-password').set('Origin', SITE_ORIGIN).set('Cookie', 'lang=fi').type('form').send({ email: 'nobody@example.test' });
    assert.equal(chosen.text, t('fi'), 'no page named: the language chosen');
    const prefixed = await request(app).post('/ja/lost-password').set('Origin', SITE_ORIGIN).type('form').send({ email: 'nobody@example.test' });
    assert.equal(prefixed.text, t('ja'));
    // Signing in on a German page comes back to German pages
    const user = await fixtures.createUser();
    const wrong = await request(app).post('/de/login').set('Origin', SITE_ORIGIN).type('form').send({ username: user.username, password: 'Wrong-Password-1' });
    assert.equal(wrong.headers.location, '/de/login');
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const right = await request(app).post('/de/login').set('Origin', SITE_ORIGIN).type('form').send({ username: user.username, password: PASSWORD });
    assert.equal(right.headers.location, '/de/devices');
  });

  await t.test('long runs of slashes are checked in linear time', async () => {
    const long = '/help' + '/'.repeat(200000) + 'x';
    let started = Date.now();
    for (const p of [long, '/de' + long, '/' + '/'.repeat(200000), '/about' + '/'.repeat(200000)]) {
      address.isIndexed(p);
      address.isPagePath(p);
      address.trimSlashes(p);
    }
    assert.ok(Date.now() - started < 200, 'checks: ' + (Date.now() - started) + ' ms');
    assert.equal(address.trimSlashes('/about///'), '/about');
    assert.equal(address.trimSlashes('///'), '/');
    assert.equal(address.isIndexed('/about/'), true);
    started = Date.now();
    const res = await request(app).get('/help' + '/'.repeat(7000) + 'x').set('Accept', 'text/html');
    assert.equal(res.status, 404);
    assert.ok(Date.now() - started < 2000, 'request: ' + (Date.now() - started) + ' ms');
  });

  await t.test('a code never lets an address reach the server paths in preview', () => {
    for (const p of ['/de/api/v1/devices', '/DE/auth/exchange', '/pt-br//api/ghome', '/de%2Fapi/v1', '/De/Auth/Exchange', '/xx/api']) {
      assert.equal(preview.isServerPath(p), true, p);
    }
    for (const p of ['/de/help', '/de/', '/about', '/de/auth', '/de/apis']) {
      assert.equal(preview.isServerPath(p), false, p);
    }
  });
};
