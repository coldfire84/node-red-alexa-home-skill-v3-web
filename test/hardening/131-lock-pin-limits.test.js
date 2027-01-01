'use strict';
// Lock PIN checks for Google (secondary user verification,
// developers.home.google.com/cloud-to-cloud/enhancements/
// secondary-user-verification): each lock takes at most 5 wrong PINs in
// 15 minutes and each account at most 20 in a day (services/lock-pin.js,
// counted in MongoDB so a restart keeps them). Then Google is answered
// tooManyFailedAttempts until the window ends or the PIN is changed. A
// PIN is compared only in its stored form, in constant time, and never
// leaves the server: not in My Devices, not in API answers, not in logs.
const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');
const { Writable } = require('stream');
const request = require('supertest');

const PIN = '908172';
const WRONG = '111111';
const MINUTE = 60 * 1000;
const START = new Date('2027-01-04T14:00:00.000Z');
const LONE_SURROGATE = String.fromCharCode(0xd800);
const REPLACEMENT = String.fromCharCode(0xfffd);
const NUL = String.fromCharCode(0);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const lockPin = require(path.join(SRC, 'services', 'lock-pin'));
  const PinAttempt = require(path.join(SRC, 'models', 'pin-attempt'));
  const winston = require(require.resolve('winston', { paths: [SRC] }));
  const logger = require(path.join(SRC, 'loaders', 'logger'));
  const lines = [];
  const capture = new winston.transports.Stream({
    level: 'silly',
    format: winston.format.simple(),
    stream: new Writable({
      write(chunk, encoding, done) {
        lines.push(chunk.toString());
        done();
      },
    }),
  });
  logger.add(capture);
  let now = new Date(START);
  lockPin.useClock(() => new Date(now));
  const lockoutLines = () =>
    lines.filter((l) => l.includes('[Lock PIN] Paused')).length;

  // Node-RED answers every command at once
  let seen = broker.published.length;
  const answering = setInterval(() => {
    while (seen < broker.published.length) {
      const p = broker.published[seen++];
      const [kind, username, id] = p.topic.split('/');
      if (kind !== 'command') continue;
      const message = JSON.parse(p.message);
      broker.emit(
        'message',
        'response/' + username + '/' + id,
        Buffer.from(
          JSON.stringify({
            // Node-RED echoes the message's own id
            messageId:
              message.requestId ||
              (message.directive && message.directive.header.messageId),
            success: true,
          })
        )
      );
    }
  }, 5);
  const published = (user, device) =>
    broker.published.filter(
      (p) => p.topic === 'command/' + user.username + '/' + device.endpointId
    ).length;

  // A spy on the constant-time comparison: how often, and the answers
  const compared = [];
  const realEqual = crypto.timingSafeEqual;
  crypto.timingSafeEqual = function (a, b) {
    const result = realEqual.call(this, a, b);
    compared.push({ a: a.length, b: b.length, result });
    return result;
  };

  // Wraps a model method for one test; put back by restore()
  const wrapped = [];
  function wrap(name, around) {
    const real = PinAttempt[name];
    wrapped.push([name, real]);
    PinAttempt[name] = function (...args) {
      return around(real.bind(this), args);
    };
  }
  const restore = () => {
    while (wrapped.length) {
      const [name, real] = wrapped.pop();
      PinAttempt[name] = real;
    }
  };

  let lockCount = 0;
  async function setUp(devices = 1, pin = PIN) {
    const user = await fixtures.createUser({ activeServices: ['Google'] });
    const locks = [];
    for (let i = 0; i < devices; i++) {
      lockCount += 1;
      locks.push(
        await fixtures.createDevice(user, {
          friendlyName: 'Door ' + lockCount,
          description: 'Lock',
          capabilities: ['LockController'],
          displayCategories: ['SMARTLOCK'],
          state: { lock: 'LOCKED', time: new Date().toISOString() },
          attributes: { require2FA: true, pin, type2FA: 'pin' },
        })
      );
    }
    const token = await fixtures.bearerToken(user);
    return { user, lock: locks[0], locks, token };
  }
  const executeBody = (device, challenge) => ({
    requestId: 'pin-' + Math.random().toString(36).slice(2),
    inputs: [
      {
        intent: 'action.devices.EXECUTE',
        payload: {
          commands: [
            {
              devices: [{ id: String(device.endpointId) }],
              execution: [
                Object.assign(
                  {
                    command: 'action.devices.commands.LockUnlock',
                    params: { lock: false },
                  },
                  challenge === undefined ? {} : { challenge }
                ),
              ],
            },
          ],
        },
      },
    ],
  });
  /** The device's result in Google's answer. */
  async function unlock(token, device, challenge) {
    const res = await request(app)
      .post('/api/ghome/action')
      .set('Authorization', 'Bearer ' + token)
      .send(executeBody(device, challenge))
      .timeout(10000);
    assert.equal(res.status, 200);
    return res.body.payload.commands[0];
  }
  const ids = (device) => [String(device.endpointId)];
  const envelope = {
    pinNeeded: (d) => ({
      ids: ids(d),
      status: 'ERROR',
      errorCode: 'challengeNeeded',
      challengeNeeded: { type: 'pinNeeded' },
    }),
    wrong: (d) => ({
      ids: ids(d),
      status: 'ERROR',
      errorCode: 'challengeNeeded',
      challengeNeeded: { type: 'challengeFailedPinNeeded' },
    }),
    locked: (d) => ({
      ids: ids(d),
      status: 'ERROR',
      errorCode: 'tooManyFailedAttempts',
    }),
    busy: (d) => ({
      ids: ids(d),
      status: 'ERROR',
      errorCode: 'transientError',
    }),
    unusable: (d) => ({
      ids: ids(d),
      status: 'ERROR',
      errorCode: 'securityRestriction',
    }),
  };
  const rowOf = (key) => PinAttempt.findOne({ key }).lean();
  // The lock's row for its current PIN
  const deviceRow = async (user, d) => {
    const stored = await fixtures.Devices.findById(d._id).lean();
    return rowOf(
      lockPin.deviceKey(user._id, d.endpointId, stored && stored.pinGeneration)
    );
  };
  const accountRow = (user) => rowOf(lockPin.accountKey(user._id));
  async function devicesPage(user) {
    const agent = await fixtures.login(app, user);
    const res = await agent.get('/devices');
    assert.equal(res.status, 200);
    return res.text;
  }

  try {
    await t.test('the counters have a unique key and expire', async () => {
      await PinAttempt.init();
      const indexes = await PinAttempt.collection.indexes();
      assert.ok(
        indexes.some((i) => i.key.key === 1 && i.unique),
        'unique key'
      );
      assert.ok(
        indexes.some(
          (i) => i.key.expiresAt === 1 && i.expireAfterSeconds === 0
        ),
        'rows expire'
      );
    });

    await t.test(
      'answers: PIN needed, wrong, too many attempts, unusable',
      async () => {
        now = new Date(START);
        const { user, lock, token } = await setUp();
        assert.deepEqual(await unlock(token, lock), envelope.pinNeeded(lock));
        for (let i = 1; i <= 4; i++)
          assert.deepEqual(
            await unlock(token, lock, { pin: WRONG }),
            envelope.wrong(lock)
          );
        assert.deepEqual(
          await unlock(token, lock, { pin: WRONG }),
          envelope.locked(lock)
        );
        assert.deepEqual(
          await unlock(token, lock, { pin: WRONG }),
          envelope.locked(lock)
        );
        assert.deepEqual(
          await unlock(token, lock, { pin: PIN }),
          envelope.locked(lock)
        );
        assert.deepEqual(
          await unlock(token, lock),
          envelope.locked(lock),
          'paused: said so, no PIN asked for'
        );
        assert.equal(published(user, lock), 0, 'nothing sent to Node-RED');
        const odd = await setUp(1, 'x'.repeat(65));
        assert.deepEqual(
          await unlock(odd.token, odd.lock),
          envelope.unusable(odd.lock),
          'unusable: said so, no PIN asked for'
        );
        assert.deepEqual(
          await unlock(odd.token, odd.lock, { pin: PIN }),
          envelope.unusable(odd.lock)
        );
        assert.equal(await accountRow(odd.user), null, 'nothing reserved');
        assert.equal(published(odd.user, odd.lock), 0);
      }
    );

    await t.test('a lock works again when its window ends', async () => {
      now = new Date(START);
      const { user, lock, token } = await setUp();
      for (let i = 0; i < 5; i++) await unlock(token, lock, { pin: WRONG });
      const locked = await deviceRow(user, lock);
      assert.equal(locked.failed, 5);
      assert.equal(+locked.windowEnds, +START + 15 * MINUTE);
      now = new Date(+locked.windowEnds - 1);
      assert.deepEqual(
        await unlock(token, lock, { pin: PIN }),
        envelope.locked(lock)
      );
      now = new Date(locked.windowEnds);
      const ok = await unlock(token, lock, { pin: PIN });
      assert.equal(ok.status, 'SUCCESS');
      const fresh = await deviceRow(user, lock);
      assert.equal(fresh.failed, 0);
      assert.equal(fresh.reserved, 0);
      assert.equal(+fresh.windowEnds, +now + 15 * MINUTE);
      assert.notEqual(fresh.generation, locked.generation, 'a new generation');
      // A refund or failure for the ended window changes nothing
      const old = { key: fresh.key, generation: locked.generation };
      await lockPin.refundAsync(old);
      assert.equal(await lockPin.recordFailureAsync(old), undefined);
      const after = await deviceRow(user, lock);
      assert.deepEqual([after.reserved, after.failed], [0, 0]);
    });

    await t.test('a right PIN gives back only its own attempt', async () => {
      now = new Date(START);
      const { user, lock, token } = await setUp();
      for (let i = 0; i < 4; i++) await unlock(token, lock, { pin: WRONG });
      assert.equal((await unlock(token, lock, { pin: PIN })).status, 'SUCCESS');
      const row = await deviceRow(user, lock);
      assert.deepEqual([row.reserved, row.failed], [4, 4]);
      assert.deepEqual(
        await unlock(token, lock, { pin: WRONG }),
        envelope.locked(lock)
      );
      assert.equal((await deviceRow(user, lock)).failed, 5);
    });

    await t.test(
      '20 requests at once on one lock: at most 5 compared',
      async () => {
        now = new Date(START);
        const { user, lock, token } = await setUp();
        // Refunds wait, so every request is admitted or refused while the
        // first five are still held
        wrap('updateOne', async (real, args) => {
          if (args[1] && args[1].$inc && args[1].$inc.reserved === -1)
            await sleep(300);
          return real(...args);
        });
        try {
          compared.length = 0;
          const pins = Array.from({ length: 20 }, (_, i) =>
            i % 7 === 0 ? PIN : WRONG
          );
          assert.equal(pins.filter((p) => p === PIN).length, 3);
          const results = await Promise.all(
            pins.map((pin) => unlock(token, lock, { pin }))
          );
          assert.ok(compared.length <= 5, compared.length + ' comparisons');
          const row = await deviceRow(user, lock);
          const rights = compared.filter((c) => c.result).length;
          assert.equal(
            row.failed,
            compared.length - rights,
            'every wrong PIN compared is counted'
          );
          assert.ok(row.reserved >= 0);
          assert.equal(
            results.filter((r) => r.status === 'SUCCESS').length,
            rights
          );
          assert.equal(published(user, lock), rights);
          for (const r of results) {
            if (
              r.status === 'SUCCESS' ||
              (r.challengeNeeded &&
                r.challengeNeeded.type === 'challengeFailedPinNeeded')
            )
              continue;
            if (r.errorCode === 'tooManyFailedAttempts')
              assert.equal(row.failed, 5);
            else assert.equal(r.errorCode, 'transientError');
          }
          await sleep(400);
          assert.equal(
            (await deviceRow(user, lock)).reserved,
            row.failed,
            'refunds done'
          );
        } finally {
          restore();
        }
      }
    );

    await t.test(
      'attempts in flight only: transientError, no lockout',
      async () => {
        now = new Date(START);
        const { user, lock, token } = await setUp();
        let open;
        const gate = new Promise((resolve) => (open = resolve));
        // The lock's refunds wait; the account's go through
        wrap('updateOne', async (real, args) => {
          if (
            args[0].key.startsWith('d:') &&
            args[1].$inc &&
            args[1].$inc.reserved === -1
          )
            await gate;
          return real(...args);
        });
        let pending;
        try {
          const before = lockoutLines();
          pending = Array.from({ length: 5 }, () =>
            unlock(token, lock, { pin: PIN })
          );
          for (
            let i = 0;
            i < 100 && ((await deviceRow(user, lock)) || {}).reserved !== 5;
            i++
          )
            await sleep(10);
          assert.equal((await deviceRow(user, lock)).reserved, 5);
          assert.deepEqual(
            await unlock(token, lock, { pin: PIN }),
            envelope.busy(lock)
          );
          assert.doesNotMatch(
            await devicesPage(user),
            /after too many wrong PINs/
          );
          assert.equal(lockoutLines(), before, 'no lockout logged');
        } finally {
          open();
          restore();
        }
        for (const r of await Promise.all(pending))
          assert.equal(r.status, 'SUCCESS');
        assert.equal((await deviceRow(user, lock)).reserved, 0);
        assert.equal(
          (await unlock(token, lock, { pin: PIN })).status,
          'SUCCESS'
        );
      }
    );

    await t.test(
      'first attempts at the same moment are both counted',
      async () => {
        now = new Date(START);
        const { user, lock, token } = await setUp();
        const both = await Promise.all([
          unlock(token, lock, { pin: WRONG }),
          unlock(token, lock, { pin: WRONG }),
        ]);
        for (const r of both) assert.deepEqual(r, envelope.wrong(lock));
        assert.equal((await deviceRow(user, lock)).failed, 2);
        assert.equal((await accountRow(user)).failed, 2);
      }
    );

    await t.test(
      '20 wrong PINs a day per account, across its locks',
      async () => {
        now = new Date(START);
        const a = await setUp(6);
        const lamp = await fixtures.createDevice(a.user, {
          friendlyName: 'Hall Lamp',
        });
        for (const lock of a.locks.slice(0, 5))
          for (let i = 0; i < 4; i++)
            await unlock(a.token, lock, { pin: WRONG });
        for (const lock of a.locks)
          assert.deepEqual(
            await unlock(a.token, lock, { pin: PIN }),
            envelope.locked(lock)
          );
        const res = await request(app)
          .post('/api/ghome/action')
          .set('Authorization', 'Bearer ' + a.token)
          .send({
            requestId: 'lamp-on',
            inputs: [
              {
                intent: 'action.devices.EXECUTE',
                payload: {
                  commands: [
                    {
                      devices: [{ id: String(lamp.endpointId) }],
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
          });
        assert.equal(
          res.body.payload.commands[0].status,
          'SUCCESS',
          'a device without a PIN works'
        );
        const other = await setUp();
        assert.equal(
          (await unlock(other.token, other.lock, { pin: PIN })).status,
          'SUCCESS'
        );
        // A new PIN for one lock clears that lock, not the account
        const agent = await fixtures.login(app, a.user);
        const doc = (await fixtures.Devices.findById(a.lock._id)).toJSON();
        doc.attributes.pin = '24681357';
        const saved = await agent
          .post('/device/' + a.lock._id)
          .set('Origin', fixtures.SITE_ORIGIN)
          .send(doc);
        assert.equal(saved.status, 201);
        assert.deepEqual(
          await unlock(a.token, a.lock, { pin: '24681357' }),
          envelope.locked(a.lock)
        );

        const b = await setUp(8);
        compared.length = 0;
        await Promise.all(
          b.locks.flatMap((lock) =>
            Array.from({ length: 4 }, () =>
              unlock(b.token, lock, { pin: WRONG })
            )
          )
        );
        const account = await accountRow(b.user);
        assert.ok(compared.length <= 20, compared.length + ' comparisons');
        assert.ok(account.failed <= 20 && account.reserved <= 20);
      }
    );

    await t.test(
      'a counter that cannot be read or written: transientError',
      async () => {
        now = new Date(START);
        const { user, lock, token } = await setUp();
        lines.length = 0;
        wrap('findOneAndUpdate', async () => {
          throw new Error('not primary');
        });
        try {
          assert.deepEqual(
            await unlock(token, lock, { pin: PIN }),
            envelope.busy(lock)
          );
        } finally {
          restore();
        }
        // A row whose window has ended, then its reread fails
        await unlock(token, lock, { pin: WRONG });
        now = new Date(+START + 16 * MINUTE);
        wrap('findOne', () => ({
          lean: async () => {
            throw new Error('not primary');
          },
        }));
        try {
          assert.deepEqual(
            await unlock(token, lock, { pin: PIN }),
            envelope.busy(lock)
          );
        } finally {
          restore();
        }
        assert.equal(published(user, lock), 0);
        assert.ok(!lines.join('\n').includes(PIN), 'PIN logged');
        // Every counter write waits for the journal
        const options = [];
        for (const name of ['findOneAndUpdate', 'updateOne'])
          wrap(name, (real, args) => {
            options.push(args[2]);
            return real(...args);
          });
        try {
          await unlock(token, lock, { pin: WRONG });
          await unlock(token, lock, { pin: PIN });
        } finally {
          restore();
        }
        assert.ok(options.length >= 4);
        for (const o of options)
          assert.deepEqual(o.writeConcern, { w: 1, j: true });
      }
    );

    await t.test('a PIN in the wrong form is wrong and counted', async () => {
      for (const pin of [908172, ['908172'], {}, '', '9081a2']) {
        now = new Date(START);
        const { user, lock, token } = await setUp();
        assert.deepEqual(
          await unlock(token, lock, { pin }),
          envelope.wrong(lock),
          JSON.stringify(pin)
        );
        assert.equal((await deviceRow(user, lock)).failed, 1);
      }
      for (const challenge of [undefined, {}]) {
        const { user, lock, token } = await setUp();
        assert.deepEqual(
          await unlock(token, lock, challenge),
          envelope.pinNeeded(lock)
        );
        assert.equal(await deviceRow(user, lock), null);
        assert.equal(await accountRow(user), null);
      }
    });

    await t.test(
      'stored PINs: leading zeros, older PINs, unusable ones',
      async () => {
        now = new Date(START);
        const zeros = await setUp(1, '0042');
        assert.equal(
          (await unlock(zeros.token, zeros.lock, { pin: '0042' })).status,
          'SUCCESS'
        );
        assert.deepEqual(
          await unlock(zeros.token, zeros.lock, { pin: 42 }),
          envelope.wrong(zeros.lock)
        );
        const legacy = await setUp(1, '12');
        assert.equal(
          (await unlock(legacy.token, legacy.lock, { pin: '12' })).status,
          'SUCCESS'
        );
        const numeric = await setUp(1, 1234);
        assert.deepEqual(
          await unlock(numeric.token, numeric.lock, { pin: '1234' }),
          envelope.unusable(numeric.lock)
        );
        assert.match(
          await devicesPage(numeric.user),
          /Set a new PIN for Door \d+/
        );
        const agent = await fixtures.login(app, legacy.user);
        for (const pin of ['123', '12a4', 1234, '123456789']) {
          const res = await agent
            .put('/devices')
            .set('Origin', fixtures.SITE_ORIGIN)
            .send({
              friendlyName: 'New Door ' + String(pin).length + typeof pin,
              description: 'Lock',
              capabilities: ['LockController'],
              displayCategories: ['SMARTLOCK'],
              reportState: true,
              attributes: { require2FA: true, pin, type2FA: 'pin' },
            });
          assert.equal(res.status, 400, JSON.stringify(pin));
        }
        // An edit that keeps the older PIN (the PIN field left blank)
        const doc = (await fixtures.Devices.findById(legacy.lock._id)).toJSON();
        doc.attributes.pin = '';
        doc.description = 'Front';
        const kept = await agent
          .post('/device/' + legacy.lock._id)
          .set('Origin', fixtures.SITE_ORIGIN)
          .send(doc);
        assert.equal(kept.status, 201);
        assert.equal(
          (await fixtures.Devices.findById(legacy.lock._id)).attributes.pin,
          '12'
        );
        const page = await devicesPage(legacy.user);
        assert.match(
          page,
          new RegExp('id="rev-' + legacy.lock._id + '"'),
          'Needs review'
        );
      }
    );

    await t.test('comparison: SHA-256 of UTF-16, constant time', () => {
      compared.length = 0;
      assert.equal(lockPin.matches('1234', '1234'), true);
      assert.equal(lockPin.matches('1234', '12345'), false);
      assert.equal(lockPin.matches(LONE_SURROGATE, REPLACEMENT), false);
      assert.equal(lockPin.matches('1234', '1234' + NUL), false);
      assert.equal(lockPin.matches('0042', '42'), false);
      assert.equal(compared.length, 5);
      for (const c of compared) assert.deepEqual([c.a, c.b], [32, 32]);
    });

    await t.test('the PIN is in no page or answer', async () => {
      now = new Date(START);
      const { user, lock, token } = await setUp();
      await fixtures.Devices.collection.updateOne(
        { _id: lock._id },
        {
          $set: {
            extraField: 'extra-value-1',
            'attributes.extraKey': 'extra-value-2',
          },
        }
      );
      const page = await devicesPage(user);
      for (const text of [PIN, 'extra-value-1', 'extra-value-2'])
        assert.ok(!page.includes(text), text + ' in My Devices');
      const listed = JSON.parse(
        page.split('var devices = {};')[1].split('.forEach(')[0]
      );
      const mine = listed.find((d) => d.endpointId === lock.endpointId);
      assert.ok(!('pin' in mine.attributes), 'PIN field in My Devices');
      assert.equal(mine.attributes.pinSet, true);
      assert.ok(!('extraField' in mine) && !('extraKey' in mine.attributes));
      const agent = await fixtures.login(app, user);
      const created = await agent
        .put('/devices')
        .set('Origin', fixtures.SITE_ORIGIN)
        .send({
          friendlyName: 'Side Door',
          description: 'Lock',
          capabilities: ['LockController'],
          displayCategories: ['SMARTLOCK'],
          reportState: true,
          attributes: { require2FA: true, pin: '55667788', type2FA: 'pin' },
        });
      assert.equal(created.status, 201);
      assert.ok(!created.text.includes('55667788'), 'PIN in the create answer');
      const doc = (await fixtures.Devices.findById(lock._id)).toJSON();
      doc.attributes.pin = '';
      doc.friendlyName = 'Door Renamed';
      const edited = await agent
        .post('/device/' + lock._id)
        .set('Origin', fixtures.SITE_ORIGIN)
        .send(doc);
      assert.equal(edited.status, 201);
      for (const text of [PIN, 'extra-value-1', 'extra-value-2'])
        assert.ok(!edited.text.includes(text), text + ' in the edit answer');
      assert.equal(
        (await fixtures.Devices.findById(lock._id)).attributes.pin,
        PIN,
        'a blank PIN keeps it'
      );
      const { exportAccountAsync } = require(
        path.join(SRC, 'services', 'account-export')
      );
      assert.ok(
        !JSON.stringify(
          await exportAccountAsync({ username: user.username })
        ).includes(PIN),
        'export'
      );
      const alexa = await request(app)
        .get('/api/v1/devices')
        .set('Authorization', 'Bearer ' + token);
      assert.equal(alexa.status, 200);
      assert.ok(!alexa.text.includes(PIN), 'Alexa device list');
      const addIn = await request(app)
        .get('/api/v1/devices')
        .set('Authorization', fixtures.basicAuth(user));
      assert.equal(addIn.status, 200);
      assert.ok(!addIn.text.includes(PIN), 'add-in device list');
      const sync = await request(app)
        .post('/api/ghome/action')
        .set('Authorization', 'Bearer ' + token)
        .send({
          requestId: 'sync',
          inputs: [{ intent: 'action.devices.SYNC' }],
        });
      assert.ok(!sync.text.includes(PIN), 'SYNC');
    });

    await t.test(
      'a PIN change needs the owner, and clears that lock only',
      async () => {
        now = new Date(START);
        const { user, locks, token } = await setUp(2);
        for (const lock of locks)
          for (let i = 0; i < 5; i++) await unlock(token, lock, { pin: WRONG });
        const doc = (await fixtures.Devices.findById(locks[0]._id)).toJSON();
        doc.attributes.pin = '13572468';
        const agent = await fixtures.login(app, user);
        agent.csrf = false;
        const noToken = await agent
          .post('/device/' + locks[0]._id)
          .set('Origin', fixtures.SITE_ORIGIN)
          .send(doc);
        assert.equal(noToken.status, 403);
        agent.csrf = true;
        const crossSite = await agent
          .post('/device/' + locks[0]._id)
          .set('Origin', fixtures.OTHER_ORIGIN)
          .send(doc);
        assert.equal(crossSite.status, 403);
        const stranger = await fixtures.login(app, await fixtures.createUser());
        const other = await stranger
          .post('/device/' + locks[0]._id)
          .set('Origin', fixtures.SITE_ORIGIN)
          .send(doc);
        assert.ok([401, 404].includes(other.status), String(other.status));
        assert.equal(
          (await deviceRow(user, locks[0])).failed,
          5,
          'refused changes clear nothing'
        );
        const accountBefore = await accountRow(user);
        const saved = await agent
          .post('/device/' + locks[0]._id)
          .set('Origin', fixtures.SITE_ORIGIN)
          .send(doc);
        assert.equal(saved.status, 201);
        assert.equal(await deviceRow(user, locks[0]), null, 'a new count');
        assert.equal((await deviceRow(user, locks[1])).failed, 5);
        assert.equal((await accountRow(user)).failed, accountBefore.failed);
        assert.equal(
          (await unlock(token, locks[0], { pin: '13572468' })).status,
          'SUCCESS'
        );
        assert.deepEqual(
          await unlock(token, locks[1], { pin: PIN }),
          envelope.locked(locks[1])
        );
      }
    );

    await t.test(
      'logs: no PIN, no challenge, one line per lockout',
      async () => {
        now = new Date(START);
        lines.length = 0;
        const { lock, token } = await setUp();
        const wrongPins = Array.from(
          { length: 7 },
          (_, i) => '7' + i + '31' + i + '9'
        );
        for (const pin of wrongPins) await unlock(token, lock, { pin });
        await unlock(token, lock, { pin: PIN });
        const text = lines.join('\n');
        assert.ok(/GHome/.test(text));
        assert.ok(!text.includes(PIN));
        for (const pin of wrongPins) assert.ok(!text.includes(pin));
        assert.doesNotMatch(text, /challenge"?\s*[:=]\s*\{/i);
        assert.equal(lockoutLines(), 1);
      }
    );

    await t.test(
      'a new PIN and its generation are one write; a check of the old PIN counts only against it',
      async () => {
        now = new Date(START);
        const { user, lock, token } = await setUp();
        const before = await fixtures.Devices.findById(lock._id).lean();
        // A check that read the device before the change
        const held = await lockPin.reserveAsync(
          lockPin.deviceKey(user._id, lock.endpointId, before.pinGeneration),
          lockPin.PIN_LIMITS.device
        );
        assert.equal(held.state, 'reserved');
        const doc = (await fixtures.Devices.findById(lock._id)).toJSON();
        doc.attributes.pin = '86427531';
        const agent = await fixtures.login(app, user);
        const writes = [];
        const realUpdate = fixtures.Devices.updateOne;
        fixtures.Devices.updateOne = function (...args) {
          writes.push(JSON.stringify(args[1]));
          return realUpdate.apply(this, args);
        };
        let saved;
        try {
          saved = await agent
            .post('/device/' + lock._id)
            .set('Origin', fixtures.SITE_ORIGIN)
            .send(doc);
        } finally {
          fixtures.Devices.updateOne = realUpdate;
        }
        assert.equal(saved.status, 201);
        const after = await fixtures.Devices.findById(lock._id).lean();
        assert.equal(after.attributes.pin, '86427531');
        assert.match(after.pinGeneration, /^[0-9a-f]{24}$/);
        assert.notEqual(after.pinGeneration, before.pinGeneration);
        const pinWrites = writes.filter((w) => w.includes('86427531'));
        assert.equal(pinWrites.length, 1);
        assert.ok(pinWrites[0].includes(after.pinGeneration), 'in one update');
        // The old check ends on the old PIN's row only
        assert.equal(await lockPin.recordFailureAsync(held), 1);
        assert.equal(
          await deviceRow(user, lock),
          null,
          'the new PIN: no count'
        );
        assert.equal(
          (await unlock(token, lock, { pin: '86427531' })).status,
          'SUCCESS'
        );
        // A save that keeps the PIN keeps its generation
        const again = (await fixtures.Devices.findById(lock._id)).toJSON();
        again.friendlyName = 'Renamed lock';
        const kept = await agent
          .post('/device/' + lock._id)
          .set('Origin', fixtures.SITE_ORIGIN)
          .send(again);
        assert.equal(kept.status, 201);
        assert.equal(
          (await fixtures.Devices.findById(lock._id).lean()).pinGeneration,
          after.pinGeneration
        );
      }
    );

    await t.test(
      'two executions for one lock: each needs its own PIN',
      async () => {
        now = new Date(START);
        const { user, lock, token } = await setUp();
        const body = executeBody(lock, { pin: PIN });
        const execution = body.inputs[0].payload.commands[0].execution;
        execution.push({
          command: 'action.devices.commands.LockUnlock',
          params: { lock: false },
        });
        const res = await request(app)
          .post('/api/ghome/action')
          .set('Authorization', 'Bearer ' + token)
          .send(body)
          .timeout(10000);
        assert.equal(res.status, 200);
        const result = res.body.payload.commands.find(
          (c) => c.status === 'ERROR'
        );
        assert.ok(result, JSON.stringify(res.body));
        assert.equal(result.errorCode, 'challengeNeeded');
        assert.deepEqual(result.challengeNeeded, { type: 'pinNeeded' });
        assert.equal(published(user, lock), 0, 'nothing sent');
      }
    );

    await t.test(
      'without the unique index, PIN checks are refused',
      async () => {
        now = new Date(START);
        const { lock, token } = await setUp();
        const realIndexes = PinAttempt.collection.indexes;
        PinAttempt.collection.indexes = async () => [{ key: { _id: 1 } }];
        try {
          assert.equal(await lockPin.ensureIndexesAsync(), false);
          assert.deepEqual(
            await unlock(token, lock, { pin: PIN }),
            envelope.busy(lock)
          );
        } finally {
          PinAttempt.collection.indexes = realIndexes;
        }
        assert.equal(await lockPin.ensureIndexesAsync(), true);
        assert.equal(
          (await unlock(token, lock, { pin: PIN })).status,
          'SUCCESS'
        );
      }
    );

    await t.test('a restart keeps a lock paused', async () => {
      now = new Date(START);
      const { user, lock, token } = await setUp();
      for (let i = 0; i < 5; i++) await unlock(token, lock, { pin: WRONG });
      const files = [
        'services/lock-pin',
        'services/func-ghome',
        'services/google-execute',
        'routes/ghome',
      ].map((f) => require.resolve(path.join(SRC, f)));
      const saved = files.map((f) => require.cache[f]);
      try {
        files.forEach((f) => delete require.cache[f]);
        const fresh = require(files[0]);
        fresh.useClock(() => new Date(now));
        require(files[3]);
        const outcome = await fresh.checkAsync({
          accountId: user._id,
          endpointId: lock.endpointId,
          stored: PIN,
          challenge: { pin: PIN },
        });
        assert.equal(outcome, fresh.OUTCOMES.LOCKED);
      } finally {
        files.forEach((f, i) => {
          if (saved[i]) require.cache[f] = saved[i];
          else delete require.cache[f];
        });
      }
    });

    await t.test('My Devices says when a lock is paused', async () => {
      now = new Date(START);
      const { user, token } = await setUp(0);
      const lock = await fixtures.createDevice(user, {
        friendlyName: '<b>Gate</b>',
        description: 'Lock',
        capabilities: ['LockController'],
        displayCategories: ['SMARTLOCK'],
        attributes: { require2FA: true, pin: PIN, type2FA: 'pin' },
      });
      for (let i = 0; i < 4; i++) await unlock(token, lock, { pin: WRONG });
      assert.doesNotMatch(await devicesPage(user), /after too many wrong PINs/);
      await unlock(token, lock, { pin: WRONG });
      const page = await devicesPage(user);
      assert.match(
        page,
        /Google paused commands that need the PIN for &lt;b&gt;Gate&lt;\/b&gt; after too many wrong PINs/
      );
      assert.match(page, /14:15 UTC/);
      assert.ok(!page.includes('<b>Gate</b>'), 'the name is escaped');
      now = new Date(+START + 16 * MINUTE);
      assert.doesNotMatch(await devicesPage(user), /after too many wrong PINs/);
    });

    await t.test('deleting the account removes its counters', async () => {
      now = new Date(START);
      const { user, lock, token } = await setUp();
      await unlock(token, lock, { pin: WRONG });
      assert.ok(await accountRow(user));
      const agent = await fixtures.login(app, user);
      const res = await fixtures.deleteAccount(agent, user._id);
      assert.ok(res.status < 400, String(res.status));
      for (let i = 0; i < 100 && (await accountRow(user)); i++) await sleep(20);
      assert.equal(await accountRow(user), null);
      assert.equal(await deviceRow(user, lock), null);
    });

    await t.test('Alexa: an unlock is sent without a PIN step', async () => {
      const { user, lock, token } = await setUp();
      const messageId = 'alexa-unlock-' + Date.now();
      const res = await request(app)
        .post('/api/v1/command2')
        .set('Authorization', 'Bearer ' + token)
        .send({
          directive: {
            header: {
              namespace: 'Alexa.LockController',
              name: 'Unlock',
              payloadVersion: '3',
              messageId,
              correlationToken: 'corr',
            },
            endpoint: {
              scope: { type: 'BearerToken', token },
              endpointId: String(lock.endpointId),
              cookie: {},
            },
            payload: {},
          },
        })
        .timeout(10000);
      assert.equal(res.status, 200);
      assert.equal(published(user, lock), 1);
      assert.equal(await deviceRow(user, lock), null);
    });
  } finally {
    clearInterval(answering);
    crypto.timingSafeEqual = realEqual;
    restore();
    lockPin.useClock();
    logger.remove(capture);
  }
};
