'use strict';
const testFlags = require('../flags');
// My Devices: the Node-RED panel (services/bridge-view.js and
// views/fragments/bridges.ejs). One row per bridge in first-seen order,
// status in words, offline settling, older add-ins, update lines, the
// 7-day connection history, and the last-seen line with RECORD_BRIDGES off.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  const view = require(path.join(SRC, 'services', 'bridge-view'));
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const H = 3600e3;
  const D = 24 * H;
  const NOW = new Date('2026-12-31T12:00:00Z');
  const at = (ms) => new Date(NOW.getTime() - ms);
  const record = (o) =>
    Object.assign(
      {
        bridgeId: 'aaaa1111',
        status: 'online',
        version: '0.5.2',
        devices: 3,
        firstSeen: at(60 * D),
        since: at(D),
        history: [{ on: at(D), off: null }],
      },
      o
    );

  await t.test('each row says whether its add-in is supported, has a known problem or has an update', () => {
    const releases = require(path.join(SRC, 'config', 'add-in-releases'));
    try {
      releases.resetForTests({ schemaVersion: 1, updated: '2026-12-31', latest: '0.5.4', oldestSupported: '0.5.1', releaseLines: ['0.5'], knownProblems: [{ version: '0.5.2', summary: 'Example' }, { version: '0.5.4', summary: 'Example' }] });
      const v = view.viewOf({
        now: NOW,
        records: [
          record({ bridgeId: 'a0000001', version: '0.5.0' }),
          record({ bridgeId: 'a0000002', version: '0.5.2' }),
          record({ bridgeId: 'a0000003', version: '0.5.3' }),
          record({ bridgeId: 'a0000004', version: '0.5.4' }),
        ],
      });
      assert.deepEqual(v.rows.map((r) => r.support), ['unsupported', 'problem', 'update', 'problem-no-update']);
      assert.equal(v.latest, '0.5.4');
    } finally {
      releases.resetForTests();
    }
  });

  await t.test('rows keep first-seen order and show status in words', () => {
    const v = view.viewOf({
      now: NOW,
      latest: null,
      records: [
        record({ bridgeId: 'c41e0000', status: 'offline', since: at(H) }),
        record({ bridgeId: '7f3a0000' }),
      ],
    });
    assert.equal(v.state, 'bridges');
    assert.deepEqual(
      v.rows.map((r) => [r.short, r.status]),
      [
        ['c41e', 'offline'],
        ['7f3a', 'online'],
      ]
    );
  });

  await t.test(
    'offline for under two minutes shows as checking, never as offline',
    () => {
      const v = view.viewOf({
        now: NOW,
        records: [record({ status: 'offline', since: at(60e3) })],
      });
      assert.equal(v.rows[0].status, 'unknown');
      assert.equal(v.rows[0].checking, true);
      const u = view.viewOf({
        now: NOW,
        records: [
          record({ status: 'unknown', since: at(H), sinceApprox: true }),
        ],
      });
      assert.equal(u.rows[0].status, 'unknown');
      assert.equal(u.rows[0].since, null, 'an approximate time is not shown');
    }
  );

  await t.test('an update line only for an older x.y.z release', () => {
    const rows = view.viewOf({
      now: NOW,
      latest: '0.5.2',
      records: [
        record({ bridgeId: 'a', version: '0.5.0' }),
        record({ bridgeId: 'b', version: '0.5.2' }),
        record({ bridgeId: 'c', version: 'unknown' }),
        record({ bridgeId: 'd', version: '0.10.0' }),
      ],
    }).rows;
    assert.deepEqual(
      rows.map((r) => r.update),
      ['0.5.2', null, null, null]
    );
    assert.equal(view.older('0.4.9', '0.5.0'), true);
    assert.equal(view.older('0.10.0', '0.9.9'), false);
  });

  await t.test(
    'an older add-in is one row, only when no 0.5 bridge is recorded',
    () => {
      const legacy = {
        bridgeId: 'legacy',
        status: 'unknown',
        lastTrafficAt: at(H),
        firstSeen: at(40 * D),
      };
      const v = view.viewOf({ now: NOW, records: [legacy] });
      assert.equal(v.state, 'legacy');
      assert.equal(v.legacy.firstSeen.getTime(), at(40 * D).getTime());
      assert.equal(
        view.viewOf({ now: NOW, records: [legacy, record()] }).state,
        'bridges'
      );
    }
  );

  await t.test('no records: last seen in 30 days, else never connected', () => {
    assert.equal(view.viewOf({ now: NOW, lastSeen: at(D) }).state, 'seen');
    assert.equal(
      view.viewOf({ now: NOW, lastSeen: at(40 * D) }).state,
      'never'
    );
    assert.equal(view.viewOf({ now: NOW }).state, 'never');
    assert.equal(
      view.viewOf({ now: NOW, enabled: false, lastSeen: at(40 * D) }).state,
      'seen'
    );
  });

  await t.test(
    'history: gaps under two minutes are joined, offline time counted',
    () => {
      const r = view.viewOf({
        now: NOW,
        records: [
          record({
            status: 'offline',
            since: at(2 * H),
            history: [
              { on: at(10 * D), off: at(3 * D) },
              { on: at(3 * D - 60e3), off: at(2 * D) },
              { on: at(2 * D - 5 * H), off: at(2 * H) },
            ],
          }),
        ],
      }).rows[0];
      assert.equal(r.periods.length, 2, 'the one-minute gap is joined');
      assert.equal(r.offlineCount, 2, 'five hours, and the last two hours');
      assert.equal(r.offlineMs, 7 * H);
      assert.equal(r.wholeWeek, true);
    }
  );

  await t.test('the timeline names each bridge and escapes text', () => {
    const v = view.viewOf({ now: NOW, records: [record()] });
    const svg = view.timelineSvg({
      id: 'x',
      rows: v.rows,
      names: ['<b>'],
      history: v.history,
      dayLabels: Array(7).fill('Mon'),
      label: 'L&',
      onlineText: 'On',
    });
    assert.match(svg, /role="img"/);
    assert.match(svg, /&lt;b&gt;/);
    assert.match(svg, /L&amp;/);
    assert.match(svg, /class="on"/);
  });

  await t.test(
    'the page: rows, offline help, and the last-seen line with the flag off',
    async () => {
      const user = await fixtures.createUser();
    const ago = (ms) => new Date(Date.now() - ms);
      try {
        testFlags.set('notice-recording', 'on');
        await mongoose.connection
          .collection('bridges')
          .insertMany([
            Object.assign(
              record({ bridgeId: 'beef0001', firstSeen: ago(5 * D) }),
              { username: user.username, accountId: user._id }
            ),
            Object.assign(
              record({
                bridgeId: 'cafe0002',
                status: 'offline',
                since: ago(H),
                firstSeen: ago(9 * D),
              }),
              { username: user.username, accountId: user._id }
            ),
          ]);
        const agent = await fixtures.login(app, user);
        const page = (await agent.get('/devices')).text;
        assert.ok(
          page.indexOf('Bridge cafe') < page.indexOf('Bridge beef'),
          'first seen first'
        );
        assert.match(page, /data-bridge-status="offline"/);
        assert.match(page, /help\/troubleshoot\/node-disconnected/);
        assert.match(page, /id="bridge-history"/);
        testFlags.set('notice-recording', 'off');
        const off = (await agent.get('/devices')).text;
        assert.doesNotMatch(off, /Bridge cafe/);
        assert.match(off, /Not connected yet|Last seen|Seen today/);
      } finally {
        testFlags.reset();
        await mongoose.connection
          .collection('bridges')
          .deleteMany({ username: user.username });
      }
    }
  );
};
