'use strict';
// The access the tests expect accounts to have, per topic kind: written
// here by hand, not read from src/services/mqtt-topics.js, which is what
// the app writes the ACL documents from. If the two drift apart (a kind
// added, its access or its levels changed), checkPolicy() says so and the
// run stops, so a change to the topic table cannot move the documents and
// the expected results together without this file being changed on
// purpose too. test/features/28-broker-policy-table.test.js runs the same
// check in npm test.
//   access  read (read and subscribe) or write (publish only)
//   levels  '#' any levels below the username, '+' exactly one
//   wide    had a read and write (acc 3) document before 0.60, so before
//           narrowing and after the rollback it allows both
//   retired no longer in TOPICS: start-up does not write it, and
//           scripts/remove-presence-topic.js has deleted what older
//           releases wrote, so accounts may do nothing on it in any state
const POLICY = {
  command: { access: 'read', levels: '#', wide: true },
  state: { access: 'write', levels: '#', wide: true },
  response: { access: 'write', levels: '#', wide: true },
  message: { access: 'read', levels: '#', wide: true },
  presence: { retired: true, levels: '+' },
  notification: { access: 'read', levels: '#', wide: false },
  availability: { access: 'write', levels: '+', wide: false },
};
const KINDS = Object.keys(POLICY);

/**
 * What an ordinary account may do on its own topics of kind in state
 * (before, narrowed, rolled-back): { pub, sub }. overrides: { kind: {
 * pub, sub } } for the self-check's loosened rules.
 */
function access(kind, state, overrides = {}) {
  const p = POLICY[kind];
  if (p.retired)
    return Object.assign({ pub: false, sub: false }, overrides[kind] || {});
  const wide = state !== 'narrowed' && p.wide;
  const base = {
    pub: p.access === 'write' || wide,
    sub: p.access === 'read' || wide,
  };
  return Object.assign(base, overrides[kind] || {});
}

/** The differences between POLICY and the app's topic table, [] if none. */
function checkPolicy(topics) {
  const problems = [];
  const shipped = topics.TOPICS.map((t) => t.kind);
  for (const kind of shipped)
    if (!POLICY[kind])
      problems.push(kind + ' is in TOPICS but not in test/broker/policy.js');
  for (const kind of KINDS) {
    if (POLICY[kind].retired && shipped.includes(kind))
      problems.push(
        kind + ' is retired in test/broker/policy.js but in TOPICS'
      );
    if (POLICY[kind].retired && topics.WIDE_KINDS.includes(kind))
      problems.push(
        kind + ' is retired in test/broker/policy.js but in WIDE_KINDS'
      );
    if (!POLICY[kind].retired && !shipped.includes(kind))
      problems.push(kind + ' is in test/broker/policy.js but not in TOPICS');
  }
  for (const t of topics.TOPICS) {
    const p = POLICY[t.kind];
    if (!p) continue;
    if (p.access !== t.access)
      problems.push(
        t.kind + ': access ' + t.access + ' in TOPICS, ' + p.access + ' here'
      );
    if (p.levels !== (t.levels || '#'))
      problems.push(
        t.kind +
          ': levels ' +
          (t.levels || '#') +
          ' in TOPICS, ' +
          p.levels +
          ' here'
      );
    if (p.wide !== topics.WIDE_KINDS.includes(t.kind))
      problems.push(t.kind + ': WIDE_KINDS differs');
  }
  return problems;
}

module.exports = { POLICY, KINDS, access, checkPolicy };
