'use strict';
// DELETE /account/:id needs the session's CSRF token in the X-CSRF-Token
// header, as My Account and Admin, Accounts send it. Without it, or with
// another session's token, nothing changes.
const assert = require('assert/strict');

module.exports = async (t, { app, fixtures }) => {
  const { Account, SITE_ORIGIN } = fixtures;
  const tokenIn = (html) => (/'X-CSRF-Token': "([^"]+)"/.exec(html) || [])[1];

  await t.test('no token, a wrong token, or a token in the body: refused, nothing changed', async () => {
    const u = await fixtures.createUser();
    const agent = await fixtures.login(app, u);
    const other = await fixtures.login(app, await fixtures.createUser());
    const otherToken = await fixtures.csrfToken(other);
    const ownToken = await fixtures.csrfToken(agent);
    // Only the tokens this test sets
    agent.csrf = false;
    const attempts = [
      agent.delete('/account/' + u._id).set('Origin', SITE_ORIGIN),
      agent.delete('/account/' + u._id).set('Origin', SITE_ORIGIN).set('X-CSRF-Token', 'x'.repeat(43)),
      agent.delete('/account/' + u._id).set('Origin', SITE_ORIGIN).set('X-CSRF-Token', otherToken),
      agent
        .delete('/account/' + u._id)
        .set('Origin', SITE_ORIGIN)
        .send({ _csrf: ownToken }),
    ];
    for (const attempt of attempts) {
      const res = await attempt;
      assert.equal(res.status, 403);
      assert.equal(res.text, 'This page has expired. Reload it and try again.');
    }
    const now = await Account.findById(u._id).lean();
    assert.ok(now, 'still there');
    assert.equal(now.deleting, undefined, 'not marked');
  });

  await t.test('My Account sends the token, and its deletion works', async () => {
    const u = await fixtures.createUser();
    const agent = await fixtures.login(app, u);
    const page = await agent.get('/my-account');
    const token = tokenIn(page.text);
    assert.ok(token, 'the page script carries the token');
    const res = await agent.delete('/account/' + u._id).set('Origin', SITE_ORIGIN).set('X-CSRF-Token', token);
    assert.equal(res.status, 202);
    assert.equal(await Account.exists({ _id: u._id }), null);
  });

  await t.test('Admin, Accounts sends the token, and its deletion works', async () => {
    const admin = await fixtures.createUser({ admin: true });
    const agent = await fixtures.login(app, admin);
    const u = await fixtures.createUser();
    const page = await agent.get('/admin/users');
    assert.equal(page.status, 200);
    const token = tokenIn(page.text);
    assert.ok(token, 'the page script carries the token');
    const res = await agent.delete('/account/' + u._id).set('Origin', SITE_ORIGIN).set('X-CSRF-Token', token);
    assert.equal(res.status, 202);
    assert.equal(await Account.exists({ _id: u._id }), null);
  });
};
