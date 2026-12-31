'use strict';
///////////////////////////////////////////////////////////////////////////
// The Activity section of My Account: the account's own history
///////////////////////////////////////////////////////////////////////////
// Built from the stored days (services/activity.js, the last 30 days),
// the running totals on the account (lifetime) and the last commands held
// in memory (services/recent-commands.js). Device names are looked up
// within the account when the page is built, so a renamed device shows
// its new name and a deleted one shows as deleted. Shown only while
// RECORD_TRAFFIC=1, and not to admin or service accounts.
//
// Figures:
//   commands       every command by platform (Alexa, Google Home)
//   stateUpdates   state updates received from the account's Node-RED
//   typical        the median of the web's handling time (from the stored
//                  buckets, interpolated inside the bucket, as Prometheus's
//                  histogram_quantile does), in ms, or null
//   noAnswer       commands with no answer in time (timeout and late)
//   parts          per platform, the average ms of each part for commands
//                  answered in time with every part measured: for Alexa the
//                  skill relay estimate when the relay sent its time
///////////////////////////////////////////////////////////////////////////
const { BUCKETS_MS } = require('./metrics');

const PLATFORMS = { a: 'alexa', g: 'google' };
const BOUNDS = BUCKETS_MS.map((ms) => ['le' + ms, ms]).concat([['inf', null]]);

const sum = (obj) =>
  Object.values(obj || {}).reduce(
    (n, v) => n + (Number.isFinite(v) ? v : 0),
    0
  );

/** The median from bucket counts { le5: n, ... inf: n }, or null. */
function medianOf(buckets) {
  const total = BOUNDS.reduce((n, [field]) => n + (buckets[field] || 0), 0);
  if (!total) return null;
  const half = total / 2;
  let seen = 0;
  let lower = 0;
  for (const [field, upper] of BOUNDS) {
    const n = buckets[field] || 0;
    if (n && seen + n >= half) {
      // Past the last bound: the last bound is all that is known
      if (upper === null) return lower;
      return Math.round(lower + ((half - seen) / n) * (upper - lower));
    }
    seen += n;
    if (upper !== null) lower = upper;
  }
  return lower;
}

/** The section's figures from the stored days of the account. */
function figuresOf(days) {
  const out = {
    commands: { alexa: 0, google: 0 },
    stateUpdates: 0,
    noAnswer: 0,
    typical: null,
    parts: {},
    any: false,
  };
  const buckets = {};
  const avg = {};
  for (const doc of days || []) {
    out.any = true;
    out.stateUpdates += Number(doc.su) || 0;
    for (const [p, name] of Object.entries(PLATFORMS)) {
      const c = (doc.c && doc.c[p]) || {};
      out.commands[name] += sum(c);
      out.noAnswer += (c.timeout || 0) + (c.late || 0);
      const l = (doc.l && doc.l[p]) || {};
      for (const [field, n] of Object.entries(l.t || {}))
        buckets[field] = (buckets[field] || 0) + (Number(n) || 0);
      for (const cohort of ['r', 'n']) {
        const v = l.avg && l.avg[cohort];
        if (!v || !v.n) continue;
        const key = name + '.' + cohort;
        avg[key] = avg[key] || { n: 0, service: 0, node_red: 0, relay: 0 };
        for (const part of ['n', 'service', 'node_red', 'relay'])
          avg[key][part] += Number(v[part]) || 0;
      }
    }
  }
  out.typical = medianOf(buckets);
  for (const name of Object.values(PLATFORMS)) {
    // Alexa with the relay's time when there is any; Google has no relay
    const a =
      avg[name + '.r'] && name === 'alexa'
        ? avg[name + '.r']
        : avg[name + '.n'];
    if (!a || !a.n) continue;
    out.parts[name] = {
      relay:
        name === 'alexa' && a === avg['alexa.r']
          ? Math.round(a.relay / a.n)
          : null,
      service: Math.round(a.service / a.n),
      node_red: Math.round(a.node_red / a.n),
    };
  }
  return out;
}

