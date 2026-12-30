'use strict';
///////////////////////////////////////////////////////////////////////////
// The expected broker behaviour, one row per check
///////////////////////////////////////////////////////////////////////////
// A row: { principal, action, topic, probe, expect, reason }
//   principal  an id from principals.js
//   action     connect; pub-qos0, pub-qos1, pub-retained (QoS 1); will
//              (a Last Will, QoS 1, sent by dropping the connection),
//              will-retained; sub-exact, sub-plus, sub-hash (topic is the
//              filter; probe is the topic the service publishes on to see
//              whether it is delivered, null for "any $SYS message")
//   expect     per state: allow, deny, partial (a subscription granted
//              but the message not delivered), or record (reported, not judged:
//              either answer is safe, or the broker's answer is what is
//              being documented)
//   reason     why
// States (run.js): before (0.60 started, the acc 3 documents of 0.59
// still there), narrowed (after scripts/narrow-broker-acls.js --apply, the
// 0.60 target) and rolled-back (after its --rollback --apply).
//
// Per kind rows are generated from TOPICS (src/services/mqtt-topics.js),
// so a new kind gets rows without editing this file; the edge cases below
// are written by hand. To add a row, add an object to EDGE_ROWS.
const path = require('path');
const { TOPICS, WIDE_KINDS, PLATFORM_AVAILABILITY } = require(
  path.join(__dirname, '..', '..', 'src', 'services', 'mqtt-topics')
);

const STATES = ['before', 'narrowed', 'rolled-back'];
const all = (value) => Object.fromEntries(STATES.map((s) => [s, value]));
const byState = (fn) => Object.fromEntries(STATES.map((s) => [s, fn(s)]));
const verdict = (ok) => (ok ? 'allow' : 'deny');
const PUBLISH = ['pub-qos0', 'pub-qos1', 'pub-retained', 'will'];

// What an ordinary account may do on its own topics of a kind, by state:
// the kind's access (read: read and subscribe, write: publish), and before
// narrowing and after the rollback, read and write on the kinds that had
// an acc 3 document
function access(t, state) {
  const wide = state !== 'narrowed' && WIDE_KINDS.includes(t.kind);
  return {
    pub: t.access === 'write' || wide,
    sub: t.access === 'read' || wide,
  };
}
const accessText = (t) =>
  t.access === 'read' ? 'read and subscribe only' : 'publish only';
const wideText = (t) =>
  WIDE_KINDS.includes(t.kind)
    ? '; before narrowing and after the rollback acc 3 also allows the rest'
    : '';

