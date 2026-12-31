'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// The Alexa event gateway: Login with Amazon tokens, the customer's region,
// and sending events (ChangeReport, AddOrUpdateReport, DeleteReport) with
// the error handling in Amazon's "Send Events to the Alexa Event Gateway".
//
// Tokens follow Amazon's "Authenticate a customer to Alexa with
// permissions": store the customer's access and refresh tokens, refresh
// before expiry with the stored refresh token, and when the grant is
// revoked (the refresh is refused, or the skill is disabled) stop and
// delete them.
// - One record per account: one grant, one refresh token and one access
//   token document (models/alexa-auth.js, the 0.54 shape), updated in place
//   by user. 0.54 reads them as they are after a rollback, including after
//   a crash between two writes. This module is the only code that reads or
//   writes them.
// - One writer: one web app process writes Alexa tokens; running two at
//   once is not supported (the service runs as one web container, and a
//   deploy stops the old one before starting the new one). The account
//   queue below (inTurn) is in this process only: a second web process
//   writing at the same time is not coordinated with it. The resend script
//   sends with readOnly, which never refreshes, writes or deletes.
// - Everything that changes an account's link runs in that account's queue
//   (inTurn), start to finish, one at a time: AcceptGrant (the replay check,
//   the code exchange, the writes, marking Amazon active), refresh,
//   revocation, unlink, marking Amazon active from a request, and clearing
//   an orphan link, and settling a relink stopped part way. A read outside
//   the queue (the usable access token, readOnly) reads the grant again
//   after the tokens and is used only if the link is still the one it read
//   first; otherwise it goes through the queue.
// - AcceptGrant, first link: writes the refresh token, then the access
//   token, then the grant code: a stored code means its link is complete,
//   so the same code again is answered success without a second exchange.
// - AcceptGrant, relink (a grant is stored): the new tokens are staged next
//   to the current ones (the staged fields of the same two documents), then
//   one write to the grant (the new code and the relink's link id) switches
//   the account to them, then they are moved into place, the refresh token
//   first. Until the switch the previous link's tokens stay in use; after
//   it, only the new link's. A relink stopped part way is finished (switched)
//   or undone (not switched) by the next lookup in turn (settleAsync), by
//   the next AcceptGrant before it exchanges anything, and at start-up.
//   0.54 reads only the token fields: the previous link's tokens until
//   they are moved, then the new refresh token, then both new. A document
//   the account did not have is created with the staged token as its token
//   (there is nothing previous to keep), marked staged.created, and removed
//   if undone; a document that was there only loses its staged fields.
// - Orphans: tokens without a grant (a first link stopped part way) are
//   cleared, with Amazon marked inactive, by the next lookup.
// - Cheap checks kept: a refresh stores its answer only if the refresh token
//   it sent is still the stored one (a compare-and-set on the value read).
//   A revocation goes ahead only if the refused token and the grant code it
//   was sent under are both still stored (a relink can keep the same access
//   token), and removes the grant first, so a crash part way leaves an
//   orphan that is cleared, never a link that refreshes again. A repeated
//   refresh or revocation changes nothing.
// - Duplicates (from earlier releases, or 0.54 after a rollback) are
//   collapsed to the newest document per account at start-up, before the
//   app takes requests (tidyAsync). If that still fails after a few tries,
//   start-up fails (the container restarts) rather than run with them.
// - Region: the one the Lambda reported at AcceptGrant or one learned
//   below, else the account's (alexa-region.js). Alexa routes by the Amazon
//   site a customer registered with, not by country, so that guess can be
//   wrong: on SKILL_NEVER_ENABLED_EXCEPTION the other two gateways are tried
//   once each, in a fixed order, with the same token, in the account's
//   queue (learnRegionAsync). The first that accepts (any 2xx) is saved on
//   the grant and used from then on; if saving fails the event still counts
//   as delivered. A try never unlinks or deletes anything, whatever it gets
//   back.
// - Errors: 401 reads the stored token again and resends with it if
//   another request has replaced it, otherwise refreshes once and resends;
//   429, 500 and 503 (and no answer) are resent up to three times, at least
//   a second apart, with backoff, each time with the stored token and its
//   region (and nothing more is sent once the link is gone); after a 429 or
//   503 other events wait out the same delay before their first send
//   (throttle);
//   SKILL_DISABLED_EXCEPTION is a revocation; SKILL_NEVER_ENABLED_EXCEPTION
//   (usually a wrong region) tries the other regions, and if none accepts
//   is logged and counted, and nothing is unlinked.
//   Everything else is logged; nothing is unlinked for our own mistakes
//   (400, 413, INSUFFICIENT_PERMISSION_EXCEPTION) or for 404s.
// - Logs carry an account reference (userRef), never tokens or user names,
//   and an error category (errorCategory) instead of error messages, which
//   can quote grant codes or tokens.
///////////////////////////////////////////////////////////////////////////
const querystring = require('querystring');
const logger = require('../loaders/logger');
const Account = require('../models/account');
const AlexaAuth = require('../models/alexa-auth');
const { http, userRef } = require('./platform-http');
const { REGIONS, regionForAccount, gatewayUrl } = require('./alexa-region');
const { Types } = require('../models/mongoose');

