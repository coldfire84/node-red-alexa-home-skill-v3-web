'use strict';
// Alerts to Node-RED (services/node-red-alerts.js) go to both roots:
// message/<username>/<endpointId> as always, for add-in 0.4, and
// notification/<username>/user/<endpointId or account> with a schema, QoS 1
// and not retained, for 0.5 and later. The text is cut to 1,000 characters
// with control characters removed, on both. A username that is not one
// safe topic level gets the legacy alert only.
const assert = require('assert/strict');
const path = require('path');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { broker, fixtures, SRC }) => {
  const { alerts } = require(path.join(SRC, 'loaders', 'mqtt'));
  const since = () => broker.published.length;
  const publishedSince = (n, topic) => broker.published.slice(n).filter((p) => !topic || p.topic === topic);

    await t.test('alerts go to both roots; the notification copy is QoS 1, not retained, with a schema', async () => {
      const user = await fixtures.createUser();
      const n = since();
      alerts(user.username, 42, 'State was refused', 'warn');
      await tick();
      const legacy = publishedSince(n, 'message/' + user.username + '/42');
      const current = publishedSince(n, 'notification/' + user.username + '/user/42');
      assert.equal(legacy.length, 1);
      assert.deepEqual(JSON.parse(legacy[0].message), { severity: 'warn', message: 'State was refused' });
      assert.equal(current.length, 1);
      assert.deepEqual(JSON.parse(current[0].message), { schema: 1, severity: 'warn', message: 'State was refused' });
      assert.equal(current[0].options.qos, 1);
      assert.ok(!current[0].options.retain);
      // For the whole account: user/account on the new root
      alerts(user.username, undefined, 'Account notice');
      await tick();
      assert.equal(publishedSince(n, 'notification/' + user.username + '/user/account').length, 1);
    });

    await t.test('alert text is cut to 1,000 characters with control characters removed, on both roots', async () => {
      const user = await fixtures.createUser();
      const n = since();
      alerts(user.username, 7, 'line one\nline two\x1b[31m red\x00' + 'x'.repeat(2000));
      await tick();
      for (const topic of ['message/' + user.username + '/7', 'notification/' + user.username + '/user/7']) {
        const text = JSON.parse(publishedSince(n, topic)[0].message).message;
        assert.ok(text.length <= 1000, topic + ' ' + text.length);
        assert.doesNotMatch(text, /[\x00-\x1f\x7f]/, topic);
        assert.match(text, /^line one line two/);
      }
    });

    await t.test('an unsafe username gets the legacy alert only', async () => {
      const n = since();
      alerts('victim/user', 7, 'Hello');
      await tick();
      assert.equal(publishedSince(n, 'message/victim/user/7').length, 1);
      assert.equal(publishedSince(n).filter((p) => p.topic.startsWith('notification/')).length, 0);
    });

};
