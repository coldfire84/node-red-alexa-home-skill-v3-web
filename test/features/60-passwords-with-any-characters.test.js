'use strict';
// A password with spaces and characters outside ASCII, which the new
// password rule allows, works wherever the password is used: the website's
// sign-in form, and the device list the Node-RED add-in reads with HTTP
// Basic authentication (Node's http.request auth option, as the add-in
// sends it: the UTF-8 bytes in base64). The broker checks the same
// password: test/broker (npm run test:broker, the passphrase principal).
const assert = require('assert/strict');
const http = require('http');

const PHRASE = 'correct horse stäple ünïcode 密码 🐎 ok';

module.exports = async (t, { app, fixtures }) => {
  const { SITE_ORIGIN } = fixtures;
  const tag = Date.now().toString(36).slice(-4);
  const user = await fixtures.createUser({
    username: 'phrase' + tag,
    passwordText: PHRASE,
  });
  await fixtures.createDevice(user);

  await t.test('the sign-in form', async () => {
    const agent = await fixtures.login(app, user, PHRASE);
    assert.equal((await agent.get('/devices')).status, 200);
  });

  await t.test(
    'the Node-RED device list with Basic authentication',
    async () => {
      const server = http.createServer(app);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const get = (password) =>
        new Promise((resolve, reject) => {
          const req = http.request(
            {
              host: '127.0.0.1',
              port: server.address().port,
              path: '/api/v1/devices',
              method: 'GET',
              auth: user.username + ':' + password,
            },
            (res) => {
              let body = '';
              res.on('data', (d) => (body += d));
              res.on('end', () => resolve({ status: res.statusCode, body }));
            }
          );
          req.on('error', reject);
          req.end();
        });
      try {
        const ok = await get(PHRASE);
        assert.equal(ok.status, 200);
        assert.equal(JSON.parse(ok.body).length, 1);
        // The same text with its non-ASCII characters changed is refused
        assert.equal((await get(PHRASE.normalize('NFD'))).status, 401);
      } finally {
        server.close();
      }
    }
  );
};
