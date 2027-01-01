'use strict';
///////////////////////////////////////////////////////////////////////////
// The personal-data registry: every place the service keeps data about a
// person, and for each one how it is exported, how it is deleted, or why it
// is kept (docs/decisions/0004-personal-data-registry.md).
//
// Used by:
//   - account-deletion.js: one deletion for My Account, the unused-account
//     task and Admin, Data requests. It runs the stores' remove functions
//     in order: stage 'before' (the broker messages, while the account
//     record is still there), stage 'records' (twice: before and after
//     the account record is removed). The account record itself is
//     removed by account-deletion.js, guarded by the deletion's mark.
//   - account-export.js: the export header names what is kept elsewhere
//     or not exported, from notExported() and OUTSIDE.
//   - data-requests.js: the counts shown before a deletion (count).
//
// A store: name; label (Admin page); collections (MongoDB, for the
// coverage test); exported (sections of the export) or notExported (why
// not); and either stage, remove(account, { again }) and count(account),
// or kept (why it is kept and for how long).
// remove() is called with the account as read just before the deletion
// (FIELDS). It must be safe to repeat, and must not depend on the account
// record still existing on the second pass.
//
// test/features/29-personal-data-registry.test.js fails when a Mongoose
// model, or a collection named in src/, is not in STORES or NO_PERSONAL_DATA.
///////////////////////////////////////////////////////////////////////////
const Account = require('../models/account');
const Devices = require('../models/devices');
const Topics = require('../models/topics');
const VerifyEmail = require('../models/verifyEmail');
const LostPassword = require('../models/lostPassword');
const oauthModels = require('../models/oauth');
const alexaAuth = require('../models/alexa-auth');
const { CASE_INSENSITIVE } = require('./account-indexes');
const MailAdmission = require('../models/mail-admission');
const MailMessage = require('../models/mail-message');
const MailSuppression = require('../models/mail-suppression');
const Signup = require('../models/signup');
const DeletionNotice = require('../models/deletion-notice');
const PinAttempt = require('../models/pin-attempt');

// Loaded when first used: these load the MQTT client and mail settings,
// which scripts that only read the registry do not need
const lazy = (path) => () => require(path);
const alexaGateway = lazy('./alexa-gateway');
const devicesRevision = lazy('./devices-revision');
const notify = lazy('./notify');
const nodeRedClients = lazy('./node-red-clients');
const sessions = lazy('./sessions');
const stateMessages = lazy('./state-messages');
const fastAnswers = lazy('./fast-answers');
const staleDevices = lazy('./stale-devices');
const activity = lazy('./activity');
const recentCommands = lazy('./recent-commands');
const bridges = lazy('./bridges');
const accountMail = lazy('./account-mail');
const lockPin = lazy('./lock-pin');

// What remove() and count() read from the account
const FIELDS = 'username email emailChange topics superuser admin type deleting';

// The account's addresses: its email and a previous one still held
const addressesOf = (account) =>
  [account.email, account.emailChange && account.emailChange.previous].filter(
    (a) => typeof a === 'string' && a !== ''
  );
// The keyed hashes of its own addresses. An address another account also
// holds (older accounts may share one in another letter case) is left
// out, so its limits stay in place
async function ownKeysAsync(account) {
  const own = [];
  for (const address of addressesOf(account)) {
    const shared = await Account.exists({
      _id: { $ne: account._id },
      $or: [{ email: address }, { 'emailChange.previous': address }],
    }).collation(CASE_INSENSITIVE);
    if (!shared) own.push(accountMail().keyOf(address));
  }
  return own;
}
// Its per-address limit records (models/mail-admission.js: the key and
// the day), and the send records of 0.64, which expire within a day
async function admissionsOfAsync(account) {
  const keys = await ownKeysAsync(account);
  return keys.length
    ? { _id: { $regex: '^(' + keys.join('|') + ')\\|' } }
    : { _id: { $in: [] } };
}
const LEGACY_SENDS = 'mailsends';
async function legacySendsOfAsync(account) {
  return { address: { $in: await ownKeysAsync(account) } };
}
// Its emails still queued: by account, or to one of its addresses
function queuedOf(account) {
  return {
    state: { $in: ['queued', 'sending'] },
    $or: [{ account: account._id }, { to: { $in: addressesOf(account) } }],
  };
}
// The deletion was asked for (My Account, Admin), not made by the
// unused-account task, which keeps the address to confirm it
const onRequest = (options) =>
  Boolean(options && options.requested && options.requested !== 'inactive');

