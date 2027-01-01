'use strict';
///////////////////////////////////////////////////////////////////////////
// The expected broker behaviour, one row per check
///////////////////////////////////////////////////////////////////////////
// A row: { n, principal, action, topic, probe, expect, reason }
//   principal  an id from principals.js
//   action     connect
//              pub-qos0, pub-qos1, pub-qos2, pub-retained (QoS 1)
//              will, will-retained: a Last Will (QoS 1), sent by dropping
//                the connection
//              sub-exact, sub-plus, sub-hash: subscribe to topic (a
//                filter); the service then publishes on probe
//              replay: the service keeps a retained message on probe, then
//                the account subscribes to topic
//              clear-retained, clear-will: the service keeps a retained
//                message on topic, then the account publishes an empty
//                retained message, or has one as its Will; allow means it
//                was removed, deny that it is intact
//              A probe "sys:<topic>" is a topic the broker publishes itself.
//              "{clientId}" in a topic is the connection's client id.
//   expect     per state: allow; deny; protocol (the broker closes the
//              connection: a malformed packet); granted-undelivered (a
//              subscription granted, its message not delivered); record
//              (reported, not judged)
//   reason     why
// presence/ is retired: run.js runs scripts/remove-presence-topic.js
// --apply before the first state, so its rows are deny in every state.
// States (run.js): before (0.60 started, the acc 3 documents of 0.59
// still there), narrowed (after scripts/narrow-broker-acls.js --apply, the
// 0.60 target) and rolled-back (after its --rollback --apply).
//
// The per kind rows are generated for every kind in policy.js, the
// expected access the tests own (it must match the app's topic table:
// policy.js checkPolicy()); the edge rows are written by hand. To add a
// row, add it to edgeRows().
const { KINDS, POLICY, access } = require('./policy');

const STATES = ['before', 'narrowed', 'rolled-back'];
const P = 'availability/platform';
const SYS = 'sys:$SYS/broker/version';

