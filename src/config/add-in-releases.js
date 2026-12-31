'use strict';
///////////////////////////////////////////////////////////////////////////
// The add-in releases the service knows about: config/add-in-releases.json,
// product data that changes with a web release.
//
//   latest            the newest add-in release on npm (x.y.z)
//   oldestSupported   older releases show "no longer supported" on My Devices
//   releaseLines      the release lines the service supports ("0.5"); a
//                     version outside them counts as later or unsupported,
//                     and the add-in version groups come from them
//   knownProblems     [{ version, summary }]: releases with a known problem
//                     (summary in English, for Admin only)
//
// Versions compare by number, part by part (0.10.0 is newer than 0.9.9).
// When a new add-in is published, edit the file, and add its line to
// releaseLines for a new line.
///////////////////////////////////////////////////////////////////////////
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, 'add-in-releases.json');
const RELEASE = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
const LINE = /^(\d{1,4})\.(\d{1,4})$/;

/** [major, minor, patch] of an x.y.z release, or null. */
function parts(version) {
  const m = RELEASE.exec(String(version || '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** -1, 0 or 1 as release a is older, the same or newer than b; null when either is not x.y.z. */
function compare(a, b) {
  const x = parts(a);
  const y = parts(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

/** The release line of a version ("0.5" for 0.5.2), or null. */
function lineOf(version) {
  const p = parts(version);
  return p ? p[0] + '.' + p[1] : null;
}

/** Problems with the data (an empty list when it is usable). */
function check(data) {
  const problems = [];
  const say = (t) => problems.push('add-in-releases.json: ' + t);
  if (!data || typeof data !== 'object') return ['add-in-releases.json is not an object'];
  if (data.schemaVersion !== 1) say('schemaVersion must be 1');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(data.updated))) say('updated must be YYYY-MM-DD');
  if (!parts(data.latest)) say('latest must be x.y.z');
  if (!parts(data.oldestSupported)) say('oldestSupported must be x.y.z');
  if (parts(data.latest) && parts(data.oldestSupported) && compare(data.oldestSupported, data.latest) > 0)
    say('oldestSupported must not be newer than latest');
  if (!Array.isArray(data.releaseLines) || data.releaseLines.length === 0 || !data.releaseLines.every((l) => LINE.test(l)))
    say('releaseLines must be a list of x.y lines');
  else if (parts(data.latest) && !data.releaseLines.includes(lineOf(data.latest)))
    say('the line of latest must be in releaseLines');
  if (!Array.isArray(data.knownProblems)) say('knownProblems must be a list');
  else {
    const seen = new Set();
    for (const p of data.knownProblems) {
      if (!p || !parts(p.version) || typeof p.summary !== 'string' || p.summary.trim() === '')
        say('each known problem needs a version (x.y.z) and a summary');
      else if (seen.has(p.version)) say('known problem ' + p.version + ' is listed twice');
      else seen.add(p.version);
    }
  }
  return problems;
}

let data = null;
/** The data from the file (read once). */
function releases() {
  if (!data) data = Object.freeze(JSON.parse(fs.readFileSync(FILE, 'utf8')));
  return data;
}

/**
 * What My Devices says about a bridge's add-in version:
 * 'unsupported' (older than oldestSupported, or outside the release lines),
 * 'problem' (a known problem), 'update' (older than latest), or null.
 * A version that is not x.y.z (a pre-release) gives null.
 */
function supportOf(version, d = releases()) {
  if (!parts(version)) return null;
  if (compare(version, d.oldestSupported) < 0) return 'unsupported';
  const line = lineOf(version);
  const newest = d.releaseLines.map((l) => l + '.0').sort((a, b) => compare(a, b)).pop();
  if (!d.releaseLines.includes(line) && compare(version, newest) < 0) return 'unsupported';
  if ((d.knownProblems || []).some((p) => p.version === version))
    return compare(version, d.latest) < 0 ? 'problem' : 'problem-no-update';
  if (compare(version, d.latest) < 0) return 'update';
  return null;
}

/** For tests: read the file again, or use data. */
function resetForTests(next) {
  data = next ? Object.freeze(next) : null;
}

module.exports = { FILE, parts, compare, lineOf, check, releases, supportOf, resetForTests };
