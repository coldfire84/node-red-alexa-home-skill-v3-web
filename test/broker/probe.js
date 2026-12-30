'use strict';
// Runs one matrix row against the broker and says what happened.
//
// MQTT 3.1.1 acknowledges a publish the broker refuses (it is dropped,
// not answered), so a publish is judged by an observer: the service
// account, subscribed to # and $SYS/#, which receives every message the
// broker accepts. Silence is judged only after a barrier the broker has
// processed: the account's next packet (an UNSUBSCRIBE) is answered, so
// its publish was handled; then the service publishes a control message
// and the observer receives it, so anything accepted before it has been
// delivered (one connection's messages arrive in order). A Will is sent
// when the broker handles the dropped connection: the broker's log line
// for that client is the first barrier. A subscription is judged by its
// SUBACK code and by whether a message the service publishes, witnessed
// by the observer, reaches the account before its next UNSUBACK.
//
// A failed login, a missing answer, a timeout or a connection the broker
// closes is never a deny: it is an error, or protocol when the broker
// closed the connection (a malformed packet).
const crypto = require('crypto');
const fs = require('fs');
const mqtt = require('mqtt');
const { byId } = require('./principals');

const TIMEOUT_MS = 5000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const token = () => 'probe-' + crypto.randomBytes(8).toString('hex');
const newClientId = () =>
  'broker-test-' + crypto.randomBytes(6).toString('hex');

class ProbeError extends Error {}
const fail = (message) => {
  throw new ProbeError(message);
};

// The broker's log, read as it grows: which clients it has disconnected
class BrokerLog {
  constructor(file) {
    this.file = file;
    this.offset = 0;
    this.rest = '';
    this.gone = new Set();
    this.dropped = [];
  }
  poll() {
    let fd;
    try {
      fd = fs.openSync(this.file, 'r');
    } catch (e) {
      return;
    }
    try {
      const size = fs.fstatSync(fd).size;
      if (size <= this.offset) return;
      const buffer = Buffer.alloc(size - this.offset);
      fs.readSync(fd, buffer, 0, buffer.length, this.offset);
      this.offset = size;
      const lines = (this.rest + buffer.toString('utf8')).split('\n');
      this.rest = lines.pop();
      for (const line of lines) {
        const m =
          /(?:Socket error on client|Client) (broker-test-[0-9a-f]+)(?:,| closed| has exceeded| disconnected)/.exec(
            line
          );
        if (m) this.gone.add(m[1]);
        if (/Outgoing messages are being dropped/.test(line))
          this.dropped.push(line);
      }
    } finally {
      fs.closeSync(fd);
    }
  }
  async waitGoneAsync(clientId) {
    const until = Date.now() + TIMEOUT_MS;
    for (;;) {
      this.poll();
      if (this.gone.has(clientId)) return;
      if (Date.now() > until)
        fail('the broker did not log the disconnect of ' + clientId);
      await sleep(40);
    }
  }
}

// One connection, with what the broker sent it
async function open(url, identity, extra = {}) {
  const p = typeof identity === 'string' ? byId[identity] : identity;
  const clientId = extra.clientId || newClientId();
  const c = mqtt.connect(
    url,
    Object.assign(
      {
        username: p.username,
        password: p.password,
        clientId,
        protocolVersion: 4,
        reconnectPeriod: 0,
        connectTimeout: TIMEOUT_MS,
        clean: true,
      },
      extra,
      { clientId }
    )
  );
  c.clientId = clientId;
  c.setMaxListeners(100);
  c.received = [];
  c.brokerClosed = false;
  c.on('message', (topic, payload, packet) =>
    c.received.push({ topic, payload: String(payload), retain: packet.retain })
  );
  c.on('close', () => {
    if (!c.ending) c.brokerClosed = true;
  });
  const code = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve('timeout'), TIMEOUT_MS + 500);
    c.on('packetreceive', (packet) => {
      if (packet.cmd === 'connack') {
        clearTimeout(timer);
        resolve(packet.returnCode);
      }
    });
    c.once('close', () => {
      clearTimeout(timer);
      resolve('closed');
    });
  });
  c.on('error', () => {});
  c.connackCode = code;
  if (code !== 0) close(c);
  return c;
}

function close(c) {
  c.ending = true;
  return new Promise((r) => c.end(true, {}, () => r()));
}

