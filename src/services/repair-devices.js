'use strict';
///////////////////////////////////////////////////////////////////////////
// One-off: repair stored devices that break a rule in device-rules.js
// where the fix does not change how anyone addresses the device. Run by
// scripts/archive/repair-devices.js; see there for usage.
//
// Fixed, by rule code:
// Only clear-cut cases are changed; anything that would mean guessing how
// the physical device behaves is counted as "left" and not written.
// - thermostatModes.heatOrCool: modes are upper-cased and repeats dropped.
//   HEAT is added only when no mode, or AUTO alone, is stored, which is
//   what Alexa discovery already sends for those ("Alexa.ThermostatController":
//   supportedModes "must include at least one of HEAT or COOL"). Other
//   modes without HEAT or COOL (OFF, ECO, AUTO with OFF: a cooling-only
//   device could have them) and modes the portal does not offer are left
//   for the owner.
// - temperatureScale.required: a stored scale spelt another way (F,
//   farenheit, celsius) is corrected. With none, the scale is taken from
//   the account's country: Fahrenheit where Unicode CLDR prefers it for
//   temperature (common/supplemental/units.xml, unitPreferences
//   category="temperature" usage="weather": BS BZ KY PR PW US) and in the
//   other United States territories (AS GU MP UM VI), else Celsius (CLDR's
//   default for every other region, Liberia and Myanmar included).
//   Alexa and Google are told Celsius while no scale is stored, so Celsius
//   is always filled in, but Fahrenheit only when the device has no stored
//   temperature (range, legacy validRange, or temperature or setpoint in
//   its state) whose meaning would change. A scale that is stored but not
//   recognised is left.
// - colorTemperatureRange.invalid: rounded to whole kelvin, swapped if
//   reversed and limited to 1000 to 10000 ("Alexa.ColorTemperatureController":
//   "Valid values range from 1,000 to 10,000 absolute Kelvin"). With no
//   usable number at all, 2200 to 7000, the warmest and coolest of
//   Amazon's named shades of white (warm white 2200 K, cool white 7000 K,
//   same page). With only one usable bound, or bounds that are equal once
//   limited, it is left.
// - temperatureRange.invalid: swapped if reversed. Neither Amazon nor
//   Google documents a default thermostat range (Google's
//   thermostatTemperatureRange has none), so a range with no usable
//   numbers is removed: the range is optional, and a thermostat without
//   one accepts any setting, as it does today when the values are not
//   numbers. A range with one usable bound, or equal bounds, is left (the
//   rules need both, and removing it would drop a usable limit).
// - displayCategories.required and displayCategories.unknown: types are
//   upper-cased, unknown and repeated ones dropped, and a device left with
//   none gets OTHER, Amazon's display category for "an endpoint that
//   doesn't belong to one of the other categories" (Alexa.Discovery
//   display categories).
// - description.required: a missing or blank description becomes
//   "Device controlled by Node-RED". Alexa does not speak the
//   description; the friendly name was not used because it may itself be
//   unusable and would only repeat the name in the Alexa app.
// - description.length: cut at the last space within 128 characters (or
//   at 128 if there is none).
// Alexa discovery applies the same defaults when it builds a device that
// has not been repaired yet (device-rules.js alexaDefaults).
// Names are never changed: renaming breaks voice commands and routines.
//
// Each device is written once, with one updateOne guarded by the
// attributes, description, types and capabilities read, so a change made
// meanwhile is never overwritten. A repair is written only if the device
// then has none of the problems fixed and no new one. Devices not written
// because they changed meanwhile, and writes that failed, are kept in the
// progress file and tried again first when the run is resumed; while any
// is left the file stays and the run is reported as not complete. Output
// is counts only: no names, user names, ids or attribute values.
///////////////////////////////////////////////////////////////////////////
const mongoose = require('mongoose');
const Account = require('../models/account');
const Devices = require('../models/devices');
const {
  THERMOSTAT_MODES,
  hasHeatOrCool,
  problems,
  alexaDefaults,
  DISPLAY_CATEGORIES,
} = require('./device-rules');
const { ProgressFile, ProgressFileError } = require('./progress-file');