const hasUsername = (account) =>
  typeof account.username === 'string' && account.username !== '';
const byUser = (account) => ({ user: account._id });

const STORES = [
  {
    name: 'account',
    label: 'Account',
    collections: ['accounts'],
    holds:
      'Username, email address, previous address while a change is unverified, country, region, language, dates, last-used days, add-in version group, unused-account warnings, admin role, running totals of commands and state updates, password hash and MQTT password',
    exported: ['account', 'lastSeen', 'deletionWarning', 'lifetime'],
    // Removed by account-deletion.js, last, while it carries the mark
    stage: 'account',
    count: async () => 1,
  },
  {
    name: 'notification',
    label: 'Node-RED notification on the MQTT broker',
    collections: [],
    holds: 'The device-list revision, retained for the add-in',
    notExported: 'It holds a number only.',
    stage: 'before',
    // Drops a pending send and clears the retained message (notify.js)
    remove: (account) => notify().accountDeletedAsync(account),
    count: async () => null,
  },
  {
    name: 'availability',
    label: 'Add-in availability on the MQTT broker',
    collections: [],
    holds:
      'One retained message per connected add-in install, with its version and device count',
    notExported: 'The version group is exported with the account.',
    stage: 'before',
    remove: (account) => nodeRedClients().clearAccountAsync(account.username),
    count: async (account) =>
      nodeRedClients().installTopics(account.username).length,
  },
  {
    name: 'caches',
    label: 'Cached state in the web app',
    collections: [],
    holds:
      "The last state of the account's devices, whether its Node-RED is online and answering, and for an hour the device ids Alexa asked for that the account no longer has, kept in memory",
    notExported: 'The same state is exported with the devices.',
    stage: 'before',
    remove: async (account) => {
      if (!hasUsername(account)) return;
      stateMessages().forgetAccount(account.username);
      fastAnswers().forgetAccount(account.username);
      staleDevices().forget(account._id);
    },
  },
  {
    name: 'activityPending',
    label: 'Account history not yet written',
    collections: [],
    holds:
      "The current hour's counts of commands, state updates and other requests for the account, and command times, kept in memory before the hourly write",
    // The export writes them first, then reads the account history
    exported: ['activity'],
    stage: 'before',
    // Dropped by id and by username, and anything new for the account is
    // refused for an hour; the hourly write also checks the deletion
    // record (services/activity.js)
    remove: async (account) => activity().forgetAccount(account),
  },
  {
    name: 'recentCommands',
    label: 'Last commands',
    collections: [],
    holds:
      "The account's last 20 commands in memory: when, the device's endpoint id, the command, Alexa or Google, the result and how long it took",
    exported: ['recentCommands'],
    stage: 'before',
    remove: async (account) => recentCommands().forget(account._id),
  },
  {
    name: 'bridgesPending',
    label: 'Bridge status not yet written',
    collections: [],
    holds:
      "A change in a Node-RED bridge's status held in memory for up to 30 seconds before it is written",
    // The export writes them first, then reads the bridge records
    exported: ['bridges'],
    stage: 'before',
    // Dropped, and nothing new is written for the account for an hour;
    // every write also checks the account and the deletion record
    remove: async (account) => bridges().forgetAccount(account),
  },
  {
    name: 'bridges',
    label: 'Node-RED bridges',
    collections: ['bridges'],
    holds:
      'Each Node-RED bridge using add-in 0.5 or later: the ID the add-in made, the add-in version, how many devices it has, a short hash of the id of its current run, whether it is online, offline or unknown and since when, and when it was online in the last 30 days. One more record when an older add-in answers for the account, with when it last did',
    exported: ['bridges'],
    stage: 'records',
    // The second pass waits (at most 10 s) for a write already under way
    remove: async (account, { again } = {}) => {
      if (again) await bridges().idleAsync(10000);
      await bridges().removeAsync(account);
    },
    count: (account) => bridges().countAsync(account),
  },
  {
    name: 'activity',
    label: 'Account history',
    collections: ['accountdays'],
    holds:
      'Daily counts of commands by result, state updates, state reports, queries, discovery, device list requests and device change notifications, and command times, for the last 30 days',
    exported: ['activity'],
    stage: 'records',
    // The second pass waits (at most 10 s) for an hourly write already
    // under way, so nothing written before the fence lands after it
    remove: async (account, { again } = {}) => {
      if (again) await activity().idleAsync(10000);
      await activity().removeAsync(account._id);
    },
    count: (account) => activity().countAsync(account._id),
  },
  {
    name: 'alexaEvents',
    label: 'Alexa event link (Login with Amazon)',
    collections: [
      'alexaauthgrantcodes',
      'alexaauthaccesstokens',
      'alexaauthrefreshtokens',
    ],
    holds:
      'The grant and tokens for sending device updates to Alexa, and the Alexa region',
    exported: ['linkedServices'],
    stage: 'records',
    remove: (account) => alexaGateway().unlinkAsync(account._id),
    count: (account) =>
      alexaAuth.AlexaAuthGrantCode.countDocuments(byUser(account)),
  },
  {
    name: 'links',
    label: 'Alexa and Google Home links',
    collections: ['grantcodes', 'accesstokens', 'refreshtokens'],
    holds: 'Authorisation codes, access and refresh tokens',
    exported: ['linkedServices'],
    stage: 'records',
    remove: async (account) => {
      await oauthModels.GrantCode.deleteMany(byUser(account));
      await oauthModels.AccessToken.deleteMany(byUser(account));
      await oauthModels.RefreshToken.deleteMany(byUser(account));
    },
    count: (account) => oauthModels.GrantCode.countDocuments(byUser(account)),
  },
  {
    name: 'devices',
    label: 'Devices and their state',
    collections: ['devices'],
    holds: 'Each device with its settings and last reported state',
    exported: ['devices'],
    stage: 'records',
    remove: async (account, { again }) => {
      if (!hasUsername(account)) return;
      await Devices.deleteMany({ username: account.username });
      // After every device write (devices-revision.js); nothing once the
      // account record is gone
      if (!again) await devicesRevision().bumpAsync({ _id: account._id });
    },
    count: (account) =>
      hasUsername(account)
        ? Devices.countDocuments({ username: account.username })
        : 0,
  },
  {
    name: 'topics',
    label: 'MQTT topics',
    collections: ['topics'],
    holds: 'The topic list for the account, made from the username',
    notExported: 'It repeats the username.',
    stage: 'records',
    // Unverified accounts have none (an unset _id filter would match any
    // account's)
    remove: async (account) => {
      if (account.topics !== undefined && account.topics !== null)
        await Topics.deleteOne({ _id: account.topics });
    },
    count: async (account) =>
      account.topics !== undefined && account.topics !== null
        ? Topics.countDocuments({ _id: account.topics })
        : 0,
  },
  {
    name: 'verifyLinks',
    label: 'Email verification links',
    collections: ['verifyemails'],
    holds: 'Links sent to verify an email address, with the address',
    notExported: 'Links are secrets. They expire after 12 hours.',
    stage: 'records',
    remove: (account) => VerifyEmail.deleteMany(byUser(account)),
    count: (account) => VerifyEmail.countDocuments(byUser(account)),
  },
  {
    name: 'resetLinks',
    label: 'Password reset links',
    collections: ['lostpasswords'],
    holds: 'Links sent to reset the password',
    notExported: 'Links are secrets. They expire after 24 hours.',
    stage: 'records',
    remove: (account) => LostPassword.deleteMany(byUser(account)),
    count: (account) => LostPassword.countDocuments(byUser(account)),
  },
  {
    name: 'sessions',
    label: 'Sign-in sessions',
    collections: [],
    holds: 'Browser sessions signed in to the account',
    notExported: 'They hold the username only. They expire after 24 hours.',
    stage: 'records',
    // A session left behind would sign in as a new account that takes the
    // same username before it expires. A store failure stops the first
    // pass, so the account is not removed with its sessions still there.
    remove: (account, { again = false } = {}) => {
      if (!hasUsername(account)) return 0;
      const removing = sessions().removeForUsernameAsync(account.username);
      return again ? removing.catch(() => 0) : removing;
    },
    count: (account) =>
      hasUsername(account)
        ? sessions().countForUsernameAsync(account.username)
        : 0,
  },
  {
    name: 'deletionNotice',
    label: 'Unused-account deletion email',
    collections: ['deletionnotices'],
    holds:
      'The address, language and username for the email confirming an unused-account deletion',
    notExported:
      'Written only when the unused-account task deletes an account, and removed once the email is sent (30 days at most).',
    stage: 'records',
    // A deletion asked for removes it at once: the reply comes from the
    // privacy mailbox, and no address is kept for a confirmation
    remove: (account, options) =>
      onRequest(options)
        ? DeletionNotice.deleteOne({ _id: account._id })
        : null,
    count: (account) => DeletionNotice.countDocuments({ _id: account._id }),
  },
  {
    name: 'usernameHolds',
    label: 'Username holds',
    collections: ['usernameholds'],
    holds:
      'A username asked for at sign-up with an address that already has an account',
    notExported: 'It is not linked to an account.',
    kept: '1 day.',
  },
  {
    name: 'mailAdmissions',
    label: 'Email limit records',
    collections: ['mailadmissions', LEGACY_SENDS],
    holds:
      'How many emails went to an address on a day, for the limits per address, keyed by a keyed hash of the address',
    notExported: 'They hold no address.',
    stage: 'records',
    // Keyed by address, so nothing is left that a search by address could
    // match. Otherwise removed by MongoDB after 2 days
    remove: async (account) => {
      const db = MailAdmission.db;
      await db.collection(LEGACY_SENDS).deleteMany(await legacySendsOfAsync(account));
      return MailAdmission.deleteMany(await admissionsOfAsync(account));
    },
    count: async (account) =>
      MailAdmission.countDocuments(await admissionsOfAsync(account)),
  },
  {
    name: 'mailQueue',
    label: 'Emails waiting to be sent',
    collections: ['mailmessages'],
    holds:
      "An email waiting to be sent: the address and the kind of email. Once finished, only the kind, outcome and times, with the account's internal ID",
    notExported: 'They are removed within 7 days of being sent.',
    stage: 'records',
    // Queued emails are removed, so a retry cannot bring erased data
    // back; finished ones lose the account's ID
    remove: async (account) => {
      await MailMessage.deleteMany(queuedOf(account)).collation(CASE_INSENSITIVE);
      return MailMessage.updateMany(
        { account: account._id },
        { $unset: { account: 1 } }
      );
    },
    count: (account) =>
      MailMessage.countDocuments(queuedOf(account)).collation(CASE_INSENSITIVE),
  },
  {
    name: 'pendingSignups',
    label: 'Sign-ups not finished',
    collections: ['signups'],
    holds:
      'An address and language asked for at sign-up, with the hashes of the links sent, until the account is created',
    notExported: 'It is removed when the account is created, or after 12 hours.',
    stage: 'records',
    remove: async (account) =>
      Signup.deleteMany({ addressKey: { $in: await ownKeysAsync(account) } }),
    count: async (account) =>
      Signup.countDocuments({ addressKey: { $in: await ownKeysAsync(account) } }),
  },
  {
    name: 'mailSuppressions',
    label: 'Undeliverable addresses',
    collections: ['mailsuppressions'],
    holds:
      'An address the mail server refused for good, keyed by a keyed hash of the address, so it is not emailed again for 180 days',
    notExported: 'They hold no address.',
    stage: 'records',
    remove: async (account) =>
      MailSuppression.deleteMany({ _id: { $in: await ownKeysAsync(account) } }),
    count: async (account) =>
      MailSuppression.countDocuments({ _id: { $in: await ownKeysAsync(account) } }),
  },
  {
    name: 'pinAttempts',
    label: 'Lock PIN attempts',
    collections: ['pinattempts'],
    holds:
      'Counts of wrong lock PINs per lock and per account, for the attempt limits',
    notExported:
      'They are security counters, removed by MongoDB within two days.',
    stage: 'records',
    remove: async (account) =>
      PinAttempt.deleteMany(lockPin().rowsOf(account._id)),
    count: (account) =>
      PinAttempt.countDocuments(lockPin().rowsOf(account._id)),
  },
  {
    name: 'deletedAccounts',
    label: 'Deleted account ids',
    collections: ['deletedaccounts'],
    holds:
      'The id of each deleted account, when and why, to delete it again if a backup from before is restored, and whether its Google Home delete is still to be tried again',
    notExported: 'It is written when the account is deleted.',
    kept: '60 days, longer than backups are kept.',
  },
  {
    name: 'adminAudits',
    label: 'Admin records',
    collections: ['adminaudits'],
    holds:
      "Admin changes, and data requests handled (when, export or deletion, outcome, the account's internal ID), with the admin's username and account ID; admin role changes made by the grant script",
    notExported:
      "They hold the account's internal ID and no username or email address.",
    kept: '2 years.',
  },
  {
    name: 'resendRuns',
    label: 'Device-list resend',
    collections: ['resendruns'],
    holds: 'Account ids visited by the last resend of device lists',
    notExported: 'Ids only.',
    kept: 'Until the next resend. The id of a deleted account names nobody.',
  },
  {
    name: 'taskRecords',
    label: 'Scheduled task records',
    collections: ['taskruns', 'scheduledtasks', 'notifications'],
    holds: "Counts, and an admin's username for changes and dismissed alerts",
    notExported: 'They hold no account data.',
    kept: 'Task runs 400 days. Settings and alerts until replaced.',
  },
];

