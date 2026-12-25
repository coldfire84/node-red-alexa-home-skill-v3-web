'use strict';
// Files the app reads are found from its own folder, not the working
// directory: a script run from elsewhere (as the resend was, from /tmp)
// finds the Home Graph key, and the portal serves its icons wherever it is
// started from.
const assert = require('assert/strict');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

/** Run code in a new Node.js process started in cwd; resolves its JSON line. */
function inOtherFolder(code, cwd, SRC) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, ['-e', code, SRC], { cwd, env: { PATH: process.env.PATH, NODE_ENV: 'test' }, timeout: 30000 }, (error, stdout, stderr) => {
      const line = stdout.split('\n').find((l) => l.startsWith('RESULT '));
      if (!line) return reject(new Error('no result: ' + (error ? error.message : '') + stderr.slice(-500)));
      resolve(JSON.parse(line.slice(7)));
    });
  });
}

module.exports = async (t, { SRC }) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'other-cwd-'));
  try {
    await t.test('the Home Graph key is read from the app folder, not from where the process started', async () => {
      // A key file where the process starts is not the app's and is not read
      fs.writeFileSync(path.join(cwd, 'ghomejwt.json'), JSON.stringify({ client_email: 'decoy@example.test', private_key: 'decoy' }));
      const result = await inOtherFolder(
        `const fs = require('fs');
        const seen = [];
        const read = fs.readFileSync;
        fs.readFileSync = function (file) {
          if (String(file).includes('ghomejwt')) seen.push(String(file));
          return read.apply(this, arguments);
        };
        const homegraph = require(process.argv[1] + '/services/homegraph');
        homegraph.isConfigured();
        console.log('RESULT ' + JSON.stringify({ seen }));
        process.exit(0);`,
        cwd,
        SRC
      );
      assert.deepEqual(result.seen, [path.join(SRC, '..', 'ghomejwt.json')]);
    });

    await t.test('the portal serves its icons when started from another folder', async () => {
      const result = await inOtherFolder(
        `const session = require(require.resolve('express-session', { paths: [process.argv[1]] }));
        const createApp = require(process.argv[1] + '/server/create-app');
        const app = createApp({ sessionStore: new session.MemoryStore(), cookieSecret: 'test-cookie-secret' });
        const server = app.listen(0, '127.0.0.1', async () => {
          const base = 'http://127.0.0.1:' + server.address().port;
          const out = {};
          for (const p of ['/static/octicons/question-16.svg', '/static/octicons/svg/question-16.svg', '/static/vendor/jquery/jquery.min.js']) {
            const r = await fetch(base + p);
            out[p] = r.status;
          }
          console.log('RESULT ' + JSON.stringify(out));
          process.exit(0);
        });`,
        cwd,
        SRC
      );
      assert.deepEqual(result, {
        '/static/octicons/question-16.svg': 200,
        '/static/octicons/svg/question-16.svg': 200,
        '/static/vendor/jquery/jquery.min.js': 200,
      });
    });

    await t.test('no static folder or key is given as a path relative to the working directory', async () => {
      const files = ['server/create-app.js', 'services/homegraph.js', 'services/sendemail.js'];
      for (const f of files) {
        const text = fs.readFileSync(path.join(SRC, f), 'utf8');
        assert.ok(!/express\.static\(\s*['"`]/.test(text), f + ': express.static with a relative path');
        assert.ok(!/readFileSync\(\s*['"`]/.test(text), f + ': readFileSync with a relative path');
      }
    });
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
};
