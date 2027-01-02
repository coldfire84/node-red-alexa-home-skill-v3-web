'use strict';
///////////////////////////////////////////////////////////////////////////
// The service's settings: the only module that reads process.env (a test
// checks it; the local accessibility tool and the tests are exempt).
//
// - Settings are what differs between deployments: addresses of the
//   backing services, credentials, the site's name and host, provider
//   limits. Each one is an environment variable, listed once in TABLE
//   below with its type, default and a one-line description, which the
//   Admin, Settings page and docs/operations/settings.md show.
// - get() is an object keyed by the variable's name, with the default
//   applied and the value converted (a port is a number, PREVIEW_MODE a
//   Boolean), so code, the docs and .env use one name.
// - Secrets (secret: true) are non-enumerable getters: JSON.stringify,
//   util.inspect and a log of the object carry no secret, and describe()
//   gives only "Set" or "Not set". Every secret value is also registered
//   with services/log-redact.js, so a log line that holds one is masked.
// - load(env) is the pure part: { values, problems, warnings, legacy }.
//   A problem names the variable and what it must be, never its value.
//   Start-up (config/startup.js) stops on any problem; get() falls back to
//   the default for a value that does not parse, as the readers did before.
// - Feature flags are not settings: they are in config/flags.json, and
//   only FLAG_OVERRIDES is read here. Retired names (LEGACY) are reported
//   once at start-up and ignored.
//
// get() is built once, at its first call, after dotenv has loaded .env
// (app.js, or the script). Under the test runner (NODE_ENV test) it is
// built again whenever the environment changes, so tests can set a
// variable. reload() builds it again for a script that loads another file.
///////////////////////////////////////////////////////////////////////////

const DEFAULT_SUPPORT_EMAIL = 'support@cb-net.co.uk';
// Outside production, sessions are signed with this when COOKIE_SECRET is
// unset (start-up warns). Production refuses to start without one.
const DEVELOPMENT_COOKIE_SECRET = 'ihytsrf334';
// Production refuses a shorter cookie secret, and warns below the
// recommended length
const COOKIE_SECRET_MIN = 24;
const COOKIE_SECRET_RECOMMENDED = 32;