const {
  AlexaAuthGrantCode: Grant,
  AlexaAuthRefreshToken: Refresh,
  AlexaAuthAccessToken: Access,
} = AlexaAuth;

const LWA_TOKEN_URL = 'https://api.amazon.com/auth/o2/token';
// Refresh this long before the access token expires
const EXPIRY_MARGIN_MS = 60 * 1000;

const options = {
  // Resends for 429, 500, 503 or no answer (Amazon: up to three)
  maxResends: 3,
  // First resend delay; doubled each time, plus up to 250 ms of jitter
  resendDelayMs: 1000,
  // Event gateway request timeout
  timeoutMs: 10000,
};

// Shared by every event: after a 429 or 503 no event is sent for the first
// time before the resend delay it set has passed (until: a time in ms)
const throttle = { until: 0 };

// In-process counters, logged by notify.js and readable by tests
const stats = {
  sent: 0,
  failed: 0,
  resends: 0,
  tokenRefreshes: 0,
  tokenRefreshFailures: 0,
  neverEnabled: 0,
  regionsLearned: 0,
  regionSaveFailures: 0,
  regionTriesRefused: 0,
  unlinked: 0,
};

function credentials() {
  const clientId = config.get().ALEXA_CLIENTID;
  const clientSecret = config.get().ALEXA_CLIENTSECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
}

const userId = (user) => (user && user._id !== undefined ? user._id : user);
const key = (user) => String(userId(user));

/**
 * A short category for an error, safe to log: a network error code
 * (ETIMEDOUT), a database error name and code (MongoServerError 11000), or
 * the error's class name. Never the message, which can quote grant codes,
 * tokens or the document a write failed on.
 */
function errorCategory(e) {
  if (!e) return 'unknown';
  if (typeof e.code === 'string' && /^E[A-Z0-9_]+$/.test(e.code)) return e.code;
  const name =
    typeof e.name === 'string' && /^[A-Za-z]{1,40}$/.test(e.name)
      ? e.name
      : 'Error';
  return typeof e.code === 'number' ? name + ' ' + e.code : name;
}

/** Rethrow a credential store error without its message (see errorCategory). */
function sanitised(what, id) {
  return (e) => {
    const category = errorCategory(e);
    logger.log('error', '[Alexa Gateway] ' + what + ' failed', {
      user: userRef(id),
      error: category,
    });
    throw Object.assign(new Error(what + ' failed (' + category + ')'), {
      category,
    });
  };
}

///////////////////////////////////////////////////////////////////////////
// The account's record
///////////////////////////////////////////////////////////////////////////
const byUser = (id) => ({ user: id });
/**
 * { grant, refresh, access }: the account's stored documents, if any. The
 * grant is read first: a relink switched after it was read has staged its
 * tokens before, so they are seen as staged (and settled in turn).
 */
async function readLinkAsync(id) {
  const grant = await Grant.findOne(byUser(id));
  const [refresh, access] = await Promise.all([
    Refresh.findOne(byUser(id)),
    Access.findOne(byUser(id)),
  ]);
  return { grant, refresh, access };
}

/** Whether doc holds a relink's staged token. */
const isStaged = (doc) => Boolean(doc && doc.staged && doc.staged.link);
const sameId = (a, b) => a != null && b != null && String(a) === String(b);

/** In turn: settleAsync if a relink left staged tokens, else the link as read. */
const settledLinkAsync = (id, link) =>
  isStaged(link.refresh) || isStaged(link.access)
    ? settleAsync(id, link)
    : link;

/**
 * In turn: finish or undo a relink that stopped part way. A staged token
 * whose link the grant names (switched) is moved into place, the refresh
 * token first; any other staged token is dropped (with its document, if it
 * held nothing else). Resolves the documents as they are then.
 */
