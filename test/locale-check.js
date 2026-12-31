'use strict';
// Checks a language's message file against the English one (src/locales):
// the same keys (a regional file holds only the messages that differ from
// its base language), the same {{placeholders}}, the same markup, the
// plural forms the language uses, and no English left untranslated.
// Run by test/hardening/54-locale-files.test.js; also on its own:
//   node test/locale-check.js de
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
const i18n = require(path.join(SRC, 'services', 'i18n'));

const PLURAL = /_(zero|one|two|few|many|other)$/;

// Languages Alexa does not speak: what people say to it stays in English
const SPOKEN_IN_ENGLISH = new Set(['da', 'fi', 'lt', 'lv', 'nb', 'pl', 'sv']);

// Words that stay as they are in every language: product and company
// names, protocols, and the like
const SAME_WORDS = new Set(
  (
    'Alexa Amazon Google Home Assistant Node-RED MQTT PayPal GitHub Sponsors ' +
    'Zigbee2MQTT Zigbee Tasmota ESPHome Unsplash ' +
    'Kodi RPC Plex Yamaha Music Cast HDMI HDMI1 HDMI2 HDMI3 HDMI4 CEC ' +
    'AVR AV OK Hey Apache License LICENSE Version CB-Net CB-NET Brightness ' +
    'ColorSetting ContactSensor MotionSensor OnOff Scene OpenClose ' +
    'TemperatureSetting chromecast phono audio1 audio2 URL HTTP PIN 2FA Eco ' +
    'Auto JavaScript Email E-mail Analytics ' +
    // Words many languages use as they are (the translation review checks
    // that each use is natural)
    'Menu Account Password Token Celsius Fahrenheit Cookie Cookies ' +
    'Copyright Links Link Login Logout Online Status System Send Info Start ' +
    'Offline offline Bridge bridge Bridges bridges Add-in ms minute minutes ' +
    'Stop Play Pause Smart Skill Skills Action Actions Tablet App Apps Web ' +
    'Browser Server Feedback Name Hotel Radio TV Ok Optional 2FA Thermostat ' +
    'Thermostats Multimedia Documentation Description Interfaces Interface Limitations ' +
    'Modifications Type Message Experimental Color Error Total Normal Manual N/A'
  ).split(' ')
);

function flatten(object, prefix = '') {
  const out = {};
  for (const [key, value] of Object.entries(object)) {
    if (value && typeof value === 'object') Object.assign(out, flatten(value, prefix + key + '.'));
    else out[prefix + key] = value;
  }
  return out;
}

const placeholders = (s) => [...String(s).matchAll(/{{\s*([\w.]+)\s*}}/g)].map((m) => m[1]).sort();
const tags = (s) => [...String(s).matchAll(/<\/?([a-z0-9]+)\b[^>]*>/gi)].map((m) => m[0].replace(/\s+/g, ' ').replace(/ (title|aria-label)="[^"]*"/g, '')).sort();

// The English message for a key, by its plural base where it has one
function english(en, key) {
  if (key in en) return en[key];
  const base = key.replace(PLURAL, '');
  return en[base + '_other'];
}

function pluralKeys(keys) {
  const groups = {};
  for (const key of keys) {
    const m = PLURAL.exec(key);
    if (m) (groups[key.slice(0, m.index)] ||= []).push(m[1]);
  }
  return groups;
}

/** Problems with one language's file, as plain lines (none: no problems). */
function check(code) {
  const problems = [];
  const en = flatten(i18n.readMessages('en'));
  const regional = i18n.REGIONAL_FILES[code];
  const name = code;
  const file = path.join(i18n.LOCALES_DIR, name + '.json');
  if (!fs.existsSync(file)) return [name + '.json is missing'];
  let messages;
  try {
    messages = flatten(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (e) {
    return [name + '.json is not valid JSON: ' + e.message];
  }
  const locale = code === 'es' ? 'es-ES' : code === 'pt' ? 'pt-BR' : code;
  const categories = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
  const enPlurals = pluralKeys(Object.keys(en));
  const expected = new Set(Object.keys(en).filter((k) => !PLURAL.test(k)));
  for (const base of Object.keys(enPlurals)) for (const c of categories) expected.add(base + '_' + c);

  for (const key of Object.keys(messages)) {
    if (!expected.has(key)) problems.push(name + ': extra key ' + key);
  }
  if (!regional) {
    for (const key of expected) if (!(key in messages)) problems.push(name + ': missing ' + key);
  } else {
    const base = flatten(i18n.readMessages(regional));
    for (const [key, value] of Object.entries(messages)) {
      if (base[key] === value) problems.push(name + ': ' + key + ' is the same as in ' + regional + '.json (leave it out)');
    }
  }
  for (const [key, value] of Object.entries(messages)) {
    const source = english(en, key);
    if (source === undefined) continue;
    if (typeof value !== 'string' || !value.trim()) {
      problems.push(name + ': ' + key + ' is empty');
      continue;
    }
    const want = placeholders(source).filter((p) => !(PLURAL.test(key) && p === 'count'));
    const got = placeholders(value).filter((p) => !(PLURAL.test(key) && p === 'count'));
    if (JSON.stringify(want) !== JSON.stringify(got)) problems.push(name + ': ' + key + ' placeholders ' + JSON.stringify(got) + ', English has ' + JSON.stringify(want));
    if (JSON.stringify(tags(source)) !== JSON.stringify(tags(value))) problems.push(name + ': ' + key + ' markup differs from English');
    if (code !== 'en' && value === source) {
      const words = (value.replace(/{{[^}]+}}|<[^>]+>|https?:\/\/\S+/g, ' ').match(/[A-Za-z0-9][A-Za-z0-9'-]*/g) || []).filter((w) => /[A-Za-z]/.test(w));
      const english = words.filter((w) => !SAME_WORDS.has(w) && !SAME_WORDS.has(w.replace(/'s$/, '')));
      // What people say to Alexa: languages Alexa does not speak keep the
      // English words, as their help articles do
      const spoken = SPOKEN_IN_ENGLISH.has(code) && /^landing\.how\.(say|google)$/.test(key);
      if (english.length && !spoken) problems.push(name + ': ' + key + ' is still in English: ' + value);
    }
  }
  return problems;
}

function codes() {
  return i18n.BASE_FILES.filter((c) => c !== 'en').concat(Object.keys(i18n.REGIONAL_FILES));
}

module.exports = { check, codes, flatten };

if (require.main === module) {
  const list = process.argv.slice(2).length ? process.argv.slice(2) : codes();
  let failed = false;
  for (const code of list) {
    const problems = check(code);
    console.log(code + ': ' + (problems.length ? problems.length + ' problem(s)' : 'ok'));
    for (const p of problems) console.log('  ' + p);
    failed ||= problems.length > 0;
  }
  process.exitCode = failed ? 1 : 0;
}