/** Which part takes most of the time over every platform shown. */
function slowestPart(parts) {
  const totals = { relay: 0, service: 0, node_red: 0 };
  for (const p of Object.values(parts))
    for (const k of Object.keys(totals)) totals[k] += p[k] || 0;
  const [name, ms] = Object.entries(totals).sort((a, b) => b[1] - a[1])[0];
  return ms > 0 ? name : null;
}

// Last commands in plain words: the stored name (services/usage.js, the
// Alexa interface and directive or the Google command) to its message,
// account.activity.command.<word>. One table for the page; the admin pages
// and the data export keep the stored names.
const COMMAND_WORDS = {
  'PowerController.TurnOn': 'turnOn',
  'PowerController.TurnOff': 'turnOff',
  OnOff: 'onOff',
  'BrightnessController.SetBrightness': 'setBrightness',
  BrightnessAbsolute: 'setBrightness',
  'BrightnessController.AdjustBrightness': 'adjustBrightness',
  BrightnessRelative: 'adjustBrightness',
  'ColorController.SetColor': 'setColour',
  ColorAbsolute: 'setColour',
  'ColorTemperatureController.SetColorTemperature': 'setColourTemperature',
  'ColorTemperatureController.DecreaseColorTemperature': 'warmer',
  'ColorTemperatureController.IncreaseColorTemperature': 'cooler',
  'ChannelController.ChangeChannel': 'changeChannel',
  selectChannel: 'changeChannel',
  'ChannelController.SkipChannels': 'skipChannels',
  relativeChannel: 'skipChannels',
  returnChannel: 'lastChannel',
  'InputController.SelectInput': 'selectInput',
  SetInput: 'selectInput',
  NextInput: 'nextInput',
  PreviousInput: 'previousInput',
  'LockController.Lock': 'lock',
  'LockController.Unlock': 'unlock',
  LockUnlock: 'lockUnlock',
  'PercentageController.SetPercentage': 'setPercentage',
  'PercentageController.AdjustPercentage': 'adjustPercentage',
  'PlaybackController.Play': 'play',
  'PlaybackController.Pause': 'pause',
  'PlaybackController.Stop': 'stop',
  'PlaybackController.StartOver': 'startOver',
  'PlaybackController.Previous': 'previous',
  'PlaybackController.Next': 'next',
  'PlaybackController.Rewind': 'rewind',
  'PlaybackController.FastForward': 'fastForward',
  mediaPause: 'pause',
  mediaResume: 'play',
  mediaStop: 'stop',
  mediaNext: 'next',
  mediaPrevious: 'previous',
  'RangeController.SetRangeValue': 'setLevel',
  'RangeController.AdjustRangeValue': 'adjustLevel',
  'SceneController.Activate': 'activateScene',
  ActivateScene: 'activateScene',
  'SceneController.Deactivate': 'deactivateScene',
  'Speaker.SetVolume': 'setVolume',
  setVolume: 'setVolume',
  'Speaker.AdjustVolume': 'adjustVolume',
  'StepSpeaker.AdjustVolume': 'adjustVolume',
  volumeRelative: 'adjustVolume',
  'Speaker.SetMute': 'mute',
  'StepSpeaker.SetMute': 'mute',
  mute: 'mute',
  'ThermostatController.SetTargetTemperature': 'setTemperature',
  ThermostatTemperatureSetpoint: 'setTemperature',
  ThermostatTemperatureSetRange: 'setTemperatureRange',
  'ThermostatController.AdjustTargetTemperature': 'adjustTemperature',
  TemperatureRelative: 'adjustTemperature',
  'ThermostatController.SetThermostatMode': 'setMode',
  ThermostatSetMode: 'setMode',
  'ThermostatController.ResumeSchedule': 'resumeSchedule',
  OpenClose: 'openClose',
  OpenCloseRelative: 'openCloseBy',
  SetFanSpeed: 'setFanSpeed',
  SetFanSpeedRelativeSpeed: 'adjustFanSpeed',
  Reverse: 'reverse',
};
/** The message key word for a stored command name; "other" when unknown. */
const commandWord = (name) =>
  Object.prototype.hasOwnProperty.call(COMMAND_WORDS, name)
    ? COMMAND_WORDS[name]
    : 'other';

