'use strict';
// My Account for an admin account: one sentence says it is an admin
// account that cannot be deleted while it has the role, and names the
// operations guide. There is no Delete your account box, as the server
// would refuse (services/account-deletion.js protectedReason). An
// ordinary account keeps its box. Admin-only text is English.
const assert = require('assert/strict');

module.exports = async (t, { app, fixtures }) => {
  await t.test('an admin account: one sentence naming the guide, no Delete your account box', async () => {
    const session = await fixtures.login(app, await fixtures.createUser({ admin: true }));
    const page = await session.get('/my-account');
    assert.equal(page.status, 200);
    assert.match(page.text, /<p class="sub" id="account-admin" lang="en">This is an admin account, and it cannot be deleted while it has the admin role \(see Add or remove an admin in docs\/operations\/admin-role\.md\)\.<\/p>/);
    assert.doesNotMatch(page.text, /id="delete"|acc-delete-h|account-delete|delete-protected/);
    assert.doesNotMatch(page.text, /onclick="deleteAccount\(/);
    assert.doesNotMatch(page.text, /scripts\/|--rollback|<code>/, 'no commands or script names');
  });

  await t.test('the server still refuses to delete it', async () => {
    const admin = await fixtures.createUser({ admin: true });
    const session = await fixtures.login(app, admin);
    const res = await fixtures.deleteAccount(session, admin._id);
    assert.equal(res.status, 403);
    assert.ok(await fixtures.Account.findById(admin._id));
  });

  await t.test('an ordinary account: the delete button, no admin note', async () => {
    const session = await fixtures.login(app, await fixtures.createUser());
    const page = await session.get('/my-account');
    assert.equal(page.status, 200);
    assert.match(page.text, /id="delete" type="button" onclick="deleteAccount\(/);
    assert.doesNotMatch(page.text, /account-admin|delete-protected|admin account/i);
  });

  await t.test('in another language the admin note stays English and marked so', async () => {
    const session = await fixtures.login(app, await fixtures.createUser({ admin: true }));
    const page = await session.get('/de/my-account');
    assert.equal(page.status, 200);
    assert.match(page.text, /<html lang="de"/);
    assert.match(page.text, /id="account-admin" lang="en"/);
  });
};
