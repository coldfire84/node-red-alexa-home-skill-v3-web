'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// A person's data, for a data request (scripts/export-account.js): their
// account, the days it was last used, which services are linked and since
// when, and their devices with their state, as one JSON-ready object with
// a short header saying what each part is. Secrets are left out: the
// password hash and salt, the MQTT password, every OAuth and Login with
// Amazon code and token, and device PINs. Nothing is logged.
///////////////////////////////////////////////////////////////////////////
const Account = require('../models/account');
const Devices = require('../models/devices');
const oauthModels = require('../models/oauth');
const alexaAuth = require('../models/alexa-auth');
const { CASE_INSENSITIVE } = require('./account-indexes');
const lastSeen = require('./last-seen');
const personalData = require('./personal-data');
const activity = require('./activity');
const recentCommands = require('./recent-commands');
const bridges = require('./bridges');

class ExportError extends Error {
  constructor(message) {
    super(message);
    // The message holds no value given (errorLine prints it)
    this.operatorMessage = true;
  }
}

const iso = (d) => (d ? new Date(d).toISOString() : null);
// When a document was created, from its ObjectId
const createdAt = (doc) =>
  doc && doc._id && doc._id.getTimestamp
    ? doc._id.getTimestamp().toISOString()
    : null;
const earliest = (docs) =>
  docs.map(createdAt).filter(Boolean).sort()[0] || null;

const ABOUT = {
  account:
    'The details of your account: username, email address, country, the region worked out from it, the language chosen for the site and emails, when the account was created, whether the email address was verified, and whether the account is active. emailChange is present while a changed email address is unverified. It holds the last verified address and when the address was changed. addInVersion and lastAddInPresence: the add-in version group (such as 0.5.x, not the exact version) your Node-RED last reported, and when; add-in 0.5 and later only. duplicateInstallEmail: when we last emailed you that two copies of your Node-RED were replacing each other, if we have.',
  lastSeen:
    'The day (UTC, no time) the account was last used from each of: Alexa, Google, Node-RED and a sign-in to the website. Recorded since 24 December 2026; empty where not used since then. Used to find accounts no longer in use.',
  deletionWarning:
    'Present only while a warning is outstanding that the account will be deleted because it has not been used for one year, or while such an email is being refused: when the warning and the reminder were sent, and the day of deletion. undeliverable: whether the warning or the reminder was recorded as sent after the mail server refused it for your address on three runs. refused: an email refused for your address on its way: which one, on how many runs, when it was first tried, the last use (or the warning) it was about, and a short fingerprint of the address it was refused for (not the address itself).',
  linkedServices:
    'Whether the account is linked to Alexa and to Google Home, and when each link that is stored now was made (its access tokens are not included). alexaEvents: whether Alexa allowed this service to send it device updates, since when, and the Alexa region Amazon gave for it.',
  devices:
    'Every device on the account, as stored, with its last reported state. Device PINs are replaced by a note.',
  activity:
    'Account history: one row per day for the last 30 days (UTC), with how many commands the service passed on for you by result (ok, nodeRedError: your Node-RED answered that it failed, timeout: no answer in time, late: answered after Alexa stopped waiting, bridgeOffline, deviceOffline and notAnswering: answered at once because your Node-RED or the device was not available, unknownDevice: Alexa or Google asked for a device your account no longer has, refused: a value outside the device limits or a PIN asked for, failed: the service could not handle it), state updates from your Node-RED, state reports sent to Alexa and Google, state queries, discovery requests, device list requests from the add-in, device change notifications, and how long commands took (counts per time band in ms, and for commands answered in time the total ms spent in each part: relay, the skill reaching this service, approximate; service, this service; node_red, your Node-RED and the network to it). Recorded only while account history is switched on. Counts held in memory for the current hour are written before this file is made.',
  recentCommands:
    'Your last commands, newest first, as held in the memory of the service: when, which device (its current name, or Deleted device), the command, whether Alexa or Google sent it, the result and how long it took in ms. Kept until 24 hours pass with no command, or the service restarts. Empty when this file is made outside the running service.',
  bridges:
    'Your Node-RED bridges (add-in 0.5 and later): the ID the add-in made, the add-in version it reported, how many devices it listed, whether it is online, offline or unknown (not reported since the service last restarted), since when (sinceApproximate: the change happened while the service was not listening), when it was first seen and last online, and when it was online in the last 30 days. A row "older add-in" means an add-in 0.4 or earlier answered for your account, with when it last did. Kept until 90 days after a bridge was last online. Recorded only while bridge records are switched on. Changes held in memory are written before this file is made.',
  lifetime:
    'Running totals of commands and state updates for your account, from the first day of account history (since) to the last day added (through). Kept until the account is deleted.',
  leftOut:
    'Not included because they are secrets: the password (stored only as a one-way hash), the MQTT password, the codes and tokens that link Alexa and Google Home, and device PINs.',
  notIncluded:
    'Other data we hold or held about the account that is not in this file, why, and how long it is kept.',
};

const isSet = (value) => value !== undefined && value !== null && value !== '';

/** Devices as stored, without internal version fields or PINs. */
function exportDevice(device) {
  const copy = Object.assign({}, device);
  delete copy.__v;
  if (
    copy.attributes &&
    typeof copy.attributes === 'object' &&
    'pin' in copy.attributes
  ) {
    copy.attributes = Object.assign({}, copy.attributes, {
      // Any value, 0 and "0" too, is a PIN; only none, null or "" is not
      pin: isSet(copy.attributes.pin)
        ? '(set; not included)'
        : copy.attributes.pin,
    });
  }
  return copy;
}

