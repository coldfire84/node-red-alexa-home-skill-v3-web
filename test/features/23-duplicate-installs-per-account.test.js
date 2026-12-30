'use strict';
// One account cannot fill the map of installs that two-copies detection
// keeps (services/duplicate-installs.js): at most MAX_PER_ACCOUNT installs
// are tracked for each account, as node-red-clients.js keeps per account.
const assert = require('assert/strict');
const path = require('path');
const crypto = require('crypto');

module.exports = async (t, { fixtures, SRC }) => {
  const dup = require(path.join(SRC, 'services', 'duplicate-installs'));
  const { createDuplicateInstalls, MAX_PER_ACCOUNT, WINDOW_MS } = dup;
  const clients = require(path.join(SRC, 'services', 'node-red-clients'));
  const availability = (runId) =>
    Buffer.from(JSON.stringify({ status: 'online', schema: 1, version: '0.5.0', runId }));
  const RUN = 'aaaaaaaa-1111-4111-8111-111111111111';

  await t.test('installs are capped per account; other accounts are still tracked', async () => {
    assert.equal(MAX_PER_ACCOUNT, clients.MAX_CLIENTS);
    const user = await fixtures.createUser();
    const other = await fixtures.createUser();
    let time = new Date('2027-03-01T10:00:00Z').getTime();
    const detector = createDuplicateInstalls({ emailEnabled: () => false, now: () => new Date(time) });
    for (let i = 0; i < MAX_PER_ACCOUNT + 5; i++) {
      detector.handle('availability/' + user.username + '/' + crypto.randomUUID(), availability(RUN), {});
    }
    assert.equal(detector.summary().tracked, MAX_PER_ACCOUNT);
    assert.equal(detector.summary().accountFull, 5);
    detector.handle('availability/' + other.username + '/' + crypto.randomUUID(), availability(RUN), {});
    assert.equal(detector.summary().tracked, MAX_PER_ACCOUNT + 1);
    // Once its installs are dropped, the account is tracked again
    time += WINDOW_MS;
    detector.sweep(time);
    assert.equal(detector.summary().tracked, 0);
    detector.handle('availability/' + user.username + '/' + crypto.randomUUID(), availability(RUN), {});
    assert.equal(detector.summary().tracked, 1);
  });
};