// Waits for one answer of type cmd to the next packet, or the broker
// closing the connection: the packet, 'closed' or 'timeout'
function answer(c, cmd, send) {
  return new Promise((resolve) => {
    if (c.brokerClosed || !c.connected) return resolve('closed');
    const timer = setTimeout(() => done('timeout'), TIMEOUT_MS);
    const onPacket = (packet) => packet.cmd === cmd && done(packet);
    const onClose = () => done('closed');
    function done(v) {
      clearTimeout(timer);
      c.removeListener('packetreceive', onPacket);
      c.removeListener('close', onClose);
      resolve(v);
    }
    c.on('packetreceive', onPacket);
    c.once('close', onClose);
    try {
      send();
    } catch (e) {
      done('client: ' + e.message);
    }
  });
}

/** The SUBACK code, or 'closed', 'timeout'. A filter the client library
 *  will not send (an invalid one) is written to the socket as it is, so
 *  the broker's answer is what is judged */
async function subscribe(c, filter, qos = 1) {
  let refused = false;
  const a = await answer(c, 'suback', () =>
    c.subscribe(filter, { qos }, (e) => {
      if (e && !refused && /invalid topic/i.test(e.message)) {
        refused = true;
        c.stream.write(rawSubscribe(filter, qos));
      }
    })
  );
  return typeof a === 'object' ? a.granted[0] : a;
}

// SUBSCRIBE (MQTT 3.1.1) for one filter, packet id 0xfffe
function rawSubscribe(filter, qos) {
  const topic = Buffer.from(filter, 'utf8');
  const body = Buffer.concat([
    Buffer.from([0xff, 0xfe, topic.length >> 8, topic.length & 0xff]),
    topic,
    Buffer.from([qos]),
  ]);
  if (body.length > 127) throw new Error('filter too long for a raw SUBSCRIBE');
  return Buffer.concat([Buffer.from([0x82, body.length]), body]);
}

/** true once the broker answered a later packet, or 'closed', 'timeout' */
async function barrier(c) {
  const a = await answer(c, 'unsuback', () =>
    c.unsubscribe('broker-test/none/' + token(), () => {})
  );
  return typeof a === 'object' ? true : a;
}

/** Sends a publish: true once sent (QoS 0) or acknowledged, or why not */
function send(c, topic, payload, opts) {
  return new Promise((resolve) => {
    if (c.brokerClosed || !c.connected) return resolve('closed');
    const timer = setTimeout(() => done('timeout'), TIMEOUT_MS);
    const onClose = () => done('closed');
    function done(v) {
      clearTimeout(timer);
      c.removeListener('close', onClose);
      resolve(v);
    }
    c.once('close', onClose);
    try {
      c.publish(topic, payload, opts, (e) =>
        done(e ? 'client: ' + e.message : true)
      );
    } catch (e) {
      done('client: ' + e.message);
    }
  });
}

class Probe {
  constructor(url, logFile) {
    this.url = url;
    this.log = new BrokerLog(logFile);
    this.seen = new Map(); // payload -> topic, as the observer saw it
    this.waiters = new Map();
    // Topics the observer received an empty message on, in order
    this.empties = [];
  }

  async startAsync() {
    this.observer = await open(this.url, 'service');
    if (this.observer.connackCode !== 0) fail('the observer could not log in');
    this.observer.on('message', (topic, payload) => {
      const p = String(payload);
      this.seen.set(p, topic);
      if (p === '') this.empties.push(topic);
      const w = this.waiters.get(p);
      if (w) w();
    });
    for (const filter of ['#', '$SYS/#']) {
      const code = await subscribe(this.observer, filter);
      if (code !== 1)
        fail('the observer subscription to ' + filter + ' answered ' + code);
    }
    this.control = await open(this.url, 'service');
    if (this.control.connackCode !== 0)
      fail('the control connection could not log in');
    // The observer must see an ordinary account topic and a control message
    const t = token();
    await this.servicePublishAsync('command/alice/control', t, {});
    await this.syncAsync();
  }

  async stopAsync() {
    for (const c of [this.observer, this.control]) if (c) await close(c);
  }

