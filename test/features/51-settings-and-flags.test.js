'use strict';
// Settings, feature flags and add-in versions (src/config): one reader of
// the environment, the settings table and its checks, the flag file and
// its evaluator, the override, the decision functions, the add-in
// versions, start-up's checks and scripts/check-config.js.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const util = require('util');
const testFlags = require('../flags');
const { tempDir, runScript } = require('../script-cli');

let ROOT;
const SENTINEL = 'Sentinel-Value-7f3a91';

function filesUnder(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (name === 'node_modules' || name === 'archive') continue;
    if (fs.statSync(full).isDirectory()) filesUnder(full, out);
    else if (name.endsWith('.js')) out.push(full);
  }
  return out;
}

module.exports = async (t, { app, fixtures, SRC }) => {
  ROOT = path.resolve(SRC, '..');
  const settings = require(path.join(SRC, 'config', 'settings'));
  const flagsModule = require(path.join(SRC, 'config', 'flags'));
  const features = require(path.join(SRC, 'config', 'features'));
  const startup = require(path.join(SRC, 'config', 'startup'));
  const releases = require(path.join(SRC, 'config', 'add-in-releases'));
  const base = { MONGO_USER: 'u', MONGO_PASSWORD: 'mongo-password-1', MQTT_USER: 's', MQTT_PASSWORD: 'mqtt-password-1', BRAND: 'Brand' };

  await t.test('only src/config/settings.js reads process.env, and nothing in src starts a child process', () => {
    const files = filesUnder(path.join(ROOT, 'src')).concat(filesUnder(path.join(ROOT, 'scripts')));
    const readers = files
      .filter((f) => /process\.env/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(ROOT, f))
      .filter((f) => f !== path.join('src', 'config', 'settings.js') && f !== path.join('scripts', 'a11y.js'));
    assert.deepEqual(readers, []);
    const children = filesUnder(path.join(ROOT, 'src')).filter((f) => /child_process/.test(fs.readFileSync(f, 'utf8')));
    assert.deepEqual(children.map((f) => path.relative(ROOT, f)), []);
  });

  await t.test('flag keys are named in src only by config/features.js', () => {
    const keys = Object.keys(flagsModule.readDefinitions().flags);
    for (const f of filesUnder(path.join(ROOT, 'src'))) {
      if (f.endsWith(path.join('config', 'features.js'))) continue;
      const text = fs.readFileSync(f, 'utf8');
      for (const key of keys) assert.ok(!text.includes("'" + key + "'"), path.relative(ROOT, f) + ' names ' + key);
    }
  });

  await t.test('the table: every entry described, secrets shown only as set, every type known', () => {
    for (const e of settings.TABLE) {
      assert.ok(typeof e.about === 'string' && e.about.length > 10, e.name);
      if (e.secret) assert.ok(e.show === undefined || e.show === 'set', e.name);
      assert.ok(['text', 'host', 'port', 'whole', 'email', 'url', 'bool'].includes(e.type), e.name);
    }
  });

  await t.test('load: defaults with only the required ones; a bad value names the variable, never the value', () => {
    const ok = settings.load(base);
    assert.deepEqual(ok.problems, []);
    assert.equal(ok.values.MONGO_HOST, 'mongodb');
    assert.equal(ok.values.METRICS_PORT, 9464);
    const bad = settings.load(Object.assign({}, base, { METRICS_PORT: SENTINEL, WEB_APP_PORT: SENTINEL, MAIL_HOURLY_LIMIT: SENTINEL, PREVIEW_MODE: SENTINEL, SUPPORT_EMAIL: SENTINEL, MONGO_HOST: SENTINEL + ' x' }));
    for (const name of ['METRICS_PORT', 'WEB_APP_PORT', 'MAIL_HOURLY_LIMIT', 'PREVIEW_MODE', 'SUPPORT_EMAIL', 'MONGO_HOST'])
      assert.ok(bad.problems.some((p) => p.startsWith(name + ' ')), name);
    assert.ok(!JSON.stringify(bad).includes('problems') || !bad.problems.join(' ').includes(SENTINEL));
    // A secret is kept exactly as given; PREVIEW_MODE=true is preview
    const spaced = '  ' + SENTINEL + '-with-spaces-around  ';
    assert.equal(settings.load(Object.assign({}, base, { MONGO_PASSWORD: spaced })).values.MONGO_PASSWORD, spaced);
    const preview = settings.load({ MONGO_USER: 'u', MONGO_PASSWORD: 'p', BRAND: 'b', PREVIEW_MODE: 'true' });
    assert.equal(preview.preview, true);
    assert.ok(!preview.problems.includes('MQTT_USER is required'));
    const missing = settings.load({});
    for (const name of ['MONGO_USER', 'MONGO_PASSWORD', 'MQTT_USER', 'MQTT_PASSWORD', 'BRAND']) assert.ok(missing.problems.includes(name + ' is required'), name);
  });

  await t.test('production: COOKIE_SECRET under 24 stops the start, 24 to 31 warns, WEB_HOSTNAME required; no value printed', () => {
    const prod = (extra) => settings.load(Object.assign({ NODE_ENV: 'production', WEB_HOSTNAME: 'red.example.test' }, base, extra));
    const short = 'a'.repeat(23);
    let r = prod({ COOKIE_SECRET: short });
    assert.ok(r.problems.some((p) => /COOKIE_SECRET must be at least 24/.test(p)));
    r = prod({ COOKIE_SECRET: 'b'.repeat(24) });
    assert.deepEqual(r.problems, []);
    assert.ok(r.warnings.some((w) => /COOKIE_SECRET is shorter than 32/.test(w)));
    r = prod({ COOKIE_SECRET: 'c'.repeat(32) });
    assert.ok(!r.warnings.some((w) => /COOKIE_SECRET/.test(w)));
    r = prod({ COOKIE_SECRET: undefined });
    assert.ok(r.problems.some((p) => /COOKIE_SECRET/.test(p)));
    r = settings.load(Object.assign({ NODE_ENV: 'production', COOKIE_SECRET: 'c'.repeat(32) }, base));
    assert.ok(r.problems.includes('WEB_HOSTNAME is required'));
    // The previous secret, for a rotation: checked, never the same
    r = prod({ COOKIE_SECRET: 'd'.repeat(48), COOKIE_SECRET_PREVIOUS: 'd'.repeat(48) });
    assert.ok(r.problems.some((p) => /COOKIE_SECRET_PREVIOUS/.test(p)));
    r = prod({ COOKIE_SECRET: 'd'.repeat(48), COOKIE_SECRET_PREVIOUS: 'e'.repeat(10) });
    assert.ok(r.problems.some((p) => /COOKIE_SECRET_PREVIOUS/.test(p)));
    r = prod({ COOKIE_SECRET: 'd'.repeat(48), COOKIE_SECRET_PREVIOUS: 'e'.repeat(24) });
    assert.deepEqual(r.problems, []);
    for (const x of [short, 'b'.repeat(24), 'd'.repeat(48)]) assert.ok(!JSON.stringify(r.problems.concat(r.warnings)).includes(x));
  });

  await t.test('preview drops the MQTT requirements; one of the Alexa pair alone is a problem; MQTT_URL with a user is refused', () => {
    const noMqtt = { MONGO_USER: 'u', MONGO_PASSWORD: 'p', BRAND: 'b' };
    assert.deepEqual(settings.load(Object.assign({ PREVIEW_MODE: '1' }, noMqtt)).problems, []);
    assert.ok(settings.load(noMqtt).problems.includes('MQTT_USER is required'));
    assert.ok(settings.load(Object.assign({ ALEXA_CLIENTID: 'x' }, base)).problems.some((p) => /ALEXA_CLIENTSECRET/.test(p)));
    const url = settings.load(Object.assign({ MQTT_URL: 'mqtt://user:' + SENTINEL + '@broker:1883' }, base));
    assert.ok(url.problems.some((p) => /MQTT_URL must not contain a user or password/.test(p)));
    assert.ok(!url.problems.join(' ').includes(SENTINEL));
  });

  await t.test('secrets: not in JSON.stringify, util.inspect or describe(); masked in the log', () => {
    const before = Object.assign({}, process.env);
    try {
      process.env.MONGO_PASSWORD = SENTINEL + '-mongo';
      process.env.MAIL_PASSWORD = SENTINEL + '-mail';
      const s = settings.get();
      assert.equal(s.MONGO_PASSWORD, SENTINEL + '-mongo');
      for (const text of [JSON.stringify(s), util.inspect(s, { depth: 5, showHidden: false }), JSON.stringify(settings.describe())])
        assert.ok(!text.includes(SENTINEL), text.slice(0, 80));
      const row = settings.describe().find((r) => r.name === 'MONGO_PASSWORD');
      assert.equal(row.shown, 'Set');
      const redact = require(path.join(SRC, 'services', 'log-redact'));
      assert.ok(!redact.redact('connect failed: ' + SENTINEL + '-mongo at host').includes(SENTINEL));
    } finally {
      for (const k of Object.keys(process.env)) if (!(k in before)) delete process.env[k];
      Object.assign(process.env, before);
      settings.get();
    }
  });

  await t.test('retired names: one warning each, naming what replaced it, never the value; a later tracking start stops the start', () => {
    const r = startup.run(Object.assign({ RECORD_BRIDGES: SENTINEL, OAUTH_REDIRECT_CHECK: 'log', METRICS_HOST: '::1' }, base));
    assert.deepEqual(r.problems, []);
    for (const name of ['RECORD_BRIDGES', 'OAUTH_REDIRECT_CHECK', 'METRICS_HOST'])
      assert.equal(r.warnings.filter((w) => w.startsWith(name + ' is no longer read')).length, 1, name);
    assert.ok(!r.warnings.join(' ').includes(SENTINEL));
    assert.ok(startup.run(Object.assign({ INACTIVE_TRACKING_START: '2099-01-01' }, base)).problems.some((p) => /INACTIVE_TRACKING_START is later/.test(p)));
    assert.deepEqual(startup.run(Object.assign({ INACTIVE_TRACKING_START: '2020-01-01' }, base)).problems, []);
  });

  await t.test('the flag file: valid, and each notice flag on at the notice date, off one second before', () => {
    const defs = flagsModule.readDefinitions();
    assert.deepEqual(flagsModule.check(defs), []);
    assert.deepEqual(startup.noticeProblems(defs), []);
    const effective = features.noticeEffectiveMs();
    assert.equal(effective, Date.parse('2027-01-05T00:00:00Z'));
    for (const key of features.NOTICE_FLAGS) {
      const before = flagsModule.createFlags({ defs, clock: () => effective - 1000 });
      const at = flagsModule.createFlags({ defs, clock: () => effective });
      assert.equal(before.getBooleanValue(key, true), false, key);
      assert.equal(at.getBooleanValue(key, false), true, key);
      assert.equal(at.getBooleanDetails(key, false).reason, 'TARGETING_MATCH');
    }
    // A notice flag on another day, or on by default, stops the start
    const moved = JSON.parse(JSON.stringify(defs));
    moved.flags['notice-recording'].targeting.if[0]['>='][1] = effective / 1000 - 86400;
    assert.ok(startup.noticeProblems(moved).some((p) => /notice-recording/.test(p)));
    const early = JSON.parse(JSON.stringify(defs));
    early.flags['unused-account-emails'].defaultVariant = 'on';
    assert.ok(startup.noticeProblems(early).some((p) => /unused-account-emails/.test(p)));
    // A notice flag made an ops flag (so it could be forced on) stops it too
    const ops = JSON.parse(JSON.stringify(defs));
    ops.flags['duplicate-bridge-emails'].metadata.kind = 'ops';
    assert.ok(startup.noticeProblems(ops).some((p) => /duplicate-bridge-emails/.test(p)));
    // A file that parses to null, or holds a flag that is not an object,
    // stops the start without throwing
    const real = flagsModule.readDefinitions;
    try {
      for (const doc of [null, false, 0, [], { flags: null }, { flags: { 'notice-recording': null } }]) {
        flagsModule.readDefinitions = () => doc;
        const r = startup.run(base);
        assert.ok(r.problems.some((p) => /flags\.json|flag /.test(p)), JSON.stringify(doc));
      }
    } finally {
      flagsModule.readDefinitions = real;
    }
  });

  await t.test('the evaluator: static, disabled, unknown flag and wrong type', () => {
    const defs = JSON.parse(JSON.stringify(flagsModule.readDefinitions()));
    const f = flagsModule.createFlags({ defs, clock: () => 0 });
    assert.equal(f.getStringDetails('fast-answers', 'off').reason, 'STATIC');
    assert.equal(f.getStringValue('fast-answers', 'off'), 'log');
    assert.throws(() => f.getBooleanValue('no-such-flag', false), /unknown flag/);
    assert.throws(() => f.getBooleanValue('fast-answers', false));
    defs.flags['fast-answers'].state = 'DISABLED';
    const off = flagsModule.createFlags({ defs, clock: () => 0 });
    const d = off.getStringDetails('fast-answers', 'off');
    assert.equal(d.reason, 'DISABLED');
    assert.equal(d.value, 'off');
  });

  await t.test('FLAG_OVERRIDES: an ops flag to any variant, a release flag only off; mistakes refused', () => {
    const defs = flagsModule.readDefinitions();
    const parse = (text) => flagsModule.parseOverrides(text, defs);
    for (const v of ['off', 'log', 'silent', 'on']) assert.deepEqual(parse('fast-answers=' + v).problems, [], v);
    assert.deepEqual(parse('notice-recording=off').problems, []);
    assert.ok(parse('notice-recording=on').problems.length);
    assert.ok(parse('no-such-flag=off').problems.length);
    assert.ok(parse('fast-answers=loud').problems.length);
    assert.ok(parse('fast-answers=on,fast-answers=off').problems.length);
    const f = flagsModule.createFlags({ defs, overrides: parse('notice-recording=off').map, clock: () => Date.parse('2027-02-01') });
    const d = f.getBooleanDetails('notice-recording', false);
    assert.equal(d.value, false);
    assert.equal(d.reason, 'OVERRIDE');
  });

  await t.test('decisions: off before the notice date even when forced on, off in preview, early-answer modes from the variant', () => {
    try {
      testFlags.set('notice-recording', 'on');
      assert.equal(features.recording.gate(), true);
      testFlags.setClock(() => features.noticeEffectiveMs() - 1000);
      assert.equal(features.recording.gate(), false, 'not before the notice date');
      testFlags.setClock(() => features.noticeEffectiveMs());
      process.env.PREVIEW_MODE = '1';
      for (const fn of ['recording', 'unusedAccountEmails', 'duplicateBridgeEmails']) assert.equal(features[fn].gate(), false, fn);
    } finally {
      delete process.env.PREVIEW_MODE;
      testFlags.reset();
    }
    assert.equal(features.recording.gate(), false, 'off on the release day');
    assert.deepEqual(features.fastAnswersModes(), { offline: 'log', silent: 'log' });
  });

  await t.test('add-in versions: numeric order, release lines, unsupported, known problems', () => {
    const data = { schemaVersion: 1, updated: '2026-12-31', latest: '0.10.1', oldestSupported: '0.5.0', releaseLines: ['0.5', '0.10'], knownProblems: [{ version: '0.5.3', summary: 'Example' }, { version: '0.10.1', summary: 'Example' }] };
    assert.deepEqual(releases.check(data), []);
    assert.equal(releases.compare('0.10.0', '0.9.9'), 1);
    assert.equal(releases.supportOf('0.4.9', data), 'unsupported');
    assert.equal(releases.supportOf('0.7.0', data), 'unsupported', 'outside the lines and older than the newest');
    assert.equal(releases.supportOf('0.5.3', data), 'problem');
    assert.equal(releases.supportOf('0.10.1', data), 'problem-no-update');
    assert.equal(releases.supportOf('0.5.4', data), 'update');
    assert.equal(releases.supportOf('0.10.1-beta.1', data), null);
    assert.ok(releases.check(Object.assign({}, data, { latest: '0.11.0' })).length, 'latest outside the lines');
    assert.deepEqual(releases.check(JSON.parse(fs.readFileSync(releases.FILE, 'utf8'))), []);
    const presence = require(path.join(SRC, 'services', 'presence-format'));
    assert.deepEqual(presence.RELEASE_LINES, releases.releases().releaseLines);
  });

  await t.test('docs/operations/settings.md lists every variable, flag and retired name', () => {
    const doc = fs.readFileSync(path.join(ROOT, 'docs', 'operations', 'settings.md'), 'utf8');
    for (const e of settings.TABLE) assert.ok(doc.includes('| `' + e.name + '` |'), e.name);
    for (const name of Object.keys(settings.LEGACY)) assert.ok(doc.includes('| `' + name + '` |'), name);
    for (const key of Object.keys(flagsModule.readDefinitions().flags)) assert.ok(doc.includes('| `' + key + '` |'), key);
  });

  await t.test('.dockerignore keeps the secrets out of the image', () => {
    const lines = fs.readFileSync(path.join(ROOT, '.dockerignore'), 'utf8').split('\n').map((l) => l.trim());
    for (const name of ['.env', '.env.*', 'ghomejwt.json']) assert.ok(lines.includes(name), name);
  });

  await t.test('Admin, Settings: admins only, no secret on the page, every setting listed', async () => {
    const admin = await fixtures.createUser({ admin: true });
    const user = await fixtures.createUser();
    const asAdmin = await fixtures.login(app, admin);
    const page = await asAdmin.get('/admin/settings').set('Accept', 'text/html');
    assert.equal(page.status, 200);
    assert.equal(page.headers['cache-control'], 'no-store');
    for (const e of settings.TABLE) assert.ok(page.text.includes('data-setting="' + e.name + '"'), e.name);
    for (const key of Object.keys(flagsModule.readDefinitions().flags)) assert.ok(page.text.includes('data-flag="' + key + '"'), key);
    for (const value of settings.secretValues(settings.loaded().values)) assert.ok(!page.text.includes(value), 'a secret value');
    assert.match(page.text, /data-flag="notice-recording">[\s\S]*?<span class="sp off">Off<\/span><\/td>\s*<td class="c-who"><p class="who">Nobody\.<\/p><\/td>\s*<td class="c-next"><b class="num">5 Jan 2027<\/b><span class="sec">On for everyone<\/span>/);
    assert.match(page.text, /data-about="notice-recording">[\s\S]*?On from 5 Jan 2027/);
    // Impact labels, with a key to what each means
    const features = require(path.join(SRC, 'config', 'features'));
    for (const [key, spec] of Object.entries(features.REGISTRY)) {
      assert.ok(Array.isArray(spec.impact), key + ' has an impact list');
      for (const k of spec.impact) assert.ok(Object.hasOwn(features.IMPACTS, k), key + ': ' + k);
    }
    for (const i of Object.values(features.IMPACTS)) assert.ok(page.text.includes('<dd>' + i.about + '</dd>'), i.label);
    assert.match(page.text, /data-flag="unused-account-emails">[\s\S]*?<li class="imp imp-deletes"[^>]*>Deletes data<\/li><li class="imp imp-emails"[^>]*>Emails users<\/li><li class="imp imp-notice"[^>]*>Needs privacy notice<\/li>/);
    // Values and flag texts are escaped: markup in an environment value or a
    // flag description comes out as text
    const MARK = '<img src=x onerror="alert(1)">&';
    const describe = settings.describe;
    const defs = flagsModule.flags().definitions();
    const savedDescription = defs.flags['fast-answers'].metadata.description;
    settings.describe = () => describe().map((s) => (s.name === 'BRAND' ? Object.assign({}, s, { shown: MARK }) : s));
    defs.flags['fast-answers'].metadata.description = MARK;
    try {
      const marked = (await asAdmin.get('/admin/settings').set('Accept', 'text/html')).text;
      assert.ok(!marked.includes(MARK), 'no raw markup');
      assert.match(marked, /data-setting="BRAND">[\s\S]*?&lt;img src=x onerror=&#34;alert\(1\)&#34;&gt;&amp;/);
      assert.match(marked, /data-flag="fast-answers">[\s\S]*?<p>&lt;img src=x onerror=&#34;alert\(1\)&#34;&gt;&amp;<\/p>/);
    } finally {
      settings.describe = describe;
      defs.flags['fast-answers'].metadata.description = savedDescription;
    }
    const asUser = await fixtures.login(app, user);
    assert.equal((await asUser.get('/admin/settings').set('Accept', 'text/html')).status, 403);
    const request = require('supertest');
    assert.equal((await request(app).get('/admin/settings')).status, 302);
  });

  await t.test('check-config: 0 when it starts, 3 when a retired switch differs, 1 when it would not start; no secret printed', async () => {
    const cwd = tempDir('check-config-');
    const envFile = path.join(cwd, 'test.env');
    fs.writeFileSync(envFile, '# empty: the variables come from the environment\n');
    const args = ['--env-path', envFile];
    const env = Object.assign({}, base, { NODE_ENV: 'development', COOKIE_SECRET: SENTINEL + '-cookie-secret-long' });
    let r = await runScript('check-config.js', args, { cwd, env });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /The app starts\./);
    r = await runScript('check-config.js', args, { cwd, env: Object.assign({}, env, { RECORD_ADDIN_VERSIONS: '1', OAUTH_REDIRECT_CHECK: 'log' }) });
    assert.equal(r.status, 3);
    assert.match(r.stdout, /RECORD_ADDIN_VERSIONS\s+on\s+off\s+on\s+differs/);
    assert.match(r.stdout, /OAUTH_REDIRECT_CHECK\s+log only\s+refuse\s+refuse\s+differs/);
    r = await runScript('check-config.js', args, { cwd, env: Object.assign({}, env, { NODE_ENV: 'production', COOKIE_SECRET: 'short-' + SENTINEL.slice(0, 4) }) });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /Problem: COOKIE_SECRET must be at least 24/);
    assert.match(r.stdout, /Problem: WEB_HOSTNAME is required/);
    for (const out of [r.stdout + r.stderr]) {
      assert.ok(!out.includes(SENTINEL));
      assert.ok(!out.includes('mongo-password-1') && !out.includes('mqtt-password-1'));
    }
    assert.equal((await runScript('check-config.js', ['--x'], { cwd, env })).status, 2);
    // No .env file: the app would not start, and neither does the check
    r = await runScript('check-config.js', ['--env-path', path.join(cwd, 'missing.env')], { cwd, env });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /the \.env file cannot be read/);
  });
};
