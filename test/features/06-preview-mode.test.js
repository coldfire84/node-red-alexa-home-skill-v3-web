'use strict';
// Preview mode (PREVIEW_MODE=1, src/services/preview.js): a second copy of
// the app next to the live one, on the same database, that serves pages
// only. The app under test here runs with it off; test/preview-child.js
// boots another copy with it on, in a process of its own, and reports what
// it did.
const assert = require('assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const request = require('supertest');

function runPreviewChild(SRC) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-mode-'));
  const resultFile = path.join(dir, 'result.json');
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [path.join(__dirname, '..', 'preview-child.js')],
      {
        env: Object.assign({}, process.env, { SRC_DIR: SRC, PREVIEW_RESULT_FILE: resultFile }),
        timeout: 120000,
        maxBuffer: 32 * 1024 * 1024,
      },
      (error, stdout) => {
        try {
          if (!fs.existsSync(resultFile)) {
            return reject(error || new Error('the preview copy wrote no result: ' + String(stdout).slice(-2000)));
          }
          resolve(JSON.parse(fs.readFileSync(resultFile, 'utf8')));
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      }
    );
  });
}

module.exports = async (t, { app, broker, SRC }) => {
  const preview = await runPreviewChild(SRC);
  assert.equal(preview.error, undefined, preview.error);
  const pages = ['home', 'homeDe', 'help', 'notFound', 'registerPage'];
  const answers = pages.concat(['css', 'photoFont', 'robotsTxt', 'apiCommand', 'googleAction', 'tokenExchange', 'register']);

  await t.test('preview mode: no MQTT client is created and nothing is published', async () => {
    assert.equal(preview.seen.mqttConnects, 0);
    assert.equal(preview.publish, 'PreviewError');
    assert.ok(preview.seen.logs.some((l) => l.includes('[MQTT] Preview mode: not connecting')));
  });

  await t.test('preview mode: no background timers are registered by the app', async () => {
    const own = preview.seen.timers;
    // The record works: the one timer set on purpose after the requests
    assert.ok(own.some((x) => x.phase === 'requests' && x.from.includes('platform-http')), JSON.stringify(own));
    assert.deepEqual(own.filter((x) => x.phase === 'boot'), [], 'timers at start-up');
    assert.deepEqual(own.filter((x) => x.name === 'setInterval'), [], 'repeating timers');
  });

  await t.test('preview mode: scheduled tasks do not start or run, and nothing about them is written', async () => {
    assert.ok(!preview.seen.timers.some((x) => x.from.includes('scheduled-tasks')), JSON.stringify(preview.seen.timers));
    // Statistics and Unused accounts are counted when opened, with no timer
    assert.ok(!preview.seen.timers.some((x) => x.from.includes('count-results')), JSON.stringify(preview.seen.timers));
    assert.equal(preview.taskRequest, '409 Tasks run only on the live site.');
    // Delete unused accounts and the two counts
    assert.deepEqual(preview.taskStatus, { preview: true, tasks: 3 });
    assert.deepEqual(preview.notices, []);
    for (const name of ['scheduledtasks', 'taskruns', 'adminaudits', 'notifications', 'countresults'])
      assert.ok(!preview.collections.includes(name), name + ' created');
  });

  await t.test('preview mode: Service analytics counts when opened, and the count tasks store nothing', async () => {
    for (const page of preview.countPages)
      assert.deepEqual(page, { status: 200, counted: true, countAgain: false, countTaskButton: false });
    assert.deepEqual(preview.countRun, {
      stats: '409 Tasks run only on the live site.',
      unused: '409 Tasks run only on the live site.',
    });
    assert.ok(!preview.collections.includes('countresults'), 'countresults created');
  });

  await t.test('preview mode: the task page shows; every task change and alert dismissal is refused', async () => {
    assert.equal(preview.adminLogin, 302);
    assert.equal(preview.adminTasksPage, 200);
    assert.equal(preview.adminTasksReadOnly, true, 'the list says it is read-only');
    assert.equal(preview.adminTaskPage, 200);
    assert.equal(preview.adminTaskReadOnly, true, 'the task page says it is read-only and has no actions');
    for (const [name, answer] of Object.entries(preview.taskChanges))
      assert.equal(answer, '409 Tasks run only on the live site.', name);
    for (const name of ['scheduledtasks', 'adminaudits'])
      assert.ok(!preview.collections.includes(name), name + ' created');
  });

  await t.test('preview mode: a change of email address is refused and nothing is written', async () => {
    assert.deepEqual(preview.emailChange, { status: 409, text: 'Not available in preview' });
    assert.equal(preview.emailChangeWrote, false);
    assert.equal(preview.emailChangeLinks, 0);
  });

  await t.test('preview mode: email is counted, not sent, and the answer says so', async () => {
    assert.equal(preview.seen.transports, 0);
    assert.equal(preview.seen.mailsSent, 0);
    assert.equal(preview.counts.emailNotSent, 1);
    assert.equal(preview.register.status, 201);
    assert.match(preview.register.text, /Email is not sent in preview\.$/);
    assert.match(preview.registerPage.text, /class="preview-note">Email is not sent in preview\./);
  });

  await t.test('preview mode: no calls to Amazon or Google and no device list sends', async () => {
    assert.equal(preview.outbound, 'PreviewError');
    assert.equal(preview.notifyStats, 0, 'no change recorded for sending');
    assert.equal(preview.counts.notificationsSkipped, 3);
    for (const refusal of preview.resend) assert.match(refusal, /not available in the preview/);
  });

  await t.test('preview mode: server API paths answer 503', async () => {
    for (const name of ['apiCommand', 'googleAction', 'tokenExchange']) {
      assert.equal(preview[name].status, 503, name);
      assert.equal(preview[name].text, 'Not available in preview', name);
    }
  });

  await t.test('preview mode: every answer is no-store and noindex, static files and errors included', async () => {
    for (const name of answers) {
      assert.equal(preview[name].cacheControl, 'no-store', name);
      assert.equal(preview[name].robots, 'noindex, nofollow', name);
      assert.equal(preview[name].etag, null, name);
    }
    assert.equal(preview.robotsTxt.text, 'User-agent: *\nDisallow: /');
  });

  await t.test('preview mode: every page shows the bar, in the page language, above the header', async () => {
    // The release line from package.json
    const line = require(path.join(SRC, '..', 'package.json')).version.split('.').slice(0, 2).join('\\.');
    for (const name of pages) {
      const text = preview[name].text;
      assert.match(text, /<body class="[^"]*\bhas-preview\b/, name);
      assert.match(text, new RegExp('<aside class="preview-bar" aria-label="[^"]+"><p>[^<]+' + line + '[^<]+</p></aside>\\s*<header'), name);
      assert.match(text, /<link rel="stylesheet" href="\/static\/css\/preview.css\?v=[0-9a-f]{12}">/, name);
    }
    assert.match(preview.home.text, new RegExp('Preview ' + line + '\\. This preview uses live data and saves your changes\\.'));
    assert.match(preview.homeDe.text, new RegExp('aria-label="Vorschau"><p>Vorschau ' + line + '\\. Diese Vorschau verwendet Live-Daten'));
  });

  await t.test('preview mode: the models build no indexes and create no collections', async () => {
    assert.equal(preview.mongooseAutoIndex, false);
    assert.equal(preview.mongooseAutoCreate, false);
    assert.deepEqual(preview.accountIndexes, ['_id_']);
    assert.equal(preview.nextValue, 1);
    assert.deepEqual(preview.counterIndexes, ['_id_']);
  });

  await t.test('preview mode: the start-up log says what is off', async () => {
    const line = preview.seen.logs.find((l) => l.startsWith('[Preview] PREVIEW_MODE=1'));
    assert.ok(line);
    for (const what of ['MQTT connection', 'Alexa and Google calls', 'email', 'background timers', 'index and collection creation']) {
      assert.ok(line.includes(what), what);
    }
  });

  await t.test('preview mode off: no bar, the usual caching and robots.txt, MQTT connected', async () => {
    const home = await request(app).get('/').set('Accept', 'text/html');
    assert.equal(home.status, 200);
    assert.doesNotMatch(home.text, /preview-bar|has-preview|preview\.css/);
    assert.equal(home.headers['x-robots-tag'], undefined);
    assert.notEqual(home.headers['cache-control'], 'no-store');
    const css = await request(app).get('/static/css/site.css');
    assert.notEqual(css.headers['cache-control'], 'no-store');
    const robots = await request(app).get('/robots.txt');
    assert.match(robots.text, /Sitemap: /);
    assert.ok(broker.connectOptions, 'the app connected to the broker');
    const register = await request(app).get('/new-user').set('Accept', 'text/html');
    assert.doesNotMatch(register.text, /preview-note/);
  });
  await t.test('preview: server API paths are matched in any case, encoding or slash form', () => {
    const { isServerPath } = require(path.join(SRC, 'services', 'preview.js'));
    for (const p of ['/api', '/api/v1/command', '/API/v1/command', '/Api/', '/auth/exchange', '/AUTH/EXCHANGE', '/auth/Exchange/', '//api/v1/command', '/auth//exchange', '/%61pi/v1/command', '/auth/%65xchange']) {
      assert.equal(isServerPath(p), true, p);
    }
    for (const p of ['/', '/apis', '/apiary', '/auth/start', '/auth/finish', '/help/api', '/auth/exchanges', '/%E0%A4%A']) {
      assert.equal(isServerPath(p), false, p);
    }
  });
};
