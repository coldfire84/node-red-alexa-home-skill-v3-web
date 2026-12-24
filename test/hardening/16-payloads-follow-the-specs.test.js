'use strict';
// Every message this service builds for Alexa passes Amazon's published
// Smart Home schema (test/specs/alexa-schema.js) and the rules on Amazon's
// interface pages the schema does not encode; every message for Google
// passes a checker written from Google's reference pages
// (test/specs/google-checker.js). The devices are every combination the
// portal allows, plus stored data saved before the server checked it
// (test/specs/device-matrix.js).
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const alexaSchema = require('../specs/alexa-schema');
const google = require('../specs/google-checker');
const matrix = require('../specs/device-matrix');

// Alexa.InputController: "AUX 1, AUX 2, ... XBOX" (verbatim list)
const AMAZON_INPUTS = [
  'AUX 1',
  'AUX 2',
  'AUX 3',
  'AUX 4',
  'AUX 5',
  'AUX 6',
  'AUX 7',
  'BLURAY',
  'CABLE',
  'CD',
  'COAX 1',
  'COAX 2',
  'COMPOSITE 1',
  'DVD',
  'GAME',
  'HD RADIO',
  'HDMI 1',
  'HDMI 2',
  'HDMI 3',
  'HDMI 4',
  'HDMI 5',
  'HDMI 6',
  'HDMI 7',
  'HDMI 8',
  'HDMI 9',
  'HDMI 10',
  'HDMI ARC',
  'INPUT 1',
  'INPUT 2',
  'INPUT 3',
  'INPUT 4',
  'INPUT 5',
  'INPUT 6',
  'INPUT 7',
  'INPUT 8',
  'INPUT 9',
  'INPUT 10',
  'IPOD',
  'LINE 1',
  'LINE 2',
  'LINE 3',
  'LINE 4',
  'LINE 5',
  'LINE 6',
  'LINE 7',
  'MEDIA PLAYER',
  'OPTICAL 1',
  'OPTICAL 2',
  'PHONO',
  'PLAYSTATION',
  'PLAYSTATION 3',
  'PLAYSTATION 4',
  'SATELLITE',
  'SMARTCAST',
  'TUNER',
  'TV',
  'USB DAC',
  'VIDEO 1',
  'VIDEO 2',
  'VIDEO 3',
  'XBOX',
];
// Alexa.ThermostatController modes
const ALEXA_MODES = ['AUTO', 'COOL', 'ECO', 'EM_HEAT', 'HEAT', 'OFF'];
// Fields of Amazon's endpoint object (Alexa.Discovery objects; the schema)
const ENDPOINT_FIELDS = [
  'endpointId',
  'manufacturerName',
  'friendlyName',
  'description',
  'displayCategories',
  'capabilities',
  'cookie',
  'additionalAttributes',
  'connections',
  'relationships',
  'registration',
];