async function settleAsync(id, link) {
  const { grant } = link;
  for (const [Model, doc] of [
    [Refresh, link.refresh],
    [Access, link.access],
  ]) {
    if (!isStaged(doc)) continue;
    const filter = { _id: doc._id, 'staged.link': doc.staged.link };
    if (grant && sameId(grant.link, doc.staged.link)) {
      const set = { token: doc.staged.token };
      if (Model === Access) {
        set.expires = doc.staged.expires;
        set.grant = grant._id;
      }
      await Model.updateOne(filter, { $set: set, $unset: { staged: 1 } });
    } else if (doc.staged.created) {
      // Created for the relink (see relinkAsync): nothing of the previous link
      await Model.deleteOne(filter);
    } else {
      await Model.updateOne(filter, { $unset: { staged: 1 } });
    }
  }
  return readLinkAsync(id);
}

/** At start-up: settle every account holding staged tokens. Resolves the count. */
async function settleAllAsync() {
  const users = new Set();
  for (const Model of [Refresh, Access]) {
    const staged = { 'staged.link': { $exists: true } };
    for (const user of await Model.distinct('user', staged))
      users.add(String(user));
  }
  for (const id of users) {
    await inTurn(id, async () => settleAsync(id, await readLinkAsync(id)));
  }
  return users.size;
}

/** Whether access can be sent: not rejected, not about to expire. */
const usable = (access, rejected) =>
  Boolean(
    access &&
      access.token !== rejected &&
      access.expires > new Date(http.now() + EXPIRY_MARGIN_MS)
  );

// One AcceptGrant, refresh or revocation at a time per account
const queues = new Map();
function inTurn(id, fn) {
  const k = key(id);
  const run = (queues.get(k) || Promise.resolve()).then(fn, fn);
  const settled = run.then(
    () => undefined,
    () => undefined
  );
  queues.set(k, settled);
  settled.then(() => {
    if (queues.get(k) === settled) queues.delete(k);
  });
  return run;
}

const setAmazon = (id, op) =>
  Account.updateOne({ _id: id }, { [op]: { activeServices: 'Amazon' } });

/** Delete the account's grant and tokens and mark Amazon inactive. */
async function removeLinkAsync(id) {
  // The grant first: a crash part way leaves an orphan, cleared later
  for (const Model of [Grant, Refresh, Access])
    await Model.deleteMany(byUser(id));
  await setAmazon(id, '$pull');
}

/**
 * In turn: the customer revoked access. Only if refused (a filter on Model:
 * the refresh token, access token or code that was refused) and code (the
 * grant code it was sent under) are both still stored, the link is removed,
 * the grant first (removeLinkAsync). Resolves false when either was
 * replaced meanwhile (nothing is deleted).
 */
async function revokeAsync(id, code, Model, refused, reason) {
  const [grant, token] = await Promise.all([
    Grant.exists({ user: id, code }),
    Model.exists(Object.assign(byUser(id), refused)),
  ]);
  if (!grant || !token) return false;
  await removeLinkAsync(id);
  stats.unlinked += 1;
  logger.log('warn', '[Alexa Gateway] Event gateway access removed', {
    user: userRef(id),
    reason,
  });
  return true;
}

/**
 * Unlink on this site (DELETE /tokens): delete the account's grant and
 * tokens and mark Amazon inactive.
 */
const unlinkAsync = (user) => {
  const id = userId(user);
  return inTurn(id, () => removeLinkAsync(id));
};

/**
 * For routes that see the account use Alexa (state, commands): mark Amazon
 * active, but only while a grant is stored, so a request after an unlink
 * cannot mark it linked again. Without Login with Amazon credentials no
 * grant is stored and no event is sent, so Amazon is marked active as
 * before 0.55. Never rejects.
 */
async function markActiveIfLinkedAsync(user) {
  const id = userId(user);
  try {
    if (!credentials()) {
      await setAmazon(id, '$addToSet');
      return true;
    }
    return await inTurn(id, async () => {
      if (!(await Grant.exists(byUser(id)))) return false;
      await setAmazon(id, '$addToSet');
      return true;
    });
  } catch (e) {
    logger.log('error', '[Alexa Gateway] Marking Amazon active failed', {
      user: userRef(id),
      error: errorCategory(e),
    });
    return false;
  }
}

/** Ids of accounts holding an access token that expires after date. */
const accountsWithAccessAfterAsync = (date) =>
  Access.distinct('user', { expires: { $gt: date } });

/** Whether the account has a grant stored (event gateway access). */
const hasGrantAsync = async (user) =>
  Boolean(await Grant.exists(byUser(userId(user))));

/**
 * Collapse duplicates (from earlier releases, or 0.54 after a rollback) to
 * the newest document (highest _id) per account in each collection.
 * Idempotent. With apply false nothing is deleted. Runs at start-up before
 * the app takes requests (tidyOnStartAsync), so nothing else writes
 * meanwhile. Resolves counts per collection: { accounts, removed }.
 */
