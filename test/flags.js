// Feature flags under the tests: force a flag's variant, and the flags'
// clock. The runner (run.js) puts every flag back to its file state before
// each test file, with the flags' clock before the privacy notice date
// (PINNED), so a flag on from that date is off unless a test turns it on.
// Turning a notice flag on also moves the flags' clock past the notice
// date, which its decision needs (src/config/features.js).
'use strict';
const path = require('path');

const SRC = path.resolve(process.env.SRC_DIR || path.join(__dirname, '..', 'src'));
const PINNED = Date.parse('2027-01-01T00:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

const flagsModule = () => require(path.join(SRC, 'config', 'flags'));
const features = () => require(path.join(SRC, 'config', 'features'));

/** Forces key to variant. */
function set(key, variant) {
  const f = flagsModule().flags();
  f.testing.set(key, variant);
  if (features().NOTICE_FLAGS.includes(key) && variant === 'on') {
    const after = features().noticeEffectiveMs() + DAY;
    f.testing.setClock(() => Math.max(Date.now(), after));
  }
}

/** Every flag back to its file state, the clock back to PINNED. */
function reset() {
  const f = flagsModule().flags();
  f.testing.clear();
  f.testing.setClock(() => PINNED);
}

/** The flags' clock: a function giving milliseconds. */
function setClock(fn) {
  flagsModule().flags().testing.setClock(fn);
}

/**
 * Names the early-access accounts (FEATURE_TEST_ACCOUNTS) and matches them
 * to accounts, as start-up does; no names clears them.
 */
async function earlyAccess(names) {
  if (names) process.env.FEATURE_TEST_ACCOUNTS = names;
  else delete process.env.FEATURE_TEST_ACCOUNTS;
  return features().resolveEarlyAccessAsync();
}

module.exports = { set, reset, setClock, earlyAccess, PINNED, SRC };