/** Amazon's documented rules that the schema does not check. */
function alexaRules(endpoint, device) {
  const out = [];
  const caps = endpoint.capabilities;
  const count = (name) => caps.filter((c) => c.interface === name).length;
  // Alexa.Discovery: "you must include the Alexa interface for all endpoints"
  if (count('Alexa') !== 1) out.push('the Alexa interface once');
  // Alexa.EndpointHealth: required for sensors; Works with Alexa for all
  const health = caps.filter((c) => c.interface === 'Alexa.EndpointHealth');
  if (
    health.length !== 1 ||
    health[0].properties.retrievable !== true ||
    health[0].properties.proactivelyReported !== true
  )
    out.push('EndpointHealth once, retrievable and proactively reported');
  for (const key of Object.keys(endpoint))
    if (!ENDPOINT_FIELDS.includes(key))
      out.push('field Amazon does not define: ' + key);
  // Works with Alexa: "You must include manufacturer and model in the additionalAttributes object"
  if (
    !endpoint.additionalAttributes ||
    !endpoint.additionalAttributes.manufacturer ||
    !endpoint.additionalAttributes.model
  )
    out.push('additionalAttributes manufacturer and model');
  const keys = caps.map((c) => c.interface + '#' + (c.instance || ''));
  if (new Set(keys).size !== keys.length) out.push('an interface repeats');
  const reported = device.reportState === true;
  for (const c of caps) {
    if (c.interface === 'Alexa.ThermostatController') {
      const modes = c.configuration.supportedModes;
      if (!modes.includes('HEAT') && !modes.includes('COOL'))
        out.push('thermostat modes need HEAT or COOL');
      if (!modes.every((m) => ALEXA_MODES.includes(m)))
        out.push('thermostat mode Alexa does not define: ' + modes);
    }
    if (c.interface === 'Alexa.InputController') {
      const bad = c.inputs
        .map((i) => i.name)
        .filter((n) => !AMAZON_INPUTS.includes(n));
      if (bad.length) out.push("input names not on Amazon's list: " + bad);
      if (new Set(c.inputs.map((i) => i.name)).size !== c.inputs.length)
        out.push('input names repeat');
    }
    // Alexa.StepSpeaker "doesn't define any reportable properties"
    if (c.interface === 'Alexa.StepSpeaker' && c.properties)
      out.push('StepSpeaker declares properties');
    // Alexa.Speaker: flags only for properties the service reports (it reports none)
    if (
      c.interface === 'Alexa.Speaker' &&
      (c.properties.retrievable !== false ||
        c.properties.proactivelyReported !== false)
    )
      out.push('Speaker flags');
    if (
      c.properties &&
      !['Alexa.EndpointHealth', 'Alexa.Speaker'].includes(c.interface)
    ) {
      if (
        c.properties.retrievable !== reported ||
        c.properties.proactivelyReported !== reported
      )
        out.push(c.interface + ' flags must follow reportState');
    }
    // Resources and Assets: asset names are localised for every locale
    if (c.interface === 'Alexa.RangeController') {
      if (
        !c.capabilityResources.friendlyNames.every(
          (n) => n['@type'] === 'asset'
        )
      )
        out.push('range names must be assets');
    }
  }
  return out;
}