const HOST = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$|^\[?[0-9A-Fa-f:.]+\]?$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Types: text, host, port, whole, email, url, bool. required: true,
// 'production' or 'live' (not in preview mode). group: the heading Admin,
// Settings lists it under. show: how Admin shows the
// value: 'value', 'set' (set or not set) or 'hostport'. Secrets are
// always 'set'.
const TABLE = [
  // The database
  { name: 'MONGO_USER', group: 'Database', type: 'text', required: true, show: 'value', about: 'MongoDB user name.' },
  { name: 'MONGO_PASSWORD', group: 'Database', type: 'text', required: true, secret: true, about: 'MongoDB password.' },
  { name: 'MONGO_HOST', group: 'Database', type: 'host', default: 'mongodb', show: 'value', about: 'MongoDB host.' },
  { name: 'MONGO_PORT', group: 'Database', type: 'port', default: 27017, show: 'value', about: 'MongoDB port.' },
  // The MQTT broker
  { name: 'MQTT_USER', group: 'Broker', type: 'text', required: 'live', show: 'value', about: "The service account: the web app's own broker login." },
  { name: 'MQTT_PASSWORD', group: 'Broker', type: 'text', required: 'live', secret: true, about: "The service account's broker password. Change it with scripts/rotate-service-password.js." },
  { name: 'MQTT_PORT', group: 'Broker', type: 'port', default: 1883, show: 'value', about: 'Broker port, used when MQTT_URL is not set.' },
  { name: 'MQTT_URL', group: 'Broker', type: 'url', show: 'hostport', about: 'Broker address. Unset: mqtt://mosquitto with MQTT_PORT.' },
  // Sessions
  { name: 'REDIS_SERVER', group: 'Sessions', type: 'host', default: 'redis', show: 'value', about: 'Redis host for sessions and rate limits.' },
  { name: 'COOKIE_SECRET', group: 'Sessions', type: 'text', required: 'production', secret: true, about: 'Signs the session cookie and keys the CSRF token.' },
  { name: 'COOKIE_SECRET_PREVIOUS', group: 'Sessions', type: 'text', secret: true, about: 'The cookie secret before the last rotation. Cookies signed with it are still accepted, so a rotation signs nobody out. Remove it a day after the rotation.' },
  // The website
  { name: 'BRAND', group: 'Website', type: 'text', required: true, show: 'value', about: "The service's name in pages and email." },
  { name: 'WEB_HOSTNAME', group: 'Website', type: 'host', required: 'production', show: 'value', about: 'The public host name of the site.' },
  { name: 'WEB_APP_PORT', group: 'Website', type: 'port', default: 3000, show: 'value', about: 'The port the web app listens on.' },
  { name: 'WEB_APP_HOST', group: 'Website', type: 'host', default: '0.0.0.0', show: 'value', about: 'The address the web app listens on.' },
  { name: 'NODE_ENV', group: 'Website', type: 'text', default: 'development', show: 'value', about: 'production in the image.' },
  { name: 'TRUST_PROXY', group: 'Website', type: 'text', show: 'value', about: 'Proxies in front of the app: a number of hops, or addresses. Unset: 1 in production.' },
  { name: 'PREVIEW_MODE', group: 'Website', type: 'bool', default: false, show: 'value', about: 'Run as a preview copy next to the live app: pages only, on the same database.' },
  { name: 'ALEXA_DEBUG', group: 'Website', type: 'text', show: 'value', about: 'true writes debug lines to the log.' },
  { name: 'METRICS_PORT', group: 'Website', type: 'port', default: 9464, zeroAllowed: true, show: 'value', about: 'Port of the internal metrics endpoint on 127.0.0.1. 0 turns it off.' },
  // Alexa
  { name: 'ALEXA_CLIENTID', group: 'Alexa', type: 'text', show: 'set', about: 'Login with Amazon client ID, for Alexa events. Set with ALEXA_CLIENTSECRET or not at all.' },
  { name: 'ALEXA_CLIENTSECRET', group: 'Alexa', type: 'text', secret: true, about: 'Login with Amazon client secret.' },
  // Email
  { name: 'MAIL_SERVER', group: 'Mail', type: 'host', show: 'value', about: 'SMTP server. Without it and MAIL_USER no email is sent.' },
  { name: 'MAIL_USER', group: 'Mail', type: 'text', show: 'set', about: 'SMTP login, and the From address when MAIL_FROM is not set.' },
  { name: 'MAIL_PASSWORD', group: 'Mail', type: 'text', secret: true, about: 'SMTP password.' },
  { name: 'MAIL_FROM', group: 'Mail', type: 'email', show: 'value', about: 'From address of email. Unset: MAIL_USER.' },
  { name: 'MAIL_PORT', group: 'Mail', type: 'port', default: 465, show: 'value', about: 'SMTP port. Unset: 465.' },
  { name: 'MAIL_SECURE', group: 'Mail', type: 'bool', default: true, show: 'value', about: 'true: TLS from the start of the SMTP connection (port 465). false: plain SMTP that must upgrade with STARTTLS, or nothing is sent.' },
  { name: 'MAIL_PLAINTEXT_LOCAL', group: 'Mail', type: 'bool', default: false, show: 'value', about: 'Local tests only (Mailpit): SMTP without TLS, for a loopback or local test mail server only; set for any other MAIL_SERVER, mail does not start.' },
  { name: 'MAIL_PER_SECOND', group: 'Mail', type: 'whole', min: 1, show: 'value', about: 'Emails a second, at most. Unset: 1.' },
  { name: 'MAIL_SIGNUP_PER_HOUR', group: 'Mail', type: 'whole', min: 1, show: 'value', about: 'Sign-up link emails in any hour, site-wide, at most. Unset: 20.' },
  { name: 'MAIL_HOURLY_LIMIT', group: 'Mail', type: 'whole', min: 1, show: 'value', about: 'Emails in any hour, at most. Unset: 45.' },
  { name: 'MAIL_OPERATIONAL_PER_HOUR', group: 'Mail', type: 'whole', show: 'value', about: 'Emails an hour the scheduled tasks may use, below MAIL_HOURLY_LIMIT. Unset: 30.' },
  { name: 'MAIL_LIMIT_SECRET', group: 'Mail', type: 'text', secret: true, about: 'Keys the per-address email limits. Unset: COOKIE_SECRET.' },
  { name: 'SUPPORT_EMAIL', group: 'Mail', type: 'email', default: DEFAULT_SUPPORT_EMAIL, show: 'value', about: 'The help address in the email to the old address after an address change.' },
  // The unused-account task
  { name: 'INACTIVE_SEND_WINDOW', group: 'Unused accounts', type: 'text', show: 'value', about: 'UTC hours the unused-account task sends in. Unset: 03:00-07:00.' },
  { name: 'INACTIVE_SEND_PER_HOUR', group: 'Unused accounts', type: 'whole', show: 'value', about: 'Unused-account emails an hour. Unset: 30.' },
  { name: 'INACTIVE_MAX_DELETIONS', group: 'Unused accounts', type: 'whole', show: 'value', about: 'Unused-account deletions a run. Unset: 50.' },
  // Scripts
  { name: 'BROKER_ACL_CACHE_SECONDS', group: 'Scripts', type: 'whole', default: 30, show: 'value', about: "The broker's auth cache, for scripts/narrow-broker-acls.js." },
  // Feature flags: overrides only (config/flags.js)
  { name: 'FLAG_OVERRIDES', group: 'Features', type: 'text', show: 'value', about: 'Emergency override of feature flags: name=variant, comma-separated. Logged and shown in Admin.' },
  { name: 'FEATURE_TEST_ACCOUNTS', group: 'Features', type: 'text', show: 'set', about: 'User names, comma-separated, of the early-access accounts, which get every account feature at its fullest setting, before a privacy notice date too. Only with each owner\'s written agreement. Set on the server only.' },
];