const ATTRIBUTE_RULES = [
  'thermostatModes.heatOrCool',
  'temperatureScale.required',
  'colorTemperatureRange.invalid',
  'temperatureRange.invalid',
];
const FIELD_RULES = [
  'displayCategories.required',
  'displayCategories.unknown',
  'description.required',
  'description.length',
];
const RULES = ATTRIBUTE_RULES.concat(FIELD_RULES);
const FAHRENHEIT_REGIONS = new Set([
  // CLDR temperature, usage weather
  'BS',
  'BZ',
  'KY',
  'PR',
  'PW',
  'US',
  // Other United States territories
  'AS',
  'GU',
  'MP',
  'UM',
  'VI',
]);
const SCALE_SPELLINGS = {
  C: 'CELSIUS',
  CELSIUS: 'CELSIUS',
  CENTIGRADE: 'CELSIUS',
  F: 'FAHRENHEIT',
  FAHRENHEIT: 'FAHRENHEIT',
  FARENHEIT: 'FAHRENHEIT',
};
const KELVIN_MIN = 1000;
const KELVIN_MAX = 10000;
const KELVIN_DEFAULT = { temperatureMinK: 2200, temperatureMaxK: 7000 };

/** The scale for an account's country (ISO 3166 code). */
const scaleForCountry = (country) =>
  FAHRENHEIT_REGIONS.has(String(country || '').toUpperCase())
    ? 'FAHRENHEIT'
    : 'CELSIUS';

// As device-rules.js reads numbers: numbers and non-empty strings
const asNumber = (value) =>
  typeof value === 'number' || (typeof value === 'string' && value.trim())
    ? Number(value)
    : NaN;
const codes = (device) => new Set(problems(device).map((p) => p.code));
const objectOrEmpty = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const present = (value) => value !== undefined && value !== null;

/**
 * Whether the device stores a temperature whose meaning depends on the
 * scale: a thermostat range, the legacy validRange, or a temperature or
 * setpoint in its state.
 */
function storesTemperatures(device) {
  const attributes = objectOrEmpty(device.attributes);
  const state = objectOrEmpty(device.state);
  const legacy = objectOrEmpty(device.validRange);
  return (
    present(attributes.temperatureRange) ||
    present(legacy.minimumValue) ||
    present(legacy.maximumValue) ||
    present(state.temperature) ||
    present(state.thermostatSetPoint)
  );
}

/**
 * The repair for one device (a plain object), or undefined when it has
 * none of the problems fixed here. country is called only when the scale
 * is missing. Returns { attributes, fields, actions: { code: action },
 * write }: attributes is undefined when no attribute is repaired, fields
 * holds the top-level fields replaced (description, displayCategories),
 * and write is false when nothing can be changed safely.
 */