const discover = (endpoints) => ({
  event: {
    header: {
      namespace: 'Alexa.Discovery',
      name: 'Discover.Response',
      payloadVersion: '3',
      messageId: 'm-1',
    },
    payload: { endpoints },
  },
});

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const alexa = require(path.join(SRC, 'services', 'func-alexa'));
  const ghome = require(path.join(SRC, 'services', 'func-ghome'));
  const alexaDiscovery = require(path.join(SRC, 'services', 'alexa-discovery'));
  let nextId = 900000;
  const withId = (d) =>
    Object.assign(
      { endpointId: nextId++, username: 'spec' },
      JSON.parse(JSON.stringify(d))
    );
  const portal = matrix.portalDevices().map(([label, d]) => [label, withId(d)]);

  await t.test('the Amazon schema is the pinned, unmodified file', async () => {
    const { source, sha256 } = alexaSchema.provenance();
    assert.equal(source.commit, 'd592bcfa2576eefe8dc3d29efc33142f276698ad');
    assert.equal(sha256, source.sha256);
  });

  await t.test(
    "Discover.Response: every portal combination passes Amazon's schema and interface rules",
    async () => {
      assert.ok(portal.length >= 140, 'all combinations are covered');
      const failures = [];
      for (const [label, d] of portal) {
        const endpoints = await alexa.buildEndpointsAsync([d]);
        assert.equal(endpoints.length, 1, label);
        const errors = alexaSchema
          .validate(discover(endpoints))
          .concat(alexaRules(endpoints[0], d));
        if (errors.length)
          failures.push(
            label + ' (reportState ' + d.reportState + '): ' + errors.join('; ')
          );
      }
      assert.deepEqual(failures, []);
      // All of them in one response, too
      assert.deepEqual(
        alexaSchema.validate(
          discover(await alexa.buildEndpointsAsync(portal.map(([, d]) => d)))
        ),
        []
      );
    }
  );

  await t.test(
    'stored data saved before the checks is left out or repaired, and never breaks the response',
    async () => {
      const good = withId(
        matrix.device('SWITCH', ['PowerController'], { name: 'Good' })
      );
      for (const [label, bad, expected] of matrix.storedProblems()) {
        const stored = withId(bad);
        const endpoints = await alexa.buildEndpointsAsync([good, stored]);
        assert.deepEqual(alexaSchema.validate(discover(endpoints)), [], label);
        if (expected.alexa === 'skipped') {
          assert.deepEqual(
            endpoints.map((e) => e.endpointId),
            [String(good.endpointId)],
            label + ': left out'
          );
        } else {
          assert.equal(endpoints.length, 2, label + ': sent');
          assert.deepEqual(alexaRules(endpoints[1], stored), [], label);
        }
      }
      const thermostat = (
        await alexa.buildEndpointsAsync([
          withId(
            matrix.device('THERMOSTAT', ['ThermostatController'], {
              modes: ['AUTO'],
            })
          ),
        ])
      )[0];
      assert.deepEqual(
        thermostat.capabilities[0].configuration.supportedModes,
        ['HEAT', 'AUTO'],
        'HEAT is added'
      );
    }
  );

  await t.test(
    'fixable stored data gets safe defaults for Alexa; only a device without a usable name is left out',
    async () => {
      const rules = require(path.join(SRC, 'services', 'device-rules'));
      const base = () => withId(matrix.device('SWITCH', ['PowerController'], { name: 'Hall Lamp' }));
      const build = async (overrides) => (await alexa.buildEndpointsAsync([Object.assign(base(), overrides)]))[0];
      assert.equal((await build({ description: '' })).description, 'Device controlled by Node-RED');
      assert.equal((await build({ description: undefined })).description, rules.DEFAULT_DESCRIPTION);
      const long = 'Lamp in the hall '.repeat(10);
      const trimmed = (await build({ description: long })).description;
      assert.ok(trimmed.length <= 128 && long.startsWith(trimmed) && !trimmed.endsWith(' '), trimmed);
      assert.equal(long[trimmed.length], ' ', 'cut on a word boundary');
      assert.equal(rules.trimDescription('x'.repeat(200)), 'x'.repeat(128), 'one long word is cut at 128');
      assert.equal(rules.trimDescription('é'.repeat(130)).length, 128, 'counted in characters');
      assert.deepEqual((await build({ displayCategories: [] })).displayCategories, ['OTHER']);
      assert.deepEqual((await build({ displayCategories: ['SPACESHIP'] })).displayCategories, ['OTHER']);
      assert.deepEqual((await build({ displayCategories: ['LIGHT', 'SPACESHIP', 'LIGHT'] })).displayCategories, ['LIGHT']);
      const noCookie = await build({ cookie: { count: 3 } });
      assert.equal(noCookie.cookie, undefined, 'an invalid cookie is left out');
      assert.deepEqual(alexaSchema.validate(discover([noCookie])), []);
      // The stored device is not changed
      const stored = Object.assign(base(), { description: '' });
      await alexa.buildEndpointsAsync([stored]);
      assert.equal(stored.description, '');
      // No safe default for a name
      assert.equal((await alexa.buildEndpointsAsync([Object.assign(base(), { friendlyName: '' })])).length, 0);
      assert.equal((await alexa.buildEndpointsAsync([Object.assign(base(), { friendlyName: 'N'.repeat(129) })])).length, 0);
      // The add-in's list is as stored
      assert.equal((await alexa.buildEndpointsAsync([Object.assign(base(), { description: '' })], { all: true }))[0].description, '');
    }
  );

  await t.test('the left-out and defaults log lines carry an account reference and counts only', async () => {
    const logger = require(path.join(SRC, 'loaders', 'logger'));
    const { userRef } = require(path.join(SRC, 'services', 'platform-http'));
    const lines = [];
    const original = logger.log;
    logger.log = function (level, message, meta) {
      if (/\[Alexa Discovery\] Devices/.test(message)) lines.push({ level, message, meta });
      return original.apply(this, arguments);
    };
    const owner = { _id: '65a000000000000000000001', username: 'someone' };
    try {
      await alexa.buildEndpointsAsync(
        [
          withId(matrix.device('SWITCH', ['PowerController'], { name: 'Ok' })),
          Object.assign(withId(matrix.device('SWITCH', ['PowerController'])), { description: '' }),
          Object.assign(withId(matrix.device('SWITCH', ['PowerController'])), { friendlyName: '' }),
        ],
        { user: owner }
      );
    } finally {
      logger.log = original;
    }
    assert.equal(lines.length, 1);
    assert.equal(lines[0].message, '[Alexa Discovery] Devices left out');
    assert.deepEqual(lines[0].meta, { user: userRef(owner), invalid: 1, overLimit: 0, repaired: 1, sent: 2 });
    assert.ok(!JSON.stringify(lines[0]).includes('someone'));
  });

  await t.test(
    "Discover.Response holds at most 300 endpoints (Amazon's limit per customer)",
    async () => {
      const many = Array.from({ length: 301 }, () =>
        withId(matrix.device('SWITCH', ['PowerController']))
      );
      const endpoints = await alexa.buildEndpointsAsync(many);
      assert.equal(endpoints.length, 300);
      assert.deepEqual(alexaSchema.validate(discover(endpoints)), []);
      assert.equal(
        (await alexa.buildEndpointsAsync(many, { all: true })).length,
        301,
        'the add-in still lists every device'
      );
    }
  );

  await t.test(
    'AddOrUpdateReport and DeleteReport: valid, within 300 endpoints and 256 KB each',
    async () => {
      const token = 'Atza|' + 'x'.repeat(2000);
      const endpoints = await alexa.buildEndpointsAsync(
        portal.map(([, d]) => d)
      );
      for (const batch of alexaDiscovery.batches(endpoints)) {
        assert.deepEqual(
          alexaSchema.validate(
            alexaDiscovery.discoveryEvent('AddOrUpdateReport', batch)(token)
          ),
          []
        );
      }
      // A large account: 300 devices with every capability and long fields
      const big = Array.from({ length: 300 }, (_, i) =>
        withId(
          Object.assign(matrix.device('OTHER', matrix.ALL), {
            friendlyName: (
              'Living room ceiling light number ' +
              i +
              ' '
            ).padEnd(128, 'x'),
            description: 'D'.repeat(128),
            cookie: {
              extraDetail1: 'a'.repeat(1000),
              extraDetail2: 'b'.repeat(1000),
            },
          })
        )
      );
      const bigEndpoints = await alexa.buildEndpointsAsync(big);
      const split = alexaDiscovery.batches(bigEndpoints);
      assert.ok(split.length > 1, 'split by size');
      assert.equal(
        split.reduce((n, b) => n + b.length, 0),
        300
      );
      for (const batch of split) {
        const event = alexaDiscovery.discoveryEvent(
          'AddOrUpdateReport',
          batch
        )(token);
        assert.ok(batch.length <= 300);
        assert.ok(
          Buffer.byteLength(JSON.stringify(event)) <=
            alexaDiscovery.MAX_EVENT_BYTES,
          'under 256 KB'
        );
        assert.deepEqual(alexaSchema.validate(event), []);
      }
      // DeleteReport is not in the schema. Alexa.Discovery: payload.endpoints
      // of { endpointId } and payload.scope, BearerToken
      const del = alexaDiscovery.discoveryEvent('DeleteReport', [
        { endpointId: '12' },
      ])(token);
      assert.deepEqual(Object.keys(del.event.header).sort(), [
        'messageId',
        'name',
        'namespace',
        'payloadVersion',
      ]);
      assert.equal(del.event.header.namespace, 'Alexa.Discovery');
      assert.equal(del.event.header.payloadVersion, '3');
      assert.deepEqual(del.event.payload, {
        endpoints: [{ endpointId: '12' }],
        scope: { type: 'BearerToken', token },
      });
    }
  );

  await t.test(
    'ChangeReport and StateReport properties pass the schema for every device that reports state',
    async () => {
      const failures = [];
      for (const [label, d] of portal.concat(
        matrix
          .storedProblems()
          .map(([label, d, e]) => [label, withId(d), e])
          .filter(([, , e]) => e.alexa === 'repaired')
      )) {
        const properties = await alexa.queryDeviceStateAsync(d);
        if (!properties) continue;
        const change = alexa.buildChangeReport(d, properties);
        change.event.endpoint.scope.token = 'Atza|token';
        const state = {
          event: {
            header: {
              namespace: 'Alexa',
              name: 'StateReport',
              payloadVersion: '3',
              messageId: 'm',
              correlationToken: 'c',
            },
            endpoint: {
              scope: { type: 'BearerToken', token: 't' },
              endpointId: String(d.endpointId),
            },
            payload: {},
          },
          context: { properties },
        };
        const errors = alexaSchema
          .validate(change)
          .map((e) => 'ChangeReport ' + e)
          .concat(alexaSchema.validate(state).map((e) => 'StateReport ' + e));
        if (errors.length) failures.push(label + ': ' + errors.join('; '));
      }
      assert.deepEqual(failures, []);
    }
  );

  await t.test('directive responses pass the schema', async () => {
    const directive = (namespace, name, payload, endpointId) => ({
      body: {
        directive: {
          header: {
            namespace,
            name,
            payloadVersion: '3',
            messageId: 'm-' + name,
            correlationToken: 'c',
          },
          endpoint: {
            scope: { type: 'BearerToken', token: 't' },
            endpointId: String(endpointId),
            cookie: {},
          },
          payload,
        },
      },
      user: { username: 'spec' },
    });
    const pick = (label) => portal.find(([l]) => l === label)[1];
    const cases = [
      [
        'light PowerController+BrightnessController+ColorController+ColorTemperatureController',
        'Alexa.PowerController',
        'TurnOn',
        {},
      ],
      [
        'light PowerController+BrightnessController+ColorController+ColorTemperatureController',
        'Alexa.BrightnessController',
        'SetBrightness',
        { brightness: 40 },
      ],
      [
        'light PowerController+BrightnessController+ColorController+ColorTemperatureController',
        'Alexa.BrightnessController',
        'AdjustBrightness',
        { brightnessDelta: -10 },
      ],
      [
        'light PowerController+BrightnessController+ColorController+ColorTemperatureController',
        'Alexa.ColorController',
        'SetColor',
        { color: { hue: 10, saturation: 0.5, brightness: 0.5 } },
      ],
      [
        'light PowerController+BrightnessController+ColorController+ColorTemperatureController',
        'Alexa.ColorTemperatureController',
        'SetColorTemperature',
        { colorTemperatureInKelvin: 4000 },
      ],
      [
        'light PowerController+BrightnessController+ColorController+ColorTemperatureController',
        'Alexa.ColorTemperatureController',
        'IncreaseColorTemperature',
        {},
      ],
      ['lock', 'Alexa.LockController', 'Lock', {}],
      [
        'other PercentageController',
        'Alexa.PercentageController',
        'SetPercentage',
        { percentage: 30 },
      ],
      [
        'other PercentageController',
        'Alexa.PercentageController',
        'AdjustPercentage',
        { percentageDelta: 10 },
      ],
      [
        'interior blind',
        'Alexa.RangeController',
        'SetRangeValue',
        { rangeValue: 30 },
      ],
      [
        'interior blind',
        'Alexa.RangeController',
        'AdjustRangeValue',
        { rangeValueDelta: 10 },
      ],
      [
        'fan PowerController+RangeController',
        'Alexa.RangeController',
        'SetRangeValue',
        { rangeValue: 3 },
      ],
      [
        'fan PowerController+RangeController',
        'Alexa.RangeController',
        'AdjustRangeValue',
        { rangeValueDelta: 1 },
      ],
      [
        'TV PlaybackController+ChannelController+InputController+PowerController+Speaker',
        'Alexa.InputController',
        'SelectInput',
        { input: 'HDMI 1' },
      ],
      [
        'TV PlaybackController+ChannelController+InputController+PowerController+Speaker',
        'Alexa.ChannelController',
        'ChangeChannel',
        { channel: { number: '5' }, channelMetadata: {} },
      ],
      [
        'TV PlaybackController+ChannelController+InputController+PowerController+Speaker',
        'Alexa.Speaker',
        'SetVolume',
        { volume: 20 },
      ],
      [
        'TV PlaybackController+ChannelController+InputController+PowerController+Speaker',
        'Alexa.Speaker',
        'SetMute',
        { mute: true },
      ],
      [
        'TV PlaybackController+ChannelController+InputController+PowerController+Speaker',
        'Alexa.PlaybackController',
        'Play',
        {},
      ],
      ['step speaker', 'Alexa.StepSpeaker', 'AdjustVolume', { volumeSteps: 2 }],
      [
        'thermostat ThermostatController',
        'Alexa.ThermostatController',
        'SetTargetTemperature',
        { targetSetpoint: { value: 21, scale: 'CELSIUS' } },
      ],
      [
        'thermostat ThermostatController',
        'Alexa.ThermostatController',
        'AdjustTargetTemperature',
        { targetSetpointDelta: { value: 1, scale: 'CELSIUS' } },
      ],
      [
        'thermostat ThermostatController',
        'Alexa.ThermostatController',
        'SetThermostatMode',
        { thermostatMode: { value: 'COOL' } },
      ],
      ['scene', 'Alexa.SceneController', 'Activate', {}],
    ];
    const failures = [];
    for (const [label, namespace, name, payload] of cases) {
      const d = pick(label);
      const response = await alexa.buildCommandResponseAsync(
        d,
        directive(namespace, name, payload, d.endpointId)
      );
      const errors = response
        ? alexaSchema.validate(response)
        : ['no response'];
      if (errors.length)
        failures.push(namespace + '.' + name + ': ' + errors.join('; '));
    }
    assert.deepEqual(failures, []);
  });

  // Google: through the routes, for one account holding every combination
  const user = await fixtures.createUser();
  const token = await fixtures.bearerToken(user);
  const stored = [];
  for (const [label, d] of matrix.portalDevices())
    stored.push([
      label,
      await fixtures.createDevice(
        user,
        Object.assign(d, {
          friendlyName: label.replace(/[^A-Za-z0-9 ]/g, ' ').slice(0, 120),
        })
      ),
    ]);
  const problems = [];
  for (const [label, d] of matrix.storedProblems()) {
    // Saved directly, as older revisions and the devices API could
    const doc = await fixtures.Devices.create(
      Object.assign({ username: user.username }, d, {
        friendlyName:
          d.friendlyName === 'Device'
            ? label.replace(/[^A-Za-z0-9 ]/g, ' ')
            : d.friendlyName,
      })
    );
    problems.push([label, doc]);
  }
  const action = (body) =>
    request(app)
      .post('/api/ghome/action')
      .set('Authorization', 'Bearer ' + token)
      .send(body);
  let syncDevices = {};

  await t.test(
    'Google SYNC: every device passes the checker; stored problems leave out at most that device',
    async () => {
      const res = await action({
        requestId: 'sync-spec',
        inputs: [{ intent: 'action.devices.SYNC' }],
      });
      assert.equal(res.status, 200);
      assert.deepEqual(
        google.checkSync(res.body, { agentUserId: String(user._id) }),
        []
      );
      syncDevices = Object.fromEntries(
        res.body.payload.devices.map((d) => [d.id, d])
      );
      // Types and capabilities with a Google equivalent are all there
      for (const [label, d] of stored) {
        const expected =
          !/^other|contact sensor|motion sensor|temperature sensor|step speaker/.test(
            label
          );
        assert.equal(
          Boolean(syncDevices[String(d.endpointId)]),
          expected,
          label
        );
      }
      const noScale = problems.find(
        ([l]) => l === 'thermostat with no scale'
      )[1];
      assert.equal(
        syncDevices[String(noScale.endpointId)].attributes
          .thermostatTemperatureUnit,
        'C',
        'a thermostat without a scale gets Celsius'
      );
      const autoOnly = problems.find(
        ([l]) => l === 'thermostat with no modes'
      )[1];
      assert.deepEqual(
        syncDevices[String(autoOnly.endpointId)].attributes
          .availableThermostatModes,
        ['heat']
      );
    }
  );

  await t.test(
    "Google QUERY: states belong to each device's traits; unknown devices are reported",
    async () => {
      const ids = Object.keys(syncDevices);
      const res = await action({
        requestId: 'query-spec',
        inputs: [
          {
            intent: 'action.devices.QUERY',
            payload: { devices: ids.map((id) => ({ id })).concat({ id: '1' }) },
          },
        ],
      });
      assert.equal(res.status, 200);
      assert.deepEqual(google.checkQuery(res.body, syncDevices), []);
      assert.deepEqual(res.body.payload.devices['1'], {
        status: 'ERROR',
        errorCode: 'deviceNotFound',
      });
      const tv = stored.find(
        ([l]) =>
          l ===
          'TV PlaybackController+ChannelController+InputController+PowerController+Speaker'
      )[1];
      assert.equal(
        res.body.payload.devices[String(tv.endpointId)].currentInput,
        'HDMI1'
      );
    }
  );

  await t.test(
    'Google Report State: the states sent pass the checker',
    async () => {
      // state.js sends queryDeviceStateAsync's states without "online"
      const states = {};
      for (const [, d] of stored.concat(problems)) {
        if (!syncDevices[String(d.endpointId)]) continue;
        const state = await ghome.queryDeviceStateAsync(d);
        if (!state) continue;
        delete state.online;
        states[String(d.endpointId)] = state;
      }
      assert.ok(Object.keys(states).length > 20);
      assert.deepEqual(
        google.checkReportState(
          {
            requestId: 'r',
            agentUserId: String(user._id),
            payload: { devices: { states } },
          },
          syncDevices,
          { agentUserId: String(user._id) }
        ),
        []
      );
    }
  );

  await t.test('Google EXECUTE: the answer passes the checker', async () => {
    const plug = stored.find(([l]) => l === 'plug')[1];
    const topic = 'command/' + user.username + '/' + plug.endpointId;
    const sentFrom = broker.published.length;
    const pending = action({
      requestId: 'exec-spec',
      inputs: [
        {
          intent: 'action.devices.EXECUTE',
          payload: {
            commands: [
              {
                devices: [{ id: String(plug.endpointId) }],
                execution: [
                  {
                    command: 'action.devices.commands.OnOff',
                    params: { on: true },
                  },
                ],
              },
            ],
          },
        },
      ],
    }).then((r) => r);
    for (
      let i = 0;
      i < 100 &&
      !broker.published.slice(sentFrom).some((p) => p.topic === topic);
      i++
    )
      await new Promise((r) => setTimeout(r, 20));
    broker.emit(
      'message',
      'response/' + user.username + '/' + plug.endpointId,
      Buffer.from(
        JSON.stringify({
          // Node-RED echoes the message's own id
          messageId: JSON.parse(broker.published.slice(sentFrom).find((p) => p.topic === topic).message).requestId,
          success: true,
        })
      )
    );
    const res = await pending;
    assert.equal(res.status, 200);
    assert.deepEqual(google.checkExecute(res.body, syncDevices), []);
    assert.deepEqual(
      res.body.payload.commands[0].states,
      { online: true, on: true },
      'the state after the command'
    );
    // Node-RED reports a failure: status ERROR with an error code
    const failFrom = broker.published.length;
    const failing = action({
      requestId: 'exec-fail',
      inputs: [
        {
          intent: 'action.devices.EXECUTE',
          payload: {
            commands: [
              {
                devices: [{ id: String(plug.endpointId) }],
                execution: [
                  {
                    command: 'action.devices.commands.OnOff',
                    params: { on: false },
                  },
                ],
              },
            ],
          },
        },
      ],
    }).then((r) => r);
    for (
      let i = 0;
      i < 100 &&
      !broker.published.slice(failFrom).some((p) => p.topic === topic);
      i++
    )
      await new Promise((r) => setTimeout(r, 20));
    broker.emit(
      'message',
      'response/' + user.username + '/' + plug.endpointId,
      Buffer.from(
        JSON.stringify({
          // Node-RED echoes the message's own id
          messageId: JSON.parse(broker.published.slice(failFrom).find((p) => p.topic === topic).message).requestId,
          success: false,
        })
      )
    );
    const failed = await failing;
    assert.deepEqual(google.checkExecute(failed.body, syncDevices), []);
    assert.equal(failed.body.payload.commands[0].status, 'ERROR');
    const lock = stored.find(([l]) => l === 'lock with PIN')[1];
    const challenge = await action({
      requestId: 'exec-pin',
      inputs: [
        {
          intent: 'action.devices.EXECUTE',
          payload: {
            commands: [
              {
                devices: [{ id: String(lock.endpointId) }],
                execution: [
                  {
                    command: 'action.devices.commands.LockUnlock',
                    params: { lock: false },
                  },
                ],
              },
            ],
          },
        },
      ],
    });
    assert.deepEqual(google.checkExecute(challenge.body, syncDevices), []);
  });

  await t.test(
    'Alexa discovery through the route: valid for the whole account; the add-in still sees every device',
    async () => {
      const res = await request(app)
        .get('/api/v1/devices')
        .set('Authorization', 'Bearer ' + token);
      assert.equal(res.status, 200);
      assert.deepEqual(alexaSchema.validate(discover(res.body)), []);
      const skipped = matrix
        .storedProblems()
        .filter(([, , e]) => e.alexa === 'skipped').length;
      assert.equal(res.body.length, stored.length + problems.length - skipped);
      const basic = await request(app)
        .get('/api/v1/devices')
        .set('Authorization', fixtures.basicAuth(user));
      assert.equal(basic.body.length, stored.length + problems.length);
    }
  );

  await t.test(
    "Alexa input names: Amazon's names to Alexa, the old names to Node-RED",
    async () => {
      const tv = stored.find(
        ([l]) =>
          l ===
          'TV PlaybackController+ChannelController+InputController+PowerController+Speaker'
      )[1];
      const state = await request(app)
        .get('/api/v1/getstate/' + tv.endpointId)
        .set('Authorization', 'Bearer ' + token);
      assert.equal(state.status, 200);
      assert.equal(
        state.body.find((p) => p.namespace === 'Alexa.InputController').value,
        'HDMI 1'
      );
      const messageId = 'input-' + Date.now();
      const pending = request(app)
        .post('/api/v1/command2')
        .set('Authorization', 'Bearer ' + token)
        .send({
          directive: {
            header: {
              namespace: 'Alexa.InputController',
              name: 'SelectInput',
              payloadVersion: '3',
              messageId,
              correlationToken: 'c',
            },
            endpoint: {
              scope: { type: 'BearerToken', token },
              endpointId: String(tv.endpointId),
              cookie: {},
            },
            payload: { input: 'MEDIA PLAYER' },
          },
        })
        .then((r) => r);
      const topic = 'command/' + user.username + '/' + tv.endpointId;
      let published;
      for (let i = 0; i < 100 && !published; i++) {
        published = broker.published.find(
          (p) => p.topic === topic && p.message.includes(messageId)
        );
        if (!published) await new Promise((r) => setTimeout(r, 20));
      }
      assert.equal(
        JSON.parse(published.message).directive.payload.input,
        'chromecast'
      );
      broker.emit(
        'message',
        'response/' + user.username + '/' + tv.endpointId,
        Buffer.from(JSON.stringify({ messageId, success: true }))
      );
      const res = await pending;
      assert.equal(res.status, 200);
      assert.equal(res.body.context.properties[0].value, 'MEDIA PLAYER');
      assert.deepEqual(alexaSchema.validate(res.body), []);
    }
  );
};