// Collections with no personal data, and why
const NO_PERSONAL_DATA = [
  { collection: 'countresults', why: 'Counts for the Admin pages' },
  { collection: 'dailycounts', why: 'Counts per day' },
  { collection: 'usagedays', why: 'Anonymous daily usage totals' },
  {
    collection: 'activitystate',
    why: 'When account history was last written, and whether the last stop was clean',
  },
  { collection: 'counters', why: 'Sequence numbers for new documents' },
  {
    collection: 'maildailytotals',
    why: 'Emails a day by kind and outcome: counts only',
  },
  { collection: 'maillocks', why: "The mail sender's lease" },
  {
    collection: 'acls',
    why: 'Broker permission patterns shared by every account',
  },
  { collection: 'applications', why: 'The OAuth clients (Alexa and Google)' },
  {
    collection: 'settings',
    why: 'Service-wide settings, such as when the admin cutover ended',
  },
];

// Kept outside the service's database, or outside its control
const OUTSIDE = [
  {
    name: 'logs',
    label: 'Server, proxy and broker logs',
    kept: 'Up to 30 days, then overwritten. They hold client addresses, times, requests and, in some lines, the username.',
  },
  {
    name: 'backups',
    label: 'Database backups',
    kept: '30 days, then deleted. If a backup is restored, deleted accounts are deleted again.',
  },
  {
    name: 'mailbox',
    label: 'Emails with the person',
    kept: 'In the privacy mailbox, deleted by hand.',
  },
  {
    name: 'assistants',
    label: 'Amazon and Google',
    kept: 'The device lists they received while linked, under their own privacy policies.',
  },
];