async function planRepairAsync(device, country) {
  const before = codes(device);
  const todo = RULES.filter((code) => before.has(code));
  if (todo.length === 0) return undefined;
  const stored = device.attributes;
  // Shallow: each repair replaces a whole attribute, never part of one
  const attributes =
    stored && typeof stored === 'object' && !Array.isArray(stored)
      ? Object.assign({}, stored)
      : {};
  const actions = {};
  const fields = {};
  let noTemperatures = false;

  if (
    todo.includes('displayCategories.required') ||
    todo.includes('displayCategories.unknown')
  ) {
    const types = (
      Array.isArray(device.displayCategories) ? device.displayCategories : []
    )
      .map((c) => String(c).trim().toUpperCase())
      .filter(
        (c, i, all) => DISPLAY_CATEGORIES.includes(c) && all.indexOf(c) === i
      );
    const code = todo.includes('displayCategories.required')
      ? 'displayCategories.required'
      : 'displayCategories.unknown';
    fields.displayCategories = types.length > 0 ? types : ['OTHER'];
    actions[code] = types.length > 0 ? 'unknown types dropped' : 'set to OTHER';
  }

  if (
    todo.includes('description.required') ||
    todo.includes('description.length')
  ) {
    fields.description = alexaDefaults(device).description;
    if (todo.includes('description.required'))
      actions['description.required'] = 'set to the default';
    else actions['description.length'] = 'cut to 128 characters';
  }

  if (todo.includes('thermostatModes.heatOrCool')) {
    const stored = attributes.thermostatModes;
    const missing = stored === undefined || stored === null;
    const modes = (Array.isArray(stored) ? stored : [])
      .map((m) => String(m).trim().toUpperCase())
      .filter((m, i, all) => all.indexOf(m) === i);
    let action;
    if (!missing && !Array.isArray(stored)) {
      action = 'left: modes are not a list';
    } else if (modes.some((m) => !THERMOSTAT_MODES.includes(m))) {
      action = 'left: has modes the portal does not offer';
    } else if (hasHeatOrCool(modes)) {
      attributes.thermostatModes = modes;
      action = 'modes upper-cased';
    } else if (modes.every((m) => m === 'AUTO')) {
      modes.unshift('HEAT');
      attributes.thermostatModes = modes;
      action = 'HEAT added (no mode, or AUTO alone)';
    } else {
      action = 'left: no HEAT or COOL, and other modes stored';
    }
    actions['thermostatModes.heatOrCool'] = action;
  }

  if (todo.includes('temperatureScale.required')) {
    const spelt =
      SCALE_SPELLINGS[
        String(attributes.temperatureScale || '')
          .trim()
          .toUpperCase()
      ];
    const stored = attributes.temperatureScale;
    if (spelt) {
      attributes.temperatureScale = spelt;
      actions['temperatureScale.required'] = 'spelling corrected';
    } else if (
      stored !== undefined &&
      stored !== null &&
      String(stored).trim() !== ''
    ) {
      actions['temperatureScale.required'] = 'left: scale not recognised';
    } else {
      const scale = scaleForCountry(await country());
      if (scale === 'FAHRENHEIT' && storesTemperatures(device)) {
        actions['temperatureScale.required'] =
          'left: FAHRENHEIT from the account country, but stored temperatures would change meaning';
      } else {
        attributes.temperatureScale = scale;
        actions['temperatureScale.required'] =
          'set to ' + scale + ' from the account country';
        // Safe only while no temperature is stored: the write checks again
        if (scale === 'FAHRENHEIT') noTemperatures = true;
      }
    }
  }

  if (todo.includes('colorTemperatureRange.invalid')) {
    const range = objectOrEmpty(attributes.colorTemperatureRange);
    let min = Math.round(asNumber(range.temperatureMinK));
    let max = Math.round(asNumber(range.temperatureMaxK));
    const usable = [min, max].filter(Number.isFinite).length;
    if (min > max) [min, max] = [max, min];
    const clamp = (k) => Math.min(KELVIN_MAX, Math.max(KELVIN_MIN, k));
    min = clamp(min);
    max = clamp(max);
    if (usable === 0) {
      attributes.colorTemperatureRange = Object.assign({}, KELVIN_DEFAULT);
      actions['colorTemperatureRange.invalid'] = 'set to 2200-7000';
    } else if (usable === 1) {
      actions['colorTemperatureRange.invalid'] = 'left: one bound is usable';
    } else if (min < max) {
      attributes.colorTemperatureRange = {
        temperatureMinK: min,
        temperatureMaxK: max,
      };
      actions['colorTemperatureRange.invalid'] =
        'rounded, swapped or limited to 1000-10000';
    } else {
      actions['colorTemperatureRange.invalid'] =
        'left: bounds equal once limited to 1000-10000';
    }
  }

  if (todo.includes('temperatureRange.invalid')) {
    const range = objectOrEmpty(attributes.temperatureRange);
    const min = asNumber(range.temperatureMin);
    const max = asNumber(range.temperatureMax);
    const usable = [min, max].filter(Number.isFinite).length;
    if (usable === 2 && min > max) {
      attributes.temperatureRange = {
        temperatureMin: range.temperatureMax,
        temperatureMax: range.temperatureMin,
      };
      actions['temperatureRange.invalid'] = 'swapped';
    } else if (usable === 0) {
      delete attributes.temperatureRange;
      actions['temperatureRange.invalid'] = 'removed: no usable values';
    } else if (usable === 1) {
      actions['temperatureRange.invalid'] = 'left: one bound is usable';
    } else {
      actions['temperatureRange.invalid'] = 'left: minimum equals maximum';
    }
  }

  // Written only if every repair made took its problem away and added none
  const attributesRepaired = todo.some((code) =>
    ATTRIBUTE_RULES.includes(code)
  );
  const after = codes(
    Object.assign({}, device, fields, attributesRepaired ? { attributes } : {})
  );
  const made = todo.filter((code) => !actions[code].startsWith('left'));
  const write =
    made.length > 0 &&
    made.every((code) => !after.has(code)) &&
    [...after].every((code) => before.has(code));
  if (!write) {
    made.forEach((code) => {
      actions[code] = 'left: the repair did not pass the checks';
    });
  }
  return {
    attributes: attributesRepaired ? attributes : undefined,
    fields,
    actions,
    write,
    noTemperatures,
  };
}

