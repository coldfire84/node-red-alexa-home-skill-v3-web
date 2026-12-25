'use strict';
// Apostrophes are allowed in device names, as a documented exception to
// Amazon's "alphanumeric characters and spaces" (src/services/
// device-rules.js, NAME_CHARACTERS): the typewriter apostrophe (U+0027) and
// the typographic one (U+2019). Every other punctuation mark is still
// refused for a new or renamed device, and names reach Alexa and Google as
// they were typed.
const assert = require('assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const request = require('supertest');
const platformFakes = require('../platform-fakes');
const alexaSchema = require('../specs/alexa-schema');
const google = require('../specs/google-checker');

const STRAIGHT = "Kid's Lamp";
const CURLY = 'Kid’s Lamp';
// Every other ASCII punctuation mark, and marks that look like an apostrophe
const REFUSED = [
  ...'!"#$%&()*+,-./:;<=>?@[\\]^_`{|}~',
  '‘', // left single quotation mark
  '´', // acute accent
  '“', // left double quotation mark
  '′', // prime
];
const discover = (endpoints) => ({
  event: {
    header: {
      namespace: 'Alexa.Discovery',
      name: 'Discover.Response',
      payloadVersion: '3',
      messageId: 'm-apostrophes',
    },
    payload: { endpoints },
  },
});

module.exports = async (t, { app, fixtures, SRC }) => {
  const rules = require(path.join(SRC, 'services', 'device-rules'));
  const form = require(
    path.join(SRC, 'interfaces', 'static', 'js', 'device-form.js')
  );
  const notify = require(path.join(SRC, 'services', 'notify'));
  const homegraph = require(path.join(SRC, 'services', 'homegraph'));
  const fakes = platformFakes(SRC);
  const AlexaAuth = fixtures.model('alexa-auth');
  const { Account, Devices, SITE_ORIGIN } = fixtures;
  const device = (friendlyName) => ({
    friendlyName,
    description: 'Lamp',
    capabilities: ['PowerController'],
    displayCategories: ['LIGHT'],
    reportState: true,
    attributes: {},
  });
  const nameCodes = (d, previous) =>
    rules
      .newProblems(d, previous)
      .filter((p) => p.field === 'friendlyName')
      .map((p) => p.code);

  await t.test(
    'the rules accept both apostrophes and refuse every other punctuation mark',
    () => {
      for (const name of [STRAIGHT, CURLY, "Kids' Room", "O'Neill's TV"]) {
        assert.deepEqual(nameCodes(device(name)), [], name);
      }
      for (const mark of REFUSED) {
        const name = 'Lamp ' + mark + ' 2';
        assert.deepEqual(
          nameCodes(device(name)),
          ['friendlyName.characters'],
          name
        );
        assert.deepEqual(
          nameCodes(device("Kid's " + name)),
          ['friendlyName.characters'],
          'with an apostrophe too: ' + name
        );
      }
      const message = rules.problems(device('Lamp #2'))[0].message;
      assert.match(message, /letters, numbers, spaces and apostrophes/);
    }
  );

  await t.test(
    'a stored name keeps its old problem only while it is unchanged',
    () => {
      const stored = device('Lamp #2');
      assert.deepEqual(
        nameCodes(
          Object.assign(device('Lamp #2'), { description: 'Edited' }),
          stored
        ),
        []
      );
      assert.deepEqual(nameCodes(device('Lamp #3'), stored), [
        'friendlyName.characters',
      ]);
      assert.deepEqual(nameCodes(device(CURLY), stored), []);
    }
  );

  await t.test(
    'the form in the browser accepts both apostrophes, and its help says so',
    async () => {
      const res = await request(app).get('/static/js/device-rules.js');
      const context = vm.createContext({});
      context.window = context;
      vm.runInContext(res.text, context);
      vm.runInContext(
        fs.readFileSync(
          path.join(SRC, 'interfaces', 'static', 'js', 'device-form.js'),
          'utf8'
        ),
        context
      );
      for (const name of [STRAIGHT, CURLY]) {
        assert.deepEqual(
          JSON.parse(JSON.stringify(context.DeviceForm.check(device(name)))),
          { errors: [], notices: [] },
          name
        );
        assert.deepEqual(
          form.check(device(name)),
          { errors: [], notices: [] },
          name
        );
      }
      assert.deepEqual(
        JSON.parse(
          JSON.stringify(
            context.DeviceForm.check(device('Lamp #2')).errors.map(
              (p) => p.code
            )
          )
        ),
        ['friendlyName.characters']
      );
      const modal = fs.readFileSync(
        path.join(SRC, 'interfaces', 'views', 'fragments', 'device-modal.ejs'),
        'utf8'
      );
      assert.match(
        modal,
        /Letters, numbers, spaces and apostrophes, up to 128 characters/
      );
    }
  );

  const user = await fixtures.createUser();
  const agent = await fixtures.login(app, user);
  const token = await fixtures.bearerToken(user);

  await t.test(
    'the portal saves names with either apostrophe unchanged, and refuses other punctuation',
    async () => {
      for (const name of [STRAIGHT, CURLY]) {
        const res = await agent
          .put('/devices')
          .set('Origin', SITE_ORIGIN)
          .send(device(name));
        assert.equal(res.status, 201, name);
        const stored = await Devices.findOne({
          username: user.username,
          endpointId: res.body.endpointId,
        });
        assert.equal(stored.friendlyName, name);
      }
      const before = await Devices.countDocuments({ username: user.username });
      for (const mark of ['!', '#', '"', '‘']) {
        const res = await agent
          .put('/devices')
          .set('Origin', SITE_ORIGIN)
          .send(device("Kid's Lamp " + mark));
        assert.equal(res.status, 400, mark);
        assert.match(
          res.text,
          /letters, numbers, spaces and apostrophes/,
          mark
        );
      }
      assert.equal(
        await Devices.countDocuments({ username: user.username }),
        before
      );
    }
  );

  await t.test(
    'the portal and the devices API rename to a name with an apostrophe',
    async () => {
      const lamp = await fixtures.createDevice(user, {
        friendlyName: 'Lamp #9',
      });
      const doc = (await Devices.findById(lamp._id)).toJSON();
      const renamed = await agent
        .post('/device/' + lamp._id)
        .set('Origin', SITE_ORIGIN)
        .send(Object.assign(doc, { friendlyName: "Sam's Lamp" }));
      assert.equal(renamed.status, 201);
      assert.equal(
        (await Devices.findById(lamp._id)).friendlyName,
        "Sam's Lamp"
      );
      const api = (friendlyName) =>
        request(app)
          .post('/api/v1/devices')
          .set('Authorization', 'Bearer ' + token)
          .send([{ endpointId: lamp.endpointId, friendlyName }]);
      for (const name of ["Sam's Lamp 2", 'Sam’s Lamp']) {
        assert.equal((await api(name)).status, 202, name);
        assert.equal((await Devices.findById(lamp._id)).friendlyName, name);
      }
      for (const name of ["Sam's Lamp!", 'Sam‘s Lamp', 'Lamp #9']) {
        const refused = await api(name);
        assert.equal(refused.status, 400, name);
        assert.match(refused.text, /apostrophes/, name);
        assert.equal(
          (await Devices.findById(lamp._id)).friendlyName,
          'Sam’s Lamp',
          'the stored name is unchanged'
        );
      }
      await Devices.deleteOne({ _id: lamp._id });
    }
  );

  await t.test(
    'Alexa discovery and Google SYNC send the names as stored, and pass the specs',
    async () => {
      const discovery = await request(app)
        .get('/api/v1/devices')
        .set('Authorization', 'Bearer ' + token);
      assert.equal(discovery.status, 200);
      assert.deepEqual(
        discovery.body.map((e) => e.friendlyName).sort(),
        [STRAIGHT, CURLY].sort()
      );
      assert.deepEqual(alexaSchema.validate(discover(discovery.body)), []);
      const sync = await request(app)
        .post('/api/ghome/action')
        .set('Authorization', 'Bearer ' + token)
        .send({
          requestId: 'sync-apostrophes',
          inputs: [{ intent: 'action.devices.SYNC' }],
        });
      assert.equal(sync.status, 200);
      assert.deepEqual(
        sync.body.payload.devices.map((d) => d.name.name).sort(),
        [STRAIGHT, CURLY].sort()
      );
      assert.deepEqual(
        google.checkSync(sync.body, { agentUserId: String(user._id) }),
        []
      );
    }
  );

  await t.test(
    'AddOrUpdateReport sends a new name with an apostrophe unchanged, and passes the schema',
    async () => {
      await notify.whenIdle();
      const saved = Object.assign({}, notify.options);
      const { privateKey } = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });
      fakes.install();
      homegraph.setServiceAccount({
        client_email: 'sa@test-project.iam.gserviceaccount.test',
        private_key: privateKey,
      });
      notify.options.debounceMs = 40;
      notify.options.maxWaitMs = 400;
      fakes.on('https://accounts.google.com/o/oauth2/token', {
        status: 200,
        data: { access_token: 'ya29.fake-home-graph', expires_in: 3600 },
      });
      fakes.on('https://homegraph.googleapis.com/v1/devices:requestSync', {
        status: 200,
        data: {},
      });
      fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
      try {
        const linked = await fixtures.createUser();
        await Account.updateOne(
          { _id: linked._id },
          { $set: { activeServices: ['Amazon', 'Google'] } }
        );
        const grant = await AlexaAuth.AlexaAuthGrantCode.create({
          user: linked._id,
          code: 'g-' + linked._id,
          region: 'EU',
        });
        await AlexaAuth.AlexaAuthRefreshToken.create({
          user: linked._id,
          token: 'Atzr|r-' + linked._id,
        });
        await AlexaAuth.AlexaAuthAccessToken.create({
          user: linked._id,
          grant: grant._id,
          token: 'Atza|a-' + linked._id,
          expires: new Date(Date.now() + 3600000),
        });
        const linkedAgent = await fixtures.login(app, linked);
        for (const name of [STRAIGHT, CURLY]) {
          fakes.calls.length = 0;
          const res = await linkedAgent
            .put('/devices')
            .set('Origin', SITE_ORIGIN)
            .send(device(name));
          assert.equal(res.status, 201);
          await notify.whenIdle();
          const reports = fakes.calls.filter(
            (c) =>
              c.url === fakes.GATEWAY.EU &&
              c.data.event.header.name === 'AddOrUpdateReport'
          );
          assert.equal(reports.length, 1, name);
          assert.ok(
            reports[0].data.event.payload.endpoints.some(
              (e) => e.friendlyName === name
            ),
            name
          );
          assert.deepEqual(alexaSchema.validate(reports[0].data), [], name);
        }
      } finally {
        await notify.whenIdle();
        fakes.restore();
        homegraph.setServiceAccount(null);
        Object.assign(notify.options, saved);
      }
    }
  );
};