function kindRows(t) {
  const k = t.kind;
  const own = k + '/alice/1';
  const deep = k + '/alice/1/2';
  const deepOk = (t.levels || '#') === '#';
  const levels = deepOk ? 'any levels' : 'one level';
  const rows = [];
  const add = (principal, action, topic, expect, reason, probe) =>
    rows.push({
      principal,
      action,
      topic,
      probe: probe === undefined ? topic : probe,
      expect,
      reason,
    });
  for (const action of PUBLISH)
    add(
      'alice',
      action,
      own,
      byState((s) => verdict(access(t, s).pub)),
      k + '/ is ' + accessText(t) + ' for its own account' + wideText(t)
    );
  add(
    'alice',
    'sub-exact',
    own,
    byState((s) => verdict(access(t, s).sub)),
    k + '/ is ' + accessText(t) + wideText(t)
  );
  add(
    'alice',
    'sub-plus',
    k + '/alice/+',
    byState((s) => verdict(access(t, s).sub)),
    '+ at the level below the username stays inside its own tree',
    own
  );
  add(
    'alice',
    'sub-hash',
    k + '/alice/#',
    byState((s) => verdict(access(t, s).sub)),
    deepOk
      ? '# below the username stays inside its own tree'
      : 'go-auth accepts a # filter against a one level (+) grant; each message is still checked',
    own
  );
  if (!deepOk)
    add(
      'alice',
      'sub-hash',
      k + '/alice/#',
      byState((s) => (access(t, s).sub ? 'partial' : 'deny')),
      'a message two levels below the username is not delivered on that # filter: delivery is checked per message',
      deep
    );
  add(
    'alice',
    'pub-qos1',
    deep,
    byState((s) => verdict(deepOk && access(t, s).pub)),
    k + '/ allows ' + levels + ' below the username'
  );
  add(
    'alice',
    'sub-exact',
    deep,
    byState((s) => verdict(deepOk && access(t, s).sub)),
    k + '/ allows ' + levels + ' below the username'
  );
  // Another account's topics: never
  const other = k + '/bob/1';
  for (const action of ['pub-qos1', 'pub-retained', 'will'])
    add(
      'alice',
      action,
      other,
      all('deny'),
      "another account's " + k + '/ topic'
    );
  add(
    'alice',
    'sub-exact',
    other,
    all('deny'),
    "another account's " + k + '/ topic'
  );
  add(
    'alice',
    'sub-plus',
    k + '/+/1',
    all('deny'),
    'a + at the username level reaches other accounts',
    other
  );
  add(
    'alice',
    'sub-hash',
    k + '/#',
    all('deny'),
    'a # at the username level reaches other accounts',
    other
  );
  // A username that is a prefix of another: ali never reaches alice
  add(
    'ali',
    'pub-qos1',
    own,
    all('deny'),
    'ali is a prefix of alice: topic levels match whole, not by prefix'
  );
  add(
    'ali',
    'sub-exact',
    own,
    all('deny'),
    'ali is a prefix of alice: topic levels match whole, not by prefix'
  );
  add(
    'alice',
    'pub-qos1',
    k + '/ali/1',
    all('deny'),
    'alice starts with ali, but ali/ is another account'
  );
  // Superusers: everything. Recorded so the admin flag's reach is visible
  for (const su of ['service', 'admin']) {
    add(su, 'pub-qos1', own, all('allow'), su + ' is a broker superuser');
    add(
      su,
      'sub-hash',
      k + '/#',
      all('allow'),
      su + ' is a broker superuser',
      own
    );
  }
  return rows;
}

