'use strict';
// The site's languages (services/i18n.js, services/request-language.js,
// routes/language.js): which language a request gets, the language menus,
// the account linking pages keeping the language through sign-in, and a
// pseudo-language run that finds any page text not taken from the message
// files.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { loaded, fromThisSite } = require('./52-sign-in-pages-load-only-this-site.test.js');
// (The language in the address itself: 63-language-addresses.test.js)

const ALEXA_REDIRECT = 'https://pitangui.amazon.com/api/skill/link/M2AAAAAAAAAAAA';
const GOOGLE_REDIRECT = 'https://oauth-redirect.googleusercontent.com/r/test-project';

const htmlLang = (html) => (/<html lang="([^"]+)" dir="([^"]+)">/.exec(html) || []).slice(1);
const unescapeHtml = (v) => v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#34;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
// The named fields of the linking page's sign-in form, as a browser sends them
function formFields(html) {
  const form = /<form action="\/auth\/finish" method="post">([\s\S]*?)<\/form>/.exec(html)[1];
  const fields = {};
  for (const m of form.matchAll(/<input\b[^>]*>/g)) {
    const name = /\sname="([^"]*)"/.exec(m[0]);
    const value = /\svalue="([^"]*)"/.exec(m[0]);
    if (name) fields[name[1]] = value ? unescapeHtml(value[1]) : '';
  }
  return fields;
}
const cookieOf = (res) => (res.headers['set-cookie'] || []).find((c) => c.startsWith('lang='));

