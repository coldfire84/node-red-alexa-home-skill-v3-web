var mongoose = require('./mongoose');
var Schema = mongoose.Schema;
// passport-local-mongoose 9 is an ES module compiled to CommonJS: the plugin is
// its default export
var passportLocalMongoose = require('passport-local-mongoose').default;

var Account = new Schema({
  username: String,
  password: String,
  email: String,
  country: String,
  region: String,
  mqttPass: { type: String, default: '' },
  superuser: { type: Boolean, default: false },
  // The admin role (services/admin-role.js), set and removed only by
  // scripts/grant-admin.js. The broker never reads it. An admin account has
  // no superuser flag and an empty broker password (password and mqttPass)
  admin: Boolean,
  // What the account is: 'user' (a person's account) or 'service' (the web
  // app's own broker login, the MQTT_USER account, set at every start by
  // services/func-services.js). Unset reads as 'user'
  type: { type: String, enum: ['user', 'service'], default: 'user' },
  topics: { type: Number },
  created: {
    type: Date,
    // Set on new accounts only. Mongoose also applies defaults to documents
    // read without the field and would save them, so an old account would
    // otherwise get today's date the next time it logs in or is saved.
    default: function () {
      return this.isNew ? new Date() : undefined;
    },
  },
  activeServices: [],
  // Google link generation: incremented in the same write that activates
  // Google (a successful code exchange with Google, or a Google request
  // while Google is not listed). A Home Graph 404 removes Google only if
  // this is still what it was before the request was sent
  // (services/func-services.js). Unset until the first activation after
  // 0.55.
  googleLink: Number,
  active: { type: Boolean, default: true },
  // The language chosen in the site's language menu while signed in (a code
  // from services/i18n.js LANGUAGES); pages and emails use it. Unset until
  // one is chosen.
  language: String,
  isVerified: { type: Boolean, default: false },
  // Set while a changed email address is unverified on an account that
  // was verified before (services/email-change.js): previous, the last
  // verified address, and at, when the address was last changed. The
  // account can still sign in. Removed when the new address is verified.
  emailChange: {
    previous: String,
    at: Date,
  },
  // Raised by each change of email address (services/email-change.js);
  // verification links hold the value they were made with. Unset (0) on
  // accounts whose address has not changed.
  emailRevision: Number,
  // Raised by each password change and reset (services/email-change.js
  // writePasswordAsync). A change of email address is saved only while it
  // is still what it was when the current password was checked. Unset (0)
  // on accounts whose password has not changed since.
  passwordRevision: Number,
  // The audit entries (models/admin-audit.js) of the admin password
  // resets, each added in the same update as its password: the
  // alert sweep reads them to tell a reset that was written from one that
  // stopped before the write (services/admin-alerts.js)
  passwordResetAudits: [String],
  // The addresses the account holds (services/address-index.js), in lower
  // case: its address, and while a change is pending its last verified
  // address too. Set at sign-up, for the service account, and by each
  // change, verification and reset that moves an address; set for every
  // other account by scripts/backfill-addresses.js. One unique index over
  // every account's list keeps two accounts from holding one address,
  // whichever field it is in.
  addresses: { type: [String], default: undefined },
  // Addresses (lower case) the account shares with another account from
  // before the cutoff of the account email index: left out of addresses,
  // so the index can be built, by scripts/backfill-addresses.js. Removed
  // once a changed address is verified.
  sharedAddresses: { type: [String], default: undefined },
  // The day (UTC midnight) each source last used the account, to find
  // accounts no longer in use; written by services/last-seen.js only.
  // Accounts not seen since this was added have no lastSeen.
  // This mixes two things: the identity being used (a website sign-in,
  // the add-in's API calls with the password) and activity on the account
  // (Node-RED state and responses and its "online" message, Alexa and
  // Google calls). MQTT logins themselves are not recorded: the broker
  // checks passwords in the database directly and the app never sees them,
  // so Node-RED counts from its first message after connecting. Good
  // enough to tell an account still in use from an unused one; it is not
  // a last-login date.
  // The first day this account's Node-RED answered a command or reported
  // state (a state or response message on the broker): its first flow
  // works. Set once, by services/last-seen.js; marks the help checklist's
  // "Your first flow" step done.
  firstResponse: Date,
  lastSeen: {
    alexa: Date,
    google: Date,
    nodeRed: Date,
    portal: Date,
  },
  // The add-in version group its Node-RED last reported in a presence
  // message (add-in 0.5 and later; "0.5.x", "later", "pre-release" or
  // "unknown", never the version as sent), and when. Written by
  // services/add-in-versions.js only, while the flag notice-recording
  // allows (config/features.js).
  addInVersion: String,
  lastPresenceAt: Date,
  // The device-list revision: raised by one after every write to the
  // account's devices (services/devices-revision.js), never by state
  // updates. Set to 0 at first verification; unset on accounts verified
  // before 0.59 whose devices have not changed since.
  devicesRevision: Number,
  // The email about two copies of one Node-RED install replacing each
  // other: reservedAt while one is being sent, sentAt once it was (or may
  // have been). Written by services/duplicate-installs.js only, so an
  // account gets at most one every 7 days, across restarts and processes.
  duplicateInstallNotice: {
    reservedAt: Date,
    sentAt: Date,
  },
  // Warnings before an unused account is deleted, written by
  // services/inactive-accounts.js only: when the first warning and the
  // reminder were sent, and the day (UTC midnight) the account is deleted
  // on if it is still unused. Unset when no warning is outstanding.
  // sending: when a run claimed the account to send it a warning or
  // reminder (cleared once recorded or failed), so overlapping runs never
  // send the same email twice. refused: runs on which the warning or
  // reminder (kind 'warn' or 'remind') was refused outright for the
  // address at RCPT TO, and the first such attempt, for one address (a
  // fingerprint of it) and one period of inactivity (episode: the last use
  // for a warning, the warning for a reminder); undeliverable: the step
  // recorded from its first attempt after three refused runs.
  inactivity: {
    warnedAt: Date,
    remindedAt: Date,
    deleteOn: Date,
    sending: Date,
    // A fingerprint of the address the warning went to
    // (services/inactive-accounts.js addressKey)
    warnedAddress: String,
    // The account's emailRevision when the warning was recorded: a warning
    // from before a verified change (or a reset that cancelled one) is
    // cleared, so A to B and back to A does not keep it
    warnedRevision: Number,
    refused: {
      kind: String,
      count: Number,
      firstAt: Date,
      address: String,
      episode: Date,
    },
    undeliverable: { warning: Boolean, reminder: Boolean },
  },
  // Set when the account's deletion has started (services/
  // account-deletion.js): at, and reason ('self' from My Account,
  // 'inactive' from the unused-account job, 'admin' from Admin, Data
  // requests). Its records are removed, the
  // account last; the unused-account job finishes any left part way. The
  // confirmation of an 'inactive' deletion waits in its own queue
  // (models/deletion-notice.js), not in the account.
  // Running totals since account history began (services/activity.js,
  // only with RECORD_TRAFFIC=1): since, the first day added; commands and
  // stateUpdates, the totals; through, the last day added (a day is added
  // only once). Kept until the account is deleted.
  lifetime: {
    since: Date,
    commands: Number,
    stateUpdates: Number,
    through: Date,
  },
  deleting: {
    at: Date,
    reason: String,
  },
});

var options = {
  usernameUnique: true,
  saltlen: 12,
  keylen: 24,
  iterations: 901,
  encoding: 'base64',
  limitAttempts: true,
  usernameQueryFields: ['email'],
};

Account.plugin(passportLocalMongoose, options);

// One account at a time may hold an address as its last verified one while
// a change is pending (services/email-change.js), ignoring case as the
// account email index does. Only accounts with a pending change are in
// the index.
Account.index(
  { 'emailChange.previous': 1 },
  {
    name: 'accounts_email_previous_ci_unique',
    unique: true,
    collation: { locale: 'en', strength: 2 },
    partialFilterExpression: { 'emailChange.previous': { $type: 'string' } },
  }
);

// The unique index on addresses is not declared here, so Mongoose never
// builds it at start-up: scripts/backfill-addresses.js builds it once every
// account has its list (services/address-index.js).

// A new address starts any refusal streak again (services/
// inactive-accounts.js), so changing A to B and back to A cannot reuse
// refusals counted for A before
Account.pre('save', function () {
  if (this.isModified('email') && this.inactivity && this.inactivity.refused)
    this.set('inactivity.refused', undefined);
});

module.exports = mongoose.model('Account', Account);
