'use strict';
///////////////////////////////////////////////////////////////////////////
// Feature flags: definitions in config/flags.json, evaluated here.
//
// - The file uses flagd's format (https://flagd.dev/schema/v0/flags.json),
//   so a flag server could later read it as it is. This evaluator accepts
//   a subset: state ENABLED or DISABLED, boolean or string variants, a
//   defaultVariant, and either no targeting or one rule, on from a date:
//   {"if": [{">=": [{"var": "$flagd.timestamp"}, <Unix seconds>]}, A, B]}.
//   Anything else is a problem, and start-up stops (config/startup.js).
// - Each flag's metadata: kind (release, ops or permission), owner,
//   description, created and removeBy (YYYY-MM-DD; permission flags may
//   have no removeBy), and optionally replaces (the old variable names).
// - The result has OpenFeature's evaluation shape: { flagKey, value,
//   variant, reason, errorCode, flagMetadata }. Reasons: STATIC (no rule),
//   TARGETING_MATCH (the date rule gave the variant), DISABLED and ERROR
//   (the caller's fallback), OVERRIDE (FLAG_OVERRIDES).
// - Evaluated on every call against the clock: a date rule switches at the
//   moment it names, with no restart. The file is read once.
// - FLAG_OVERRIDES (a setting): name=variant, comma-separated, read at
//   start-up. An ops flag may take any of its variants; a release flag
//   only its off variant (a kill switch); a permission flag none.
// - Code does not call this module for a decision: config/features.js has
//   one function per flag, and is the only place that names a flag.
///////////////////////////////////////////////////////////////////////////
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, 'flags.json');
const KINDS = ['release', 'ops', 'permission'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const KEY = /^[a-z][a-z0-9-]{1,40}$/;

/** The date rule's [seconds, matched variant, other variant], or null. */
function dateRule(targeting) {
  try {
    const [cond, a, b] = targeting.if;
    const [left, right] = cond['>='];
    if (
      targeting.if.length === 3 &&
      Object.keys(targeting).length === 1 &&
      Object.keys(cond).length === 1 &&
      cond['>='].length === 2 &&
      left &&
      left.var === '$flagd.timestamp' &&
      Object.keys(left).length === 1 &&
      Number.isSafeInteger(right) &&
      typeof a === 'string' &&
      typeof b === 'string'
    )
      return [right, a, b];
  } catch (e) {
    // Not the date form
  }
  return null;
}

/** Problems with the definitions (an empty list when they are usable). */
function check(defs) {
  const problems = [];
  if (!defs || typeof defs !== 'object' || !defs.flags || typeof defs.flags !== 'object')
    return ['flags.json has no flags'];
  for (const [key, flag] of Object.entries(defs.flags)) {
    const say = (text) => problems.push('flag ' + key + ': ' + text);
    if (!KEY.test(key)) say('the name must be lower case letters, digits and -');
    if (!flag || typeof flag !== 'object') {
      say('is not an object');
      continue;
    }
    const allowed = ['state', 'variants', 'defaultVariant', 'targeting', 'metadata'];
    for (const field of Object.keys(flag))
      if (!allowed.includes(field)) say('field ' + field + ' is not supported');
    if (!['ENABLED', 'DISABLED'].includes(flag.state)) say('state must be ENABLED or DISABLED');
    const variants = flag.variants && typeof flag.variants === 'object' ? flag.variants : null;
    const names = variants ? Object.keys(variants) : [];
    if (names.length < 2) say('needs at least 2 variants');
    const types = new Set(names.map((n) => typeof variants[n]));
    if (types.size !== 1 || !['boolean', 'string'].includes([...types][0]))
      say('variants must all be true/false or all text');
    if (!names.includes(flag.defaultVariant)) say('defaultVariant must name a variant');
    if (flag.targeting !== undefined) {
      const rule = dateRule(flag.targeting);
      if (!rule) say('targeting must be the date rule');
      else if (!names.includes(rule[1]) || !names.includes(rule[2]))
        say('the date rule must name variants');
      else if (rule[0] % 86400 !== 0) say('the date rule must be a whole UTC day');
    }
    const m = flag.metadata || {};
    if (!KINDS.includes(m.kind)) say('metadata.kind must be release, ops or permission');
    for (const field of ['owner', 'description'])
      if (typeof m[field] !== 'string' || m[field].trim() === '') say('metadata.' + field + ' is required');
    if (!DAY.test(String(m.created))) say('metadata.created must be YYYY-MM-DD');
    if (m.kind !== 'permission' && !DAY.test(String(m.removeBy)))
      say('metadata.removeBy must be YYYY-MM-DD');
    if (types.size === 1 && [...types][0] === 'boolean' && m.kind === 'release') {
      if (variants.on !== true || variants.off !== false) say('a release flag needs variants on: true and off: false');
    }
  }
  return problems;
}

/** The overrides from FLAG_OVERRIDES text: { map, problems }. */
function parseOverrides(text, defs) {
  const map = new Map();
  const problems = [];
  if (text === undefined || text === null || String(text).trim() === '') return { map, problems };
  for (const part of String(text).split(',')) {
    const [key, variant, extra] = part.split('=').map((s) => s.trim());
    const say = (t) => problems.push('FLAG_OVERRIDES: ' + t);
    const flag = key && Object.hasOwn(defs.flags, key) ? defs.flags[key] : undefined;
    if (!key || variant === undefined || extra !== undefined) {
      say('each entry must be name=variant');
      continue;
    }
    if (!flag) {
      say(key + ' is not a flag');
      continue;
    }
    if (map.has(key)) {
      say(key + ' is given twice');
      continue;
    }
    if (!flag.variants || !Object.hasOwn(flag.variants, variant)) {
      say(key + ' has no variant ' + variant);
      continue;
    }
    const kind = flag.metadata && flag.metadata.kind;
    if (kind === 'permission') {
      say(key + ' cannot be overridden');
      continue;
    }
    if (kind === 'release' && flag.variants[variant] !== false) {
      say(key + ' can only be set to off');
      continue;
    }
    map.set(key, variant);
  }
  return { map, problems };
}

/** An evaluator over defs. clock() gives the time in milliseconds. */
function createFlags({ defs, overrides = new Map(), clock = Date.now } = {}) {
  let now = clock;
  const forced = new Map();
  const strict = () => require('./settings').testing();

  function details(key, fallback, type) {
    const flag = defs.flags[key];
    const base = { flagKey: key, flagMetadata: flag ? flag.metadata || {} : {} };
    if (!flag) {
      if (strict()) throw new Error('unknown flag ' + key);
      return Object.assign(base, { value: fallback, reason: 'ERROR', errorCode: 'FLAG_NOT_FOUND' });
    }
    let variant;
    let reason;
    if (forced.has(key)) {
      variant = forced.get(key);
      reason = 'OVERRIDE';
    } else if (overrides.has(key)) {
      variant = overrides.get(key);
      reason = 'OVERRIDE';
    } else if (flag.state === 'DISABLED') {
      return Object.assign(base, { value: fallback, reason: 'DISABLED' });
    } else if (flag.targeting) {
      const [seconds, on, off] = dateRule(flag.targeting);
      variant = Math.floor(now() / 1000) >= seconds ? on : off;
      reason = 'TARGETING_MATCH';
    } else {
      variant = flag.defaultVariant;
      reason = 'STATIC';
    }
    const value = flag.variants[variant];
    if (typeof value !== type) {
      if (strict()) throw new Error('flag ' + key + ' is not a ' + type);
      return Object.assign(base, { value: fallback, reason: 'ERROR', errorCode: 'TYPE_MISMATCH' });
    }
    return Object.assign(base, { value, variant, reason });
  }

  const api = {
    getBooleanDetails: (key, fallback) => details(key, fallback, 'boolean'),
    getStringDetails: (key, fallback) => details(key, fallback, 'string'),
    getBooleanValue: (key, fallback) => details(key, fallback, 'boolean').value,
    getStringValue: (key, fallback) => details(key, fallback, 'string').value,
    now: () => now(),
    definitions: () => defs,
    overrides: () => new Map(overrides),
    /** For Admin: every flag with its state now. */
    describe() {
      const today = new Date(now()).toISOString().slice(0, 10);
      return Object.entries(defs.flags).map(([key, flag]) => {
        const type = typeof Object.values(flag.variants)[0];
        const d = details(key, undefined, type);
        const rule = flag.targeting ? dateRule(flag.targeting) : null;
        const m = flag.metadata || {};
        return {
          key,
          kind: m.kind,
          owner: m.owner,
          description: m.description,
          replaces: m.replaces,
          created: m.created,
          removeBy: m.removeBy,
          overdue: Boolean(m.removeBy && m.removeBy < today),
          variant: d.variant,
          value: d.value,
          reason: d.reason,
          rule: rule ? { from: new Date(rule[0] * 1000), on: rule[1], before: rule[2] } : null,
          defaultVariant: flag.defaultVariant,
          state: flag.state,
        };
      });
    },
  };
  // Tests only (NODE_ENV test): force a variant, move the clock
  api.testing = {
    set(key, variant) {
      if (!strict()) throw new Error('flags.testing is for tests');
      if (!defs.flags[key] || !Object.hasOwn(defs.flags[key].variants, variant))
        throw new Error('no flag ' + key + ' with variant ' + variant);
      forced.set(key, variant);
    },
    clear(key) {
      if (key === undefined) forced.clear();
      else forced.delete(key);
    },
    setClock(fn) {
      if (!strict()) throw new Error('flags.testing is for tests');
      now = fn || clock;
    },
  };
  return api;
}

function readDefinitions(file = FILE) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

let shared = null;
/** The app's flags: the file, with FLAG_OVERRIDES applied when it is valid. */
function flags() {
  if (!shared) {
    const defs = readDefinitions();
    const parsed = parseOverrides(require('./settings').get().FLAG_OVERRIDES, defs);
    shared = createFlags({ defs, overrides: parsed.problems.length ? new Map() : parsed.map });
  }
  return shared;
}

module.exports = { FILE, check, dateRule, parseOverrides, createFlags, readDefinitions, flags };
