'use strict';
// Numbers for new devices and OAuth applications come from the counters
// collection, unique on (id, reference_value). If that index cannot be
// created, allocation stops with the error instead of carrying on without it
// (two first allocations could then create two counters and hand out the
// same number), and the next allocation tries to create the index again.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { SRC }) => {
  const { nextValue } = require(path.join(SRC, 'models', 'sequence'));

  function fakeConnection(createIndex) {
    const calls = { createIndex: 0, findOneAndUpdate: 0 };
    let seq = 0;
    const counters = {
      createIndex: () => {
        calls.createIndex += 1;
        return createIndex(calls.createIndex);
      },
      findOneAndUpdate: async () => {
        calls.findOneAndUpdate += 1;
        return { seq: ++seq };
      },
    };
    return { calls, connection: { collection: () => counters } };
  }

  await t.test('an index creation failure stops allocation and is retried next time', async () => {
    const { calls, connection } = fakeConnection((n) =>
      n === 1 ? Promise.reject(new Error('index build failed')) : Promise.resolve('id_1_reference_value_1')
    );
    await assert.rejects(nextValue(connection, 'endpointId'), /index build failed/);
    assert.equal(calls.findOneAndUpdate, 0, 'no number handed out without the index');
    assert.equal(await nextValue(connection, 'endpointId'), 1);
    assert.equal(calls.createIndex, 2, 'the index is created on the next allocation');
    assert.equal(await nextValue(connection, 'endpointId'), 2);
    assert.equal(calls.createIndex, 2, 'and only once after it succeeds');
  });
};