/**
 * The last commands with device names from this account only: a device id
 * the account does not have shows as deleted.
 */
function lastCommands(entries, devices) {
  const names = new Map(
    (devices || []).map((d) => [String(d.endpointId), d.friendlyName || ''])
  );
  return (entries || []).map((e) => ({
    at: new Date(e.at),
    device:
      e.endpointId === null || e.endpointId === undefined
        ? null
        : names.has(String(e.endpointId))
          ? names.get(String(e.endpointId))
          : false,
    command: e.name,
    word: commandWord(e.name),
    platform: e.platform,
    outcome: e.outcome,
    ms: Number.isFinite(e.ms) ? Math.round(e.ms) : null,
  }));
}

const esc = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]
  );
const fx = (n) => Math.round(n * 100) / 100;
const niceMax = (ms) => {
  for (const step of [100, 200, 250, 500, 1000, 2000, 5000])
    if (ms <= step * 4) return step * 4;
  return Math.ceil(ms / 5000) * 5000;
};

/**
 * Where the time goes, as SVG: one stacked bar per platform. rows: [{
 * name, parts: { relay, service, node_red } }]; text: { relay, service,
 * node_red, ms(n), total(n) } words for titles and labels.
 */
function partsSvg({ id, rows, label, text, narrow = false }) {
  const width = narrow ? 340 : 520;
  const left = narrow ? 90 : 96;
  const right = width - (narrow ? 60 : 70);
  const rowH = 40;
  const totals = rows.map(
    (r) => (r.parts.relay || 0) + r.parts.service + r.parts.node_red
  );
  const max = niceMax(Math.max(1, ...totals));
  const x = (ms) => left + (ms / max) * (right - left);
  const axisY = rows.length * rowH + 8;
  const out = [];
  const ticks = narrow ? 2 : 4;
  for (let i = 0; i <= ticks; i += 1) {
    const v = (max / ticks) * i;
    const gx = fx(x(v));
    out.push(
      '<line class="viz-grid" x1="' +
        gx +
        '" x2="' +
        gx +
        '" y1="4" y2="' +
        axisY +
        '"/>'
    );
    out.push(
      '<text class="viz-tick" x="' +
        gx +
        '" y="' +
        (axisY + 18) +
        '" text-anchor="middle">' +
        esc(text.ms(v)) +
        '</text>'
    );
  }
  rows.forEach((row, i) => {
    const y = i * rowH + 8;
    out.push(
      '<text class="viz-name" x="0" y="' +
        (y + 17) +
        '">' +
        esc(row.name) +
        '</text>'
    );
    let at = 0;
    [
      ['relay', 's1'],
      ['service', 's2'],
      ['node_red', 's3'],
    ].forEach(([part, cls]) => {
      const ms = row.parts[part];
      if (!Number.isFinite(ms) || ms <= 0) return;
      const w = Math.max(1, x(at + ms) - x(at) - 2);
      out.push(
        '<rect class="' +
          cls +
          '" x="' +
          fx(x(at)) +
          '" y="' +
          y +
          '" width="' +
          fx(w) +
          '" height="24" rx="4"><title>' +
          esc(text[part] + ', ' + text.ms(ms)) +
          '</title></rect>'
      );
      at += ms;
    });
    out.push(
      '<text class="viz-value" x="' +
        fx(x(at) + 8) +
        '" y="' +
        (y + 17) +
        '">' +
        esc(text.ms(totals[i])) +
        '</text>'
    );
  });
  const height = axisY + 26;
  return (
    '<svg class="viz" id="' +
    esc(id) +
    '" viewBox="0 0 ' +
    width +
    ' ' +
    height +
    '" role="img" aria-labelledby="' +
    esc(id) +
    '-t">' +
    '<title id="' +
    esc(id) +
    '-t">' +
    esc(label) +
    '</title>' +
    out.join('') +
    '</svg>'
  );
}

module.exports = {
  figuresOf,
  medianOf,
  slowestPart,
  lastCommands,
  partsSvg,
  commandWord,
  COMMAND_WORDS,
};