  /** Resolves once the observer has received payload, or throws */
  witnessAsync(payload) {
    if (this.seen.has(payload)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(payload);
        reject(
          new ProbeError('the observer did not receive a service publish')
        );
      }, TIMEOUT_MS);
      this.waiters.set(payload, () => {
        clearTimeout(timer);
        this.waiters.delete(payload);
        resolve();
      });
    });
  }

  /** The service publishes and the observer witnesses it (a non-empty payload) */
  async servicePublishAsync(topic, payload, opts) {
    const sent = await send(
      this.control,
      topic,
      payload,
      Object.assign({ qos: 1 }, opts)
    );
    if (sent !== true) fail('a service publish failed: ' + sent);
    if (payload !== '') await this.witnessAsync(payload);
  }

  /** The observer barrier: everything accepted before now has been seen */
  async syncAsync() {
    const t = 'control-' + token();
    await this.servicePublishAsync('broker-test/barrier/' + t.slice(-8), t, {});
  }

  /** Whether a new service subscriber finds payload retained on topic */
  async retainedAsync(topic, payload) {
    const c = await open(this.url, 'service');
    try {
      if (c.connackCode !== 0) fail('a service login failed');
      const code = await subscribe(c, topic);
      if (code !== 1) fail('a service subscription answered ' + code);
      if ((await barrier(c)) !== true)
        fail('a service connection did not answer');
      return c.received.some((m) => m.retain && m.payload === payload);
    } finally {
      await close(c);
    }
  }

  async seedRetainedAsync(topic) {
    const v = token();
    await this.servicePublishAsync(topic, v, { retain: true });
    if (!(await this.retainedAsync(topic, v)))
      fail('a retained seed on ' + topic + ' was not kept');
    return v;
  }

  clearAsync(topic) {
    return this.servicePublishAsync(topic, '', { retain: true });
  }

  /** A clear is allowed when the retained message is gone and the empty
   *  message was delivered, denied when it is intact and nothing empty
   *  reached subscribers; anything else is an error. Cleans up after */
  async clearVerdictAsync(topic, victim, mark) {
    const intact = await this.retainedAsync(topic, victim);
    const empty = this.empties.slice(mark).includes(topic);
    if (intact) await this.clearAsync(topic);
    const detail =
      (intact ? 'retained message intact' : 'retained message removed') +
      (empty ? ', empty message delivered' : ', no empty message delivered');
    if (intact && !empty) return { outcome: 'deny', detail };
    if (!intact && empty) return { outcome: 'allow', detail };
    return { outcome: 'error', detail };
  }

  /** Opens a connection for row.principal; a login failure is an error */
  async loginAsync(row, extra) {
    const c = await open(this.url, row.principal, extra);
    if (c.connackCode !== 0)
      fail('login refused (' + c.connackCode + ') for an action row');
    return c;
  }

  /** { outcome, detail }: outcome allow, deny, protocol,
   *  granted-undelivered, refused-delivered or error */
  async runAsync(row) {
    let c;
    try {
      const clientId = newClientId();
      const topic = row.topic.split('{clientId}').join(clientId);
      const r = Object.assign({}, row, { topic, clientId });
      if (row.action === 'connect') return await this.connectRowAsync(r);
      if (row.action.startsWith('sub-') || row.action === 'replay')
        return await this.subscribeRowAsync(r);
      if (row.action.startsWith('will') || row.action === 'clear-will')
        return await this.willRowAsync(r);
      return await this.publishRowAsync(r);
    } catch (e) {
      return {
        outcome: 'error',
        detail: e instanceof ProbeError ? e.message : String(e && e.stack),
      };
    } finally {
      if (c) await close(c);
    }
  }

  async connectRowAsync(row) {
    const c = await open(this.url, row.principal, { clientId: row.clientId });
    await close(c);
    if (c.connackCode === 0) return { outcome: 'allow', detail: 'CONNACK 0' };
    if (c.connackCode === 4 || c.connackCode === 5)
      return { outcome: 'deny', detail: 'CONNACK ' + c.connackCode };
    return { outcome: 'error', detail: 'CONNACK ' + c.connackCode };
  }

  async publishRowAsync(row) {
    const clear = row.action === 'clear-retained';
    const retain = clear || row.action === 'pub-retained';
    const qos = { 'pub-qos0': 0, 'pub-qos2': 2 }[row.action] ?? 1;
    const victim = clear ? await this.seedRetainedAsync(row.topic) : null;
    const mark = this.empties.length;
    const t = clear ? '' : token();
    const c = await this.loginAsync(row, { clientId: row.clientId });
    try {
      const sent = await send(c, row.topic, t, { qos, retain });
      if (sent !== true && sent !== 'closed') fail('publish not sent: ' + sent);
      const after = sent === true ? await barrier(c) : 'closed';
      if (after !== true && after !== 'closed')
        fail('no answer after the publish: ' + after);
      await this.syncAsync();
      const closed = after === 'closed';
      if (clear) {
        const judged = await this.clearVerdictAsync(row.topic, victim, mark);
        if (closed)
          return {
            outcome: judged.outcome === 'deny' ? 'protocol' : 'error',
            detail: 'connection closed by the broker, ' + judged.detail,
          };
        return judged;
      }
      const live = this.seen.has(t);
      if (closed)
        return {
          outcome: live ? 'error' : 'protocol',
          detail:
            'connection closed by the broker' + (live ? ', yet delivered' : ''),
        };
      if (!retain)
        return {
          outcome: live ? 'allow' : 'deny',
          detail: live ? 'delivered' : 'not delivered',
        };
      const kept = await this.retainedAsync(row.topic, t);
      if (kept) await this.clearAsync(row.topic);
      if (live !== kept)
        return {
          outcome: 'error',
          detail: 'delivered ' + live + ' but retained ' + kept,
        };
      return {
        outcome: live ? 'allow' : 'deny',
        detail: live ? 'delivered, retained' : 'not delivered, not retained',
      };
    } finally {
      await close(c);
    }
  }

  async willRowAsync(row) {
    const clear = row.action === 'clear-will';
    const retain = clear || row.action === 'will-retained';
    const victim = clear ? await this.seedRetainedAsync(row.topic) : null;
    const mark = this.empties.length;
    const t = clear ? '' : token();
    const c = await this.loginAsync(row, {
      clientId: row.clientId,
      will: { topic: row.topic, payload: t, qos: 1, retain },
    });
    if ((await barrier(c)) !== true)
      fail('the connection did not answer before it was dropped');
    c.ending = true;
    c.stream.destroy();
    await this.log.waitGoneAsync(row.clientId);
    await this.syncAsync();
    c.end(true);
    if (clear) return this.clearVerdictAsync(row.topic, victim, mark);
    const live = this.seen.has(t);
    if (!retain)
      return {
        outcome: live ? 'allow' : 'deny',
        detail: live ? 'Will delivered' : 'Will not delivered',
      };
    const kept = await this.retainedAsync(row.topic, t);
    if (kept) await this.clearAsync(row.topic);
    if (live !== kept)
      return {
        outcome: 'error',
        detail: 'Will delivered ' + live + ' but retained ' + kept,
      };
    return {
      outcome: live ? 'allow' : 'deny',
      detail: live
        ? 'Will delivered, retained'
        : 'Will not delivered, not retained',
    };
  }

  async subscribeRowAsync(row) {
    const replay = row.action === 'replay';
    const sys =
      typeof row.probe === 'string' && row.probe.startsWith('sys:')
        ? row.probe.slice(4)
        : null;
    const seeded = replay ? await this.seedRetainedAsync(row.probe) : null;
    const c = await this.loginAsync(row, { clientId: row.clientId });
    try {
      const code = await subscribe(c, row.topic);
      if (code === 'timeout') fail('no SUBACK');
      let t = seeded;
      if (code !== 'closed' && !replay && !sys) {
        t = token();
        await this.servicePublishAsync(row.probe, t, {});
      }
      const after = code === 'closed' ? 'closed' : await barrier(c);
      if (after !== true && after !== 'closed')
        fail('no answer after the subscription: ' + after);
      if (replay) await this.clearAsync(row.probe);
      // Any delivery of the token counts against a refusal; an allowed
      // replay must arrive retained (RETAIN 1)
      const delivered = c.received.some((m) =>
        sys ? m.topic === sys : m.payload === t
      );
      const asRetained = c.received.some((m) => m.payload === t && m.retain);
      if (after === 'closed')
        return {
          outcome: delivered ? 'error' : 'protocol',
          detail: 'SUBACK ' + code + ', connection closed by the broker',
        };
      if (typeof code !== 'number') fail('SUBACK ' + code);
      const granted = code < 128;
      const detail =
        'SUBACK ' + code + ', ' + (delivered ? 'delivered' : 'not delivered');
      if (granted && replay && delivered && !asRetained)
        return { outcome: 'error', detail: detail + ' without RETAIN' };
      if (granted)
        return { outcome: delivered ? 'allow' : 'granted-undelivered', detail };
      if (code === 128)
        return { outcome: delivered ? 'refused-delivered' : 'deny', detail };
      return { outcome: 'error', detail };
    } finally {
      await close(c);
    }
  }
}

module.exports = {
  Probe,
  open,
  close,
  subscribe,
  barrier,
  send,
  sleep,
  token,
  ProbeError,
};