// The update for a plan: the top-level fields it replaces, and only the
// attributes it replaces or removes, or the whole attributes object when
// the stored one is not an object
function updateFor(device, plan) {
  const fields = plan.fields || {};
  const stored = device.attributes;
  if (!plan.attributes) return { $set: Object.assign({}, fields) };
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
    return { $set: Object.assign({}, fields, { attributes: plan.attributes }) };
  }
  const $set = Object.assign({}, fields);
  const $unset = {};
  new Set([...Object.keys(stored), ...Object.keys(plan.attributes)]).forEach(
    (key) => {
      if (!(key in plan.attributes)) $unset['attributes.' + key] = '';
      else if (plan.attributes[key] !== stored[key])
        $set['attributes.' + key] = plan.attributes[key];
    }
  );
  const update = {};
  if (Object.keys($set).length) update.$set = $set;
  if (Object.keys($unset).length) update.$unset = $unset;
  return update;
}

// The stored temperatures (besides attributes.temperatureRange) that would
// change meaning with a scale set: null matches a field missing or null,
// which storesTemperatures counts as not stored
const NO_TEMPERATURES = {
  'state.temperature': null,
  'state.thermostatSetPoint': null,
  'validRange.minimumValue': null,
  'validRange.maximumValue': null,
};

/**
 * Write a planned repair: one updateOne, matched on the attributes,
 * description, types and capabilities read (the plan depends on all of
 * them), so a device changed meanwhile is left alone. Returns true when
 * written.
 */
async function writeRepairAsync(device, plan) {
  if (!plan || !plan.write) return false;
  const asRead = (value) => (value === undefined ? null : value);
  const result = await Devices.collection.updateOne(
    {
      _id: device._id,
      attributes: asRead(device.attributes),
      description: asRead(device.description),
      displayCategories: asRead(device.displayCategories),
      capabilities: asRead(device.capabilities),
      // Fahrenheit from the account country: still no temperature stored
      // (attributes.temperatureRange is part of attributes above)
      ...(plan.noTemperatures ? NO_TEMPERATURES : {}),
    },
    updateFor(device, plan)
  );
  return result.matchedCount === 1;
}

const STATE = { kind: 'repair-devices', version: 2 };
// Failed or skipped devices kept for a retry; more stops the run
const MAX_FAILED = 1000;
// Devices between checkpoints; at most this many are checked again after a
// crash (a repair already written is not repeated: the device no longer
// has the problem)
const CHECKPOINT_EVERY = 100;
const ID = /^[0-9a-f]{24}$/;