// Retired names: reported once at start-up and ignored
const LEGACY = {
  GOOGLE_SENSORS_TEST_ACCOUNTS: 'FEATURE_TEST_ACCOUNTS names the test accounts',
  RECORD_ADDIN_VERSIONS: 'the flag notice-recording decides',
  RECORD_BRIDGES: 'the flag notice-recording decides',
  RECORD_TRAFFIC: 'the flag notice-recording decides',
  EMAIL_DUPLICATE_INSTALLS: 'the flag duplicate-bridge-emails decides',
  NODE_RED_NOTIFICATIONS: 'notification/ is always published',
  FAST_ANSWERS: 'the flag fast-answers decides',
  FAST_ANSWERS_SILENT: 'the flag fast-answers decides',
  OAUTH_REDIRECT_CHECK: 'a different redirect URL is always refused',
  ADD_IN_LATEST: 'src/config/add-in-releases.json gives the latest release',
  METRICS_HOST: 'the metrics endpoint is always on 127.0.0.1',
  PREVIEW_VERSION: 'the version in package.json is shown',
  INACTIVE_TRACKING_START: 'the start day is in src/services/inactive-accounts.js',
  MAIL_ACCOUNT_RESERVE: 'MAIL_OPERATIONAL_PER_HOUR sets the operational lane',
  VCAP_APP_PORT: 'WEB_APP_PORT sets the port',
  VCAP_APP_HOST: 'WEB_APP_HOST sets the address',
  VCAP_APPLICATION: 'WEB_HOSTNAME sets the host name',
  ALEXA_ACCEPT_GRANT_TIMEOUT_MS: 'the value is fixed in code',
  ALEXA_COMMAND_DEADLINE_MS: 'the value is fixed in code',
  NOTIFY_DEBOUNCE_MS: 'the value is fixed in code',
};

const BY_NAME = new Map(TABLE.map((e) => [e.name, e]));

/** The text of a variable, trimmed; undefined when unset or blank. */
function textOf(env, name) {
  const raw = env[name];
  if (raw === undefined || raw === null) return undefined;
  const text = String(raw).trim();
  return text === '' ? undefined : text;
}

/** A secret's text exactly as given; undefined when unset or blank. */
function exactOf(env, name) {
  const raw = env[name];
  if (raw === undefined || raw === null) return undefined;
  const text = String(raw);
  return text.trim() === '' ? undefined : text;
}

const BY_NAME_EARLY = Object.fromEntries(TABLE.map((e) => [e.name, e]));

