'use strict';
// What the whole run asked of MongoDB (test/server-calls.js), judged last:
// - every aggregation pipeline written in src/ ran at least once, so a
//   server version or feature compatibility that refuses one of them
//   fails a test run with test/prod-mongo.sh instead of a page or task
//   once deployed (a $lookup form an older feature compatibility refuses
//   passes every test on a newer in-memory server);
// - the server refused no command, apart from the refusals the app
//   expects and handles (a duplicate key from a unique index, for
//   example). A refusal caught and logged by the app still shows here.
// Both are judged on a run of every suite and file only.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

// Refusals the app expects: the code the server answers with, and why
const EXPECTED = new Map([
  ['DuplicateKey', 'unique indexes refuse a second account, address or token'],
  ['NamespaceExists', 'a model creates its collection that another write created first'],
  ['NamespaceNotFound', 'listing the indexes of a collection not created yet (account-indexes.js)'],]);

/** file:line of every aggregate( call in src/, outside the browser scripts. */
function writtenSites(SRC) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (full === path.join(SRC, 'interfaces', 'static')) continue;
        walk(full);
      } else if (entry.name.endsWith('.js')) {
        fs.readFileSync(full, 'utf8')
          .split('\n')
          .forEach((line, i) => {
            const code = line.replace(/\/\/.*$/, '').trim();
            if (code.startsWith('*') || !/\.aggregate\(/.test(code)) return;
            out.push(path.relative(SRC, full).split(path.sep).join('/') + ':' + (i + 1));
          });
      }
    }
  };
  walk(SRC);
  return out.sort();
}

module.exports = async (t, { SRC, calls, fullRun }) => {
  await t.test('every aggregation pipeline in src/ ran against the server', async (st) => {
    if (!calls || !fullRun) return st.skip('needs a run of every suite and file');
    const written = writtenSites(SRC);
    assert.ok(written.length > 0, 'found no aggregate( calls in src/');
    const missing = written.filter((site) => !calls.sites.has(site));
    assert.deepEqual(missing, [], 'pipelines no test ran: add a test that runs each one');
  });

  await t.test('the server refused no command the app does not expect', async (st) => {
    if (!calls || !fullRun) return st.skip('needs a run of every suite and file');
    const unexpected = {};
    for (const f of calls.failed) {
      if (EXPECTED.has(String(f.code))) continue;
      const key = f.command + ' ' + f.code;
      unexpected[key] = (unexpected[key] || 0) + 1;
    }
    assert.deepEqual(unexpected, {}, 'commands the server refused (command, error code: times)');
  });
};
