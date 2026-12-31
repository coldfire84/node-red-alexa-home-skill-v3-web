'use strict';
// A configuration reload (SIGHUP) with a changed log_type, run by run.js
// on the real broker. Mosquitto documents log_type as reloaded on SIGHUP,
// so the production log level can change without a restart. Checked here:
// - with log_type all written to the configuration, a SIGHUP makes the
//   broker log debug lines (Sending CONNACK) for a new connection;
// - after the production configuration is written back and a second
//   SIGHUP, a new connection logs no debug lines;
// - after each reload, an account connected before it is still connected,
//   its publish reaches the observer and the service's publish reaches
//   its existing subscription.
const fs = require('fs');
const {
  open,
  close,
  subscribe,
  barrier,
  send,
  sleep,
  token,
} = require('./probe');

const DEBUG_LINE = /Sending CONNACK to/;

// The log from offset on
function logSince(logFile, offset) {
  return fs.readFileSync(logFile, 'utf8').slice(offset);
}

// Whether the connection made before the reload still works both ways
async function stillWorks(probe, c) {
  if (c.brokerClosed || !c.connected) return 'closed';
  if ((await barrier(c)) !== true) return 'no answer';
  const out = token();
  if ((await send(c, 'state/alice/1', out, { qos: 1 })) !== true)
    return 'publish failed';
  const back = token();
  await probe.servicePublishAsync('command/alice/1', back, {});
  if ((await barrier(c)) !== true) return 'no answer after the publish';
  await probe.syncAsync();
  if (!probe.seen.has(out)) return 'its publish was not delivered';
  if (!c.received.some((m) => m.payload === back))
    return 'its subscription received nothing';
  return true;
}

// Opens and closes a connection, so the broker logs its CONNACK (or not)
async function connectOnce(url) {
  const c = await open(url, 'bobby');
  const ok = c.connackCode === 0;
  await close(c);
  return ok;
}

async function reloadChecksAsync({
  url,
  probe,
  judge,
  confFile,
  logFile,
  sighupBrokerAsync,
}) {
  const production = fs.readFileSync(confFile, 'utf8');
  const all = production
    .replace(/^log_type .*\n/gm, '')
    .replace(/^log_dest stdout$/m, 'log_type all\n$&');
  const alice = await open(url, 'alice');
  if (alice.connackCode !== 0) return judge('reload: alice logs in', false);
  if ((await subscribe(alice, 'command/alice/#')) !== 1)
    return judge('reload: alice subscribes to command/', false);
  try {
    // Written in place: the broker container mounts this file
    let offset = fs.statSync(logFile).size;
    fs.writeFileSync(confFile, all);
    await sighupBrokerAsync();
    await sleep(1000);
    const connected = await connectOnce(url);
    judge(
      'reload: SIGHUP with log_type all makes the broker log debug lines',
      connected && DEBUG_LINE.test(logSince(logFile, offset))
    );
    let works = await stillWorks(probe, alice);
    judge(
      'reload: a client connected before the SIGHUP stays connected and keeps its access',
      works === true,
      works === true ? '' : works
    );

    fs.writeFileSync(confFile, production);
    await sighupBrokerAsync();
    await sleep(1000);
    offset = fs.statSync(logFile).size;
    const again = await connectOnce(url);
    judge(
      'reload: SIGHUP back to the production log_type logs no debug lines',
      again && !DEBUG_LINE.test(logSince(logFile, offset))
    );
    works = await stillWorks(probe, alice);
    judge(
      'reload: the client stays connected through the second SIGHUP',
      works === true,
      works === true ? '' : works
    );
  } finally {
    fs.writeFileSync(confFile, production);
    await close(alice);
  }
}

module.exports = { reloadChecksAsync };