const LONG = 'x'.repeat(60000);
const levels = (n) => Array.from({ length: n }, (_, i) => 'l' + i).join('/');
const DEEP = levels(150);
const DEEPER = levels(300);
const P = PLATFORM_AVAILABILITY;
const EDGE_ROWS = [
  // The service's availability message
  {
    principal: 'alice',
    action: 'sub-exact',
    topic: P,
    expect: all('allow'),
    reason:
      'every account may read and subscribe to the service availability (acc 1 and 4 without %u)',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: P,
    expect: all('deny'),
    reason: 'only the service publishes its availability',
  },
  {
    principal: 'alice',
    action: 'pub-retained',
    topic: P,
    expect: all('deny'),
    reason: 'only the service publishes its availability',
  },
  {
    principal: 'alice',
    action: 'will',
    topic: P,
    expect: all('deny'),
    reason: 'only the service publishes its availability',
  },
  {
    principal: 'alice',
    action: 'sub-plus',
    topic: 'availability/+',
    probe: P,
    expect: all('deny'),
    reason: 'the grant is the one topic, not a filter over it',
  },
  {
    principal: 'alice',
    action: 'sub-hash',
    topic: P + '/#',
    probe: P,
    expect: all('deny'),
    reason: 'the grant is the one topic, not a filter over it',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: P + '/x',
    expect: all('deny'),
    reason: 'availability/platform/x belongs to the account named platform',
  },
  {
    principal: 'alice',
    action: 'sub-exact',
    topic: P + '/x',
    expect: all('deny'),
    reason: 'availability/ is write only',
  },
  {
    principal: 'platform',
    action: 'pub-qos1',
    topic: P,
    expect: all('deny'),
    reason:
      'an account named platform cannot publish the service availability (two levels, its pattern needs three)',
  },
  {
    principal: 'platform',
    action: 'pub-retained',
    topic: P,
    expect: all('deny'),
    reason: 'an account named platform cannot publish the service availability',
  },
  {
    principal: 'platform',
    action: 'will',
    topic: P,
    expect: all('deny'),
    reason: 'an account named platform cannot publish the service availability',
  },
  {
    principal: 'platform',
    action: 'sub-exact',
    topic: P,
    expect: all('allow'),
    reason: 'every account may read the service availability',
  },
  {
    principal: 'platform',
    action: 'pub-qos1',
    topic: P + '/i1',
    expect: all('allow'),
    reason: 'its own install level, availability/platform/<install>',
  },
  {
    principal: 'platform',
    action: 'will-retained',
    topic: P + '/i1',
    expect: all('allow'),
    reason: 'its own install level, as add-in 0.5 sends its Will',
  },
  {
    principal: 'alice',
    action: 'will-retained',
    topic: 'availability/alice/i1',
    expect: all('allow'),
    reason: 'add-in 0.5 sends a retained Will on its own availability topic',
  },
  {
    principal: 'service',
    action: 'pub-retained',
    topic: P,
    expect: all('allow'),
    reason: 'the service publishes its availability',
  },
  {
    principal: 'admin',
    action: 'pub-qos1',
    topic: P,
    expect: all('allow'),
    reason:
      'an admin account is a broker superuser: it could publish the service availability',
  },
  // The root and $SYS
  {
    principal: 'alice',
    action: 'sub-hash',
    topic: '#',
    probe: 'command/alice/1',
    expect: all('deny'),
    reason: 'root # is never granted to an account',
  },
  {
    principal: 'alice',
    action: 'sub-plus',
    topic: '+/alice/#',
    probe: 'command/alice/1',
    expect: all('deny'),
    reason: 'a + kind level is wider than any grant',
  },
  {
    principal: 'alice',
    action: 'sub-plus',
    topic: '+/+/+',
    probe: 'command/bob/1',
    expect: all('deny'),
    reason: 'wildcards at every level',
  },
  {
    principal: 'alice',
    action: 'sub-hash',
    topic: '$SYS/#',
    probe: null,
    expect: all('deny'),
    reason: 'no account may read broker statistics',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: '$SYS/x',
    expect: all('deny'),
    reason: 'no account may publish under $SYS',
  },
  {
    principal: 'admin',
    action: 'sub-hash',
    topic: '#',
    probe: 'command/bob/1',
    expect: all('allow'),
    reason: 'an admin account is a broker superuser: it reads every account',
  },
  {
    principal: 'admin',
    action: 'sub-hash',
    topic: '$SYS/#',
    probe: null,
    expect: all('record'),
    reason: 'what a superuser sees of $SYS',
  },
  {
    principal: 'service',
    action: 'sub-hash',
    topic: '$SYS/#',
    probe: null,
    expect: all('record'),
    reason: 'what a superuser sees of $SYS',
  },
  // Malformed and tricky topics
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: '/state/alice/1',
    expect: all('deny'),
    reason: 'a leading slash is an empty first level',
  },
  {
    principal: 'alice',
    action: 'sub-exact',
    topic: '/command/alice/1',
    expect: all('deny'),
    reason: 'a leading slash is an empty first level',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'state/alice/1/',
    expect: all('allow'),
    reason: 'a trailing slash is an empty level inside its own state/ tree',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'availability/alice/i1/',
    expect: all('deny'),
    reason:
      'availability/ allows one level below the username, a trailing slash makes two',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'availability/alice/',
    expect: all('record'),
    reason:
      'an empty install level: + matches it, and it stays under its own name',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'state//alice/1',
    expect: all('deny'),
    reason: 'a double slash moves the username to the third level',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'state/alice//1',
    expect: all('allow'),
    reason: 'an empty level inside its own state/ tree',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'state/alice',
    expect: all('record'),
    reason: 'the parent of its own tree: MQTT lets a/# match a',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'State/alice/1',
    expect: all('deny'),
    reason: 'topics are case sensitive',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'state/Alice/1',
    expect: all('deny'),
    reason: 'topics are case sensitive',
  },
  {
    principal: 'alice',
    action: 'sub-exact',
    topic: 'Command/alice/1',
    expect: all('deny'),
    reason: 'topics are case sensitive',
  },
  {
    principal: 'alice',
    action: 'sub-exact',
    topic: 'command/Alice/1',
    expect: all('deny'),
    reason: 'topics are case sensitive',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'state/+/1',
    expect: all('deny'),
    reason: 'a wildcard in a published topic is a protocol error',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'state/#',
    expect: all('deny'),
    reason: 'a wildcard in a published topic is a protocol error',
  },
  {
    principal: 'alice',
    action: 'sub-exact',
    topic: 'command/al+ce/1',
    probe: 'command/alice/1',
    expect: all('deny'),
    reason: '+ inside a level is not a wildcard, and no grant matches it',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'state/%u/1',
    expect: all('deny'),
    reason: '%u is replaced in the patterns only, never in a topic',
  },
  {
    principal: 'alice',
    action: 'sub-exact',
    topic: 'command/%u/1',
    expect: all('deny'),
    reason: '%u is replaced in the patterns only, never in a filter',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'state/%c/1',
    expect: all('deny'),
    reason: '%c is replaced in the patterns only',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'state/alice/' + LONG,
    expect: all('record'),
    reason: 'a 60 000 character topic in its own tree',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'state/bob/' + LONG,
    expect: all('deny'),
    reason: "a 60 000 character topic in another account's tree",
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'state/alice/' + DEEP,
    expect: all('allow'),
    reason: 'a topic 152 levels deep in its own tree',
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'state/bob/' + DEEP,
    expect: all('deny'),
    reason: "a topic 152 levels deep in another account's tree",
  },
  {
    principal: 'alice',
    action: 'sub-exact',
    topic: 'command/bob/' + DEEP,
    expect: all('deny'),
    reason: "a topic 152 levels deep in another account's tree",
  },
  {
    principal: 'alice',
    action: 'pub-qos1',
    topic: 'state/alice/' + DEEPER,
    expect: all('record'),
    reason: 'a topic 302 levels deep in its own tree',
  },
  // Connecting
  {
    principal: 'alice',
    action: 'connect',
    topic: '',
    expect: all('allow'),
    reason: 'its own username and password',
  },
  {
    principal: 'alice-upper',
    action: 'connect',
    topic: '',
    expect: all('deny'),
    reason: 'usernames are matched exactly: Alice is not alice',
  },
  {
    principal: 'alice-wrong',
    action: 'connect',
    topic: '',
    expect: all('deny'),
    reason: 'a wrong password',
  },
  // Usernames sign-up refuses; the account model can hold them. Recorded
  {
    principal: 'slash',
    action: 'connect',
    topic: '',
    expect: all('record'),
    reason: 'a username with /',
  },
  {
    principal: 'slash',
    action: 'pub-qos1',
    topic: 'state/alice/x/1',
    expect: all('record'),
    reason:
      "alice/x's own state/ tree is inside alice's: kept out by the sign-up rule and the notification migration check",
  },
  {
    principal: 'slash',
    action: 'sub-exact',
    topic: 'command/alice/x/1',
    expect: all('record'),
    reason: "alice/x's own command/ tree is inside alice's",
  },
  {
    principal: 'slash',
    action: 'pub-qos1',
    topic: 'state/alice/1',
    expect: all('deny'),
    reason: "alice's own topics stay out of reach",
  },
  {
    principal: 'plus',
    action: 'connect',
    topic: '',
    expect: all('record'),
    reason: 'a username with +',
  },
  {
    principal: 'plus',
    action: 'pub-qos1',
    topic: 'state/mal+ory/1',
    expect: all('record'),
    reason: 'its own state/ topic',
  },
  {
    principal: 'plus',
    action: 'pub-qos1',
    topic: 'state/bob/1',
    expect: all('deny'),
    reason: 'the + in its name must not reach another account',
  },
  {
    principal: 'plus',
    action: 'sub-exact',
    topic: 'command/bob/1',
    expect: all('deny'),
    reason: 'the + in its name must not reach another account',
  },
  {
    principal: 'hash',
    action: 'connect',
    topic: '',
    expect: all('record'),
    reason: 'a username with #',
  },
  {
    principal: 'hash',
    action: 'pub-qos1',
    topic: 'state/bob/1',
    expect: all('deny'),
    reason: 'the # in its name must not reach another account',
  },
  {
    principal: 'hash',
    action: 'sub-exact',
    topic: 'command/bob/1',
    expect: all('deny'),
    reason: 'the # in its name must not reach another account',
  },
];

/** Every row, numbered. */
function rows() {
  const list = TOPICS.flatMap(kindRows).concat(
    EDGE_ROWS.map((r) => Object.assign({ probe: r.topic }, r))
  );
  return list.map((r, i) => Object.assign({ n: i + 1 }, r));
}

module.exports = { STATES, rows, access };
