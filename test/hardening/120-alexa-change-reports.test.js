'use strict';
// Alexa change reports from state sent by Node-RED (Alexa.ChangeReport):
// "You include only property values that changed in the Payload object",
// the other properties go in context; a sensor reading is a
// PHYSICAL_INTERACTION, as in Amazon's MotionSensor, ContactSensor and
// TemperatureSensor examples. Before, every report marked every property
// as changed, with cause APP_INTERACTION.
const assert = require('assert/strict');
const path = require('path');
const alexaSchema = require('../specs/alexa-schema');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { SRC, fixtures }) => {
  const alexa = require(path.join(SRC, 'services', 'func-alexa'));
  const state = require(path.join(SRC, 'services', 'state'));
  const gap = require(path.join(SRC, 'services', 'motion-report-gap'));
  const user = await fixtures.createUser();
  await fixtures.Account.updateOne({ _id: user._id }, { $set: { activeServices: ['Amazon'] } });
  const sent = [];
  const saved = Object.assign({}, state.alexaReporting);
  state.alexaReporting.enabled = true;
  state.alexaReporting.send = async (u, report) => {
    report.event.endpoint.scope.token = 'Atza|token';
    sent.push(report);
    return { ok: true, outcome: 'accepted' };
  };
  const update = async (device, s) => {
    const result = await state.updateDeviceState(user.username, device.endpointId, { state: s });
    await tick();
    return result;
  };
  const last = () => sent[sent.length - 1];
  const names = (properties) => properties.map((p) => p.namespace + '.' + p.name).sort();
  const valid = (report) => assert.deepEqual(alexaSchema.validate(report), []);
  const device = (type, capabilities, s = {}) =>
    fixtures.createDevice(user, {
      displayCategories: [type],
      capabilities,
      reportState: true,
      attributes: { temperatureScale: 'CELSIUS' },
      state: s,
    });

  try {
    await t.test('a motion sensor: DETECTED is changed, with cause PHYSICAL_INTERACTION', async () => {
      const sensor = await device('MOTION_SENSOR', ['MotionSensor'], { motion: 'NOT_DETECTED' });
      const from = sent.length;
      await update(sensor, { motion: 'DETECTED' });
      assert.equal(sent.length, from + 1);
      const report = last();
      valid(report);
      assert.equal(report.event.payload.change.cause.type, 'PHYSICAL_INTERACTION');
      assert.deepEqual(names(report.event.payload.change.properties), ['Alexa.MotionSensor.detectionState']);
      assert.equal(report.event.payload.change.properties[0].value, 'DETECTED');
      assert.deepEqual(names(report.context.properties), ['Alexa.EndpointHealth.connectivity']);
    });

    await t.test('contact and temperature readings are PHYSICAL_INTERACTION too', async () => {
      const door = await device('CONTACT_SENSOR', ['ContactSensor'], { contact: 'NOT_DETECTED' });
      await update(door, { contact: 'DETECTED' });
      valid(last());
      assert.equal(last().event.payload.change.cause.type, 'PHYSICAL_INTERACTION');
      const thermostat = await fixtures.createDevice(user, {
        displayCategories: ['THERMOSTAT'],
        capabilities: ['ThermostatController', 'TemperatureSensor'],
        reportState: true,
        attributes: { temperatureScale: 'CELSIUS', thermostatModes: ['HEAT'] },
        state: { thermostatSetPoint: 20, thermostatMode: 'HEAT', temperature: 19 },
      });
      await update(thermostat, { temperature: 19.5 });
      valid(last());
      assert.equal(last().event.payload.change.cause.type, 'PHYSICAL_INTERACTION');
      assert.deepEqual(names(last().event.payload.change.properties), ['Alexa.TemperatureSensor.temperature']);
      assert.deepEqual(names(last().context.properties), [
        'Alexa.EndpointHealth.connectivity',
        'Alexa.ThermostatController.targetSetpoint',
        'Alexa.ThermostatController.thermostatMode',
      ]);
      // A new setpoint is not a sensor reading
      await update(thermostat, { thermostatSetPoint: 21 });
      valid(last());
      assert.equal(last().event.payload.change.cause.type, 'APP_INTERACTION');
      assert.deepEqual(names(last().event.payload.change.properties), ['Alexa.ThermostatController.targetSetpoint']);
    });

    await t.test('a light: only what changed is in change, the rest in context', async () => {
      const light = await device('LIGHT', ['PowerController', 'BrightnessController'], { power: 'OFF', brightness: 40 });
      await update(light, { power: 'ON' });
      const report = last();
      valid(report);
      assert.equal(report.event.payload.change.cause.type, 'APP_INTERACTION');
      assert.deepEqual(names(report.event.payload.change.properties), ['Alexa.PowerController.powerState']);
      assert.deepEqual(names(report.context.properties), [
        'Alexa.BrightnessController.brightness',
        'Alexa.EndpointHealth.connectivity',
      ]);
    });

    await t.test('a change Alexa is not told about sends no report', async () => {
      const tv = await device('LIGHT', ['PowerController', 'Speaker'], { power: 'ON', volume: 10 });
      const from = sent.length;
      assert.equal((await update(tv, { volume: 20 })).outcome, 'updated');
      assert.equal(sent.length, from);
    });

    await t.test('after a failed report every property is in change again', async () => {
      const light = await device('LIGHT', ['PowerController', 'BrightnessController'], { power: 'OFF', brightness: 40 });
      const send = state.alexaReporting.send;
      state.alexaReporting.send = async (u, report) => {
        sent.push(report);
        return { ok: false, outcome: 'error' };
      };
      try {
        await update(light, { power: 'ON' });
      } finally {
        state.alexaReporting.send = send;
      }
      await update(light, { power: 'ON' });
      assert.deepEqual(names(last().event.payload.change.properties), [
        'Alexa.BrightnessController.brightness',
        'Alexa.EndpointHealth.connectivity',
        'Alexa.PowerController.powerState',
      ]);
      assert.deepEqual(last().context.properties, []);
      valid(last());
    });

    await t.test('every device type with Report state on is reported: sensors on any type, switches', async () => {
      for (const [type, capabilities, before, after, property] of [
        ['OTHER', ['MotionSensor'], { motion: 'NOT_DETECTED' }, { motion: 'DETECTED' }, 'Alexa.MotionSensor.detectionState'],
        ['OTHER', ['ContactSensor'], { contact: 'NOT_DETECTED' }, { contact: 'DETECTED' }, 'Alexa.ContactSensor.detectionState'],
        ['TEMPERATURE_SENSOR', ['TemperatureSensor'], { temperature: 18 }, { temperature: 18.5 }, 'Alexa.TemperatureSensor.temperature'],
        ['SWITCH', ['PowerController'], { power: 'OFF' }, { power: 'ON' }, 'Alexa.PowerController.powerState'],
      ]) {
        const d = await device(type, capabilities, before);
        const from = sent.length;
        await update(d, after);
        assert.equal(sent.length, from + 1, type + ' ' + capabilities);
        valid(last());
        assert.deepEqual(names(last().event.payload.change.properties), [property]);
      }
      // Report state off: nothing
      const quiet = await fixtures.createDevice(user, {
        displayCategories: ['MOTION_SENSOR'],
        capabilities: ['MotionSensor'],
        reportState: false,
        state: { motion: 'NOT_DETECTED' },
      });
      const from = sent.length;
      await update(quiet, { motion: 'DETECTED' });
      assert.equal(sent.length, from);
    });

    await t.test('Alexa.MotionSensor: no motion waits 30 seconds after motion; nothing is dropped', async () => {
      const GAP = 300;
      const savedGap = gap.options.gapMs;
      gap.options.gapMs = GAP;
      try {
        const sensor = await device('MOTION_SENSOR', ['MotionSensor'], { motion: 'NOT_DETECTED' });
        const value = (report) => report.event.payload.change.properties.find((p) => p.name === 'detectionState').value;
        let from = sent.length;
        const start = Date.now();
        await update(sensor, { motion: 'DETECTED' });
        assert.equal(sent.length, from + 1, 'motion goes at once');
        await update(sensor, { motion: 'NOT_DETECTED' });
        assert.equal(sent.length, from + 1, 'no motion waits');
        assert.equal(gap.pending().waiting, 1);
        // Stored at once all the same
        assert.equal((await fixtures.Devices.findById(sensor._id)).state.motion, 'NOT_DETECTED');
        await tick(GAP + 100);
        assert.equal(sent.length, from + 2);
        assert.equal(value(last()), 'NOT_DETECTED');
        assert.ok(Date.now() - start >= GAP);
        valid(last());

        // Motion again while no motion waits: the waiting report is replaced
        // and motion is sent at once
        from = sent.length;
        await update(sensor, { motion: 'DETECTED' });
        await update(sensor, { motion: 'NOT_DETECTED' });
        await update(sensor, { motion: 'DETECTED' });
        assert.equal(sent.length, from + 2);
        assert.deepEqual(sent.slice(from).map(value), ['DETECTED', 'DETECTED']);
        assert.equal(gap.pending().waiting, 0);
        // No motion again: waits, and is the last thing Alexa is told
        await update(sensor, { motion: 'NOT_DETECTED' });
        await tick(GAP + 100);
        assert.equal(value(last()), 'NOT_DETECTED');

        // Long after motion: no wait
        await tick(GAP);
        from = sent.length;
        await update(sensor, { motion: 'DETECTED' });
        await tick(GAP + 50);
        await update(sensor, { motion: 'NOT_DETECTED' });
        assert.equal(sent.length, from + 2);

        // Another change on the device while no motion waits: one report,
        // the newest, with no motion still marked as changed
        const combo = await device('OTHER', ['MotionSensor', 'TemperatureSensor'], { motion: 'NOT_DETECTED', temperature: 18 });
        from = sent.length;
        await update(combo, { motion: 'DETECTED' });
        await update(combo, { motion: 'NOT_DETECTED' });
        await update(combo, { temperature: 19 });
        assert.equal(sent.length, from + 1);
        await tick(GAP + 100);
        assert.equal(sent.length, from + 2);
        assert.deepEqual(names(last().event.payload.change.properties), [
          'Alexa.MotionSensor.detectionState',
          'Alexa.TemperatureSensor.temperature',
        ]);
        assert.equal(value(last()), 'NOT_DETECTED');
        valid(last());

        // Contact sensors do not wait
        const door = await device('CONTACT_SENSOR', ['ContactSensor'], { contact: 'NOT_DETECTED' });
        from = sent.length;
        await update(door, { contact: 'DETECTED' });
        await update(door, { contact: 'NOT_DETECTED' });
        assert.equal(sent.length, from + 2);
      } finally {
        gap.options.gapMs = savedGap;
      }
    });

    await t.test('a waiting no motion report is saved with the device, and sent after a restart', async () => {
      const GAP = 300;
      const savedGap = gap.options.gapMs;
      gap.options.gapMs = GAP;
      const saved = async (d) => (await fixtures.Devices.findById(d._id).lean()).alexaMotionDue;
      const value = (report) => report.event.payload.change.properties.find((p) => p.name === 'detectionState').value;
      try {
        const sensor = await device('MOTION_SENSOR', ['MotionSensor'], { motion: 'NOT_DETECTED' });
        await update(sensor, { motion: 'DETECTED' });
        assert.equal(await saved(sensor), undefined, 'motion is sent at once, nothing saved');
        await update(sensor, { motion: 'NOT_DETECTED' });
        const due = await saved(sensor);
        assert.ok(due instanceof Date && due.getTime() > Date.now(), 'the due time is saved');
        await tick(GAP + 100);
        assert.equal(value(last()), 'NOT_DETECTED');
        assert.equal(await saved(sensor), undefined, 'cleared once sent');

        // A restart: what was saved is sent (now, as its time has passed),
        // with only motion in change
        const lost = await device('MOTION_SENSOR', ['MotionSensor'], { motion: 'NOT_DETECTED', time: '2026-12-31T10:00:00.000Z' });
        await fixtures.Devices.updateOne({ _id: lost._id }, { $set: { alexaMotionDue: new Date(Date.now() - 1000) } });
        // Motion since then: nothing to send, the saved time is cleared
        const moving = await device('MOTION_SENSOR', ['MotionSensor'], { motion: 'DETECTED' });
        await fixtures.Devices.updateOne({ _id: moving._id }, { $set: { alexaMotionDue: new Date(Date.now() - 1000) } });
        const from = sent.length;
        assert.ok((await state.resumeMotionReportsAsync()) >= 2);
        await tick(100);
        const reports = sent.slice(from);
        assert.equal(reports.length, 1);
        assert.equal(reports[0].event.endpoint.endpointId, String(lost.endpointId));
        assert.equal(value(reports[0]), 'NOT_DETECTED');
        assert.deepEqual(names(reports[0].event.payload.change.properties), ['Alexa.MotionSensor.detectionState']);
        assert.equal(reports[0].event.payload.change.cause.type, 'PHYSICAL_INTERACTION');
        valid(reports[0]);
        assert.equal(await saved(lost), undefined);
        assert.equal(await saved(moving), undefined);

        // A due time still to come waits for it
        const soon = await device('MOTION_SENSOR', ['MotionSensor'], { motion: 'NOT_DETECTED', time: '2026-12-31T10:00:00.000Z' });
        await fixtures.Devices.updateOne({ _id: soon._id }, { $set: { alexaMotionDue: new Date(Date.now() + 200) } });
        const before = sent.length;
        await state.resumeMotionReportsAsync();
        await tick(50);
        assert.equal(sent.length, before, 'not yet');
        await tick(300);
        assert.equal(sent.length, before + 1);
        assert.equal(await saved(soon), undefined);
      } finally {
        gap.options.gapMs = savedGap;
      }
    });

    await t.test('a change in a report that was replaced or not delivered goes in the next report', async () => {
      const tv = await device('LIGHT', ['PowerController', 'BrightnessController'], { power: 'OFF', brightness: 10 });
      const send = state.alexaReporting.send;
      // The first report is replaced in the queue before it goes
      let replace = 1;
      state.alexaReporting.send = async (u, report) => {
        if (replace-- > 0) return { ok: false, outcome: 'superseded' };
        return send(u, report);
      };
      try {
        const from = sent.length;
        await update(tv, { power: 'ON' });
        assert.equal(sent.length, from, 'the power report was replaced');
        await update(tv, { brightness: 30 });
        assert.equal(sent.length, from + 1);
        assert.deepEqual(names(last().event.payload.change.properties), ['Alexa.BrightnessController.brightness', 'Alexa.PowerController.powerState']);
        valid(last());
        // Once delivered, only what changes is in change again
        await update(tv, { brightness: 40 });
        assert.deepEqual(names(last().event.payload.change.properties), ['Alexa.BrightnessController.brightness']);
      } finally {
        state.alexaReporting.send = send;
      }
    });

    await t.test('motion times are saved with the state: the 30 seconds and a no motion report hold across a restart', async () => {
      const GAP = 300;
      const savedGap = gap.options.gapMs;
      gap.options.gapMs = GAP;
      const doc = async (d) => fixtures.Devices.findById(d._id).lean();
      const value = (report) => report.event.payload.change.properties.find((p) => p.name === 'detectionState').value;
      const send = state.alexaReporting.send;
      try {
        // Motion stored before a restart: this process never saw it
        const sensor = await device('MOTION_SENSOR', ['MotionSensor'], { motion: 'DETECTED' });
        await fixtures.Devices.updateOne({ _id: sensor._id }, { $set: { alexaMotionDetectedAt: new Date(Date.now() - 100) } });
        let from = sent.length;
        await state.updateDeviceState(user.username, sensor.endpointId, { state: { motion: 'NOT_DETECTED' } });
        // Saved by the time the state is stored, not after
        const due = (await doc(sensor)).alexaMotionDue;
        assert.ok(due && due.getTime() > Date.now() + 100, 'due 30 seconds after the stored motion');
        await tick(50);
        assert.equal(sent.length, from, 'still waits after a restart');
        await tick(GAP);
        assert.equal(value(last()), 'NOT_DETECTED');
        assert.equal((await doc(sensor)).alexaMotionDue, undefined, 'cleared once delivered');
        // Motion saves when it started, in the same write
        await state.updateDeviceState(user.username, sensor.endpointId, { state: { motion: 'DETECTED' } });
        assert.ok((await doc(sensor)).alexaMotionDetectedAt.getTime() > Date.now() - 1000);
        await tick(GAP + 50);

        // A no motion report that is not delivered is kept for the next start
        state.alexaReporting.send = async () => ({ ok: false, outcome: 'error' });
        await state.updateDeviceState(user.username, sensor.endpointId, { state: { motion: 'NOT_DETECTED' } });
        await tick(50);
        const kept = (await doc(sensor)).alexaMotionDue;
        assert.ok(kept, 'kept after a failed report');
        state.alexaReporting.send = send;
        from = sent.length;
        await state.resumeMotionReportsAsync();
        await tick(100);
        assert.equal(sent.length, from + 1);
        assert.equal(value(last()), 'NOT_DETECTED');
        assert.equal((await doc(sensor)).alexaMotionDue, undefined);
      } finally {
        state.alexaReporting.send = send;
        gap.options.gapMs = savedGap;
      }
    });

    await t.test('a timer from before a restart sends only its own report, not a newer no motion one early', async () => {
      const GAP = 300;
      const savedGap = gap.options.gapMs;
      gap.options.gapMs = GAP;
      const value = (report) => report.event.payload.change.properties.find((p) => p.name === 'detectionState').value;
      try {
        const sensor = await device('MOTION_SENSOR', ['MotionSensor'], { motion: 'NOT_DETECTED' });
        await fixtures.Devices.updateOne({ _id: sensor._id }, { $set: { alexaMotionDue: new Date(Date.now() + 150) } });
        await state.resumeMotionReportsAsync();
        const from = sent.length;
        // Fresh motion, stored as another process would (this one keeps no
        // time of it), then no motion again, before the old timer fires
        const motionAt = Date.now();
        await fixtures.Devices.updateOne({ _id: sensor._id }, { $set: { 'state.motion': 'DETECTED', alexaMotionDetectedAt: new Date(motionAt) }, $unset: { alexaMotionDue: 1 } });
        await update(sensor, { motion: 'NOT_DETECTED' });
        await tick(200);
        const clears = () => sent.slice(from).filter((r) => r.event.endpoint.endpointId === String(sensor.endpointId) && value(r) === 'NOT_DETECTED');
        assert.equal(clears().length, 0, 'the old timer sent nothing');
        await tick(GAP);
        assert.equal(clears().length, 1, 'the new no motion report, once');
        assert.ok(Date.now() - motionAt >= GAP);
      } finally {
        gap.options.gapMs = savedGap;
      }
    });

    await t.test('an older report delivered late does not clear a newer change of the same property', async () => {
      const lamp = await device('LIGHT', ['PowerController', 'BrightnessController'], { power: 'OFF', brightness: 10 });
      const send = state.alexaReporting.send;
      let releaseFirst;
      const calls = [];
      state.alexaReporting.send = (u, report) => {
        calls.push(report);
        // 1: in flight until released; 2: replaced in the queue
        if (calls.length === 1) return new Promise((resolve) => { releaseFirst = resolve; });
        if (calls.length === 2) return Promise.resolve({ ok: false, outcome: 'superseded' });
        return send(u, report);
      };
      try {
        await update(lamp, { brightness: 30 });
        await update(lamp, { brightness: 40 });
        assert.equal(calls.length, 2);
        // The first (brightness 30) is delivered only now
        releaseFirst({ ok: true, outcome: 'accepted' });
        await tick();
        await update(lamp, { power: 'ON' });
        const third = calls[2];
        assert.deepEqual(names(third.event.payload.change.properties), ['Alexa.BrightnessController.brightness', 'Alexa.PowerController.powerState'], 'brightness 40 still owed');
        assert.equal(third.event.payload.change.properties.find((p) => p.name === 'brightness').value, 40);
      } finally {
        state.alexaReporting.send = send;
      }
    });

    await t.test('no motion stored while another process stores motion: the due time comes from the stored motion time', async () => {
      const GAP = 400;
      const savedGap = gap.options.gapMs;
      gap.options.gapMs = GAP;
      const Devices = require(path.join(SRC, 'models', 'devices'));
      const findOne = Devices.findOne;
      try {
        const sensor = await device('MOTION_SENSOR', ['MotionSensor'], { motion: 'DETECTED' });
        await fixtures.Devices.updateOne({ _id: sensor._id }, { $set: { alexaMotionDetectedAt: new Date(Date.now() - 60000) } });
        let motionAt;
        let first = true;
        // Between this process's read and its write, another process
        // stores fresh motion (its motion time)
        Devices.findOne = function (...args) {
          const query = findOne.apply(this, args);
          if (!first || !args[0] || args[0].endpointId !== sensor.endpointId) return query;
          first = false;
          return query.then(async (doc) => {
            motionAt = Date.now();
            await fixtures.Devices.updateOne({ _id: sensor._id }, { $set: { alexaMotionDetectedAt: new Date(motionAt) } });
            return doc;
          });
        };
        await state.updateDeviceState(user.username, sensor.endpointId, { state: { motion: 'NOT_DETECTED' } });
        Devices.findOne = findOne;
        const saved = (await fixtures.Devices.findById(sensor._id).lean()).alexaMotionDue;
        assert.ok(saved && saved.getTime() >= motionAt + GAP, 'held 30 seconds after the motion stored meanwhile');
      } finally {
        Devices.findOne = findOne;
        gap.options.gapMs = savedGap;
      }
    });

    await t.test('a restarted no motion report is not sent once newer motion started while it looked up the account', async () => {
      const value = (report) => report.event.payload.change.properties.find((p) => p.name === 'detectionState').value;
      const Account = require(path.join(SRC, 'models', 'account'));
      const findOne = Account.findOne;
      const sensor = await device('MOTION_SENSOR', ['MotionSensor'], { motion: 'NOT_DETECTED', time: new Date().toISOString() });
      // Without newer motion, a restarted report is sent
      const control = new Date(Date.now() - 2000);
      await fixtures.Devices.updateOne({ _id: sensor._id }, { $set: { alexaMotionDue: control } });
      const before = sent.length;
      await state.resumeOneAsync({ username: user.username, endpointId: sensor.endpointId, alexaMotionDue: control });
      assert.equal(sent.length, before + 1, 'sent');
      assert.equal(value(last()), 'NOT_DETECTED');
      const due = new Date(Date.now() - 1000);
      await fixtures.Devices.updateOne({ _id: sensor._id }, { $set: { alexaMotionDue: due } });
      let releaseLookup;
      let lookupStarted;
      const atLookup = new Promise((resolve) => { lookupStarted = resolve; });
      let held = false;
      Account.findOne = function (...args) {
        const query = findOne.apply(this, args);
        if (held) return query;
        held = true;
        // The restarted timer's account lookup waits until released
        lookupStarted();
        return new Promise((resolve) => { releaseLookup = resolve; }).then(() => query);
      };
      try {
        const from = sent.length;
        const resuming = state.resumeOneAsync({ username: user.username, endpointId: sensor.endpointId, alexaMotionDue: due });
        await atLookup;
        // Meanwhile fresh motion is stored and reported
        await update(sensor, { motion: 'DETECTED' });
        assert.equal(value(last()), 'DETECTED');
        releaseLookup();
        await resuming;
        await tick();
        const mine = sent.slice(from).filter((r) => r.event.endpoint.endpointId === String(sensor.endpointId));
        assert.deepEqual(mine.map(value), ['DETECTED'], 'the old no motion report is not sent after the new motion');
      } finally {
        Account.findOne = findOne;
      }
    });

    await t.test('the gap module keeps a bounded number of endpoints', async () => {
      const saved = gap.options.maxTracked;
      gap.options.maxTracked = 3;
      try {
        const ok = async () => ({ ok: true });
        for (let i = 0; i < 10; i++) await gap.schedule('bound-' + i, 'DETECTED', ok);
        assert.ok(gap.pending().tracked <= 3);
      } finally {
        gap.options.maxTracked = saved;
      }
    });

    await t.test('splitChanged: new and different values are changed; no previous means all', async () => {
      const p = (name, value) => ({ namespace: 'Alexa.X', name, value });
      assert.deepEqual(alexa.splitChanged([p('a', 1), p('b', { v: 2 })], [p('a', 1), p('b', { v: 3 })]), {
        changed: [p('b', { v: 2 })],
        unchanged: [p('a', 1)],
      });
      assert.deepEqual(alexa.splitChanged([p('a', 1)], []).changed, [p('a', 1)]);
      assert.deepEqual(alexa.splitChanged([p('a', 1)], undefined).changed, [p('a', 1)]);
    });
  } finally {
    Object.assign(state.alexaReporting, saved);
  }
};
