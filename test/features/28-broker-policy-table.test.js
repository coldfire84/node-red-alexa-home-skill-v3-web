'use strict';
// The broker permission tests expect the access written in
// test/broker/policy.js, not read from the topic table the app writes the
// ACL documents from. This keeps the two in step: a kind added to TOPICS,
// or its access or levels changed, fails here until policy.js is changed
// on purpose too.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { SRC }) => {
  const { checkPolicy } = require(
    path.join(__dirname, '..', 'broker', 'policy')
  );
  await t.test(
    'test/broker/policy.js covers every kind in TOPICS and matches it',
    () => {
      assert.deepEqual(
        checkPolicy(require(path.join(SRC, 'services', 'mqtt-topics'))),
        []
      );
    }
  );
};
