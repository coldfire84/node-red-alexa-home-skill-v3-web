'use strict';
// Seeds the test database through the web app's own code, one step per
// run (a child process of run.js, so each step loads the app's modules
// with the test stack's settings):
//   node test/broker/seed.js accounts   the service account as start-up
//                                       creates it, and the test accounts
//                                       as sign-up and verification make
//                                       them (principals.js)
//   node test/broker/seed.js awkward-accounts   the accounts whose names
//                                       sign-up refuses, made the same way
//   node test/broker/seed.js grant-candidate   the ordinary account the
//                                       admin role checks grant the role to
//   node test/broker/seed.js 0.59       the pattern documents 0.59 wrote
//                                       at start-up (acc 3, five kinds:
//                                       presence/ too, written out here
//                                       as the topic table no longer has it)
//   node test/broker/seed.js 0.60       0.60 start-up (services/broker-acls.js)
// The migrations (scripts/add-notification-topic.js, add-availability-
// topic.js, remove-presence-topic.js, narrow-broker-acls.js) are run by
// run.js as an operator runs them. Environment: the app's (MONGO_*, MQTT_USER, MQTT_PASSWORD).
const path = require('path');
const SRC = path.join(__dirname, '..', '..', 'src');
const { PRINCIPALS, GRANT_CANDIDATE } = require('./principals');

async function accountsAsync() {
  const Account = require(path.join(SRC, 'models', 'account'));
  const Topics = require(path.join(SRC, 'models', 'topics'));
  const { userTopics } = require(path.join(SRC, 'services', 'mqtt-topics'));
  const { setupServiceAccount } = require(
    path.join(SRC, 'services', 'func-services')
  );
  // The service account as app.js creates it at start-up
  const awkward = process.argv[2] === 'awkward-accounts';
  const candidate = process.argv[2] === 'grant-candidate';
  if (
    !awkward &&
    !candidate &&
    !(await setupServiceAccount(
      process.env.MQTT_USER,
      process.env.MQTT_PASSWORD
    ))
  )
    throw new Error('the service account could not be created');
  const made = [];
  const list = candidate ? [GRANT_CANDIDATE] : PRINCIPALS;
  for (const p of list) {
    if (!candidate && (p.service || p.none || Boolean(p.awkward) !== awkward))
      continue;
    made.push(p.id);
    // Sign-up (routes/default.js): Account.register with a random MQTT
    // password. The username rule there (5 to 15 lower-case letters,
    // digits and hyphens) is not applied: some principals test names it refuses
    const account = await Account.register(
      new Account({
        username: p.username,
        email: p.username.replace(/[^a-z0-9-]/gi, '_') + '@example.test',
        country: 'GB',
        region: 'Europe',
        password: 'unset',
        mqttPass: 'unset',
        active: true,
      }),
      p.password
    );
    // Verification (routes/default.js): the topics document and the MQTT
    // password from the account's salt and hash
    const found = await Account.findByUsername(account.username, true);
    const topics = new Topics({ topics: userTopics(found.username) });
    await topics.save();
    const mqttPass = 'PBKDF2$sha256$901$' + found.salt + '$' + found.hash;
    const set = {
      password: mqttPass,
      mqttPass,
      topics: topics._id,
      isVerified: true,
    };
    // The broker's superuser flag (a legacy superuser account)
    if (p.superuser) set.superuser = true;
    await Account.updateOne({ _id: found._id }, { $set: set });
    // An account's own ACL list (go-auth reads accounts.acls before the
    // pattern documents); the Account schema has no field for it
    if (p.acls)
      await Account.collection.updateOne(
        { _id: found._id },
        { $set: { acls: p.acls } }
      );
  }
  return made.join(', ');
}

async function acls059Async() {
  const { createACL } = require(path.join(SRC, 'services', 'func-services'));
  const { WIDE_PATTERN_ACLS } = require(
    path.join(SRC, 'services', 'mqtt-topics')
  );
  // 0.59 start-up: createACL(pattern), acc 3 by default
  const patterns = WIDE_PATTERN_ACLS.map((a) => a.topic).concat(
    'presence/%u/+'
  );
  for (const topic of patterns)
    if ((await createACL(topic)) == undefined)
      throw new Error('createACL failed');
  return patterns.length + ' acc 3 documents';
}

async function startup060Async() {
  const { createACL } = require(path.join(SRC, 'services', 'func-services'));
  const result = await require(
    path.join(SRC, 'services', 'broker-acls')
  ).setupAsync({ createACL });
  if (!result.required || result.availability !== 'created')
    throw new Error('0.60 start-up: ' + JSON.stringify(result));
  return JSON.stringify(result);
}

const STEPS = {
  accounts: accountsAsync,
  'awkward-accounts': accountsAsync,
  'grant-candidate': accountsAsync,
  0.59: acls059Async,
  '0.60': startup060Async,
};

async function main() {
  const step = STEPS[process.argv[2]];
  if (!step)
    throw new Error('usage: seed.js accounts|awkward-accounts|grant-candidate|0.59|0.60');
  const mongoose = require(path.join(SRC, 'models', 'mongoose'));
  require(path.join(SRC, 'loaders', 'db')).connect();
  await mongoose.connection.asPromise();
  try {
    console.log('seed ' + process.argv[2] + ': ' + (await step()));
  } finally {
    await mongoose.disconnect();
  }
}
main().catch((e) => {
  console.error('seed failed: ' + (e && e.stack));
  process.exit(1);
});