/**
 * The export for the account with id (Admin, Data requests), username
 * (exact) or email (any letter case; refused when more than one account
 * has it). now: the export time. Rejects with an ExportError when no
 * single account matches.
 */
async function exportAccountAsync({ username, email, id }, now = new Date()) {
  if ([username, email, id].filter(Boolean).length !== 1)
    throw new ExportError('give either a username or an email address');
  let accounts;
  if (id) accounts = await Account.find({ _id: id }).limit(1).lean();
  else if (username)
    accounts = await Account.find({ username }).limit(2).lean();
  else
    accounts = await Account.find({ email })
      .collation(CASE_INSENSITIVE)
      .limit(2)
      .lean();
  if (accounts.length === 0) throw new ExportError('no account matches');
  if (accounts.length > 1)
    throw new ExportError(
      'more than one account has this email address: export by username'
    );
  const account = accounts[0];

  // Counts held in memory are written first, so the history is complete
  await activity.flushAsync();
  const [devices, grants, applications, eventGrants, days] = await Promise.all([
    Devices.find({ username: account.username }).sort({ endpointId: 1 }).lean(),
    oauthModels.GrantCode.find({ user: account._id })
      .select('_id application')
      .lean(),
    oauthModels.Application.find({}).select('_id title domains').lean(),
    alexaAuth.AlexaAuthGrantCode.find({ user: account._id })
      .select('_id region')
      .lean(),
    activity.readAsync(account._id),
  ]);
  // Device names within this account only
  const nameOf = new Map(
    devices.map((d) => [String(d.endpointId), d.friendlyName || null])
  );
  const recent = recentCommands.read(account._id).map((e) => ({
    at: new Date(e.at).toISOString(),
    device:
      e.endpointId === null
        ? null
        : nameOf.has(e.endpointId)
          ? nameOf.get(e.endpointId)
          : 'Deleted device',
    command: e.name,
    from: e.platform === 'alexa' ? 'Alexa' : 'Google',
    result: e.outcome,
    ms: e.ms,
  }));
  const lifetime = account.lifetime || {};
  const isGoogle = new Set(
    applications
      .filter((a) =>
        (a.domains || []).some((d) => /googleusercontent\.com$/.test(d))
      )
      .map((a) => String(a._id))
  );
  const services = account.activeServices || [];
  const googleGrants = grants.filter((g) =>
    isGoogle.has(String(g.application))
  );
  const alexaGrants = grants.filter(
    (g) => !isGoogle.has(String(g.application))
  );

  const out = {
    about: Object.assign(
      {
        exportedAt: now.toISOString(),
        service: config.get().BRAND || null,
        site: config.get().WEB_HOSTNAME || null,
      },
      ABOUT
    ),
    account: {
      username: account.username,
      email: account.email,
      country: account.country || null,
      region: account.region || null,
      language: account.language || null,
      created: iso(account.created),
      verified: account.isVerified === true,
      active: account.active !== false,
      firstNodeRedResponse: iso(account.firstResponse),
      addInVersion: account.addInVersion || null,
      lastAddInPresence: iso(account.lastPresenceAt),
      duplicateInstallEmail: iso(
        account.duplicateInstallNotice && account.duplicateInstallNotice.sentAt
      ),
      // Only while a changed address is unverified
      ...(account.emailChange && account.emailChange.previous
        ? {
            emailChange: {
              previousEmail: account.emailChange.previous,
              changedAt: iso(account.emailChange.at),
            },
          }
        : {}),
    },
    lastSeen: Object.fromEntries(
      lastSeen.SOURCES.map((s) => [
        s,
        iso(account.lastSeen && account.lastSeen[s]),
      ])
    ),
    linkedServices: {
      alexa: {
        linked: services.includes('Amazon'),
        since: earliest(alexaGrants),
      },
      google: {
        linked: services.includes('Google'),
        since: earliest(googleGrants),
      },
      alexaEvents: {
        allowed: eventGrants.length > 0,
        since: earliest(eventGrants),
        region:
          (eventGrants.find((g) => typeof g.region === 'string') || {})
            .region || null,
      },
    },
    devices: devices.map(exportDevice),
    activity: days.map(activity.exportDay),
    bridges: await bridges.exportAsync(account),
    // Some counts could not be written yet and are not in activity
    activityIncomplete: activity.waiting(account._id),
    recentCommands: recent,
    lifetime: {
      since: iso(lifetime.since),
      through: iso(lifetime.through),
      commands: lifetime.commands || 0,
      stateUpdates: lifetime.stateUpdates || 0,
    },
    notIncluded: personalData.notExported(),
  };
  const warning = account.inactivity || {};
  const refused =
    warning.refused && warning.refused.kind ? warning.refused : null;
  const undeliverable = warning.undeliverable || {};
  if (warning.warnedAt || refused) {
    out.deletionWarning = {
      warnedAt: iso(warning.warnedAt),
      remindedAt: iso(warning.remindedAt),
      deleteOn: iso(warning.deleteOn),
      undeliverable: {
        warning: undeliverable.warning === true,
        reminder: undeliverable.reminder === true,
      },
      refused: refused
        ? {
            email: refused.kind === 'warn' ? 'warning' : 'reminder',
            runs: typeof refused.count === 'number' ? refused.count : null,
            firstTriedAt: iso(refused.firstAt),
            about: iso(refused.episode),
            addressFingerprint: refused.address || null,
          }
        : null,
    };
  } else delete out.about.deletionWarning;
  return out;
}

module.exports = { exportAccountAsync, ExportError, ABOUT };
