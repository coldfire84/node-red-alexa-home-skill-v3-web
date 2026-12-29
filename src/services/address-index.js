///////////////////////////////////////////////////////////////////////////
// The unique index on the addresses each account holds
///////////////////////////////////////////////////////////////////////////
// accounts.addresses lists the addresses an account holds (services/
// email-change.js): its address and, while a change is pending, its last
// verified address too, each in lower case. One unique index over every
// account's list keeps two accounts from holding one address, whichever
// field it is in, ignoring case as the account email index does.
//
// The index is built by scripts/backfill-addresses.js --apply, once every
// account has its list, never at start-up: the model does not declare it,
// so Mongoose does not build it. The app only reports whether it exists.
// Without it the address checks before a change still apply.
//
// Accounts created before the cutoff of the account email index
// (services/account-indexes.js) may already share an address with another
// account, ignoring case. Such an address is listed in the account's
// sharedAddresses instead (set by the backfill script) and left out of its
// addresses, so those accounts keep working and the index can be built.
// Every other address they take is listed as usual, and the address checks
// before a change still look at email and emailChange.previous of every
// account, so nobody can take an address a left-out account holds.
'use strict';

const NAME = 'accounts_addresses_ci_unique';
const COLLECTION = 'accounts';
const SPEC = {
  key: { addresses: 1 },
  name: NAME,
  unique: true,
  collation: { locale: 'en', strength: 2 },
  partialFilterExpression: { addresses: { $type: 'string' } },
};

/**
 * The addresses list for an address and, while a change is pending, the
 * last verified address: lower case, blank ones left out, each once, and
 * none of shared (an account's sharedAddresses).
 */
function addressesOf(email, previous, shared) {
  const out = [];
  const skip = Array.isArray(shared) ? shared : [];
  for (const value of [email, previous]) {
    if (typeof value !== 'string') continue;
    const lower = value.trim().toLowerCase();
    if (lower !== '' && !out.includes(lower) && !skip.includes(lower))
      out.push(lower);
  }
  return out;
}

/** The addresses list an account document should have. */
function addressesFor(account) {
  const change = account && account.emailChange;
  const previous =
    change && typeof change.previous === 'string' ? change.previous : undefined;
  return addressesOf(
    account && account.email,
    previous,
    account && account.sharedAddresses
  );
}

/** The index as it exists, or null. db: the driver's Db. */
async function findIndexAsync(db) {
  try {
    const indexes = await db.collection(COLLECTION).indexes();
    return indexes.find((i) => i.name === NAME) || null;
  } catch (e) {
    // A database without accounts yet has no collection
    if (e.code === 26 || e.codeName === 'NamespaceNotFound') return null;
    throw e;
  }
}

/** Builds the index (the accounts must not clash). */
async function buildIndexAsync(db) {
  const { key, ...options } = SPEC;
  await db.collection(COLLECTION).createIndex(key, options);
}

/** Logs whether the index exists, a warning when it does not; never throws. */
async function logIndexStatusAsync(db, logger) {
  try {
    if (await findIndexAsync(db)) {
      logger.log('info', '[Core] Address index ' + NAME + ' present');
      return;
    }
    logger.log(
      'warn',
      '[Core] Address index ' +
        NAME +
        ' missing: run node scripts/backfill-addresses.js, then with --apply' +
        ' (docs/operations/release-0.58.md)'
    );
  } catch (e) {
    logger.log('warn', '[Core] Unable to check the address index: ' + e.message);
  }
}

module.exports = {
  NAME,
  SPEC,
  addressesOf,
  addressesFor,
  findIndexAsync,
  buildIndexAsync,
  logIndexStatusAsync,
};
