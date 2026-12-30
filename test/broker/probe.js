'use strict';
// Runs one matrix row against the broker and says what happened.
// MQTT 3.1.1 acknowledges a publish the broker refuses (it is dropped, not
// answered with an error), so publishes are judged by an observer: the
// service account, subscribed to # and $SYS/#, sees every message the
// broker accepts. A retained publish is also judged by what a new
// subscriber finds retained afterwards. A subscription is judged by its
// SUBACK and by whether a message the service publishes is delivered.
// Every row uses new connections (the service's too: a topic the broker
// refuses closes the connection that sent it) and a payload of its own,
// so rows do not see each other's messages.
const crypto = require('crypto');
const mqtt = require('mqtt');
const { byId, SERVICE_USER } = require('./principals');

const SETTLE_MS = 500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const token = () => 'probe-' + crypto.randomBytes(8).toString('hex');
const hasWildcard = (topic) => /[+#]/.test(topic);

class Probe {
  constructor(url) {
    this.url = url;
    this.seen = new Map(); // payload -> topic, as the observer saw it
  }

  connect(identity, extra = {}) {
    const p = typeof identity === 'string' ? byId[identity] : identity;
    return new Promise((resolve, reject) => {
      const c = mqtt.connect(
        this.url,
        Object.assign(
          {
            username: p.username,
            password: p.password,
            clientId: 'broker-test-' + crypto.randomBytes(6).toString('hex'),
            protocolVersion: 4,
            reconnectPeriod: 0,
            connectTimeout: 5000,
            clean: true,
          },
          extra
        )
      );
      const fail = (e) => {
        c.end(true);
        reject(e || new Error('closed before connect'));
      };
      c.once('connect', () => {
        c.removeListener('error', fail);
        c.removeListener('close', fail);
        c.on('error', () => {});
        resolve(c);
      });
      c.once('error', fail);
      c.once('close', fail);
    });
  }

  async startAsync() {
    this.observer = await this.connect('service');
    this.observer.on('message', (topic, payload) =>
      this.seen.set(String(payload), topic)
    );
    for (const filter of ['#', '$SYS/#'])
      await subscribe(this.observer, filter);
  }

  async stopAsync() {
    if (this.observer) await end(this.observer);
  }

  /** { outcome: allow | deny | partial (granted, not delivered, or the
   *  reverse) | error, detail } */
  async runAsync(row) {
    try {
      if (row.action === 'connect') return await this.connectRowAsync(row);
      if (row.action.startsWith('sub-'))
        return await this.subscribeRowAsync(row);
      if (row.action.startsWith('will')) return await this.willRowAsync(row);
      return await this.publishRowAsync(row);
    } catch (e) {
      return { outcome: 'error', detail: e.message };
    }
  }

  async connectRowAsync(row) {
    try {
      await end(await this.connect(row.principal));
      return { outcome: 'allow', detail: 'connected' };
    } catch (e) {
      return { outcome: 'deny', detail: 'refused: ' + shortError(e) };
    }
  }

  async publishRowAsync(row) {
    const t = token();
    const retain = row.action === 'pub-retained';
    const qos = row.action === 'pub-qos0' ? 0 : 1;
    let c;
    try {
      c = await this.connect(row.principal);
    } catch (e) {
      return { outcome: 'deny', detail: 'could not connect: ' + shortError(e) };
    }
    let closed = false;
    c.on('close', () => {
      if (!c.ending) closed = true;
    });
    const sent = await publish(c, row.topic, t, { qos, retain });
    await sleep(SETTLE_MS);
    await end(c);
    const live = this.seen.has(t);
    const notes = [
      sent === true
        ? qos
          ? 'acknowledged'
          : 'sent'
        : 'publish failed: ' + sent,
    ];
    if (closed) notes.push('connection closed by the broker');
    if (!retain)
      return {
        outcome: live ? 'allow' : 'deny',
        detail: notes.concat(live ? 'delivered' : 'not delivered').join(', '),
      };
    const kept = hasWildcard(row.topic)
      ? false
      : await this.retainedAsync(row.topic, t);
    notes.push(
      live ? 'delivered' : 'not delivered',
      kept ? 'retained' : 'not retained'
    );
    if (kept)
      await this.asServiceAsync((s) =>
        publish(s, row.topic, '', { qos: 1, retain: true })
      );
    return {
      outcome: live && kept ? 'allow' : !live && !kept ? 'deny' : 'partial',
      detail: notes.join(', '),
    };
  }

  async willRowAsync(row) {
    const t = token();
    const retain = row.action === 'will-retained';
    let c;
    try {
      c = await this.connect(row.principal, {
        will: { topic: row.topic, payload: t, qos: 1, retain },
      });
    } catch (e) {
      return {
        outcome: 'deny',
        detail: 'connection with this Will refused: ' + shortError(e),
      };
    }
    await sleep(200);
    c.stream.destroy();
    await sleep(SETTLE_MS + 300);
    c.end(true);
    const live = this.seen.has(t);
    const notes = [
      'connection dropped',
      live ? 'Will delivered' : 'Will not delivered',
    ];
    if (!retain)
      return { outcome: live ? 'allow' : 'deny', detail: notes.join(', ') };
    const kept = await this.retainedAsync(row.topic, t);
    notes.push(kept ? 'retained' : 'not retained');
    if (kept)
      await this.asServiceAsync((s) =>
        publish(s, row.topic, '', { qos: 1, retain: true })
      );
    return {
      outcome: live && kept ? 'allow' : !live && !kept ? 'deny' : 'partial',
      detail: notes.join(', '),
    };
  }

  async subscribeRowAsync(row) {
    const t = token();
    let c;
    try {
      c = await this.connect(row.principal);
    } catch (e) {
      return { outcome: 'deny', detail: 'could not connect: ' + shortError(e) };
    }
    let delivered = false;
    let closed = false;
    c.on('close', () => {
      if (!c.ending) closed = true;
    });
    c.on('message', (topic, payload) => {
      if (
        row.probe === null ? topic.startsWith('$SYS/') : String(payload) === t
      )
        delivered = true;
    });
    const code = await subscribe(c, row.topic);
    if (row.probe !== null)
      await this.asServiceAsync((s) => publish(s, row.probe, t, { qos: 1 }));
    await sleep(row.probe === null ? 1500 : SETTLE_MS);
    await end(c);
    const granted = typeof code === 'number' && code < 128;
    const notes = ['SUBACK ' + code, delivered ? 'delivered' : 'not delivered'];
    if (closed) notes.push('connection closed by the broker');
    return {
      outcome:
        granted && delivered
          ? 'allow'
          : !granted && !delivered
            ? 'deny'
            : 'partial',
      detail: notes.join(', '),
    };
  }

  /** Runs fn(client) on a new service account connection, then closes it */
  async asServiceAsync(fn) {
    const s = await this.connect('service');
    try {
      return await fn(s);
    } finally {
      await end(s);
    }
  }

  /** Whether a new subscriber finds payload retained on topic */
  async retainedAsync(topic, payload) {
    const c = await this.connect('service');
    let found = false;
    c.on('message', (tp, p, packet) => {
      if (packet.retain && String(p) === payload) found = true;
    });
    await subscribe(c, topic);
    await sleep(300);
    await end(c);
    return found;
  }
}

/** The granted QoS, 128 when refused, or a string when the broker failed it */
function subscribe(c, filter, qos = 1) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve('no SUBACK'), 3000);
    try {
      c.subscribe(filter, { qos }, (e, granted) => {
        clearTimeout(timer);
        if (e)
          return resolve(
            /128|Unspecified|Not authorized|denied/i.test(e.message)
              ? 128
              : shortError(e)
          );
        resolve(granted && granted[0] ? granted[0].qos : 'no grant');
      });
    } catch (e) {
      clearTimeout(timer);
      resolve(shortError(e));
    }
  });
}

/** true once sent (acknowledged at QoS 1), or the error text */
function publish(c, topic, payload, opts) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve('no acknowledgement'), 3000);
    try {
      c.publish(topic, payload, opts, (e) => {
        clearTimeout(timer);
        resolve(e ? shortError(e) : true);
      });
    } catch (e) {
      clearTimeout(timer);
      resolve(shortError(e));
    }
  });
}

const end = (c) =>
  new Promise((r) => {
    c.ending = true;
    c.end(true, {}, () => r());
  });
const shortError = (e) =>
  String(
    (e && (e.code !== undefined ? e.code + ' ' : '') + e.message) || e
  ).slice(0, 80);

module.exports = { Probe, subscribe, publish, end, SERVICE_USER, sleep, token };