/** [value, problem] for one entry's text. */
function parse(entry, text) {
  switch (entry.type) {
    case 'text':
      return [text];
    case 'host':
      return HOST.test(text) ? [text] : [undefined, entry.name + ' must be a host name or address'];
    case 'port': {
      const n = /^\d+$/.test(text) ? Number(text) : NaN;
      const low = entry.zeroAllowed ? 0 : 1;
      return n >= low && n <= 65535
        ? [n]
        : [undefined, entry.name + ' must be a whole number from ' + low + ' to 65535'];
    }
    case 'whole': {
      const n = /^\d+$/.test(text) ? Number(text) : NaN;
      const low = entry.min === undefined ? 0 : entry.min;
      return Number.isSafeInteger(n) && n >= low
        ? [n]
        : [undefined, entry.name + ' must be a whole number of at least ' + low];
    }
    case 'email':
      return EMAIL.test(text) ? [text] : [undefined, entry.name + ' must be an email address'];
    case 'bool':
      if (text === '1' || text.toLowerCase() === 'true') return [true];
      if (text === '0' || text.toLowerCase() === 'false') return [false];
      return [undefined, entry.name + ' must be 1 or 0'];
    case 'url': {
      let url;
      try {
        url = new URL(text);
      } catch (e) {
        return [undefined, entry.name + ' must be a URL'];
      }
      if (url.username || url.password)
        return [undefined, entry.name + ' must not contain a user or password: use MQTT_USER and MQTT_PASSWORD'];
      return [text];
    }
    default:
      throw new Error('unknown setting type');
  }
}

/** Every value that is a secret, for the log redaction. */
function secretValues(values) {
  return TABLE.filter((e) => e.secret)
    .map((e) => values[e.name])
    .filter((v) => typeof v === 'string' && v.length >= 8);
}

/**
 * The settings from env: { values, problems, warnings, legacy, sources }.
 * values holds every name (undefined when unset and without a default);
 * sources says 'environment' or 'default' per name.
 */
function load(env) {
  const values = {};
  const sources = {};
  const problems = [];
  const warnings = [];
  // Parsed as the value is, so validation and the app agree
  const previewText = textOf(env, 'PREVIEW_MODE');
  const preview = previewText !== undefined && parse(BY_NAME_EARLY.PREVIEW_MODE, previewText)[0] === true;
  const production = textOf(env, 'NODE_ENV') === 'production';
  for (const entry of TABLE) {
    // A secret is used exactly as given (only a blank one counts as unset):
    // trimming would change an existing password or cookie secret
    const text = entry.secret ? exactOf(env, entry.name) : textOf(env, entry.name);
    let value;
    if (text !== undefined) {
      const [parsed, problem] = parse(entry, text);
      if (problem) problems.push(problem);
      value = parsed;
    }
    sources[entry.name] = value === undefined ? 'default' : 'environment';
    if (value === undefined) value = entry.default;
    values[entry.name] = value;
    const required =
      entry.required === true ||
      (entry.required === 'production' && production) ||
      (entry.required === 'live' && !preview);
    if (required && text === undefined) problems.push(entry.name + ' is required');
  }
  // The cookie secret: production needs one of at least 24 characters
  const secret = values.COOKIE_SECRET;
  if (secret === undefined) {
    values.COOKIE_SECRET = DEVELOPMENT_COOKIE_SECRET;
    if (!production) warnings.push('COOKIE_SECRET is not set: sessions use a built-in secret, which is only for development');
  } else if (secret.length < COOKIE_SECRET_MIN) {
    problems.push('COOKIE_SECRET must be at least ' + COOKIE_SECRET_MIN + ' characters');
  } else if (secret.length < COOKIE_SECRET_RECOMMENDED) {
    warnings.push(
      'COOKIE_SECRET is shorter than ' + COOKIE_SECRET_RECOMMENDED +
        ' characters: rotate it to a longer one (docs/operations/settings.md, "Rotating the cookie secret")'
    );
  }
  const previous = values.COOKIE_SECRET_PREVIOUS;
  if (previous !== undefined) {
    if (previous.length < COOKIE_SECRET_MIN)
      problems.push('COOKIE_SECRET_PREVIOUS must be at least ' + COOKIE_SECRET_MIN + ' characters');
    else if (previous === values.COOKIE_SECRET)
      problems.push('COOKIE_SECRET_PREVIOUS must differ from COOKIE_SECRET');
  }
  // Pairs and limits
  if ((values.ALEXA_CLIENTID === undefined) !== (values.ALEXA_CLIENTSECRET === undefined))
    problems.push('ALEXA_CLIENTID and ALEXA_CLIENTSECRET must be set together');
  const hourly = values.MAIL_HOURLY_LIMIT === undefined ? 45 : values.MAIL_HOURLY_LIMIT;
  if (values.MAIL_OPERATIONAL_PER_HOUR !== undefined && values.MAIL_OPERATIONAL_PER_HOUR >= hourly)
    problems.push('MAIL_OPERATIONAL_PER_HOUR must be below MAIL_HOURLY_LIMIT (' + hourly + ')');
  // Retired names
  const legacy = Object.keys(LEGACY)
    .filter((name) => textOf(env, name) !== undefined)
    .map((name) => ({ name, replacedBy: LEGACY[name] }));
  return { values, sources, problems, warnings, legacy, production, preview };
}

