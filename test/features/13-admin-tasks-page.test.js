'use strict';
// The Admin page for scheduled tasks (/admin/tasks, routes/admin-tasks.js):
// superusers only, JSON actions from this site only, versioned changes with
// an audit entry each, Run now and Dry run rules, the sending window
// warning, and counts only on the page and in the status.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, fixtures, mail, SRC }) => {
  const tasks = require(path.join(SRC, 'services', 'scheduled-tasks'));
  const ScheduledTask = require(path.join(SRC, 'models', 'scheduled-task'));
  const TaskRun = require(path.join(SRC, 'models', 'task-run'));
  const AdminAudit = require(path.join(SRC, 'models', 'admin-audit'));
  const { Account, SITE_ORIGIN, OTHER_ORIGIN } = fixtures;
  const NAME = 'inactive-accounts';
  const base = '/admin/tasks/' + NAME;
  // The task's own page; the list is /admin/tasks
  const taskPage = base;

  const admin = await fixtures.createUser();
  await Account.updateOne({ _id: admin._id }, { $set: { admin: true } });
  const agent = await fixtures.login(app, admin);
  const someone = await fixtures.createUser();
  const userAgent = await fixtures.login(app, someone);
  const post = (a, url, body) => a.post(url).set('Origin', SITE_ORIGIN).send(body);
  const doc = () => ScheduledTask.findById(NAME).lean();
  const audits = () => AdminAudit.countDocuments({ subject: 'task:' + NAME });
  const withMail = async (fn) => {
    process.env.MAIL_SERVER = 'mail.example.test';
    process.env.MAIL_USER = 'sender@example.test';
    try {
      return await fn();
    } finally {
      delete process.env.MAIL_SERVER;
      delete process.env.MAIL_USER;
    }
  };
  const clean = async () => {
    await ScheduledTask.deleteOne({ _id: NAME });
    await TaskRun.deleteMany({ task: NAME });
    await AdminAudit.deleteMany({ subject: 'task:' + NAME });
  };
  await clean();
  const real = tasks.get(NAME);

  try {
    await t.test('until the one-year texts are live, a real run only finishes deletions already started', async () => {
      try {
        await onlyStartedUntilLive();
      } finally {
        await clean();
      }
    });
    async function onlyStartedUntilLive() {
      assert.equal(real.applyBlocked, undefined, 'real runs are not refused');
      const page = await withMail(() => agent.get(taskPage));
      assert.match(page.text, /after 1 year takes effect, a run only finishes deletions that have already started, including accounts whose owners asked for deletion\. Warning emails and new deletions of unused accounts start with a later release/);
      assert.match(page.text, /<span class="sp warn">Limited<\/span>/);
      // A deletion its owner started in My Account that stopped part way
      const owner = await fixtures.createUser();
      await fixtures.createDevice(owner);
      await Account.updateOne({ _id: owner._id }, { $set: { deleting: { at: new Date(Date.now() - 24 * 60 * 60 * 1000), reason: 'self' } } });
      const since = mail.length;
      await ScheduledTask.updateOne({ _id: NAME }, { $set: { enabled: true, hourUtc: 3, nextRunAt: new Date(Date.now() - 1000) } }, { upsert: true });
      await withMail(() => tasks.tick());
      const run = await TaskRun.findOne({ task: NAME, mode: 'apply' }).lean();
      assert.equal(run.status, 'ok');
      assert.ok(run.counts.resumedDeletions >= 1);
      assert.equal(run.counts.warnings, 0);
      assert.equal(await Account.countDocuments({ _id: owner._id }), 0, 'finished');
      assert.equal(await fixtures.Devices.countDocuments({ username: owner.username }), 0);
      assert.equal(mail.length, since, 'no email');
    }

    await t.test('signed out: to the sign-in page; signed in but not a superuser: 403; on every route', async () => {
      const gets = ['/admin/tasks', '/admin/tasks/status', taskPage, '/admin/tasks/no-such-task'];
      const posts = [base + '/enabled', base + '/schedule', base + '/run', '/admin/notifications/task.failed:x/dismiss'];
      for (const url of gets) {
        const anon = await request(app).get(url);
        assert.equal(anon.status, 302, url);
        assert.equal(anon.headers.location, '/login');
        assert.equal((await userAgent.get(url)).status, 403, url);
      }
      for (const url of posts) {
        const anon = await request(app).post(url).set('Origin', SITE_ORIGIN).send({});
        assert.equal(anon.status, 302, url);
        assert.equal((await post(userAgent, url, {})).status, 403, url);
      }
      assert.equal(await ScheduledTask.countDocuments({ _id: NAME }), 0, 'nothing created');
      const page = await agent.get('/admin/tasks');
      assert.equal(page.status, 200);
      assert.match(page.text, /<h1>Scheduled tasks<\/h1>/);
      assert.match(page.text, /href="\/admin\/tasks"/, 'in the Manage menu');
      assert.doesNotMatch(page.text, /href="\/admin\/unused-accounts"/, 'retired');
      assert.doesNotMatch((await userAgent.get('/devices')).text, /href="\/admin\/tasks"/);
    });

    await t.test('the list has a row per task linking to its page; the page links back', async () => {
      const list = await agent.get('/admin/tasks');
      assert.equal(list.status, 200);
      const rows = list.text.match(/<li class="task" id="task-[^"]+" data-task="[^"]+"/g) || [];
      assert.equal(rows.length, (await tasks.statusAsync()).tasks.length, 'one card a task');
      for (const label of ['Schedule', 'Last run', 'Last 10 runs'])
        assert.ok(list.text.includes('<p class="k">' + label + '</p>'), label);
      assert.match(list.text, new RegExp('<a class="pri" href="' + base + '">' + real.title + '</a>'));
      // Delete unused accounts: no Run now in the list, only Open; its
      // switch is changed on its own page
      const row = list.text.slice(list.text.indexOf('<li class="task" id="task-' + NAME + '"'), list.text.indexOf('</li>', list.text.indexOf('<li class="task" id="task-' + NAME + '"')));
      assert.doesNotMatch(row, /data-action="run"/);
      assert.match(row, new RegExp('<a class="btn-c sm" href="' + base + '">Open'));
      assert.match(row, /<input type="checkbox" role="switch" data-action="enabled" data-value="true" disabled/);
      assert.match(row, /<span>Off<\/span>/);
      // The read-only tasks have Run now in their row
      for (const name of ['refresh-analytics', 'find-unused-accounts']) {
        const at = list.text.indexOf('<li class="task" id="task-' + name + '"');
        assert.match(list.text.slice(at, list.text.indexOf('</li>', at)), /data-action="run" data-value="apply"/, name);
      }
      // The status is polled, as on each task's page, so a finished run
      // does not stay in progress on the list
      assert.match(list.text, /<main id="main" class="[^"]*" data-status-url="\/admin\/tasks\/status" data-busy="0">/);
      assert.match(list.text, new RegExp('<li class="task" id="task-' + NAME + '" data-task="' + NAME + '" data-version="\\d+" data-fingerprint="[^"]*">'));
      assert.match(list.text, /<script src="\/static\/js\/admin-tasks\.js(?:\?v=[0-9a-f]{12})?"><\/script>/);
      assert.doesNotMatch(list.text, /read-only in the preview/, 'live site');
      const page = await agent.get(taskPage);
      assert.equal(page.status, 200);
      assert.match(page.text, /<p class="crumb"><a href="\/admin\/tasks">Scheduled tasks<\/a> \/<\/p>/);
      assert.match(page.text, new RegExp('<h1 id="task-' + NAME + '-heading">' + real.title + '</h1>'));
      assert.match(page.text, /<title>[^<]*Scheduled tasks/);
      for (const action of ['data-action="run" data-value="dry"', 'data-action="schedule"', 'data-action="enabled"', 'data-open-confirm'])
        assert.ok(page.text.includes(action), action);
      assert.match(page.text, /<script src="\/static\/js\/admin-tasks\.js(?:\?v=[0-9a-f]{12})?"><\/script>/);
      assert.equal((await agent.get('/admin/tasks/no-such-task')).status, 404);
    });

    await t.test('nothing on the list scrolls sideways: task cards, and recent runs by day in a table that stacks', async () => {
      const at = (h) => new Date(Date.now() - h * 3600 * 1000);
      const day = (d) => d.toISOString().slice(0, 10);
      const today = () => new Date(Math.max(Date.now() - 0.5 * 3600 * 1000, Date.parse(day(new Date()) + 'T00:00:00Z')));
      const runs = [
        // Today whatever the hour: not before 00:00 UTC
        { _id: 'a0000000000000a1', task: 'refresh-analytics', mode: 'apply', trigger: 'admin', by: admin.username, status: 'ok', startedAt: today(), finishedAt: new Date(Math.min(today().getTime() + 36000, Date.now())), counts: { accounts: 3, devices: 9 } },
        { _id: 'a0000000000000a2', task: 'refresh-analytics', mode: 'apply', trigger: 'schedule', status: 'failed', reason: 'timed out', startedAt: at(26), finishedAt: at(25.9), counts: {} },
        { _id: 'a0000000000000a3', task: 'refresh-analytics', mode: 'apply', trigger: 'schedule', status: 'ok', startedAt: at(24 * 9), finishedAt: at(24 * 9 - 0.1), counts: { accounts: 3, devices: 9 } },
      ];
      await TaskRun.insertMany(runs);
      try {
        const list = await agent.get('/admin/tasks');
        assert.equal(list.status, 200);
        const html = list.text;
        // No scroll region on the list; the cards are a list
        assert.doesNotMatch(html, /class="dt-wrap"/);
        assert.match(html, /<ul class="tasks">/);
        // A card: the switch, the time, the next run, the last run with its
        // result, when and how long, and what it did
        const card = html.slice(html.indexOf('<li class="task" id="task-refresh-analytics"'), html.indexOf('</li>', html.indexOf('<li class="task" id="task-refresh-analytics"')));
        assert.match(card, /<h3><a class="pri" href="\/admin\/tasks\/refresh-analytics">/);
        assert.match(card, /Daily at \d\d:00/);
        assert.match(card, /Next \d{1,2} [A-Z][a-z]{2}, \d\d:\d\d|Not scheduled/);
        assert.match(card, /<span class="sp ok">Succeeded<\/span>/);
        assert.match(card, /<time datetime="[^"]+Z">\d{1,2} [A-Z][a-z]{2}, \d\d:\d\d<\/time> · \d+ s/);
        assert.match(card, /3 accounts, 9 devices/);
        // A key for the marks of the last runs
        assert.match(html, /<ul class="runs-key" aria-label="Last runs key">/);
        // Recent runs: one table, a group a day with its heading, the time
        // of day in each row; the run more than 7 days ago is left out
        const recent = html.slice(html.indexOf('<section class="pnl" aria-labelledby="recent-h">'));
        assert.match(recent, /<table class="dt runlog" aria-labelledby="recent-h">/);
        assert.match(recent, /<th scope="col" class="c-time">Time<\/th><th scope="col">Task<\/th><th scope="col">Result<\/th><th scope="col">Summary<\/th><th scope="col">Started by<\/th><th scope="col" class="n">Duration<\/th>/);
        const groups = [...recent.matchAll(/<tr class="day"><th scope="rowgroup" colspan="6">([^<]+)<\/th><\/tr>/g)].map((m) => m[1]);
        assert.ok(groups[0].startsWith('Today, '), groups[0]);
        // The run 26 hours ago falls on yesterday only when it is past 02:00 UTC
        const ranYesterday = day(at(26)) === day(at(24));
        assert.ok(!ranYesterday || groups.some((g) => g.startsWith('Yesterday, ')), groups.join('|'));
        assert.equal((recent.match(/<tbody>/g) || []).length, groups.length, 'a group a day');
        assert.match(recent, /<td class="c-time num"><time datetime="[^"]+Z">\d\d:\d\d<\/time><\/td>/);
        assert.match(recent, /<td class="c-res"><span class="sp crit">Failed<\/span><\/td>/);
        assert.match(recent, new RegExp('<td class="c-by">' + admin.username + '</td>'));
        assert.doesNotMatch(recent, /a0000000000000a3/);
        assert.equal((recent.match(/<tr>\s*<td class="c-time/g) || []).length, 2, 'the run 9 days ago is not listed');
        // The styles: cards on a grid that stacks, the runs table that
        // stacks below 720 px, and no sideways scroll on either
        const css = require('fs').readFileSync(path.join(SRC, 'interfaces', 'static', 'css', 'admin.css'), 'utf8');
        assert.match(css, /\.task\{display:grid;/);
        assert.match(css, /@media \(max-width:640px\)\{\s*\.task\{grid-template-columns:minmax\(0,1fr\) auto;/);
        assert.match(css, /@media \(max-width:720px\)\{\s*\.runlog thead\{position:absolute;/);
        assert.doesNotMatch(css, /\.(tasks|task|runlog)[^{]*\{[^}]*overflow-x/);
      } finally {
        await TaskRun.deleteMany({ _id: { $in: runs.map((r) => r._id) } });
      }
    });

    await t.test('a task page: the run history is a table that stacks on narrow screens, with no sideways scroll', async () => {
      const run = { _id: 'b0000000000000b1', task: 'refresh-analytics', mode: 'apply', trigger: 'admin', by: admin.username, status: 'ok', startedAt: new Date(Date.now() - 3600e3), finishedAt: new Date(Date.now() - 3590e3), counts: { accounts: 3, devices: 9 } };
      await TaskRun.create(run);
      try {
        for (const [name, numbers] of [['refresh-analytics', ['Duration']], [NAME, ['Warned', 'Deleted']]]) {
          const html = (await agent.get('/admin/tasks/' + name)).text;
          const box = html.slice(html.indexOf('-runs">Run history'), html.indexOf('</section>', html.indexOf('-runs">Run history')));
          assert.doesNotMatch(box, /class="dt-wrap"/, name);
          assert.match(box, /<table class="dt runlog hist" aria-labelledby="task-[a-z-]+-runs">/, name);
          for (const n of numbers) assert.match(box, new RegExp('<th scope="col" class="n">' + n + '</th>'), name);
          if (name === NAME) {
            assert.ok(box.includes('No runs yet.') || /data-label="Warned"/.test(box), name);
          } else {
            assert.match(box, /<td class="c-time num"><time datetime="[^"]+Z">\d{1,2} [A-Z][a-z]{2}, \d\d:\d\d<\/time><\/td>/);
            assert.match(box, /<td class="n c-n1">\d+ s<\/td>/);
            assert.match(box, /<td class="c-res"><span class="sp ok">Succeeded<\/span><span class="sec">3 accounts, 9 devices<\/span><\/td>/);
          }
        }
        const css = require('fs').readFileSync(path.join(SRC, 'interfaces', 'static', 'css', 'admin.css'), 'utf8');
        const narrow = css.slice(css.lastIndexOf('@media (max-width:720px){'));
        assert.match(narrow, /\.runlog\.hist tbody tr\{grid-template-columns:/);
        assert.match(narrow, /\.runlog\.hist td\[data-label\]::before\{content:attr\(data-label\)/);
      } finally {
        await TaskRun.deleteOne({ _id: run._id });
      }
    });

    await t.test('with no runs in the last 7 days the list says so, without an empty table', async () => {
      const list = await agent.get('/admin/tasks');
      const recent = list.text.slice(list.text.indexOf('<section class="pnl" aria-labelledby="recent-h">'));
      if ((await TaskRun.countDocuments({ startedAt: { $gte: new Date(Date.now() - 7 * 864e5) }, finishedAt: { $ne: null } })) === 0) {
        assert.match(recent, /<p class="pnl-b no-runs">No runs in the last 7 days\.<\/p>/);
        assert.doesNotMatch(recent.slice(0, recent.indexOf('</section>')), /<table/);
      }
      // No card shows a dash in place of the last run
      assert.doesNotMatch(list.text.slice(list.text.indexOf('<ul class="tasks">'), list.text.indexOf('</ul>', list.text.indexOf('<ul class="tasks">'))), />–</);
    });

    await t.test('the list loads again when a run starts or finishes, so a finished run leaves the list', async () => {
      const vm = require('vm');
      const fs = require('fs');
      const js = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'js', 'admin-tasks.js'), 'utf8');
      // The list's script, run on the page sent, with a stand-in for the
      // browser: the main element, the rows and the status answer
      const runScript = (html, answer) => {
        const attr = (tag, name) => (tag.match(new RegExp(name + '="([^"]*)"')) || [])[1];
        const main = html.match(/<main [^>]*>/)[0];
        const attrs = { 'data-status-url': attr(main, 'data-status-url'), 'data-busy': attr(main, 'data-busy') };
        const rows = {};
        for (const m of html.matchAll(/<li class="task" id="(task-[^"]+)"[^>]*data-fingerprint="([^"]*)"/g))
          rows[m[1]] = { getAttribute: (n) => (n === 'data-fingerprint' ? m[2] : null), querySelector: () => null };
        const root = { getAttribute: (n) => (n in attrs ? attrs[n] : null), setAttribute: (n, v) => { attrs[n] = String(v); }, addEventListener() {} };
        const out = { timers: [], reloads: 0, attrs };
        vm.runInNewContext(js, {
          document: { querySelector: (s) => (s === '[data-status-url]' ? root : null), getElementById: (id) => rows[id] || null },
          window: { location: { reload: () => { out.reloads += 1; } } },
          fetch: async (url) => { out.url = url; return { ok: true, redirected: false, url, json: async () => answer }; },
          setTimeout: (fn, ms) => out.timers.push({ fn, ms }),
        });
        return out;
      };
      const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
      const answer = (await agent.get('/admin/tasks/status')).body;
      // A run in progress: polled every 5 seconds
      const realStatus = tasks.statusAsync;
      tasks.statusAsync = async () => {
        const s = await realStatus();
        s.tasks.forEach((task) => { if (task.name === NAME) task.lease = { mode: 'apply', startedAt: new Date(), counts: {} }; });
        return s;
      };
      let busyPage;
      try {
        busyPage = (await agent.get('/admin/tasks')).text;
      } finally {
        tasks.statusAsync = realStatus;
      }
      assert.match(busyPage, /<span class="sp unk" data-progress="[^"]+">Run in progress<\/span>/);
      const busy = runScript(busyPage, answer);
      assert.deepEqual(busy.timers.map((x) => x.ms), [5000]);
      busy.timers[0].fn();
      await settle();
      assert.equal(busy.url, '/admin/tasks/status');
      assert.equal(busy.reloads, 1, 'the run finished: the list is loaded again');
      // Nothing changed: no reload, polled every minute
      const quiet = runScript((await agent.get('/admin/tasks')).text, answer);
      assert.deepEqual(quiet.timers.map((x) => x.ms), [60000]);
      quiet.timers[0].fn();
      await settle();
      assert.equal(quiet.reloads, 0);
      assert.deepEqual(quiet.timers.map((x) => x.ms), [60000, 60000]);
    });

    await t.test('a failed run alert links to the task page', async () => {
      const notifications = require(path.join(SRC, 'services', 'notifications'));
      const Notification = require(path.join(SRC, 'models', 'notification'));
      await notifications.notify({ type: 'task.failed', key: NAME, facts: { task: NAME, status: 'failed', reason: 'mail limit', failures: 1, at: new Date() }, deliver: false });
      try {
        const alert = (await notifications.activeAsync()).find((n) => n.id === 'task.failed:' + NAME);
        assert.equal(alert.link, base);
        assert.equal(alert.linkText, 'Open the task');
        assert.match((await agent.get('/admin/tasks')).text, new RegExp('<a href="' + base + '">Open the task</a>'));
      } finally {
        await Notification.deleteMany({ _id: 'task.failed:' + NAME });
      }
    });

    await t.test('CSRF: no origin, another site, or a form post are refused', async () => {
      const cases = [
        agent.post(base + '/run').send({ mode: 'dry' }),
        agent.post(base + '/run').set('Origin', OTHER_ORIGIN).send({ mode: 'dry' }),
        agent.post(base + '/run').set('Origin', SITE_ORIGIN).type('form').send({ mode: 'dry' }),
        agent.post(base + '/enabled').set('Referer', OTHER_ORIGIN + '/admin/tasks').send({ enabled: true, version: 0 }),
      ];
      const statuses = [];
      for (const c of cases) statuses.push((await c).status);
      assert.deepEqual(statuses, [403, 403, 415, 403]);
      const d = await doc();
      assert.ok(!d || !d.request, 'no run requested');
    });

    await t.test('an unknown task or notification: 404', async () => {
      for (const url of ['/admin/tasks/no-such-task/enabled', '/admin/tasks/no-such-task/schedule', '/admin/tasks/no-such-task/run'])
        assert.equal((await post(agent, url, { enabled: true, version: 0, hourUtc: 3, mode: 'dry' })).status, 404, url);
      assert.equal((await post(agent, '/admin/notifications/task.failed:nothing/dismiss', {})).status, 404);
    });

    await t.test('switching on needs the mail settings; then sets the next run, writes one audit entry', async () => {
      let r = await post(agent, base + '/enabled', { enabled: true, version: 0 });
      assert.equal(r.status, 409);
      assert.match(r.body.error, /MAIL_SERVER/);
      const off = await doc();
      assert.ok(!off || off.enabled === false);
      assert.equal(await audits(), 0);
      r = await withMail(() => post(agent, base + '/enabled', { enabled: true, version: 0 }));
      assert.equal(r.status, 200, r.text);
      const d = await doc();
      assert.equal(d.enabled, true);
      assert.equal(d.version, 1);
      assert.equal(d.updatedBy, admin.username);
      assert.ok(d.nextRunAt > new Date());
      assert.equal(d.nextRunAt.getUTCHours(), 3);
      const entry = await AdminAudit.findOne({ subject: 'task:' + NAME }).lean();
      assert.equal(entry.action, 'enable');
      assert.equal(entry.by, admin.username);
      assert.equal(await TaskRun.countDocuments({ task: NAME }), 0, 'switching on starts no run');
    });

    await t.test('a stale version: 409, nothing changed, no audit entry', async () => {
      const before = await doc();
      const n = await audits();
      const r = await post(agent, base + '/schedule', { hourUtc: 5, version: 0 });
      assert.equal(r.status, 409);
      assert.match(r.body.error, /Another admin changed this task/);
      assert.deepEqual(await doc(), before);
      assert.equal(await audits(), n);
    });

    await t.test('an hour outside 0 to 23, or not a whole number: 400, nothing changed', async () => {
      const before = await doc();
      for (const hourUtc of [24, -1, 2.5, '3', null])
        assert.equal((await post(agent, base + '/schedule', { hourUtc, version: before.version })).status, 400, String(hourUtc));
      assert.deepEqual(await doc(), before);
    });

    await t.test('a run time outside the sending window is shown as a warning; the change is audited with both hours', async () => {
      const { version } = await doc();
      const r = await post(agent, base + '/schedule', { hourUtc: 10, version });
      assert.equal(r.status, 200);
      const d = await doc();
      assert.equal(d.hourUtc, 10);
      assert.equal(d.nextRunAt.getUTCHours(), 10);
      const entry = await AdminAudit.findOne({ subject: 'task:' + NAME, action: 'schedule' }).lean();
      assert.equal(entry.from, 3);
      assert.equal(entry.to, 10);
      const page = await agent.get(taskPage);
      assert.match(page.text, /outside the sending window of 03:00 to 07:00 UTC\. A run at this hour sends no email\./);
      assert.match(page.text, /<option value="10" selected>10:00<\/option>/);
      assert.match((await agent.get('/admin/tasks')).text, /<p class="sec num">Daily at 10:00<\/p>/);
      await post(agent, base + '/schedule', { hourUtc: 3, version: d.version });
      assert.doesNotMatch((await agent.get(taskPage)).text, /outside the sending window/);
    });

    await t.test('Run now while a run is going, or when off: refused', async () => {
      await ScheduledTask.updateOne({ _id: NAME }, { $set: { lease: { owner: 'app:other', runId: '00112233aabbccdd', mode: 'apply', trigger: 'schedule', startedAt: new Date(), heartbeatAt: new Date(), expiresAt: new Date(Date.now() + 600000) } } });
      let r = await withMail(() => post(agent, base + '/run', { mode: 'apply' }));
      assert.equal(r.status, 409);
      assert.match(r.body.error, /A run is in progress/);
      const status = (await agent.get('/admin/tasks/status')).body.status;
      const task = status.tasks.find((x) => x.name === NAME);
      assert.equal(task.lease.here, false);
      assert.match((await agent.get(taskPage)).text, /Run in progress since[\s\S]*?in another app process/);
      assert.match((await agent.get('/admin/tasks')).text, /<span class="sp unk" data-progress="[^"]+">Run in progress<\/span>/);
      await ScheduledTask.updateOne({ _id: NAME }, { $set: { lease: null } });
      const { version } = await doc();
      r = await post(agent, base + '/enabled', { enabled: false, version });
      assert.equal(r.status, 200);
      assert.equal((await doc()).nextRunAt, null);
      r = await withMail(() => post(agent, base + '/run', { mode: 'apply' }));
      assert.equal(r.status, 409);
      assert.match(r.body.error, /Switch the task on first/);
      assert.equal((await doc()).request, null);
    });

    await t.test('Dry run when off: runs, changes nothing, sends nothing, writes a dry record with the forecast', async () => {
      const snapshot = async () => ({ accounts: await Account.countDocuments(), warned: await Account.countDocuments({ 'inactivity.warnedAt': { $exists: true } }) });
      const before = await snapshot();
      const mails = mail.length;
      const n = await audits();
      let r = await post(agent, base + '/run', { mode: 'dry' });
      assert.equal(r.status, 200, r.text);
      assert.equal((await doc()).request.mode, 'dry');
      assert.equal((await doc()).request.by, admin.username);
      // A second click while it waits changes nothing
      r = await post(agent, base + '/run', { mode: 'dry' });
      assert.equal(r.status, 200);
      assert.equal(r.body.waiting, true);
      r = await withMail(() => post(agent, base + '/run', { mode: 'apply' }));
      assert.equal(r.body.waiting, true, 'one request waits at a time');
      assert.equal((await doc()).request.mode, 'dry');
      await tasks.tick();
      const run = await TaskRun.findOne({ task: NAME, mode: 'dry' }).lean();
      assert.equal(run.status, 'ok');
      assert.equal(run.trigger, 'admin');
      assert.equal(run.by, admin.username);
      assert.ok(run.forecast && run.forecast.backlog && run.forecast.comingUp, 'a forecast');
      assert.equal(run.limits.perHour, 30);
      assert.equal(run.limits.maxEmails, 120);
      assert.deepEqual(await snapshot(), before);
      assert.equal(mail.length, mails, 'no email');
      assert.equal(await audits(), n + 1, 'one audit entry');
      assert.equal((await doc()).enabled, false, 'still off');
      assert.equal((await doc()).lastRun, null, 'a dry run is not the last run');
      const page = await agent.get(taskPage);
      assert.match(page.text, /<span class="sp unk">Dry run<\/span>/);
      assert.match(page.text, /Forecast/);
    });

    await t.test('Run now confirms counts: missing counts 400; counts that changed stop the run before any change', async () => {
      await ScheduledTask.updateOne({ _id: NAME }, { $set: { enabled: true, request: null, lease: null } });
      const before = await doc();
      let r = await withMail(() => post(agent, base + '/run', { mode: 'apply' }));
      assert.equal(r.status, 400);
      assert.match(r.body.error, /Confirm the counts/);
      assert.equal((await doc()).request, null);
      const mails = mail.length;
      r = await withMail(() => post(agent, base + '/run', { mode: 'apply', expect: { warnings: 9999, reminders: 0, deletions: 0 } }));
      assert.equal(r.status, 200, r.text);
      assert.deepEqual((await doc()).request.expect, { warnings: 9999, reminders: 0, deletions: 0 });
      await withMail(() => tasks.tick());
      const run = await TaskRun.findOne({ task: NAME, mode: 'apply', trigger: 'admin' }).sort({ startedAt: -1 }).lean();
      assert.equal(run.status, 'refused');
      assert.equal(run.reason, 'counts changed');
      assert.ok(Number.isInteger(run.counts.warnings) && run.counts.warnings !== 9999, 'the new counts');
      const after = await doc();
      assert.equal(mail.length, mails, 'no email');
      assert.deepEqual(after.failures, before.failures, 'not a failure');
      assert.equal(String(after.nextRunAt), String(before.nextRunAt), 'schedule kept');
      const page = await agent.get(taskPage);
      assert.match(page.text, /The counts changed before the run started/);
      await ScheduledTask.updateOne({ _id: NAME }, { $set: { enabled: false, nextRunAt: null } });
    });

    await t.test('a change that was made answers ok even if the status cannot be read after it', async () => {
      const realStatus = tasks.statusAsync;
      tasks.statusAsync = async () => {
        throw new Error('database went away');
      };
      let r;
      try {
        r = await post(agent, base + '/schedule', { hourUtc: 4, version: (await doc()).version });
      } finally {
        tasks.statusAsync = realStatus;
      }
      assert.equal(r.status, 200);
      assert.equal(r.body.ok, true);
      assert.equal(r.body.status, null);
      assert.equal((await doc()).hourUtc, 4);
    });

    await t.test('the status lists named fields only', async () => {
      const task = (await agent.get('/admin/tasks/status')).body.status.tasks.find((x) => x.name === NAME);
      const run = task.runs.find((r) => r.mode === 'dry');
      assert.deepEqual(Object.keys(run).sort(), ['_id', 'by', 'counts', 'finishedAt', 'forecast', 'limits', 'mode', 'startedAt', 'status', 'trigger'].sort());
      assert.deepEqual(Object.keys(run.forecast).sort(), ['backlog', 'comingUp']);
      for (const c of task.changes) assert.deepEqual(Object.keys(c).filter((k) => !['at', 'by', 'action', 'from', 'to'].includes(k)), []);
    });

    await t.test('the page and the status hold no user names, addresses or ids but the admin\'s own', async () => {
      const others = [someone];
      for (let i = 0; i < 3; i++) others.push(await fixtures.createUser());
      const page = (await agent.get('/admin/tasks')).text + (await agent.get(taskPage)).text;
      const status = JSON.stringify((await agent.get('/admin/tasks/status')).body);
      for (const u of others)
        for (const value of [u.username, u.email, String(u._id)]) {
          assert.ok(!page.includes(value), 'page: ' + value);
          assert.ok(!status.includes(value), 'status: ' + value);
        }
    });
  } finally {
    await clean();
  }
};