module.exports = async (t, { app, fixtures, SRC }) => {
  const i18n = require(path.join(SRC, 'services', 'i18n'));
  const { SITE_ORIGIN, OTHER_ORIGIN, PASSWORD } = fixtures;
  const choose = (agent, lang, next) =>
    agent.post('/language').set('Origin', SITE_ORIGIN).type('form').send({ lang, next });

  await t.test('Accept-Language: regional to base, base to regional, by weight', () => {
    const cases = [
      ['de-AT,de;q=0.9,en;q=0.8', 'de'],
      ['fr-CA', 'fr'],
      ['en-GB', 'en'],
      ['en', 'en'],
      ['en-US', 'en-US'],
      ['en-us,en;q=0.9', 'en-US'],
      ['en-CA', 'en'],
      ['en-AU', 'en'],
      ['en-US;q=0, en-GB', 'en'],
      ['es', 'es-ES'],
      ['es-ES', 'es-ES'],
      ['es-MX', 'es-MX'],
      ['es-419', 'es-MX'],
      ['es-AR', 'es-MX'],
      ['es-US', 'es-MX'],
      ['pt', 'pt-BR'],
      ['pt-BR', 'pt-BR'],
      ['pt-PT', 'pt-PT'],
      ['pt-AO', 'pt-PT'],
      ['no', 'nb'],
      ['nn-NO', 'nb'],
      ['nb-NO', 'nb'],
      ['sv-FI', 'sv'],
      ['ja-JP', 'ja'],
      ['zh-CN, fi;q=0.5', 'fi'],
      ['en;q=0.2, lt;q=0.9, lv;q=0.5', 'lt'],
      ['en-US;q=0, da;q=0.1', 'da'],
      ['PL', 'pl'],
      ['it-IT', 'it'],
      ['zh-Hant-TW', undefined],
      ['*', undefined],
      ['', undefined],
      ['not a header;;;', undefined],
      // Malformed weights make a range invalid, not preferred
      ['de;q=bogus, fr;q=0.9', 'fr'],
      ['de;q=2, fr;q=0.9', 'fr'],
      ['de;q=0.0000, fr;q=0.9', 'fr'],
      ['de;q=1.000, fr', 'de'],
      // q=0 rules a language out, also when another range would reach it
      ['es-MX;q=0, es-AR, en;q=0.8', 'en'],
      ['de;q=0, de-AT', undefined],
      ['es;q=0, es-AR, fr;q=0.8', 'fr'],
      ['pt;q=0, pt-AO, fr;q=0.8', 'fr'],
      ['no;q=0, nn, fr;q=0.8', 'fr'],
      // a range with a broken parameter is ignored
      ['de;q, fr;q=0.9', 'fr'],
      ['de;broken, fr;q=0.9', 'fr'],
      ['de;q=0;q=1, fr;q=0.9', 'fr'],
      ['de;q = 1, fr;q=0.9', 'fr'],
    ];
    for (const [header, expected] of cases) assert.equal(i18n.negotiate(header), expected, header);
  });

  await t.test('the order: account, then this browser, then Accept-Language, then English', () => {
    assert.deepEqual(i18n.resolve({ saved: 'fi', chosen: 'de', acceptLanguage: 'fr' }), { locale: 'fi', source: 'account' });
    assert.deepEqual(i18n.resolve({ chosen: 'de', acceptLanguage: 'fr' }), { locale: 'de', source: 'cookie' });
    assert.deepEqual(i18n.resolve({ chosen: 'xx', acceptLanguage: 'fr' }), { locale: 'fr', source: 'browser' });
    assert.deepEqual(i18n.resolve({ saved: 'nope', acceptLanguage: 'zh' }), { locale: 'en', source: 'default' });
    assert.equal(i18n.supported('PT-br'), 'pt-BR', 'codes in any case');
  });

  await t.test('seventeen languages (two Englishes), each named in its own language; no flags', async () => {
    assert.equal(i18n.LANGUAGES.length, 17);
    const names = Object.fromEntries(i18n.LANGUAGES.map((l) => [l.code, l.name]));
    assert.equal(names.ja, '日本語');
    assert.equal(names.en, 'English (UK)');
    assert.equal(names['en-US'], 'English (US)');
    assert.equal(names.fi, 'Suomi');
    assert.equal(names['nb'], 'Norsk bokmål');
    const html = (await request(app).get('/about')).text;
    const menu = html.slice(html.indexOf('<details class="lang-menu"'), html.indexOf('</details>'));
    const items = [...menu.matchAll(/name="lang" value="([^"]+)" lang="([^"]+)"[^>]*>\s*<span>([^<]+)<\/span>/g)];
    assert.equal(items.length, 17);
    for (const m of items) {
      assert.equal(m[1], m[2], 'each name marked with its language');
      assert.equal(m[3], names[m[1]]);
    }
    assert.match(menu, /value="en" lang="en" class="dropdown-item lang-menu-item active" aria-current="true"/);
    assert.equal((menu.match(/aria-current="true"/g) || []).length, 1, 'one current language');
    assert.doesNotMatch(html, /class="flag|flags\.css|gTranslate/);
    // The footer has the same menu, with its own ids, opening upwards
    const footer = html.slice(html.indexOf('<footer'));
    assert.match(footer, /<details class="lang-menu lang-menu-foot" data-lang-menu>/);
    assert.equal((footer.match(/name="lang" value=/g) || []).length, 17);
    assert.match(footer, /id="foot-lang-heading"/);
    assert.match(footer, /value="en" lang="en" class="dropdown-item lang-menu-item active" aria-current="true"/);
  });

  await t.test('pages: html lang and dir, Content-Language and Vary: Accept-Language', async () => {
    const res = await request(app).get('/fi/login').set('Accept-Language', 'de');
    assert.deepEqual(htmlLang(res.text), ['fi', 'ltr'], 'the address decides');
    assert.equal(res.headers['content-language'], 'fi');
    assert.match(res.headers.vary || '', /Accept-Language/i);
    assert.match(res.headers.vary || '', /Cookie/i, 'the lang cookie changes the page too');
    const plain = await request(app).get('/login').set('Accept-Language', 'fi-FI,fi;q=0.9');
    assert.deepEqual(htmlLang(plain.text), ['en-GB', 'ltr'], 'UK English at an address without a language');
    const notFound = await request(app).get('/ja/no-such-page').set('Accept', 'text/html').set('Accept-Language', 'de');
    assert.equal(notFound.status, 404);
    assert.deepEqual(htmlLang(notFound.text), ['ja', 'ltr'], 'error pages too');
    const plainNotFound = await request(app).get('/no-such-page').set('Accept', 'text/html').set('Accept-Language', 'ja');
    assert.deepEqual(htmlLang(plainNotFound.text), ['en-GB', 'ltr']);
  });

  await t.test('calls from servers stay English, with no language headers', async () => {
    const res = await request(app).get('/api/v1/devices').set('Accept-Language', 'de');
    assert.equal(res.headers['content-language'], undefined);
  });

  await t.test('the admin pages stay English, header included', async () => {
    const admin = await fixtures.createUser();
    await fixtures.Account.updateOne({ _id: admin._id }, { $set: { admin: true } });
    const agent = await fixtures.login(app, admin);
    const res = await agent.get('/admin/resend').set('Accept-Language', 'de');
    assert.equal(res.status, 200);
    assert.deepEqual(htmlLang(res.text), ['en-GB', 'ltr']);
    assert.equal(res.headers['content-language'], 'en-GB');
  });

  await t.test('the language menu: a cookie for a year, back to the page, only to this site', async () => {
    const agent = request.agent(app);
    const res = await choose(agent, 'de', '/about?x=1');
    assert.equal(res.status, 303);
    assert.equal(res.headers.location, '/de/about?x=1', 'back to the page in the new language');
    const cookie = cookieOf(res);
    assert.match(cookie, /^lang=de;/);
    assert.match(cookie, /Max-Age=31536000/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    const plain = await agent.get('/about').set('Accept-Language', 'fr');
    assert.equal(plain.status, 302, 'the choice moves a page without a language to its own');
    assert.equal(plain.headers.location, '/de/about');
    const page = await agent.get('/de/about').set('Accept-Language', 'fr');
    assert.deepEqual(htmlLang(page.text), ['de', 'ltr']);
    const back = await choose(agent, 'en', '/de/about');
    assert.equal(back.headers.location, '/about', 'English (UK): no prefix');
    for (const next of ['https://other-site.example/', '//other-site.example/x', '/\\other', 'javascript:alert(1)']) {
      const away = await choose(request(app), 'fr', next);
      assert.equal(away.headers.location, '/fr/', next + ': home, in the language chosen');
    }
    const unknown = await choose(request(app), 'xx', '/about');
    assert.equal(unknown.headers.location, '/about');
    assert.equal(cookieOf(unknown), undefined, 'no cookie for a language we do not have');
    const empty = await request(app).post('/language').set('Origin', SITE_ORIGIN);
    assert.equal(empty.status, 303, 'no body: back home');
    assert.equal(empty.headers.location, '/');
    const foreign = await request(app).post('/language').set('Origin', OTHER_ORIGIN).type('form').send({ lang: 'de', next: '/' });
    assert.equal(foreign.status, 403, 'another site cannot change it');
  });

  await t.test('signed in: the choice is saved on the account and follows the person', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    await choose(agent, 'sv', '/devices');
    assert.equal((await fixtures.Account.findById(user._id)).language, 'sv');
    const changedSignedIn = await agent.post('/language').set('Origin', SITE_ORIGIN).type('form').send({ lang: 'fi', next: '/devices' });
    assert.match((changedSignedIn.headers['set-cookie'] || []).join('\n'), /lang_new=;/, 'no pending choice is left when signed in');
    assert.equal((await fixtures.Account.findById(user._id)).language, 'fi');
    await choose(agent, 'sv', '/devices');
    // Another browser, with no choice made, that says French
    const other = request.agent(app);
    const signIn = await other.post('/login').set('Origin', SITE_ORIGIN).set('Accept-Language', 'fr').type('form').send({ username: user.username, password: PASSWORD });
    assert.equal(signIn.status, 302);
    assert.match(cookieOf(signIn), /^lang=sv;/, 'the account language is kept in this browser too');
    assert.equal(signIn.headers.location, '/devices', 'signed in from a page without a language');
    const moved = await other.get('/devices').set('Accept-Language', 'fr');
    assert.equal(moved.headers.location, '/sv/devices', 'the account language moves the person to its pages');
    const page = await other.get('/sv/devices').set('Accept-Language', 'fr');
    assert.deepEqual(htmlLang(page.text), ['sv', 'ltr']);
  });

  await t.test('signing in after choosing a language: the latest choice wins', async () => {
    const user = await fixtures.createUser();
    await fixtures.Account.updateOne({ _id: user._id }, { $set: { language: 'sv' } });
    const browser = request.agent(app);
    await choose(browser, 'da', '/login');
    const signIn = await browser.post('/login').set('Origin', SITE_ORIGIN).type('form').send({ username: user.username, password: PASSWORD });
    assert.equal(cookieOf(signIn), undefined, 'the choice in this browser stays');
    assert.equal((await fixtures.Account.findById(user._id)).language, 'da', 'saved before the redirect');
    assert.match((signIn.headers['set-cookie'] || []).join('\n'), /lang_new=;/, 'the pending choice is used up');
    assert.deepEqual(htmlLang((await browser.get('/da/devices')).text), ['da', 'ltr']);
  });

  await t.test('signing in saves a language chosen before, when the account has none', async () => {
    const user = await fixtures.createUser();
    const agent = request.agent(app);
    await choose(agent, 'pl', '/login');
    await agent.post('/login').set('Origin', SITE_ORIGIN).type('form').send({ username: user.username, password: PASSWORD });
    assert.equal((await fixtures.Account.findById(user._id)).language, 'pl', 'saved before the redirect');
  });

  await t.test('an old choice in a browser does not overwrite the account language', async () => {
    const user = await fixtures.createUser();
    await fixtures.Account.updateOne({ _id: user._id }, { $set: { language: 'sv' } });
    // A lang cookie from long ago, no choice made in this browser session
    const signIn = await request(app).post('/login').set('Origin', SITE_ORIGIN).set('Cookie', 'lang=de').type('form').send({ username: user.username, password: PASSWORD });
    assert.equal(signIn.status, 302);
    assert.match(cookieOf(signIn), /^lang=sv;/);
    assert.equal((await fixtures.Account.findById(user._id)).language, 'sv');
  });

  // Account linking as the Alexa and Google apps start it without a locale
  // parameter (Amazon documents none; Google's user_locale is optional and
  // tested below): the language from Accept-Language
  for (const [platform, domain, redirect, acceptLanguage, chosen] of [
    ['Alexa', 'pitangui.amazon.com', ALEXA_REDIRECT, 'ja-JP,ja;q=0.9', 'de'],
    ['Google', 'oauth-redirect.googleusercontent.com', GOOGLE_REDIRECT, 'fr-FR,fr;q=0.9,en;q=0.5', 'pt-PT'],
    // The other Alexa regions, and a browser language the site does not have
    ['Alexa (Europe)', 'layla.amazon.com', 'https://layla.amazon.com/api/skill/link/M2AAAAAAAAAAAA', 'it-IT,it;q=0.9', 'fi'],
    ['Alexa (Far East)', 'alexa.amazon.co.jp', 'https://alexa.amazon.co.jp/api/skill/link/M2AAAAAAAAAAAA', 'ko-KR,ko;q=0.9', 'ja'],
  ]) {
    await t.test(platform + ' linking: in the app\'s language, a change stays in the flow, through sign-in', async () => {
      const user = await fixtures.createUser();
      const application = await fixtures.createApplication(domain);
      // A long opaque state (over 2,000 characters) and PKCE, as a client may send
      const state = 'st-' + platform + '-' + 'aZ09_-.~'.repeat(300) + "-+/=&%?#'\"<>";
      const start =
        '/auth/start?client_id=' + application.oauth_id +
        // as a browser sends it: ' is percent-encoded in a query too
        '&response_type=code&scope=access_devices&state=' + encodeURIComponent(state).replace(/'/g, '%27') +
        '&redirect_uri=' + encodeURIComponent(redirect) +
        '&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=S256';
      const browser = request.agent(app);
      const first = await browser.get(start).set('Accept-Language', acceptLanguage);
      assert.equal(first.status, 200);
      assert.deepEqual(htmlLang(first.text), [i18n.htmlLang(i18n.resolve({ acceptLanguage }).locale), 'ltr']);
      assert.equal(first.headers['cache-control'], 'private, no-store');
      // Nothing from other sites, and the page works without JavaScript:
      // the sign-in form and the language menu are plain forms
      assert.ok(loaded(first.text).every(fromThisSite), loaded(first.text).filter((u) => !fromThisSite(u)).join(', '));
      assert.match(first.text, /<form action="\/auth\/finish" method="post">/);
      const next = unescapeHtml(/<details class="lang-menu"[\s\S]*?name="next" value="([^"]+)"/.exec(first.text)[1]);
      assert.equal(next, start, 'the menu comes back to this request');
      // Change the language in place
      const changed = await choose(browser, chosen, next).set('Accept-Language', acceptLanguage);
      assert.equal(changed.status, 303);
      assert.equal(changed.headers.location, start);
      const again = await browser.get(start).set('Accept-Language', acceptLanguage);
      assert.equal(again.status, 200);
      assert.deepEqual(htmlLang(again.text), [chosen, 'ltr']);
      // The sign-in form's own fields, as a browser would send them
      const form = formFields(again.text);
      assert.equal(form.auth_url, start, 'the form carries the whole request back');
      // A wrong password comes back to the same request, still in that language
      const wrong = await browser.post('/auth/finish').set('Origin', SITE_ORIGIN).set('Accept-Language', acceptLanguage).type('form')
        .send(Object.assign({}, form, { username: user.username, password: 'Wrong-Password-1' }));
      assert.equal(wrong.status, 302);
      assert.equal(wrong.headers.location, start);
      const retry = await browser.get(start).set('Accept-Language', acceptLanguage);
      assert.deepEqual(htmlLang(retry.text), [chosen, 'ltr']);
      const message = i18n.translator(chosen).t('linking.signInFailed');
      assert.ok(retry.text.includes(message.replace(/'/g, '&#39;')), 'the error in the chosen language');
      // Then the right password finishes the link (after the short wait the
      // account's attempt limit asks for after a wrong password)
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const done = await browser.post('/auth/finish').set('Origin', SITE_ORIGIN).type('form')
        .send(Object.assign({}, formFields(retry.text), { username: user.username, password: PASSWORD }));
      assert.equal(done.status, 302);
      const back = new URL(done.headers.location);
      assert.equal(back.origin + back.pathname, redirect);
      assert.equal(back.searchParams.get('state'), state);
      assert.ok(back.searchParams.get('code'));
    });
  }

  await t.test('the policies link to their English version, which shows in English', async () => {
    for (const page of ['/privacy', '/tos']) {
      const translated = await request(app).get('/it' + page);
      assert.deepEqual(htmlLang(translated.text), ['it', 'ltr']);
      assert.match(translated.text, /class="alert alert-secondary legal-translation" role="note"/);
      assert.ok(translated.text.includes('href="' + page + '" lang="en" hreflang="en"'), 'to the English address');
      const english = await request(app).get(page).set('Accept-Language', 'it');
      assert.deepEqual(htmlLang(english.text), ['en-GB', 'ltr']);
      assert.doesNotMatch(english.text, /legal-translation/, 'no notice on the English version');
      assert.match(english.text, new RegExp('name="next" value="' + page + '"'), 'a language change from there shows the new choice');
    }
  });

  await t.test('the privacy policy keeps its address out of the message files', () => {
    for (const file of fs.readdirSync(i18n.LOCALES_DIR).filter((f) => f.endsWith('.json'))) {
      assert.doesNotMatch(fs.readFileSync(path.join(i18n.LOCALES_DIR, file), 'utf8'), /@[a-z0-9-]+\.[a-z]/i, file);
    }
  });

  await t.test('every message a view or script names is in the English messages', () => {
    const en = i18n.readMessages('en');
    const has = (key) => {
      const v = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), en);
      if (v !== undefined) return true;
      const parts = key.split('.');
      const last = parts.pop();
      const parent = parts.reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), en);
      return Boolean(parent && Object.keys(parent).some((k) => k.startsWith(last + '_')));
    };
    const files = [];
    const walk = (dir) => {
      for (const f of fs.readdirSync(dir)) {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (/\.(ejs|js)$/.test(f)) files.push(p);
      }
    };
    walk(path.join(SRC, 'interfaces'));
    walk(path.join(SRC, 'routes'));
    walk(path.join(SRC, 'server'));
    const missing = [];
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      for (const m of text.matchAll(/\b(?:t|tHtml|siteText\.t|say|req\.t|mailText\.t)\(\s*'([a-zA-Z][\w.]*\w)'/g)) {
        if (!has(m[1])) missing.push(path.relative(SRC, file) + ': ' + m[1]);
      }
    }
    assert.equal(missing.join('\n'), '');
  });

  // The pseudo-language (tests only): every message marked ⟦…⟧ and accented.
  // Any text on a page without the mark was not taken from the messages.
  await t.test('pseudo-language: no page text outside the message files', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user, { friendlyName: 'Hall Lamp', description: 'Lamp by the door' });
    await fixtures.createDevice(user, { friendlyName: 'Lamp with a problem!!', description: 'Saved before the checks' });
    const agent = await fixtures.login(app, user);
    await choose(agent, i18n.PSEUDO, '/');
    const address = require(path.join(SRC, 'services', 'site-address'));
    const application = await fixtures.createApplication('pitangui.amazon.com');
    const linking = '/auth/start?client_id=' + application.oauth_id + '&response_type=code&scope=access_devices&state=p&redirect_uri=' + encodeURIComponent(ALEXA_REDIRECT);
    const visitor = request.agent(app);
    await choose(visitor, i18n.PSEUDO, '/');
    const pages = [
      [visitor, '/'], [visitor, '/about'], [visitor, '/privacy'], [visitor, '/tos'], [visitor, '/login'],
      [visitor, '/new-user'], [visitor, '/lost-password'], [visitor, '/verify'], [visitor, '/verify-resend'],
      [visitor, '/change-password'], [visitor, linking], [visitor, '/en-xa/no-such-page'],
      [visitor, '/help'],
      [agent, '/devices'], [agent, '/my-account'], [agent, '/change-password'], [agent, linking],
    ];
    const allowed = new Set([
      process.env.BRAND, user.username, user.email, 'Hall Lamp', 'Lamp by the door', 'Lamp with a problem!!', 'Saved before the checks', String(device._id),
      'Alexa', 'Google', 'EN', 'Brightness', 'ColorSetting', 'ContactSensor', 'MotionSensor', 'OnOff', 'Scene', 'TemperatureSetting',
      'http://www.apache.org/licenses/LICENSE-2.0',
      // The privacy contact address, kept out of the message files
      'privacy@cb-net.co.uk',
      // The home page's code example, and the photographers' names
      'msg', '.command', '=', '"SetBrightness"', '.payload', 'Node-RED',
      ...require(path.join(SRC, 'content', 'image-credits.json')).images.map((c) => c.photographer),
      // Help articles are content, not messages: the help home lists their titles
      ...Object.values(require(path.join(SRC, 'services', 'help')).load().english).map((a) => a.title.replace(/"/g, '&#34;')),
      ...i18n.LANGUAGES.map((l) => l.name),
      ...i18n.LANGUAGES.map((l) => l.code.split('-')[0].toUpperCase()),
    ]);
    const problems = [];
    for (const [who, page] of pages) {
      // Each page at the pseudo-language's address
      const url = address.localPath(i18n.PSEUDO, page);
      const res = await who.get(url).set('Accept', 'text/html');
      assert.ok(res.status === 200 || res.status === 404, url + ' ' + res.status);
      const html = res.text
        .replace(/<script\b[\s\S]*?<\/script>/gi, '')
        .replace(/<style\b[\s\S]*?<\/style>/gi, '')
        .replace(/<svg\b[\s\S]*?<\/svg>/gi, '')
        // Code and product names marked not to translate (msg.command, Node-RED's own labels)
        .replace(/<(pre|dl|code|div|span|b)\b[^>]*translate="no"[^>]*>[\s\S]*?<\/\1>/gi, '')
        .replace(/<!--[\s\S]*?-->/g, '')
        // Country names: the runtime's, in the page's language
        // (services/countries.js), not the message files'
        .replace(/<option value="[A-Z]{2}"( selected)?>[^<]*<\/option>/g, '')
        .replace(/<title>[^<]*<\/title>/, (m) => m.replace(' | ' + process.env.BRAND, ''));
      const texts = [];
      for (const m of html.matchAll(/>([^<]+)</g)) texts.push(m[1]);
      for (const m of html.matchAll(/\s(?:title|alt|placeholder|aria-label)="([^"]*)"/g)) texts.push(m[1]);
      for (const m of html.matchAll(/<input[^>]*type="submit"[^>]*value="([^"]*)"/g)) texts.push(m[1]);
      for (const raw of texts) {
        const text = raw.replace(/&nbsp;|&times;|&amp;|&#39;|&quot;/g, ' ').replace(/\s+/g, ' ').trim();
        // Inside a message with markup, the parts between tags carry the
        // accents only
        if (!text || /[⟦⟧åçéîñöüýÅÉÎÖÜ]/.test(text) || allowed.has(text)) continue;
        if (/^[\d\s.,:;·|()*%/#+\-–—!?]*$/.test(text)) continue;
        if (/^https?:\/\/\S+$/.test(text)) continue;
        problems.push(url + ': ' + text);
      }
    }
    assert.equal([...new Set(problems)].join('\n'), '');
  });

  await t.test('pseudo-language: emails and server messages come from the messages too', async () => {
    const templates = require(path.join(SRC, 'services', 'email-templates'));
    const text = i18n.translator(i18n.PSEUDO);
    for (const [kind, uuid] of [['verifyEmail', 'uuid'], ['resetPassword', 'uuid'], ['existingAccount', 'uuid'], ['existingAccount', null], ['resetHelp', null]]) {
      const mail = templates.render(kind, { brand: 'Brand', fqdn: 'red.example.test', username: 'someone', token: 'tok', uuid, contact: 'help@example.test' }, text);
      for (const line of mail.text.split('\n').map((l) => l.trim()).filter(Boolean)) {
        if (/^https:\/\/\S+$/.test(line)) continue;
        assert.ok(line.includes('⟦'), kind + ': ' + line);
      }
      assert.match(mail.html, /<html lang="en-GB">/);
    }
    const agent = request.agent(app);
    await choose(agent, i18n.PSEUDO, '/');
    const res = await agent.post('/lost-password').set('Origin', SITE_ORIGIN).type('form').send({ email: 'nobody@example.test' });
    assert.equal(res.status, 202);
    assert.match(res.text, /^⟦.*⟧$/);
    assert.match(res.headers['content-type'], /^text\/plain/, 'plain text, never HTML');
  });

  await t.test('the English version of a policy: ?lang=en moves to its address, and the menu comes back there', async () => {
    for (const page of ['/privacy/', '/tos/']) {
      const old = await request(app).get('/de' + page + '?lang=en');
      assert.equal(old.status, 301, page);
      assert.equal(old.headers.location, page);
      const res = await request(app).get(page).set('Accept-Language', 'de');
      assert.equal(res.status, 200, page);
      assert.deepEqual(htmlLang(res.text), ['en-GB', 'ltr']);
      const next = unescapeHtml(/<details class="lang-menu"[\s\S]*?name="next" value="([^"]+)"/.exec(res.text)[1]);
      assert.equal(next, page);
    }
  });

  await t.test('a language change with repeated fields does not break', async () => {
    const res = await request(app).post('/language').set('Origin', SITE_ORIGIN).type('form').send({ lang: ['de', 'fr'], next: ['/', '/about'] });
    assert.ok([303, 400].includes(res.status), 'array values do not break the handler: ' + res.status);
  });

  await t.test('a platform language (Google user_locale) comes after an explicit choice, before the browser', async () => {
    assert.deepEqual(i18n.resolve({ hint: 'ja-JP', acceptLanguage: 'fr' }), { locale: 'ja', source: 'platform' });
    assert.deepEqual(i18n.resolve({ hint: 'es-419', acceptLanguage: 'fr' }), { locale: 'es-MX', source: 'platform' });
    assert.deepEqual(i18n.resolve({ chosen: 'de', hint: 'ja-JP' }), { locale: 'de', source: 'cookie' });
    assert.deepEqual(i18n.resolve({ saved: 'sv', hint: 'ja-JP' }), { locale: 'sv', source: 'account' });
    // one language tag only; anything else, or a language the site lacks, falls through
    assert.deepEqual(i18n.resolve({ hint: 'ja-JP, fr', acceptLanguage: 'fi' }), { locale: 'fi', source: 'browser' });
    assert.deepEqual(i18n.resolve({ hint: 'ja;q=1', acceptLanguage: 'fi' }), { locale: 'fi', source: 'browser' });
    assert.deepEqual(i18n.resolve({ hint: 'ko-KR', acceptLanguage: 'fi' }), { locale: 'fi', source: 'browser' });
    // well-formed BCP 47 only (Intl.getCanonicalLocales): long tags with
    // extensions are read, malformed ones and anything hostile are not
    assert.equal(i18n.languageTag('en-1'), undefined);
    assert.deepEqual(i18n.resolve({ hint: 'en-1', acceptLanguage: 'fi' }), { locale: 'fi', source: 'browser' });
    assert.equal(i18n.languageTag('EN-us'), 'en-US');
    assert.equal(i18n.languageTag('de-Latn-DE-u-co-phonebk'), 'de-Latn-DE-u-co-phonebk');
    assert.deepEqual(i18n.resolve({ hint: 'de-Latn-DE-u-co-phonebk', acceptLanguage: 'fi' }), { locale: 'de', source: 'platform' });
    assert.deepEqual(i18n.resolve({ hint: 'pt-BR-u-ca-gregory-nu-latn', acceptLanguage: 'fi' }), { locale: 'pt-BR', source: 'platform' });
    assert.deepEqual(i18n.resolve({ hint: 'ja-JP-x-device', acceptLanguage: 'fi' }), { locale: 'ja', source: 'platform' });
    for (const hostile of ['x-private', 'i-klingon', 'en-US\r\nSet-Cookie: a=b', '<script>alert(1)</script>', '../../etc/passwd', '__proto__', 'constructor', '', ' ', 'en-' + 'a'.repeat(70), ['ja-JP'], { toString: () => 'ja-JP' }, 42, null]) {
      assert.equal(i18n.languageTag(hostile), undefined, String(hostile));
      assert.deepEqual(i18n.resolve({ hint: hostile, acceptLanguage: 'fi' }), { locale: 'fi', source: 'browser' }, String(hostile));
    }

    const application = await fixtures.createApplication('oauth-redirect.googleusercontent.com');
    const state = 'g1-' + 'aZ09_-.~'.repeat(20) + '+/=&%';
    const start = '/auth/start?client_id=' + application.oauth_id + '&response_type=code&scope=access_devices&state=' + encodeURIComponent(state) + '&user_locale=pt-BR&redirect_uri=' + encodeURIComponent(GOOGLE_REDIRECT);
    const browser = request.agent(app);
    const first = await browser.get(start).set('Accept-Language', 'fr-FR,fr;q=0.9');
    assert.deepEqual(htmlLang(first.text), ['pt-BR', 'ltr'], 'the Google account language');
    assert.equal(first.headers['content-language'], 'pt-BR');
    // Signing in from here finishes the link: back to Google's address
    // exactly, with a code and the same state
    const user = await fixtures.createUser();
    const done = await browser.post('/auth/finish').set('Origin', SITE_ORIGIN).set('Accept-Language', 'fr').type('form')
      .send(Object.assign({}, formFields(first.text), { username: user.username, password: PASSWORD }));
    assert.equal(done.status, 302);
    assert.equal(done.headers['cache-control'], 'private, no-store');
    const back = new URL(done.headers.location);
    assert.equal(back.origin + back.pathname, GOOGLE_REDIRECT);
    assert.ok(back.searchParams.get('code'));
    assert.equal(back.searchParams.get('state'), state);
    assert.deepEqual([...back.searchParams.keys()].sort(), ['code', 'state']);
    // A choice in the menu wins over the Google account language
    const other = request.agent(app);
    await choose(other, 'da', start);
    assert.deepEqual(htmlLang((await other.get(start).set('Accept-Language', 'fr')).text), ['da', 'ltr'], 'a choice in the menu wins');
    // only the linking request carries it
    const elsewhere = await request(app).get('/fr/login?user_locale=ja-JP').set('Accept-Language', 'de');
    assert.deepEqual(htmlLang(elsewhere.text), ['fr', 'ltr']);
  });
};
