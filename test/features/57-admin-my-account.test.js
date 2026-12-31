'use strict';
// My Account for an admin account: it says it is an admin account, and it
// has no Delete account button, which the server would refuse
// (services/account-deletion.js protectedReason). It says how to close one
// instead (docs/operations/admin-role.md). An ordinary account sees
// neither note and keeps its button. Admin-only text is English.
const assert = require('assert/strict');

module.exports = async (t, { app, fixtures }) => {
  await t.test('an admin account: the admin note, no delete button, how to close it', async () => {
    const session = await fixtures.login(app, await fixtures.createUser({ admin: true }));
    const page = await session.get('/my-account');
    assert.equal(page.status, 200);
    assert.match(page.text, /<p class="sub" id="account-admin" lang="en">This is an admin account\./);
    assert.doesNotMatch(page.text, /id="delete"/);
    assert.doesNotMatch(page.text, /onclick="deleteAccount\(/);
    assert.match(page.text, /<p id="delete-protected" lang="en">Admin accounts cannot be deleted here\./);
    assert.match(page.text, /<code>scripts\/grant-admin\.js --rollback<\/code>/);
    assert.match(page.text, /<code>docs\/operations\/admin-role\.md<\/code>/);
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
    assert.match(page.text, /id="delete-protected" lang="en"/);
  });
};