const byStage = (stage) => STORES.filter((s) => s.stage === stage);

/** Runs the remove functions of one stage, in order. */
async function removeStageAsync(stage, account, options = {}) {
  for (const store of byStage(stage)) await store.remove(account, options);
}

/**
 * What the account has in each store with a count, for the Admin page:
 * [{ name, label, count }], count null when it cannot be counted.
 */
async function countsAsync(account) {
  const out = [];
  for (const store of STORES.filter((s) => s.count)) {
    out.push({
      name: store.name,
      label: store.label,
      count: await store.count(account),
    });
  }
  return out;
}

/** The stores kept or not exported, with why, for the export header. */
function notExported() {
  return STORES.filter((s) => s.notExported || s.kept)
    .map((s) => ({
      label: s.label,
      why: s.notExported || '',
      kept: s.kept || '',
    }))
    .concat(OUTSIDE.map((o) => ({ label: o.label, why: '', kept: o.kept })));
}

// Kept in memory with no personal data, and why
const NO_PERSONAL_DATA_IN_MEMORY = [
  {
    name: 'metrics',
    why: 'The internal metrics endpoint: service-wide counters, gauges and histograms, with no account, username, device or install label',
  },
  {
    name: 'runtime',
    why: 'The runtime summary: event loop, CPU and memory of the web process over the last 5 minutes',
  },
];

/** Every collection the registry names. */
const declaredCollections = () =>
  new Set(
    STORES.flatMap((s) => s.collections).concat(
      NO_PERSONAL_DATA.map((n) => n.collection)
    )
  );

/** The account as remove() and count() need it, or null when gone. */
const readAsync = (id) => Account.findById(id).select(FIELDS).lean();

module.exports = {
  STORES,
  NO_PERSONAL_DATA,
  NO_PERSONAL_DATA_IN_MEMORY,
  OUTSIDE,
  FIELDS,
  removeStageAsync,
  countsAsync,
  notExported,
  declaredCollections,
  readAsync,
};
