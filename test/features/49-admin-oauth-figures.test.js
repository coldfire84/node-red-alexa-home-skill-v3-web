'use strict';
// OAuth services figures (services/oauth-stats.js): per client, accounts
// linked, first links in 30 days and the last token issued; accounts
// whose platforms and tokens disagree; shown on the page from the stored
// Refresh analytics result. Synthetic tokens only.
const assert = require('assert/strict');
const path = require('path');
const mongoose = require('mongoose');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { oauthStatsAsync } = require(path.join(SRC, 'services', 'oauth-stats'));
  const adminStats = require(path.join(SRC, 'services', 'admin-stats'));
  const oauth = require(path.join(SRC, 'models', 'oauth'));
  const { Account } = fixtures;
  const DAY = 24 * 3600e3;
  const at = new Date();
  const oid = (ms) => mongoose.Types.ObjectId.createFromTime(Math.floor(ms / 1000));
  const client = await fixtures.createApplication('figures.example.test', ['https://figures.example.test/cb']);
  const [u1, u2, u3, u4] = await Promise.all([1, 2, 3, 4].map(() => fixtures.createUser()));
  await Account.updateOne({ _id: u1._id }, { $set: { activeServices: ['Amazon'] } });
  await Account.updateOne({ _id: u4._id }, { $set: { activeServices: ['Google'] } });
  // A value that names neither platform counts as no platform
  await Account.updateOne({ _id: u3._id }, { $set: { activeServices: ['Other'] } });
  const base = at.getTime();
  await oauth.RefreshToken.collection.insertMany([
    { _id: oid(base - 90 * DAY), user: u1._id, application: client._id, token: 'zz-r1' },
    { _id: oid(base - 2 * DAY), user: u1._id, application: client._id, token: 'zz-r1b' },
    { _id: oid(base - 3 * DAY), user: u2._id, application: client._id, token: 'zz-r2' },
    { _id: oid(base - 40 * DAY), user: u3._id, application: client._id, token: 'zz-r3' },
  ]);
  const lastIssued = base - 5 * 3600e3;
  await oauth.AccessToken.collection.insertMany([
    { _id: oid(base - 9 * DAY), user: u1._id, application: client._id, token: 'zz-a1' },
    { _id: oid(lastIssued), user: u2._id, application: client._id, token: 'zz-a2' },
  ]);
  const cleanup = async () => {
    await oauth.RefreshToken.deleteMany({ token: /^zz-r/ });
    await oauth.AccessToken.deleteMany({ token: /^zz-a/ });
    await oauth.Application.deleteOne({ _id: client._id });
    await Account.deleteMany({ _id: { $in: [u1._id, u2._id, u3._id, u4._id] } });
  };

  try {
    await t.test('per client: linked accounts, first links in 30 days, the last token issued', async () => {
      const figures = await oauthStatsAsync(oauth.RefreshToken && { RefreshToken: oauth.RefreshToken, AccessToken: oauth.AccessToken, Account }, at);
      const c = figures.clients[String(client._id)];
      assert.equal(c.linked, 3, 'one per account, however many tokens');
      assert.equal(c.newLinks, 1, 'linked in the last 30 days: only the second account');
      assert.equal(Math.floor(c.lastIssued.getTime() / 1000), Math.floor(lastIssued / 1000));
      // Accounts that do not match, among these: u4 names a platform and has
      // no token; u2 and u3 hold tokens and name no platform
      assert.ok(figures.platformNoToken >= 1);
      assert.ok(figures.tokenNoPlatform >= 2, 'u2 (none) and u3 (Other)');
      const before = figures.tokenNoPlatform;
      await Account.updateOne({ _id: u3._id }, { $set: { activeServices: ['Other', 'Amazon'] } });
      const after = await oauthStatsAsync({ RefreshToken: oauth.RefreshToken, AccessToken: oauth.AccessToken, Account }, at);
      assert.equal(after.tokenNoPlatform, before - 1);
      assert.deepEqual(Object.keys(c).sort(), ['lastIssued', 'linked', 'newLinks']);
    });

    await t.test('the page shows the stored figures; no account is named', async () => {
      const admin = await fixtures.createUser({ admin: true });
      const agent = await fixtures.login(app, admin);
      await adminStats.countAndSaveAsync();
      const html = (await agent.get('/admin/services')).text;
      const section = html.slice(html.indexOf('>' + client.title + ' <'), html.indexOf('</section>', html.indexOf('>' + client.title + ' <')));
      assert.match(section, /Linked accounts<\/span><\/div><div class="kpi-v">3</);
      assert.match(section, /Links, 30 days<\/span><\/div><div class="kpi-v">1</);
      assert.match(html, /<h2 id="mismatch-h">Accounts that do not match/);
      for (const u of [u1, u2, u3, u4]) assert.ok(!html.includes(u.username) && !html.includes(u.email));
      assert.ok(!html.includes('zz-r1') && !html.includes('zz-a2'), 'no token on the page');
      const member = await fixtures.login(app, u1);
      assert.equal((await member.get('/admin/services')).status, 403);
      await Account.deleteOne({ _id: admin._id });
    });
  } finally {
    await cleanup();
  }
};
