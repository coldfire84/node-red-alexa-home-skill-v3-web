'use strict';
// US English is an overlay on UK English, for the pages and emails only.
// What Alexa, Google, MQTT and the Node-RED nodes receive never comes from
// a translated message: the same devices give the same discovery, SYNC and
// device list bytes whatever language the account uses (en, en-US, de).
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const i18n = require(path.join(SRC, 'services', 'i18n'));

  await t.test('discovery, SYNC and the device list are byte-identical in every page language', async () => {
    const user = await fixtures.createUser();
    await fixtures.createDevice(user, {
      friendlyName: 'Bedroom Light',
      capabilities: ['PowerController', 'BrightnessController', 'ColorController', 'ColorTemperatureController'],
      displayCategories: ['LIGHT'],
      attributes: { roomHint: 'Bedroom', colorTemperatureRange: { temperatureMinK: 2200, temperatureMaxK: 6500 } },
    });
    await fixtures.createDevice(user, {
      friendlyName: 'Front Door',
      capabilities: ['LockController'],
      displayCategories: ['SMARTLOCK'],
      state: { lock: 'LOCKED', time: new Date().toISOString() },
    });
    await fixtures.createDevice(user, {
      friendlyName: 'Heating',
      capabilities: ['ThermostatController', 'TemperatureSensor'],
      displayCategories: ['THERMOSTAT'],
      attributes: { temperatureScale: 'CELSIUS', thermostatModes: ['AUTO', 'HEAT', 'OFF'] },
    });
    await fixtures.createDevice(user, { friendlyName: 'Kettle', displayCategories: ['SMARTPLUG'] });
    const token = await fixtures.bearerToken(user);
    const outputs = {};
    for (const lang of ['en', 'en-US', 'de']) {
      await fixtures.Account.updateOne({ _id: user._id }, { $set: { language: lang } });
      // The language a browser would send too, in case anything read it
      const alexa = await request(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + token).set('Accept-Language', lang).set('Cookie', 'lang=' + lang);
      assert.equal(alexa.status, 200, lang);
      const sync = await request(app)
        .post('/api/ghome/action')
        .set('Authorization', 'Bearer ' + token)
        .set('Accept-Language', lang)
        .send({ requestId: 'sync-lang', inputs: [{ intent: 'action.devices.SYNC' }] });
      assert.equal(sync.status, 200, lang);
      assert.equal(sync.body.payload.devices.length, 4, lang);
      outputs[lang] = { alexa: alexa.text, google: sync.text };
    }
    for (const lang of ['en-US', 'de']) {
      assert.equal(outputs[lang].alexa, outputs.en.alexa, 'Alexa discovery, ' + lang);
      assert.equal(outputs[lang].google, outputs.en.google, 'Google SYNC, ' + lang);
    }
    // Identifiers, never labels
    for (const label of ['Colour', 'Color temperature', 'Light / bulb', 'Smart plug', 'Smart lock', 'Farbe', 'Intelligente']) {
      assert.ok(!outputs.en.alexa.includes(label), 'Alexa: ' + label);
      assert.ok(!outputs.en.google.includes(label), 'Google: ' + label);
    }
    assert.ok(outputs.en.alexa.includes('Alexa.ColorController'));
    assert.ok(outputs.en.google.includes('action.devices.traits.ColorSetting'));
  });

  await t.test('the code that talks to Alexa, Google, MQTT and the nodes does not use the messages', () => {
    const files = ['func-alexa.js', 'func-ghome.js', 'state.js', 'notify.js', 'alexa-discovery.js', 'homegraph.js'].map((f) => path.join(SRC, 'services', f))
      .concat(['alexa.js', 'ghome.js'].map((f) => path.join(SRC, 'routes', f)))
      .filter((f) => fs.existsSync(f));
    assert.ok(files.length >= 6);
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      assert.doesNotMatch(text, /require\([^)]*(i18n|request-language)[^)]*\)|\breq\.t\(|res\.locals\.t\(/, path.basename(f));
    }
  });

  await t.test('the device form posts identifiers: interface and type names, never their labels', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    for (const lang of ['en', 'en-US', 'de']) {
      const page = (await agent.get(lang === 'en' ? '/devices' : '/' + lang.toLowerCase() + '/devices').set('Accept', 'text/html')).text;
      const values = [...page.matchAll(/name="(capabilities|appType|thermostatModes|radioScale)"[^>]*value="([^"]*)"|value="([^"]*)"[^>]*name="(capabilities|appType)"/g)].map((m) => m[2] || m[3]);
      assert.ok(values.length > 20, lang);
      for (const v of values) assert.match(v, /^[A-Z][A-Za-z_]*$/, lang + ' ' + v);
      assert.ok(values.includes('ColorController') && values.includes('SMARTPLUG'), lang);
    }
  });

  await t.test('English (US): its own addresses, its own words, the English help', async () => {
    assert.equal(i18n.negotiate('en-US,en;q=0.9'), 'en-US');
    assert.equal(i18n.negotiate('en-GB,en;q=0.9'), 'en');
    // The address decides: a US browser on the site's own addresses sees UK
    // English, with no notice (the two differ in spelling only)
    const plain = await request(app).get('/').set('Accept', 'text/html').set('Accept-Language', 'en-US,en;q=0.9');
    assert.match(plain.text, /<html lang="en-GB"/);
    assert.doesNotMatch(plain.text, /class="lang-notice"/);
    const us = await request(app).get('/en-us/').set('Accept', 'text/html');
    assert.match(us.text, /<html lang="en-US"/);
    assert.equal(us.headers['content-language'], 'en-US');
    assert.match(us.text, /Customizable devices/);
    const uk = await request(app).get('/').set('Accept', 'text/html').set('Accept-Language', 'en-GB');
    assert.match(uk.text, /<html lang="en-GB"/);
    assert.match(uk.text, /Customisable devices/);
    // The menu names both Englishes, each in its own words
    assert.match(us.text, /name="lang" value="en" lang="en"[^>]*>\s*<span>English \(UK\)<\/span>/);
    assert.match(us.text, /name="lang" value="en-US" lang="en-US"[^>]*>\s*<span>English \(US\)<\/span>/);
    // The help is the English help, with no "in English" notice or badges
    const article = await request(app).get('/en-us/help/recipes/colour-lights').set('Accept', 'text/html');
    assert.equal(article.status, 200);
    assert.doesNotMatch(article.text, /class="help-notice"|class="help-en"/);
    const results = await request(app).get('/en-us/help/search?q=color').set('Accept', 'text/html');
    assert.match(results.text, /colour-lights/);
    assert.doesNotMatch(results.text, /class="help-en"/);
    // The policies are the English version: no translation notice
    const privacy = await request(app).get('/en-us/privacy').set('Accept', 'text/html');
    assert.doesNotMatch(privacy.text, /legal-translation/);
    // A signed-in choice is saved on the account
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    await agent.post('/language').set('Origin', fixtures.SITE_ORIGIN).type('form').send({ lang: 'en-US', next: '/' });
    assert.equal((await fixtures.Account.findById(user._id)).language, 'en-US');
  });

  await t.test('emails in US English: the account language, the US words, lang="en-US"', () => {
    const templates = require(path.join(SRC, 'services', 'email-templates'));
    const mail = templates.render('verifyEmail', { brand: 'Brand', fqdn: 'red.example.test', username: 'someone', token: 'tok', uuid: 'uuid' }, i18n.translator('en-US'));
    assert.match(mail.html, /<html lang="en-US">/);
    const uk = templates.render('verifyEmail', { brand: 'Brand', fqdn: 'red.example.test', username: 'someone', token: 'tok', uuid: 'uuid' }, i18n.translator('en'));
    assert.match(uk.html, /<html lang="en-GB">/);
  });
};