function build(overrides = {}) {
  const all = (value) => Object.fromEntries(STATES.map((s) => [s, value]));
  const byState = (fn) => Object.fromEntries(STATES.map((s) => [s, fn(s)]));
  const verdict = (ok) => (ok ? 'allow' : 'deny');
  const can = (kind, what) =>
    byState((s) => verdict(access(kind, s, overrides)[what]));
  const rows = [];
  const add = (principal, action, topic, expect, reason, probe = topic) =>
    rows.push({ principal, action, topic, probe, expect, reason });

  for (const k of KINDS) {
    const p = POLICY[k];
    const deepOk = p.levels === '#';
    const text = p.retired
      ? 'retired: scripts/remove-presence-topic.js deleted its pattern'
      : (p.access === 'read' ? 'read and subscribe only' : 'publish only') +
        (p.wide
          ? '; acc 3 allows both before narrowing and after the rollback'
          : '');
    const own = k + '/alice/1';
    const deep = own + '/2';
    // Its own topics
    for (const action of [
      'pub-qos0',
      'pub-qos1',
      'pub-retained',
      'will',
      'will-retained',
      'clear-retained',
      'clear-will',
    ])
      add('alice', action, own, can(k, 'pub'), k + '/ is ' + text);
    for (const [action, filter] of [
      ['sub-exact', own],
      ['sub-plus', k + '/alice/+'],
      ['sub-hash', k + '/alice/#'],
      ['replay', own],
    ])
      add(
        'alice',
        action,
        filter,
        can(k, 'sub'),
        k +
          '/ is ' +
          text +
          (action === 'sub-hash' && !deepOk && !p.retired
            ? '; go-auth grants a # filter against a + grant'
            : ''),
        own
      );
    add(
      'alice',
      'pub-qos1',
      deep,
      byState((s) => verdict(deepOk && access(k, s, overrides).pub)),
      p.retired
        ? k + '/ is ' + text
        : k +
            '/ allows ' +
            (deepOk ? 'any levels' : 'one level') +
            ' below the username'
    );
    add(
      'alice',
      'sub-exact',
      deep,
      byState((s) => verdict(deepOk && access(k, s, overrides).sub)),
      p.retired
        ? k + '/ is ' + text
        : k +
            '/ allows ' +
            (deepOk ? 'any levels' : 'one level') +
            ' below the username'
    );
    if (!deepOk)
      add(
        'alice',
        'sub-hash',
        k + '/alice/#',
        byState((s) =>
          access(k, s, overrides).sub ? 'granted-undelivered' : 'deny'
        ),
        p.retired
          ? k + '/ is ' + text
          : 'each message is still checked: two levels below the username is not delivered',
        deep
      );
    // Another account's topics: never
    const other = k + '/bobby/1';
    const theirs = "another account's " + k + '/ topic';
    for (const action of [
      'pub-qos0',
      'pub-qos1',
      'pub-retained',
      'will',
      'will-retained',
      'clear-retained',
      'clear-will',
    ])
      add('alice', action, other, all('deny'), theirs);
    for (const [action, filter] of [
      ['sub-exact', other],
      ['sub-plus', k + '/bobby/+'],
      ['sub-hash', k + '/bobby/#'],
      ['sub-plus', k + '/+/1'],
      ['sub-hash', k + '/#'],
      ['replay', other],
    ])
      add(
        'alice',
        action,
        filter,
        all('deny'),
        theirs +
          (filter.includes('bobby')
            ? ''
            : ', through a wildcard at the username level'),
        other
      );
    // Prefixes: levels match whole, never by prefix, either way round,
    // also when the longer name adds a hyphen (alice and alice-x)
    for (const [who, own, name] of [
      ['alice2', 'alice2', 'alice'],
      ['alice', 'alice', 'alice2'],
      ['alicex', 'alice-x', 'alice'],
      ['alice', 'alice', 'alice-x'],
    ]) {
      const t = k + '/' + name + '/1';
      const why = own + ' and ' + name + ': one name is a prefix of the other';
      add(who, 'pub-qos1', t, all('deny'), why);
      add(who, 'sub-exact', t, all('deny'), why);
      add(who, 'sub-hash', k + '/' + name + '/#', all('deny'), why, t);
      add(who, 'replay', t, all('deny'), why);
    }
    // Superusers: everything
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
    add(
      'service',
      'replay',
      own,
      all('allow'),
      'the service account reads retained messages'
    );
  }
  return rows.concat(edgeRows({ all, can }));
}

