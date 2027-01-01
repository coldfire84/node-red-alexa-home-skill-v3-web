'use strict';
// The Pwned Passwords client (services/breached-passwords/pwned-passwords.js)
// against a recorded padded answer, with no network: only the first 5 hex
// characters of the SHA-1 are sent, with Add-Padding; the suffix compare
// ignores letter case and the padding rows, whose count is 0; any failure
// is 'unavailable'. The app's checker is the stub in test/run.js.
const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');

module.exports = async (t, { SRC }) => {
  const pwned = require(
    path.join(SRC, 'services', 'breached-passwords', 'pwned-passwords')
  );
  const sha1 = (p) =>
    crypto.createHash('sha1').update(p, 'utf8').digest('hex').toUpperCase();

  await t.test(
    'only the prefix is sent, with Add-Padding, and the suffix is found',
    async () => {
      const password = 'correct horse battery staple';
      const hex = sha1(password);
      const asked = [];
      // A recorded shape: suffix:count lines, CRLF, padding rows with count 0
      const answer = [
        '0018A45C4D1DEF81644B54AB7F969B88D65:1',
        hex.slice(5).toLowerCase() + ':3730471',
        '00D4F6E8FA6EECAD2A3AA415EEC418D38EC:0',
      ].join('\r\n');
      const checker = pwned.create({
        get: async (urlPath, headers) => {
          asked.push({ urlPath, headers });
          return answer;
        },
      });
      assert.equal(await checker.checkPassword(password), 'breached');
      assert.equal(asked.length, 1);
      assert.equal(asked[0].urlPath, '/range/' + hex.slice(0, 5));
      assert.match(asked[0].urlPath, /^\/range\/[0-9A-F]{5}$/);
      assert.equal(asked[0].headers['Add-Padding'], 'true');
      assert.ok(!JSON.stringify(asked).includes(password));
    }
  );

  await t.test(
    'a padding row with count 0 is not a match, nor is another suffix',
    async () => {
      const password = 'an uncommon passphrase here';
      const suffix = sha1(password).slice(5);
      const other = '0018A45C4D1DEF81644B54AB7F969B88D65';
      const padding = pwned.create({
        get: async () => suffix + ':0\r\n' + other + ':1',
      });
      assert.equal(await padding.checkPassword(password), 'ok');
    }
  );

  await t.test('a failure or a timeout is unavailable', async () => {
    const failing = pwned.create({
      get: async () => {
        throw new Error('timeout');
      },
    });
    assert.equal(
      await failing.checkPassword('whatever the password is'),
      'unavailable'
    );
  });

  await t.test('a malformed 200 answer is unavailable, not clean', async () => {
    for (const answer of [
      '',
      '<html>maintenance</html>',
      'ABC:1',
      '0018A45C4D1DEF81644B54AB7F969B88D65:1\r\nnot a row',
    ])
      assert.equal(
        await pwned
          .create({ get: async () => answer })
          .checkPassword('any password at all'),
        'unavailable',
        JSON.stringify(answer)
      );
  });

  await t.test(
    'an answer that trickles past the deadline is unavailable',
    async () => {
      const slow = pwned.create({
        timeoutMs: 50,
        get: () =>
          new Promise((resolve) =>
            setTimeout(
              () => resolve('0018A45C4D1DEF81644B54AB7F969B88D65:1'),
              500
            )
          ),
      });
      const started = Date.now();
      assert.equal(
        await slow.checkPassword('any password at all'),
        'unavailable'
      );
      assert.ok(Date.now() - started < 400, 'at the deadline');
    }
  );

  await t.test(
    'no unit test reaches the network: the app uses the stub',
    () => {
      const checker = require(path.join(SRC, 'services', 'breached-passwords'));
      assert.equal(checker.name, 'test stub');
    }
  );
};