const isCount = (n) => Number.isInteger(n) && n >= 0;
const isCounts = (o) =>
  o &&
  typeof o === 'object' &&
  !Array.isArray(o) &&
  Object.values(o).every(isCount);

// What a resumed progress file must hold
function checkState(s) {
  const bad = (what) => {
    throw new ProgressFileError(
      'the progress file is damaged (' + what + '); it was left as it is'
    );
  };
  const scope = s.scope;
  if (
    !scope ||
    typeof scope !== 'object' ||
    (scope.all !== true && !ID.test(String(scope.account)))
  )
    bad('scope');
  if (s.lastId !== null && !ID.test(String(s.lastId))) bad('position');
  if (!isCount(s.checked) || !isCounts(s.rules) || !isCounts(s.outcome))
    bad('counts');
  if (
    !Array.isArray(s.failed) ||
    s.failed.length > MAX_FAILED ||
    !s.failed.every((id) => ID.test(String(id)))
  )
    bad('failures');
}

/**
 * options:
 *   apply         write the repairs (default false: dry run, counts only)
 *   account       only this account's devices (its _id)
 *   all           every device (an applying run needs account or all)
 *   progressFile  new progress file for this run (apply only): created
 *                 exclusively, checkpointed atomically and removed when the
 *                 run finishes with nothing left to retry
 *   resume        progress file of an interrupted run to continue (apply
 *                 only); account and all, if given, must match it
 *   log           line printer (default console.log)
 * Resolves { apply, complete, checked, rules, outcome, failed,
 * progressFile }: complete is false while a device is left to retry.
 * Prints counts only.
 */