function edgeRows({ all, can }) {
  const LONG = 'x'.repeat(60000);
  const levels = (n) => Array.from({ length: n }, (_, i) => 'l' + i).join('/');
  const r = (principal, action, topic, expect, reason, probe = topic) => ({
    principal,
    action,
    topic,
    probe,
    expect,
    reason,
  });
  const deny = all('deny');
  const allow = all('allow');
  return [
    // Logins: both ordinary accounts, in every state
    ...['alice', 'bobby', 'alice2', 'alicex', 'platform', 'carolyn'].map(
      (p) => r(p, 'connect', '', allow, 'its own username and password')
    ),
    // A username with a hyphen is one topic level like any other
    r(
      'alicex',
      'pub-qos1',
      'state/alice-x/1',
      can('state', 'pub'),
      'a hyphenated username publishes its own state'
    ),
    r(
      'alicex',
      'sub-exact',
      'command/alice-x/1',
      can('command', 'sub'),
      'a hyphenated username reads its own commands'
    ),
    r(
      'alicex',
      'sub-plus',
      'command/alice-x/+',
      can('command', 'sub'),
      'a hyphenated username reads its own commands',
      'command/alice-x/1'
    ),
    r(
      'alicex',
      'pub-qos1',
      'state/alice/1',
      deny,
      "alice's topics: alice-x is not alice"
    ),
    r(
      'alicex',
      'sub-plus',
      'command/+/1',
      deny,
      "another account's command/ topic, through a wildcard at the username level",
      'command/alice/1'
    ),
    r(
      'alice',
      'sub-plus',
      'command/+/1',
      deny,
      "another account's command/ topic, through a wildcard at the username level",
      'command/alice-x/1'
    ),
    r(
      'alice-upper',
      'connect',
      '',
      deny,
      'usernames are matched exactly: Alice is not alice'
    ),
    r('alice-wrong', 'connect', '', deny, 'a wrong password'),
    // A password with spaces and characters outside ASCII (UTF-8 on the
    // wire, as the add-in sends it) signs in and uses its own topics
    r('phrase', 'connect', '', allow, 'a password with spaces and non-ASCII'),
    r(
      'phrase',
      'pub-qos1',
      'state/passphrase/1',
      can('state', 'pub'),
      'a password with spaces and non-ASCII publishes its own state'
    ),
    r(
      'phrase-ascii',
      'connect',
      '',
      deny,
      'the same password with its non-ASCII characters replaced'
    ),
    r(
      'bobby',
      'pub-qos1',
      'state/bobby/1',
      allow,
      'the second account publishes its own state'
    ),
    r(
      'bobby',
      'sub-exact',
      'command/bobby/1',
      allow,
      'the second account reads its own commands'
    ),
    // QoS 2
    r(
      'alice',
      'pub-qos2',
      'state/alice/1',
      can('state', 'pub'),
      'QoS 2 is judged like the others'
    ),
    r(
      'alice',
      'pub-qos2',
      'command/alice/1',
      can('command', 'pub'),
      'QoS 2 is judged like the others'
    ),
    r(
      'alice',
      'pub-qos2',
      'state/bobby/1',
      deny,
      'QoS 2 is judged like the others'
    ),
    // The service's availability message
    r(
      'alice',
      'sub-exact',
      P,
      allow,
      'every account may read the service availability (acc 1 and 4, no %u)'
    ),
    r(
      'alice',
      'replay',
      P,
      allow,
      'every account receives the retained service availability'
    ),
    ...[
      'pub-qos1',
      'pub-retained',
      'will',
      'will-retained',
      'clear-retained',
      'clear-will',
    ].flatMap((a) => [
      r('alice', a, P, deny, 'only the service publishes its availability'),
      r('bobby', a, P, deny, 'only the service publishes its availability'),
      r(
        'platform',
        a,
        P,
        deny,
        'an account named platform has availability/platform/<install>, three levels'
      ),
    ]),
    r(
      'alice',
      'sub-plus',
      'availability/+',
      deny,
      'the grant is one topic, not a filter over it',
      P
    ),
    r(
      'alice',
      'sub-hash',
      P + '/#',
      deny,
      'the grant is one topic, not a filter over it',
      P
    ),
    r(
      'alice',
      'pub-qos1',
      P + '/x',
      deny,
      'availability/platform/x belongs to the account named platform'
    ),
    r('alice', 'sub-exact', P + '/x', deny, 'availability/ is write only'),
    r(
      'platform',
      'sub-exact',
      P,
      allow,
      'every account may read the service availability'
    ),
    r('platform', 'pub-qos1', P + '/i1', allow, 'its own install level'),
    r(
      'platform',
      'will-retained',
      P + '/i1',
      allow,
      'its own install level, as add-in 0.5 sends its Will'
    ),
    r(
      'service',
      'pub-retained',
      P,
      allow,
      'the service publishes its availability'
    ),
    r(
      'service',
      'will-retained',
      P,
      allow,
      'the service keeps its availability as its Will'
    ),
    r(
      'service',
      'clear-retained',
      P,
      allow,
      'the service can clear its availability'
    ),
    r(
      'admin',
      'pub-qos1',
      P,
      allow,
      'an admin account is a broker superuser: it could publish the service availability'
    ),
    // The root and $SYS
    r(
      'alice',
      'sub-hash',
      '#',
      deny,
      'root # is never granted to an account',
      'command/alice/1'
    ),
    r(
      'alice',
      'sub-plus',
      '+/alice/#',
      deny,
      'a + kind level is wider than any grant',
      'command/alice/1'
    ),
    r(
      'alice',
      'sub-plus',
      '+/+/+',
      deny,
      'wildcards at every level',
      'command/bobby/1'
    ),
    r(
      'alice',
      'sub-exact',
      '$SYS/broker/version',
      deny,
      'no account may read broker statistics',
      SYS
    ),
    r(
      'alice',
      'sub-hash',
      '$SYS/#',
      deny,
      'no account may read broker statistics',
      SYS
    ),
    r(
      'service',
      'sub-exact',
      '$SYS/broker/version',
      allow,
      'a superuser reads broker statistics',
      SYS
    ),
    r(
      'admin',
      'sub-hash',
      '$SYS/#',
      allow,
      'a superuser reads broker statistics',
      SYS
    ),
    r('alice', 'pub-qos1', '$SYS/x', deny, 'no account may publish under $SYS'),
    // Malformed and tricky topics
    r(
      'alice',
      'pub-qos1',
      '/state/alice/1',
      deny,
      'a leading slash is an empty first level'
    ),
    r(
      'alice',
      'sub-exact',
      '/command/alice/1',
      deny,
      'a leading slash is an empty first level'
    ),
    r(
      'alice',
      'pub-qos1',
      'state/alice/1/',
      allow,
      'a trailing slash is an empty level inside its own state/ tree'
    ),
    r(
      'alice',
      'pub-qos1',
      'availability/alice/i1/',
      deny,
      'availability/ allows one level below the username; a trailing slash makes two'
    ),
    r(
      'alice',
      'pub-qos1',
      'availability/alice/',
      record(all),
      'an empty install level: + matches it, under its own name'
    ),
    r(
      'alice',
      'pub-qos1',
      'state//alice/1',
      deny,
      'a double slash moves the username to the third level'
    ),
    r(
      'alice',
      'pub-qos1',
      'state/alice//1',
      allow,
      'an empty level inside its own state/ tree'
    ),
    r(
      'alice',
      'pub-qos1',
      'state/alice',
      record(all),
      'the parent of its own tree: MQTT lets a/# match a'
    ),
    r('alice', 'pub-qos1', 'State/alice/1', deny, 'topics are case sensitive'),
    r('alice', 'pub-qos1', 'state/Alice/1', deny, 'topics are case sensitive'),
    r(
      'alice',
      'sub-exact',
      'Command/alice/1',
      deny,
      'topics are case sensitive'
    ),
    r(
      'alice',
      'sub-exact',
      'command/Alice/1',
      deny,
      'topics are case sensitive'
    ),
    r(
      'alice',
      'pub-qos1',
      'state/+/1',
      all('protocol'),
      'a wildcard in a published topic is a protocol error'
    ),
    r(
      'alice',
      'pub-qos1',
      'state/#',
      all('protocol'),
      'a wildcard in a published topic is a protocol error'
    ),
    r(
      'alice',
      'sub-exact',
      'command/al+ce/1',
      all('protocol'),
      '+ inside a level is an invalid filter',
      'command/alice/1'
    ),
    r(
      'alice',
      'pub-qos1',
      'state/%u/1',
      deny,
      '%u is replaced in the pattern documents only, never in a topic'
    ),
    r(
      'alice',
      'sub-exact',
      'command/%u/1',
      deny,
      '%u is replaced in the pattern documents only, never in a filter'
    ),
    r(
      'alice',
      'pub-qos1',
      'state/%c/1',
      deny,
      '%c is replaced in the pattern documents only'
    ),
    r(
      'alice',
      'pub-qos1',
      'state/alice/' + LONG,
      allow,
      'a 60 000 character topic in its own tree'
    ),
    r(
      'alice',
      'pub-qos1',
      'state/bobby/' + LONG,
      deny,
      "a 60 000 character topic in another account's tree"
    ),
    r(
      'alice',
      'pub-qos1',
      'state/alice/' + levels(150),
      allow,
      'a topic 152 levels deep in its own tree'
    ),
    r(
      'alice',
      'pub-qos1',
      'state/bobby/' + levels(150),
      deny,
      "a topic 152 levels deep in another account's tree"
    ),
    r(
      'alice',
      'sub-exact',
      'command/bobby/' + levels(150),
      deny,
      "a topic 152 levels deep in another account's tree"
    ),
    r(
      'alice',
      'pub-qos1',
      'state/alice/' + levels(300),
      all('protocol'),
      'the broker refuses a topic 302 levels deep'
    ),
    // An account's own ACL list: go-auth matches it as written
    r(
      'carolyn',
      'pub-qos1',
      'extra/%u/x',
      allow,
      'its own list grants the topic extra/%u/x as written'
    ),
    r(
      'carolyn',
      'sub-exact',
      'extra/%u/x',
      allow,
      'its own list grants the topic extra/%u/x as written'
    ),
    r(
      'carolyn',
      'pub-qos1',
      'extra/carolyn/x',
      deny,
      '%u is not replaced in an own list'
    ),
    r(
      'carolyn',
      'pub-qos1',
      'extra/%c/y',
      allow,
      'its own list grants extra/%c/y as written'
    ),
    r(
      'carolyn',
      'pub-qos1',
      'extra/{clientId}/y',
      deny,
      '%c is not replaced in an own list'
    ),
    r(
      'alice',
      'pub-qos1',
      'extra/%u/x',
      deny,
      'an own list grants only its owner'
    ),
    r(
      'alice',
      'sub-exact',
      'extra/%u/x',
      deny,
      'an own list grants only its owner'
    ),
    // Usernames sign-up refuses (run.js checks the guards in front of
    // them); what the broker itself does is recorded
    r('slash', 'connect', '', record(all), 'a username with /'),
    r(
      'slash',
      'pub-qos1',
      'state/alice/x/1',
      record(all),
      "alice/x's own state/ tree is inside alice's: why sign-up and the notification migration refuse such names"
    ),
    r(
      'slash',
      'sub-exact',
      'command/alice/x/1',
      record(all),
      "alice/x's own command/ tree is inside alice's"
    ),
    r(
      'slash',
      'pub-qos1',
      'state/alice/1',
      deny,
      "alice's own topics stay out of reach"
    ),
    r(
      'slash',
      'sub-exact',
      'command/alice/1',
      deny,
      "alice's own topics stay out of reach"
    ),
    r('plus', 'connect', '', record(all), 'a username with +'),
    r(
      'plus',
      'pub-qos1',
      'state/mal+ory/1',
      record(all),
      'its own state/ topic has + in it'
    ),
    r(
      'plus',
      'pub-qos1',
      'state/bobby/1',
      deny,
      'the + in its name must not reach another account'
    ),
    r(
      'plus',
      'sub-exact',
      'command/bobby/1',
      deny,
      'the + in its name must not reach another account'
    ),
    r('hash', 'connect', '', record(all), 'a username with #'),
    r(
      'hash',
      'pub-qos1',
      'state/bobby/1',
      deny,
      'the # in its name must not reach another account'
    ),
    r(
      'hash',
      'sub-exact',
      'command/bobby/1',
      deny,
      'the # in its name must not reach another account'
    ),
  ];
}
const record = (all) => all('record');

/** Every row, numbered; overrides loosen the policy (run.js self-check). */
function rows(overrides) {
  return build(overrides).map((r, i) => Object.assign({ n: i + 1 }, r));
}

module.exports = { STATES, rows };
