'use strict';
// The app as its own database user: a user with only readWrite on users,
// as the web app connects in production. Not part of npm test (the
// in-memory server has no users). test/prod-mongo.sh runs it after the
// suite, and it runs against a restored copy of the live database to
// rehearse a MongoDB upgrade (never against the live database itself: it
// adds two accounts and removes them again, and start-up writes as it does
// in production):
//
//   TEST_MONGO_URI=mongodb://<user>:<password>@127.0.0.1:<port> \
//     SUITES=app-user node test/run.js
//
// It opens every admin page as an admin, runs Refresh analytics and Find
// unused accounts from their pages as an admin would, runs Delete unused
// accounts as a dry run, and opens an ordinary account's pages. It prints
// no account data, only whether each check passed and how long each run
// took.
const assert = require('assert/strict');
const path = require('path');

const SITE_ORIGIN = 'https://red.example.test';
const TASKS = ['refresh-analytics', 'find-unused-accounts', 'inactive-accounts'];

module.exports = async (t, { app, fixtures, SRC }) => {
  const tasks = require(path.join(SRC, 'services', 'scheduled-tasks'));
  const TaskRun = require(path.join(SRC, 'models', 'task-run'));
  const { Account } = fixtures;
  const tag = 'upgrade-check-' + Date.now().toString(36);
  const admin = await fixtures.createUser({ username: tag + '-admin', email: tag + '-admin@example.test', admin: true });
  const plain = await fixtures.createUser({ username: tag + '-user', email: tag + '-user@example.test' });
  const post = (agent, url, body) => agent.post(url).set('Origin', SITE_ORIGIN).send(body);
  try {
    const agent = await fixtures.login(app, admin);
    await t.test('every admin page answers', async () => {
      const urls = ['/admin/analytics', '/admin/users', '/admin/users?view=unverified', '/admin/users?sort=lastActive&dir=desc', '/admin/user-devices', '/admin/services', '/admin/tasks', '/admin/settings', '/admin/data-requests', '/admin/resend'].concat(TASKS.map((n) => '/admin/tasks/' + n));
      const failed = [];
      for (const url of urls) {
        const res = await agent.get(url);
        if (res.status !== 200 || /Error rendering page|The server had a problem/.test(res.text)) failed.push(url + ' ' + res.status);
      }
      assert.deepEqual(failed, []);
    });

    const runFromPage = async (name, mode) => {
      const asked = await post(agent, '/admin/tasks/' + name + '/run', { mode });
      assert.equal(asked.status, 200, name + ': ' + JSON.stringify(asked.body));
      await tasks.tick();
      const run = await TaskRun.findOne({ task: name, by: admin.username }).sort({ startedAt: -1 }).lean();
      assert.ok(run, name + ': no run recorded');
      assert.equal(run.status, 'ok', name + ': ' + run.status + (run.reason ? ' (' + run.reason + ')' : ''));
      console.log('# ' + name + ' (' + mode + '): ' + run.status + ' in ' + (new Date(run.finishedAt) - new Date(run.startedAt)) + ' ms');
    };
    await t.test('Refresh analytics runs from its page', () => runFromPage('refresh-analytics', 'apply'));
    await t.test('Find unused accounts runs from its page', () => runFromPage('find-unused-accounts', 'apply'));
    await t.test('Delete unused accounts runs as a dry run', () => runFromPage('inactive-accounts', 'dry'));
    await t.test('the pages show the new figures', async () => {
      for (const url of ['/admin/analytics', '/admin/users', '/admin/user-devices', '/admin/tasks/inactive-accounts']) {
        const res = await agent.get(url);
        assert.equal(res.status, 200, url);
        assert.doesNotMatch(res.text, /There are no figures/, url);
      }
    });

    await t.test("an ordinary account's pages answer", async () => {
      const user = await fixtures.login(app, plain);
      for (const url of ['/devices', '/my-account']) {
        const res = await user.get(url);
        assert.equal(res.status, 200, url);
      }
    });
  } finally {
    await Account.deleteMany({ _id: { $in: [admin._id, plain._id] } });
  }
};