async function repairDevicesAsync(options = {}) {
  const apply = Boolean(options.apply);
  const log = options.log || ((line) => console.log(line));
  const account = options.account ? String(options.account) : undefined;
  if (account && !mongoose.isValidObjectId(account))
    throw new ProgressFileError('--account takes an account id');
  if (account && options.all)
    throw new ProgressFileError('choose either --account or --all');
  if (options.resume && options.progressFile)
    throw new ProgressFileError('choose either a new progress file or resume');
  if ((options.resume || options.progressFile) && !apply)
    throw new ProgressFileError('a progress file is only for an applying run');
  if (apply && !options.resume && !account && !options.all)
    throw new ProgressFileError('an applying run needs --account or --all');

  let progress;
  let state;
  if (options.resume) {
    [progress, state] = ProgressFile.resume(options.resume, {
      kind: STATE.kind,
      version: STATE.version,
      check: checkState,
    });
    // No ids in these messages
    if (options.all && state.scope.all !== true)
      throw new ProgressFileError('--all differs from the run being resumed');
    if (account && state.scope.account !== account.toLowerCase())
      throw new ProgressFileError(
        '--account differs from the run being resumed'
      );
  } else {
    state = {
      scope: account ? { account: account.toLowerCase() } : { all: true },
      lastId: null,
      checked: 0,
      rules: {},
      outcome: {},
      failed: [],
    };
    if (apply && options.progressFile) {
      progress = ProgressFile.create(options.progressFile, STATE, state);
    }
  }

  const filter = {};
  if (state.scope.account) {
    const owner = await Account.findById(state.scope.account, {
      username: 1,
    });
    if (!owner) throw new ProgressFileError('No account has that id');
    filter.username = owner.username;
  }
  const count = (group, key) => {
    state[group][key] = (state[group][key] || 0) + 1;
  };

  const countries = new Map();
  const countryOf = (username) => async () => {
    if (!countries.has(username)) {
      const owner = await Account.findOne({ username }, { country: 1 });
      countries.set(username, owner ? owner.country : undefined);
    }
    return countries.get(username);
  };

  const retry = state.failed;
  log(
    (apply ? 'Repairing' : 'Dry run') +
      ': ' +
      (state.scope.account ? 'one account' : 'all accounts') +
      (options.resume
        ? ' (resuming after ' +
          state.checked +
          ' devices, ' +
          retry.length +
          ' to try again)'
        : '')
  );

  // Plans and, when applying, writes one device; true when nothing is
  // left to do for it
  async function repairAsync(device, { retried }) {
    const plan = await planRepairAsync(device, countryOf(device.username));
    if (!plan) {
      if (retried) count('outcome', 'tried again: nothing left to repair');
      return true;
    }
    if (!retried) {
      Object.entries(plan.actions).forEach(([code, action]) =>
        count('rules', code + ': ' + action)
      );
    }
    const label = (text) => (retried ? 'tried again: ' : '') + text;
    if (!plan.write) {
      count('outcome', label('left unchanged'));
      return true;
    }
    if (!apply) {
      count('outcome', 'to change');
      return true;
    }
    let written;
    try {
      written = await writeRepairAsync(device, plan);
    } catch (e) {
      count('outcome', label('failed to write'));
      return false;
    }
    count(
      'outcome',
      label(written ? 'changed' : 'changed meanwhile, not written')
    );
    return written;
  }

  let retryAt = 0;
  const owed = () => state.failed.concat(retry.slice(retryAt));
  const checkpoint = () => {
    if (progress) progress.save(Object.assign({}, state, { failed: owed() }));
  };
  // Checked before the device is added, so the progress file never holds
  // more than MAX_FAILED; a device not added is checked again on resume
  // (state.lastId is the one before it)
  const keep = (device) => {
    if (state.failed.length + retry.length - retryAt >= MAX_FAILED) {
      throw new ProgressFileError(
        'more than ' +
          MAX_FAILED +
          ' devices could not be written; stopped. Check the database, then continue with --apply --resume'
      );
    }
    state.failed.push(String(device._id));
  };

  state.failed = [];
  let sinceCheckpoint = 0;
  try {
    // Devices not written in the interrupted run first
    for (; retryAt < retry.length; ) {
      const device = await Devices.collection.findOne(
        Object.assign({}, filter, {
          _id: new mongoose.Types.ObjectId(retry[retryAt]),
        })
      );
      retryAt += 1;
      if (device && !(await repairAsync(device, { retried: true })))
        keep(device);
    }
    const cursorFilter = Object.assign({}, filter);
    if (state.lastId) {
      cursorFilter._id = { $gt: new mongoose.Types.ObjectId(state.lastId) };
    }
    const cursor = Devices.collection
      .find(cursorFilter, { sort: { _id: 1 } })
      .batchSize(500);
    for await (const device of cursor) {
      if (!(await repairAsync(device, { retried: false }))) keep(device);
      state.checked += 1;
      state.lastId = String(device._id);
      if (++sinceCheckpoint >= CHECKPOINT_EVERY) {
        checkpoint();
        sinceCheckpoint = 0;
      }
    }
  } catch (e) {
    // Keep what was done; the device being repaired is checked again
    try {
      checkpoint();
    } catch (saveError) {
      // the original error is the one to report
    }
    throw e;
  }
  checkpoint();

  log(state.checked + ' devices checked');
  Object.keys(state.rules)
    .sort()
    .forEach((key) => log('  ' + key + ': ' + state.rules[key]));
  Object.keys(state.outcome)
    .sort()
    .forEach((key) => log(key + ': ' + state.outcome[key]));
  const complete = state.failed.length === 0;
  if (complete) {
    if (progress) progress.remove();
  } else {
    log(
      state.failed.length +
        ' devices were not written' +
        (progress
          ? '; the progress file is kept: continue with --apply --resume to try them again'
          : '; run the same command again to try them again')
    );
  }
  return {
    apply,
    complete,
    checked: state.checked,
    rules: state.rules,
    outcome: state.outcome,
    failed: state.failed.length,
    progressFile: progress && progress.file,
  };
}

module.exports = {
  RULES,
  STATE,
  scaleForCountry,
  planRepairAsync,
  writeRepairAsync,
  repairDevicesAsync,
};