/** The object get() gives: values by name, secrets as hidden getters. */
function build(loaded) {
  const out = {};
  for (const entry of TABLE) {
    const value = loaded.values[entry.name];
    if (entry.secret)
      Object.defineProperty(out, entry.name, { get: () => value, enumerable: false });
    else out[entry.name] = value;
  }
  return Object.freeze(out);
}

// Under the test runner (as the process started): built again on change
const TESTING = process.env.NODE_ENV === 'test';
const testing = () => TESTING;
let current = null;
let currentKey = null;
let currentLoad = null;
const UNSET = '\x00';
const keyOf = (env) =>
  TABLE.map((e) => e.name)
    .concat(Object.keys(LEGACY))
    .map((n) => (env[n] === undefined ? UNSET : String(env[n])))
    .join('\x01');

function refresh() {
  currentLoad = load(process.env);
  current = build(currentLoad);
  currentKey = testing() ? keyOf(process.env) : null;
  try {
    require('../services/log-redact').registerSecrets(secretValues(currentLoad.values));
  } catch (e) {
    // The redaction is a second line of defence: never stop on it
  }
}

/** The settings (see above). */
function get() {
  if (!current || (testing() && keyOf(process.env) !== currentKey)) refresh();
  return current;
}

/** The last load: problems, warnings, retired names, sources. */
function loaded() {
  get();
  return currentLoad;
}

/** Builds get() again from the environment (a script after loading its file). */
function reload() {
  refresh();
  return current;
}

/** The Admin rows: name, group, shown text, source, description. Never a secret's value. */
function describe() {
  const { values, sources } = loaded();
  return TABLE.map((entry) => {
    const value = values[entry.name];
    const show = entry.secret ? 'set' : entry.show || 'set';
    let shown;
    if (value === undefined) shown = 'Not set';
    else if (show === 'set') shown = 'Set';
    else if (show === 'hostport') {
      try {
        const url = new URL(String(value));
        shown = url.protocol + '//' + url.hostname + (url.port ? ':' + url.port : '');
      } catch (e) {
        shown = 'Set';
      }
    } else shown = String(value);
    // The built-in development secret is not set by anyone
    if (entry.name === 'COOKIE_SECRET' && sources[entry.name] === 'default') shown = 'Not set';
    return { name: entry.name, group: entry.group, secret: Boolean(entry.secret), shown, source: sources[entry.name], about: entry.about };
  });
}

// The .env file the app and scripts/check-config.js read: the app's
// folder (/usr/src/app in the image)
const ENV_FILE = require('path').join(__dirname, '..', '..', '.env');

/**
 * Loads ENV_FILE into the environment (dotenv; variables already set win)
 * and builds the settings again. Resolves the dotenv error, or null. The
 * app and check-config.js both stop on an error, so they agree.
 */
function loadEnvFile(file = ENV_FILE) {
  const result = require('dotenv').config({ path: file, quiet: true });
  current = null;
  return result.error || null;
}

/** The environment itself, for start-up's checks of retired names. */
function environment() {
  return process.env;
}

/** The sessions' secrets: the current one first, then the previous one. */
function cookieSecrets() {
  const s = get();
  return s.COOKIE_SECRET_PREVIOUS ? [s.COOKIE_SECRET, s.COOKIE_SECRET_PREVIOUS] : [s.COOKIE_SECRET];
}

module.exports = {
  TABLE,
  LEGACY,
  BY_NAME,
  COOKIE_SECRET_MIN,
  COOKIE_SECRET_RECOMMENDED,
  load,
  get,
  loaded,
  reload,
  describe,
  cookieSecrets,
  secretValues,
  environment,
  testing,
  loadEnvFile,
  ENV_FILE,
};
