'use strict';
// test/prod-mongo.sh runs the suite with access control on, as a user
// with data rights only (TEST_MONGO_ROLES names the roles it gave: no
// server or user administration), and then the app-user suite as a user
// with only readWrite on users, as the web app connects in production.
// Checks the connection has exactly the roles named, so a pass means no
// test relied on more.
const assert = require('assert/strict');

module.exports = async (t, { SRC }) => {
  await t.test('the tests connect with only the roles named', async (st) => {
    const expected = process.env.TEST_MONGO_ROLES;
    if (!expected) return st.skip('the in-memory server has no users (test/prod-mongo.sh sets TEST_MONGO_ROLES)');
    const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
    const status = await mongoose.connection.db.command({ connectionStatus: 1 });
    const roles = status.authInfo.authenticatedUserRoles.map((r) => r.role + '@' + r.db).sort();
    assert.deepEqual(roles, expected.split(',').sort());
  });
};