async function tidyAsync({ apply = true } = {}) {
  const counts = {};
  for (const [name, Model] of [
    ['grants', Grant],
    ['refreshTokens', Refresh],
    ['accessTokens', Access],
  ]) {
    const groups = await Model.aggregate([
      // Only documents of an account: ones without a user are not
      // duplicates of each other
      { $match: { user: { $type: 'objectId' } } },
      { $group: { _id: '$user', ids: { $push: '$_id' }, n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
    ]).allowDiskUse(true);
    counts[name] = { accounts: groups.length, removed: 0 };
    for (const group of groups) {
      const newest = group.ids.reduce((a, b) =>
        String(b) > String(a) ? b : a
      );
      const older = group.ids.filter((x) => String(x) !== String(newest));
      counts[name].removed += older.length;
      if (apply) await Model.deleteMany({ _id: { $in: older } });
    }
  }
  return counts;
}

/**
 * At start-up, awaited before the app listens: tidyAsync, logged, tried up
 * to three times, a second or two apart. If it still fails it rejects
 * (logged without the error's message) and app.js exits, so the container
 * restarts instead of running with duplicates.
 */
async function tidyOnStartAsync() {
  if (!credentials()) return undefined;
  for (let attempt = 1; ; attempt++) {
    try {
      const counts = await tidyAsync();
      logger.log('info', '[Alexa Gateway] Duplicate tokens tidied', counts);
      const settled = await settleAllAsync();
      if (settled)
        logger.log('info', '[Alexa Gateway] Relinks stopped part way settled', {
          accounts: settled,
        });
      return counts;
    } catch (e) {
      const category = errorCategory(e);
      logger.log('error', '[Alexa Gateway] Duplicate token tidy failed', {
        attempt,
        error: category,
      });
      if (attempt === 3) {
        throw Object.assign(new Error('tidy failed (' + category + ')'), {
          category,
        });
      }
      await http.sleep(1000 * attempt);
    }
  }
}

///////////////////////////////////////////////////////////////////////////
// Tokens
///////////////////////////////////////////////////////////////////////////
async function postToLwa(form, timeoutMs) {
  return http.post(LWA_TOKEN_URL, querystring.stringify(form), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    timeout: timeoutMs,
  });
}

const expiresIn = (data) =>
  new Date(http.now() + Number(data.expires_in || 3600) * 1000);

/**
 * A usable access token document for the account, refreshed when needed;
 * undefined when the account has no event gateway access or the service
 * has no Login with Amazon credentials. rejected: a token Amazon refused
 * (after a 401), not to be used again. With readOnly, the stored token
 * only (never refreshed, nothing cleared). A database error rejects
 * without its message (see errorCategory).
 */
async function getAccessTokenAsync(user, lookup) {
  const found = await accessAndCodeAsync(user, lookup);
  return found && found.access;
}

/** As getAccessTokenAsync, with the grant code of the link: { access, code }. */
async function accessAndCodeAsync(user, { rejected, readOnly = false } = {}) {
  const creds = credentials();
  if (!creds) return undefined;
  const id = userId(user);
  try {
    const { grant, refresh, access } = await readLinkAsync(id);
    const staged = isStaged(refresh) || isStaged(access);
    if (grant && !staged && usable(access, rejected)) {
      // Outside the queue: a relink may have switched and moved its tokens
      // since the grant was read, so the grant is read again and the token
      // is used only with the link it belongs to
      const now = await Grant.findOne(byUser(id), { code: 1, link: 1 });
      if (
        now &&
        now.code === grant.code &&
        String(now.link) === String(grant.link)
      )
        return { access, code: grant.code };
      if (readOnly) return undefined;
      return await inTurn(id, () => currentOrRefreshAsync(id, creds, rejected));
    }
    // readOnly: a relink stopped part way is settled by the web app first
    if (readOnly || !(grant || refresh || access)) return undefined;
    return await inTurn(id, () => currentOrRefreshAsync(id, creds, rejected));
  } catch (e) {
    return sanitised('Access token lookup', id)(e);
  }
}

/**
 * In turn: the stored token if usable (another caller may have just
 * refreshed it), else a refresh. Tokens without a grant are an orphan
 * (a first link stopped part way): they are cleared.
 */
async function currentOrRefreshAsync(id, creds, rejected) {
  const link = await settledLinkAsync(id, await readLinkAsync(id));
  const { grant, refresh, access } = link;
  if (!grant) {
    if (refresh || access) {
      await removeLinkAsync(id);
      logger.log('info', '[Alexa Gateway] Tokens without a grant cleared', {
        user: userRef(id),
      });
    }
    return undefined;
  }
  if (usable(access, rejected)) return { access, code: grant.code };
  // Accounts linked before the code was exchanged at AcceptGrant may hold
  // only the code; it is exchanged here, as before
  const form = refresh
    ? { grant_type: 'refresh_token', refresh_token: refresh.token }
    : { grant_type: 'authorization_code', code: grant.code };
  let response;
  try {
    response = await postToLwa(
      Object.assign(form, {
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
      }),
      options.timeoutMs
    );
  } catch (e) {
    stats.tokenRefreshFailures += 1;
    logger.log('warn', '[Alexa Gateway] Token refresh got no answer', {
      user: userRef(id),
      error: errorCategory(e),
    });
    return undefined;
  }
  const data = response.data || {};
  if (response.status === 200 && data.access_token) {
    stats.tokenRefreshes += 1;
    if (await storeRefreshAsync(id, grant, refresh, data)) {
      const stored = await Access.findOne(byUser(id));
      return stored ? { access: stored, code: grant.code } : undefined;
    }
    logger.log('warn', '[Alexa Gateway] Token refresh not stored', {
      user: userRef(id),
    });
    return undefined;
  }
  stats.tokenRefreshFailures += 1;
  if (response.status === 400 && data.error === 'invalid_grant') {
    if (refresh) {
      const refused = { token: refresh.token };
      await revokeAsync(id, grant.code, Refresh, refused, 'invalid_grant');
    } else {
      const refused = { code: grant.code };
      await revokeAsync(id, grant.code, Grant, refused, 'invalid_grant');
    }
    return undefined;
  }
  logger.log('error', '[Alexa Gateway] Token refresh failed', {
    user: userRef(id),
    status: response.status,
    error: typeof data.error === 'string' ? data.error : undefined,
  });
  return undefined;
}

/**
 * Store a refresh answer: the refresh token (a rotated one, or the same
 * one again) only if the token sent is still the stored one (or, after a
 * code exchange, none is stored yet), then the access token. Resolves
 * whether it was stored.
 */
async function storeRefreshAsync(id, grant, refresh, data) {
  const token = data.refresh_token || (refresh && refresh.token);
  if (!token) return false;
  const stored = refresh
    ? await Refresh.findOneAndUpdate(
        { user: id, token: refresh.token },
        { $set: { token } }
      )
    : (
        await Refresh.updateOne(
          byUser(id),
          { $setOnInsert: { token } },
          { upsert: true }
        )
      ).upsertedCount === 1;
  if (!stored) return false;
  await Access.updateOne(
    byUser(id),
    {
      $set: {
        token: data.access_token,
        grant: grant._id,
        expires: expiresIn(data),
      },
    },
    { upsert: true }
  );
  return true;
}

/**
 * AcceptGrant: exchange the code with Login with Amazon and, only if that
 * works, store the tokens and the grant and mark Amazon active, all in turn
 * for the account. region is the Alexa region the Lambda reported, if any.
 * Resolves { ok, because, exchanged, replay }. The code already stored
 * (Alexa sending the same AcceptGrant again) is answered success without a
 * second exchange, which Amazon would refuse, with replay set.
 *
 * The writes after the exchange: the refresh token, the access token, then
 * the grant code, each updated in place, then Amazon marked active. A
 * failed write fails the AcceptGrant and leaves the previous code stored,
 * so the same code again is exchanged again (and refused by Amazon), never
 * taken as done; the tokens left are the customer's either way.
 *
 * Without Login with Amazon credentials (ALEXA_CLIENTID and
 * ALEXA_CLIENTSECRET, for example a test deployment) events cannot be
 * sent anyway, so linking succeeds without an exchange, as before 0.55
 * (warnIfNotConfigured logs this once at start-up); the caller marks Amazon
 * active.
 */
async function acceptGrantAsync(user, code, { region, timeoutMs } = {}) {
  const creds = credentials();
  if (!creds) return { ok: true, exchanged: false };
  const id = userId(user);
  return inTurn(id, () =>
    acceptInTurnAsync(id, creds, code, region, timeoutMs)
  ).catch(sanitised('AcceptGrant store', id));
}

async function acceptInTurnAsync(id, creds, code, region, timeoutMs) {
  // A relink stopped part way is finished or undone before anything else,
  // so this AcceptGrant never stages over (or replays) another's tokens
  await settledLinkAsync(id, await readLinkAsync(id));
  if (await Grant.exists({ user: id, code })) {
    await setAmazon(id, '$addToSet');
    return { ok: true, exchanged: true, replay: true };
  }
  let response;
  try {
    response = await postToLwa(
      {
        grant_type: 'authorization_code',
        code,
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
      },
      timeoutMs
    );
  } catch (e) {
    logger.log('warn', '[Alexa Gateway] AcceptGrant exchange got no answer', {
      user: userRef(id),
      error: errorCategory(e),
    });
    return { ok: false, because: 'Login with Amazon did not answer in time' };
  }
  const data = response.data || {};
  if (response.status !== 200 || !data.access_token || !data.refresh_token) {
    logger.log('warn', '[Alexa Gateway] AcceptGrant exchange refused', {
      user: userRef(id),
      status: response.status,
      error: typeof data.error === 'string' ? data.error : undefined,
    });
    return { ok: false, because: 'the grant code could not be exchanged' };
  }
  // The grant keeps its _id (a new one gets it now), which the access token
  // refers to
  const existing = await Grant.findOne(byUser(id), { _id: 1 });
  if (existing) {
    await relinkAsync(id, existing._id, code, region, data);
    return { ok: true, exchanged: true };
  }
  const grantId = new Grant()._id;
  await Refresh.updateOne(
    byUser(id),
    { $set: { token: data.refresh_token } },
    { upsert: true }
  );
  await Access.updateOne(
    byUser(id),
    {
      $set: {
        token: data.access_token,
        grant: grantId,
        expires: expiresIn(data),
      },
    },
    { upsert: true }
  );
  const set = { code, active: true };
  const update = { $set: set, $setOnInsert: { _id: grantId } };
  if (region) set.region = region;
  else update.$unset = { region: 1 };
  await Grant.updateOne(byUser(id), update, { upsert: true });
  await setAmazon(id, '$addToSet');
  logger.log('info', '[Alexa Gateway] AcceptGrant exchanged', {
    user: userRef(id),
    region: region || 'not reported',
  });
  return { ok: true, exchanged: true };
}

const regionUpdate = (set, region) => {
  const update = { $set: set };
  if (region) set.region = region;
  else update.$unset = { region: 1 };
  return update;
};

/**
 * In turn: stage a token on the account's document of Model, or, if there
 * is none (nothing previous to keep), create one holding it as its token
 * too, marked created so that undoing it removes the document. Only this
 * process writes (see the header), and the account's queue is held, so
 * the read and the write cannot interleave with another relink.
 */
async function stageAsync(id, Model, staged, created) {
  const doc = await Model.findOne(byUser(id), { _id: 1 });
  if (doc) {
    await Model.updateOne({ _id: doc._id }, { $set: { staged } });
  } else {
    await Model.create(
      Object.assign({ user: id, token: staged.token }, created, {
        staged: Object.assign({ created: true }, staged),
      })
    );
  }
}

/**
 * In turn, after the exchange, when a grant is stored: stage the new tokens,
 * switch the grant to them in one write, then move them into place (see
 * the header). A failure before the switch leaves the previous link in use
 * (its staged tokens are dropped by settleAsync); after it, the new one.
 */
async function relinkAsync(id, grantId, code, region, data) {
  // Unique token values: one stored for another account fails here, before
  // anything is written (the same check the unique index makes)
  const theirs = { user: { $ne: id } };
  if (
    (await Refresh.exists({ token: data.refresh_token, ...theirs })) ||
    (await Access.exists({ token: data.access_token, ...theirs }))
  ) {
    throw Object.assign(new Error('token stored for another account'), {
      name: 'DuplicateToken',
    });
  }
  const link = new Types.ObjectId();
  const expires = expiresIn(data);
  await stageAsync(id, Refresh, { token: data.refresh_token, link }, {});
  await stageAsync(
    id,
    Access,
    { token: data.access_token, expires, link },
    { expires, grant: grantId }
  );
  // The switch
  await Grant.updateOne(
    { _id: grantId },
    regionUpdate({ code, active: true, link }, region)
  );
  await settleAsync(id, await readLinkAsync(id));
  await setAmazon(id, '$addToSet');
  logger.log('info', '[Alexa Gateway] AcceptGrant exchanged', {
    user: userRef(id),
    region: region || 'not reported',
    relink: true,
  });
}

///////////////////////////////////////////////////////////////////////////
// Region
///////////////////////////////////////////////////////////////////////////
/** The region the Lambda reported at AcceptGrant or learned, else the account's. */
async function regionForAsync(user) {
  const id = userId(user);
  const grant = await Grant.findOne(byUser(id), { region: 1 });
  if (grant && REGIONS.includes(grant.region)) return grant.region;
  let account = user;
  if (!account || account.country === undefined) {
    account = await Account.findOne({ _id: id }, { country: 1, region: 1 });
  }
  return regionForAccount(account);
}

/**
 * After SKILL_NEVER_ENABLED from tried (the region guessed): send the event
 * to the other gateways, in a fixed order, once each, with the same token.
 * Resolves { region, response } for the first that accepts, else
 * undefined. The region is saved on the grant unless readOnly. Nothing else
 * is written or deleted, whatever a gateway answers (401 or SKILL_DISABLED
 * from a gateway tried here are logged and counted only). Stops if the
 * stored token is no longer the one sent.
 */
async function learnRegionAsync(id, tried, makeEvent, token, readOnly, cancelled) {
  for (const region of REGIONS.filter((r) => r !== tried)) {
    const stored = await Access.findOne(byUser(id), { token: 1 });
    if (!stored || stored.token !== token) return undefined;
    // Right before the request: the account may be deleted meanwhile
    if (cancelled && cancelled()) return undefined;
    const response = await postEvent(region, makeEvent(token), token);
    if (isAccepted(response.status)) {
      let saved = false;
      if (!readOnly) {
        // The event is delivered either way: a failed save is logged and
        // counted, and the region is tried again next time
        try {
          await Grant.updateOne(byUser(id), { $set: { region } });
          saved = true;
          stats.regionsLearned += 1;
        } catch (e) {
          stats.regionSaveFailures += 1;
          logger.log('warn', '[Alexa Gateway] Alexa region not saved', {
            user: userRef(id),
            region,
            error: errorCategory(e),
          });
        }
      }
      logger.log('info', '[Alexa Gateway] Alexa region found', {
        user: userRef(id),
        region,
        saved,
      });
      return { region, response };
    }
    stats.regionTriesRefused += 1;
    logger.log('info', '[Alexa Gateway] Alexa region tried, not accepted', {
      user: userRef(id),
      region,
      status: response.status,
      type: errorType(response.data),
    });
  }
  return undefined;
}

///////////////////////////////////////////////////////////////////////////
// Events
///////////////////////////////////////////////////////////////////////////
const errorType = (data) =>
  (data && data.payload && data.payload.code) ||
  (data && data.code) ||
  undefined;

async function postEvent(region, event, token) {
  try {
    return await http.post(gatewayUrl(region), event, {
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      timeout: options.timeoutMs,
    });
  } catch (e) {
    return { status: 0, data: undefined, error: errorCategory(e) };
  }
}

const isAccepted = (status) => status >= 200 && status < 300;
const isRetryable = (status) =>
  status === 0 || status === 429 || status === 500 || status === 503;
const isDisabled = (r) =>
  r.status === 403 && errorType(r.data) === 'SKILL_DISABLED_EXCEPTION';
const isNeverEnabled = (r) =>
  r.status === 403 && errorType(r.data) === 'SKILL_NEVER_ENABLED_EXCEPTION';

/**
 * Send one event to the account's event gateway. makeEvent(token) builds
 * it (the token goes in its scope); it is called again with a new token.
 * Resolves { ok, outcome, status }; it never rejects for an answer from
 * Amazon. A database error rejects without its message (see
 * errorCategory). With readOnly (the resend script) nothing is refreshed,
 * written or deleted: an account whose token needs refreshing, or whose
 * event is refused (401, SKILL_DISABLED), gets the outcome
 * 'needs-web-app'; after SKILL_NEVER_ENABLED the other regions are tried
 * as usual, but a region that accepts is not saved. cancelled(), when
 * given, is checked before each request: true stops the send (outcome
 * 'cancelled').
 */
async function sendEventAsync(
  user,
  makeEvent,
  { kind = 'event', readOnly = false, cancelled } = {}
) {
  const id = userId(user);
  return sendAsync(user, id, makeEvent, kind, readOnly, cancelled).catch((e) => {
    if (e && e.category) throw e; // already sanitised and logged
    return sanitised('Event send', id)(e);
  });
}

async function sendAsync(user, id, makeEvent, kind, readOnly, cancelled) {
  const ref = userRef(id);
  const found = await accessAndCodeAsync(id, { readOnly });
  if (!found) {
    if (readOnly && credentials() && (await hasGrantAsync(id))) {
      return fail(ref, kind, 'needs-web-app');
    }
    return { ok: false, outcome: 'no-access' };
  }
  // The token and the grant code of the link it was sent under
  let { access, code } = found;
  let region = await regionForAsync(user);
  let reloaded = false;
  let resends = 0;
  // Use the stored token and its link's region from now on; false once the
  // link is gone
  const reload = async (lookup) => {
    const next = await accessAndCodeAsync(id, lookup);
    if (!next) return false;
    ({ access, code } = next);
    region = await regionForAsync(user);
    return true;
  };
  // Throttled (or the gateway unavailable) for another event: wait as it does
  const pause = throttle.until - http.now();
  if (pause > 0) await http.sleep(pause);
  for (;;) {
    // The account is being deleted (notify.js): no request after its
    // DeleteReport
    if (cancelled && cancelled()) return { ok: false, outcome: 'cancelled' };
    const response = await postEvent(
      region,
      makeEvent(access.token),
      access.token
    );
    const { status } = response;
    const type = errorType(response.data);
    if (isAccepted(status)) {
      stats.sent += 1;
      logger.log('verbose', '[Alexa Gateway] Event accepted', {
        user: ref,
        kind,
        region,
      });
      return { ok: true, outcome: 'accepted', status };
    }
    if (readOnly && (status === 401 || isDisabled(response))) {
      return fail(ref, kind, 'needs-web-app', status, type);
    }
    if (status === 401 && !reloaded) {
      // Another request may have replaced the token already; else refresh
      reloaded = true;
      if (await reload({ rejected: access.token })) continue;
      return fail(ref, kind, 'no-access', status, type);
    }
    if (isRetryable(status) && resends < options.maxResends) {
      resends += 1;
      stats.resends += 1;
      const delay =
        options.resendDelayMs * 2 ** (resends - 1) + Math.random() * 250;
      if (status === 429 || status === 503)
        throttle.until = Math.max(throttle.until, http.now() + delay);
      await http.sleep(delay);
      // Resend with the stored token; nothing more once the link is gone
      if (await reload({ readOnly })) continue;
      return fail(
        ref,
        kind,
        readOnly ? 'needs-web-app' : 'no-access',
        status,
        type
      );
    }
    if (isDisabled(response)) {
      // A revocation if the token sent and its grant code are still
      // stored; otherwise they were replaced meanwhile (a refresh or a
      // relink, which can keep the token): resend once with the stored ones
      const sent = { token: access.token };
      const sentCode = code;
      if (
        await inTurn(id, () =>
          revokeAsync(id, sentCode, Access, sent, 'skill disabled')
        )
      ) {
        return fail(ref, kind, 'unlinked', status, type);
      }
      if (reloaded) return fail(ref, kind, 'superseded', status, type);
      reloaded = true;
      if (await reload()) continue;
      return fail(ref, kind, 'no-access', status, type);
    }
    if (isNeverEnabled(response)) {
      const sent = access.token;
      const learn = () =>
        learnRegionAsync(id, region, makeEvent, sent, readOnly, cancelled);
      const found = await (readOnly ? learn() : inTurn(id, learn));
      if (found) {
        stats.sent += 1;
        return { ok: true, outcome: 'accepted', status: found.response.status };
      }
      stats.neverEnabled += 1;
    }
    return fail(
      ref,
      kind,
      isNeverEnabled(response)
        ? 'never-enabled'
        : isRetryable(status)
        ? 'gave-up'
        : 'refused',
      status,
      type
    );
  }
}

function fail(ref, kind, outcome, status, type) {
  stats.failed += 1;
  // 400, 413 and a missing permission are mistakes on our side
  const ours =
    status === 400 ||
    status === 413 ||
    type === 'INSUFFICIENT_PERMISSION_EXCEPTION';
  logger.log(ours ? 'error' : 'warn', '[Alexa Gateway] Event not accepted', {
    user: ref,
    kind,
    outcome,
    status,
    type,
  });
  return { ok: false, outcome, status, type };
}

let warnedNotConfigured = false;
/**
 * At start-up: warn once when Login with Amazon credentials are missing.
 * Linking still works, but no events reach Alexa. Returns whether they are
 * configured.
 */
function warnIfNotConfigured() {
  if (credentials()) return true;
  if (!warnedNotConfigured) {
    warnedNotConfigured = true;
    logger.log(
      'warn',
      '[Alexa Gateway] ALEXA_CLIENTID or ALEXA_CLIENTSECRET is not set: Alexa linking succeeds without exchanging the grant code, and no events (state or device changes) are sent to Alexa'
    );
  }
  return false;
}

module.exports = {
  options,
  stats,
  throttle,
  credentials,
  errorCategory,
  getAccessTokenAsync,
  accessAndCodeAsync,
  acceptGrantAsync,
  markActiveIfLinkedAsync,
  unlinkAsync,
  hasGrantAsync,
  accountsWithAccessAfterAsync,
  tidyAsync,
  tidyOnStartAsync,
  sendEventAsync,
  warnIfNotConfigured,
};
