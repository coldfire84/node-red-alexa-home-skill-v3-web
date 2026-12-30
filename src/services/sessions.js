'use strict';
///////////////////////////////////////////////////////////////////////////
// Sign-in sessions of one account, for account deletion
// (personal-data.js). The session store (Redis in production) is set at
// start-up by server/create-app.js. A session holds the username Passport
// signed in (passport.user). A deleted account's sessions are removed, so
// a session left behind cannot sign in as a new account that takes the
// same username before it expires.
//
// Reads every session (the store's all(), a SCAN in Redis): there are only
// sessions of the last 24 hours. Never rejects: a store that fails counts
// as none, and the deletion carries on.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');

// Every app made in this process registers its store (one in production)
const stores = new Set();

/** An app's session store. */
function use(sessionStore) {
  if (sessionStore) stores.add(sessionStore);
}

// [{ id, session, store }] for every session in every store
async function allAsync() {
  const out = [];
  for (const store of stores)
    for (const entry of await storeAllAsync(store))
      out.push(Object.assign(entry, { store }));
  return out;
}

// [{ id, session }] for every session in one store
function storeAllAsync(store) {
  if (typeof store.all !== 'function') return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    store.all((err, sessions) => {
      if (err) return reject(err);
      // connect-redis: an array, each with its id; MemoryStore: an object
      // of id -> session
      if (Array.isArray(sessions))
        return resolve(sessions.map((s) => ({ id: s && s.id, session: s })));
      return resolve(
        Object.entries(sessions || {}).map(([id, s]) => ({
          id,
          session: typeof s === 'string' ? JSON.parse(s) : s,
        }))
      );
    });
  });
}

const destroyAsync = ({ store, id }) =>
  new Promise((resolve, reject) =>
    store.destroy(id, (err) => (err ? reject(err) : resolve()))
  );

const isFor = (username) => (entry) =>
  Boolean(entry.id) &&
  entry.session &&
  entry.session.passport &&
  entry.session.passport.user === username;

async function entriesForAsync(username) {
  return (await allAsync()).filter(isFor(username));
}

/** How many sessions are signed in as username. */
async function countForUsernameAsync(username) {
  try {
    return (await entriesForAsync(username)).length;
  } catch (e) {
    return null;
  }
}

/**
 * Removes every session signed in as username; resolves how many. Rejects
 * when the store fails, so the deletion stops while the account is still
 * there and is finished later (services/account-deletion.js).
 */
async function removeForUsernameAsync(username) {
  let removed = 0;
  try {
    for (const entry of await entriesForAsync(username)) {
      await destroyAsync(entry);
      removed += 1;
    }
  } catch (e) {
    logger.log('warn', '[Sessions] Sessions of a deleted account not removed', {
      error: e && e.name,
      removed,
    });
    throw e;
  }
  return removed;
}

module.exports = { use, countForUsernameAsync, removeForUsernameAsync };
