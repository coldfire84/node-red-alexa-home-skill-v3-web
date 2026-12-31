'use strict';
///////////////////////////////////////////////////////////////////////////
// The wait between motion and no motion in Alexa change reports.
//
// Alexa.MotionSensor: "When a motion sensor changes to DETECTED, and then
// changes to NOT_DETECTED, you must wait at least 30 seconds before
// sending the second change report."
//
// - The time each endpoint (key: account and endpoint) last reported
//   DETECTED is kept for options.gapMs.
// - A report that changes motion to NOT_DETECTED sooner waits until
//   options.gapMs after that DETECTED, then is sent.
// - Nothing is dropped: a newer report for the endpoint replaces the
//   waiting one (which resolves { ok: false, outcome: 'superseded' }). The
//   caller keeps motion in the newer report's changed properties while one
//   waits (holding), so it waits for the same moment; a newer DETECTED is
//   sent at once.
// - Only Alexa reports wait: the stored state, Google and the state Alexa
//   asks for are not delayed. Contact sensors have no such rule.
// - At most options.maxTracked endpoints are tracked; past that, a report
//   is sent without waiting, as before.
// - A restart must not lose a waiting report (Alexa would think motion
//   goes on): state.js saves its due time with the device
//   (alexaMotionDue) and sends it after a restart (resumeMotionReportsAsync).
///////////////////////////////////////////////////////////////////////////

const options = {
  gapMs: 30 * 1000,
  maxTracked: 10000,
};

const detectedAt = new Map(); // key -> ms when DETECTED was last reported
const held = new Map(); // key -> { timer, resolve }

/** True while a report for key waits for the gap to end. */
const holding = (key) => held.has(key);

function remember(key, now) {
  detectedAt.delete(key);
  detectedAt.set(key, now);
  // Map order is oldest first
  for (const k of detectedAt.keys()) {
    if (detectedAt.size <= options.maxTracked) break;
    detectedAt.delete(k);
  }
}

/**
 * When a NOT_DETECTED report for key would be sent (ms), or undefined for
 * now. The caller saves it, so the report survives a restart.
 */
function dueAt(key, now = Date.now()) {
  const since = detectedAt.get(key);
  if (since === undefined) return undefined;
  const due = since + options.gapMs;
  // The gap has ended: no need to keep the time
  if (due <= now) {
    detectedAt.delete(key);
    return undefined;
  }
  if (!held.has(key) && held.size >= options.maxTracked) return undefined;
  return due;
}

/**
 * Send a report for key, now or when the gap ends. motion: the
 * detectionState value the report changes, or undefined when it does not
 * change motion. send() sends it; its result resolves the promise.
 * savedDue (ms), when given, is the no motion report's saved due time.
 */
function schedule(key, motion, send, savedDue) {
  const previous = held.get(key);
  if (previous) {
    held.delete(key);
    clearTimeout(previous.timer);
    previous.resolve({ ok: false, outcome: 'superseded' });
  }
  const now = Date.now();
  if (motion === 'DETECTED') {
    remember(key, now);
    return send();
  }
  // The due time saved with the state wins (it holds across a restart)
  let due;
  if (motion === 'NOT_DETECTED')
    due = savedDue !== undefined ? savedDue : dueAt(key, now);
  if (due === undefined || due <= now) return send();
  const wait = due - now;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      held.delete(key);
      Promise.resolve()
        .then(send)
        .then(resolve, () => resolve({ ok: false, outcome: 'error' }));
    }, wait);
    if (timer.unref) timer.unref();
    held.set(key, { timer, resolve });
  });
}

/** For tests: { tracked, waiting }. */
const pending = () => ({ tracked: detectedAt.size, waiting: held.size });

module.exports = { options, holding, dueAt, schedule, pending };
