'use strict';
// My Account: Activity (services/account-activity.js and
// views/fragments/account-activity.ejs). Figures from the stored days, the
// typical answer from the time buckets, where the time goes per platform,
// the last commands with names from this account only, the empty state,
// and who sees the section.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  const aa = require(path.join(SRC, 'services', 'account-activity'));
  const recent = require(path.join(SRC, 'services', 'recent-commands'));
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));

  const day = (o) =>
    Object.assign(
      {
        su: 10,
        c: {
          a: { ok: 4, timeout: 1, late: 1 },
          g: { ok: 2, unknownDevice: 1 },
        },
        l: {
          a: {
            t: { le100: 2, le200: 2 },
            avg: {
              r: { n: 2, total: 800, relay: 300, service: 40, node_red: 460 },
              n: { n: 1, total: 100, service: 10, node_red: 90 },
            },
          },
          g: {
            t: { le300: 2 },
            avg: { n: { n: 2, total: 500, service: 50, node_red: 450 } },
          },
        },
      },
      o
    );

  await t.test('figures add up over the days', () => {
    const f = aa.figuresOf([day(), day({ su: 5 })]);
    assert.deepEqual(f.commands, { alexa: 12, google: 6 });
    assert.equal(f.stateUpdates, 15);
    assert.equal(f.noAnswer, 4, 'timeouts and late answers');
    assert.equal(f.any, true);
    assert.equal(aa.figuresOf([]).any, false);
  });

  await t.test('the typical answer is the median of the buckets', () => {
    assert.equal(aa.medianOf({}), null);
    assert.equal(aa.medianOf({ le100: 2, le150: 2 }), 100);
    assert.equal(
      aa.medianOf({ le200: 4 }),
      175,
      'interpolated inside the bucket'
    );
    assert.equal(aa.medianOf({ inf: 3 }), 2000, 'past the last bound');
  });

  await t.test(
    'where the time goes: Alexa with the relay when it was sent',
    () => {
      const f = aa.figuresOf([day()]);
      assert.deepEqual(f.parts.alexa, {
        relay: 150,
        service: 20,
        node_red: 230,
      });
      assert.deepEqual(f.parts.google, {
        relay: null,
        service: 25,
        node_red: 225,
      });
      assert.equal(aa.slowestPart(f.parts), 'node_red');
      const only = aa.figuresOf([
        day({ l: { a: { avg: { n: { n: 1, service: 10, node_red: 5 } } } } }),
      ]);
      assert.equal(only.parts.alexa.relay, null);
      assert.equal(aa.slowestPart(only.parts), 'service');
    }
  );

  await t.test('device names come from this account only', () => {
    const rows = aa.lastCommands(
      [
        {
          at: 1,
          endpointId: '1',
          name: 'X',
          platform: 'alexa',
          outcome: 'success',
          ms: 12.4,
        },
        {
          at: 2,
          endpointId: '99',
          name: 'Y',
          platform: 'google',
          outcome: 'timeout',
          ms: null,
        },
        {
          at: 3,
          endpointId: null,
          name: 'Z',
          platform: 'alexa',
          outcome: 'failed',
          ms: null,
        },
      ],
      [{ endpointId: 1, friendlyName: 'Lamp' }]
    );
    assert.deepEqual(
      rows.map((r) => r.device),
      ['Lamp', false, null]
    );
    assert.equal(rows[0].ms, 12);
  });

  await t.test(
    'the page shows the section to an ordinary account while recorded',
    async () => {
      const was = process.env.RECORD_TRAFFIC;
      const user = await fixtures.createUser();
      const other = await fixtures.createUser();
      const mine = await fixtures.createDevice(user, {
        friendlyName: 'Hall light',
      });
      const theirs = await fixtures.createDevice(other, {
        friendlyName: 'Their secret lamp',
      });
      const days = mongoose.connection.collection('accountdays');
      try {
        process.env.RECORD_TRAFFIC = '1';
        let agent = await fixtures.login(app, user);
        let page = (await agent.get('/my-account')).text;
        assert.match(page, /id="acc-act-h"/);
        assert.match(page, /No activity in the last 30 days/);
        const today = new Date(Math.floor(Date.now() / 864e5) * 864e5);
        await days.insertOne(
          Object.assign(day(), {
            _id: String(user._id) + ':' + today.toISOString().slice(0, 10),
            a: user._id,
            d: today,
          })
        );
        recent.add(user._id, {
          platform: 'alexa',
          endpointId: mine.endpointId,
          name: 'PowerController.TurnOn',
          outcome: 'success',
        });
        recent.add(user._id, {
          platform: 'alexa',
          endpointId: theirs.endpointId,
          name: 'PowerController.TurnOn',
          outcome: 'timeout',
        });
        page = (await agent.get('/my-account')).text;
        assert.match(page, /Hall light/);
        assert.doesNotMatch(page, /Their secret lamp/);
        assert.match(page, /Deleted device/);
        assert.match(page, /No answer in time/);
        assert.match(page, /<td class="hide-sm act-cmd">Turn on<\/td>/);
        assert.doesNotMatch(page, /PowerController/);
        assert.match(
          page,
          /<span class="trunc" title="Hall light">Hall light<\/span>/
        );
        assert.match(page, /role="img"/);
        process.env.RECORD_TRAFFIC = '0';
        page = (await agent.get('/my-account')).text;
        assert.doesNotMatch(page, /id="acc-act-h"/);
        process.env.RECORD_TRAFFIC = '1';
        const admin = await fixtures.createUser();
        await fixtures.Account.updateOne(
          { _id: admin._id },
          { $set: { admin: true } }
        );
        agent = await fixtures.login(app, admin);
        const adminPage = await agent.get('/my-account');
        assert.doesNotMatch(adminPage.text, /id="acc-act-h"/);
      } finally {
        if (was === undefined) delete process.env.RECORD_TRAFFIC;
        else process.env.RECORD_TRAFFIC = was;
        recent.forget(user._id);
        await days.deleteMany({ a: user._id });
      }
    }
  );
  await t.test(
    'every command the service counts has plain words in every language',
    async () => {
      const fs = require('fs');
      const usage = require(path.join(SRC, 'services', 'usage'));
      const { commandWord, COMMAND_WORDS } = require(
        path.join(SRC, 'services', 'account-activity')
      );
      const names = [
        ...Object.entries(usage.ALEXA_DIRECTIVES).flatMap(([iface, list]) =>
          list.map((n) => iface + '.' + n)
        ),
        ...usage.GOOGLE_COMMANDS,
      ];
      for (const n of names) assert.notEqual(commandWord(n), 'other', n);
      assert.equal(commandWord('constructor'), 'other');
      assert.equal(commandWord('other'), 'other');
      const words = new Set([...Object.values(COMMAND_WORDS), 'other']);
      const dir = path.join(SRC, 'locales');
      for (const f of [
        'en',
        'da',
        'de',
        'es',
        'fi',
        'fr',
        'it',
        'ja',
        'lt',
        'lv',
        'nb',
        'pl',
        'pt',
        'sv',
      ]) {
        const messages = JSON.parse(
          fs.readFileSync(path.join(dir, f + '.json'), 'utf8')
        );
        const command = messages.account.activity.command;
        for (const w of words)
          assert.equal(typeof command[w], 'string', f + ': ' + w);
        assert.deepEqual(Object.keys(command).sort(), [...words].sort(), f);
      }
    }
  );
};
