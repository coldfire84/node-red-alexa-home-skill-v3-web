'use strict';
// Nagle's algorithm with delayed acknowledgements can hold back a small
// packet by about 40 ms. Commands and acknowledgements are small packets
// sent one at a time, so the web app's MQTT socket has no-delay set on every
// connect (each reconnect is a new socket). Outbound HTTPS to Amazon and
// Google goes through Node's default agent, which keeps connections alive
// and sets no-delay on its sockets; this checks both still hold.
const assert = require('assert/strict');
const http = require('http');
const https = require('https');
const path = require('path');

module.exports = async (t, { broker, SRC }) => {
  await t.test('the MQTT socket has no-delay set on every connect', async () => {
    const calls = [];
    const socket = (name) => ({ setNoDelay: (on) => calls.push([name, on]) });
    const before = broker.stream;
    try {
      broker.stream = socket('first');
      broker.emit('connect');
      // A reconnect opens a new socket
      broker.stream = socket('second');
      broker.emit('connect');
      assert.deepEqual(calls, [
        ['first', true],
        ['second', true],
      ]);
      // A stream without it (a WebSocket) or none at all is left alone
      broker.stream = {};
      assert.doesNotThrow(() => broker.emit('connect'));
      broker.stream = undefined;
      assert.doesNotThrow(() => broker.emit('connect'));
      // A socket that throws is logged, not passed on
      broker.stream = {
        setNoDelay() {
          throw new Error('closed');
        },
      };
      assert.doesNotThrow(() => broker.emit('connect'));
    } finally {
      broker.stream = before;
    }
  });

  await t.test('outbound calls reuse their connection, with no-delay set', async () => {
    // Amazon and Google calls give no agent of their own
    const fs = require('fs');
    for (const file of ['platform-http.js', 'func-ghome.js']) {
      const source = fs.readFileSync(path.join(SRC, 'services', file), 'utf8');
      assert.doesNotMatch(source, /https?Agent|new https?\.Agent/, file);
    }
    assert.equal(https.globalAgent.keepAlive, true);
    assert.equal(http.globalAgent.keepAlive, true);
    // The same agent settings over plain HTTP, through the app's own post()
    const { http: platform } = require(path.join(SRC, 'services', 'platform-http'));
    let connections = 0;
    const server = http.createServer((req, res) => {
      req.resume();
      req.on('end', () => res.end('{}'));
    });
    server.on('connection', () => (connections += 1));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const url = 'http://127.0.0.1:' + server.address().port + '/';
      assert.equal((await platform.post(url, { a: 1 })).status, 200);
      assert.equal((await platform.post(url, { a: 2 })).status, 200);
      assert.equal(connections, 1, 'the second call reused the connection');
      const name = Object.keys(http.globalAgent.freeSockets).find((key) => key.includes(String(server.address().port)));
      const socket = http.globalAgent.freeSockets[name][0];
      const noDelay = Object.getOwnPropertySymbols(socket).find((s) => s.description === 'kSetNoDelay');
      assert.ok(noDelay, 'this Node.js version keeps the no-delay flag on the socket');
      assert.equal(socket[noDelay], true);
    } finally {
      for (const sockets of Object.values(http.globalAgent.freeSockets)) sockets.forEach((s) => s.destroy());
      await new Promise((resolve) => server.close(resolve));
    }
  });
};
