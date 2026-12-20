///////////////////////////////////////////////////////////////////////////
// Case-insensitive unique indexes on account usernames and email addresses
///////////////////////////////////////////////////////////////////////////
// Existing accounts include duplicates that must keep working, so each index
// covers only accounts created on or after a cutoff: the moment the indexes
// were first created. Older accounts are never indexed, checked or changed.
// The indexes are created by scripts/create-account-indexes.js, never at
// start-up; the app only reports whether they exist.
'use strict';

// Compare strings ignoring letter case (and character width, so full-width
// letters match their usual forms); accents still count
const CASE_INSENSITIVE = { locale: 'en', strength: 2 };
const COLLECTION = 'accounts';
const INDEXES = [
  { name: 'accounts_username_ci_unique_new', field: 'username' },
  { name: 'accounts_email_ci_unique_new', field: 'email' },
];

/** True for a MongoDB duplicate key error (a unique index rejected a write). */
function isDuplicateKeyError(error) {
  return Boolean(error) && (error.code === 11000 || error.code === 11001);
}

function cutoffOf(index) {
  const filter = index.partialFilterExpression;
  return filter && filter.created && filter.created.$gte;
}

function hasExpectedOptions(index, spec) {
  const keys = Object.keys(index.key || {});
  return (
    keys.length === 1 &&
    index.key[spec.field] === 1 &&
    index.unique === true &&
    Boolean(index.collation) &&
    index.collation.locale === CASE_INSENSITIVE.locale &&
    index.collation.strength === CASE_INSENSITIVE.strength &&
    cutoffOf(index) instanceof Date
  );
}

async function listIndexes(collection) {
  try {
    return await collection.indexes();
  } catch (e) {
    // A database without accounts yet has no collection
    if (e.code === 26 || e.codeName === 'NamespaceNotFound') return [];
    throw e;
  }
}

/**
 * Accounts created on or after cutoff that share a username or an email
 * address, ignoring case: these would stop an index from being created.
 * Returns ids only.
 */
async function findClashes(collection, cutoff) {
  const clashes = {};
  for (const spec of INDEXES) {
    const groups = await collection
      .aggregate(
        [
          { $match: { created: { $gte: cutoff } } },
          { $group: { _id: '$' + spec.field, ids: { $push: '$_id' } } },
          { $match: { 'ids.1': { $exists: true } } },
          { $project: { _id: 0, ids: 1 } },
        ],
        { collation: CASE_INSENSITIVE }
      )
      .toArray();
    clashes[spec.field] = groups.map((group) => group.ids.map(String));
  }
  return clashes;
}

/**
 * Which of the indexes exist, and their cutoff. Read-only.
 * @param {import('mongodb').Db} db
 */
async function describeAccountIndexes(db) {
  const existing = await listIndexes(db.collection(COLLECTION));
  return INDEXES.map((spec) => {
    const index = existing.find((i) => i.name === spec.name);
    return {
      name: spec.name,
      field: spec.field,
      present: Boolean(index),
      matches: Boolean(index) && hasExpectedOptions(index, spec),
      cutoff: index ? cutoffOf(index) : undefined,
    };
  });
}

/**
 * Create the indexes if they don't exist. Idempotent: existing indexes are
 * reported and left alone, and a missing one gets the same cutoff as an
 * existing one. Existing documents are never modified. Logs counts and ids
 * only, never usernames or email addresses.
 *
 * @param {import('mongodb').Db} db
 * @param {object} [options]
 * @param {boolean} [options.dryRun] report only, change nothing
 * @param {Date} [options.now] cutoff to use when no index exists yet
 * @param {function} [options.log] receives each output line
 * @returns {Promise<{status: string, cutoff: Date, created: string[], clashes?: object}>}
 *   status: 'present' (nothing to do), 'dry-run', 'created', or 'clash'
 *   (accounts after the cutoff already clash; nothing was created)
 */
async function createAccountIndexes(db, options = {}) {
  const dryRun = Boolean(options.dryRun);
  const log = options.log || console.log;
  const collection = db.collection(COLLECTION);
  const indexes = await describeAccountIndexes(db);

  const wrong = indexes.filter((i) => i.present && !i.matches);
  if (wrong.length)
    throw new Error(
      'Index ' +
        wrong.map((i) => i.name).join(', ') +
        ' exists with different options; not changing it'
    );
  const cutoffs = [
    ...new Set(indexes.filter((i) => i.present).map((i) => +i.cutoff)),
  ];
  if (cutoffs.length > 1)
    throw new Error(
      'The account indexes have different cutoffs; not changing them'
    );

  const missing = indexes.filter((i) => !i.present);
  const cutoff = cutoffs.length
    ? new Date(cutoffs[0])
    : options.now || new Date();
  if (!missing.length) {
    log(
      'Account indexes present (' +
        indexes.map((i) => i.name).join(', ') +
        '), cutoff ' +
        cutoff.toISOString() +
        '. Nothing to do.'
    );
    return { status: 'present', cutoff, created: [] };
  }

  log((dryRun ? 'Dry run. ' : '') + 'Cutoff: ' + cutoff.toISOString());
  log(
    'Accounts created before the cutoff (not indexed): ' +
      (await collection.countDocuments({ created: { $not: { $gte: cutoff } } }))
  );
  log(
    'Accounts created on or after the cutoff: ' +
      (await collection.countDocuments({ created: { $gte: cutoff } }))
  );
  const clashes = await findClashes(collection, cutoff);
  let clashing = false;
  for (const spec of missing) {
    const groups = clashes[spec.field];
    if (groups.length) clashing = true;
    log(
      'Accounts on or after the cutoff sharing ' +
        (spec.field === 'email' ? 'an email address' : 'a username') +
        ' (ignoring case): ' +
        groups.length +
        ' group(s)' +
        (groups.length
          ? ', account ids: ' + groups.map((g) => g.join(' ')).join('; ')
          : '')
    );
  }

  if (dryRun) {
    log(
      'Would create: ' +
        missing.map((i) => i.name).join(', ') +
        (clashing ? ' (would fail: resolve the clashes above first)' : '')
    );
    return { status: 'dry-run', cutoff, created: [], clashes };
  }
  if (clashing) {
    log('Not creating indexes: resolve the clashes above first.');
    return { status: 'clash', cutoff, created: [], clashes };
  }

  // One createIndexes command: MongoDB builds the indexes together, and if
  // one fails (an account registered in the meantime clashes) none is kept.
  await collection.createIndexes(
    missing.map((spec) => ({
      key: { [spec.field]: 1 },
      name: spec.name,
      unique: true,
      collation: CASE_INSENSITIVE,
      partialFilterExpression: { created: { $gte: cutoff } },
    }))
  );
  const created = missing.map((spec) => spec.name);
  for (const name of created) log('Created ' + name);
  return { status: 'created', cutoff, created, clashes };
}

/** Log whether the indexes exist; never throws. */
async function logAccountIndexStatus(db, logger) {
  try {
    const indexes = await describeAccountIndexes(db);
    const level = indexes.every((i) => i.matches) ? 'info' : 'warn';
    logger.log(
      level,
      '[Core] Account indexes: ' +
        indexes
          .map(
            (i) =>
              i.name +
              (i.matches
                ? ' present (cutoff ' + i.cutoff.toISOString() + ')'
                : i.present
                ? ' has unexpected options'
                : ' missing')
          )
          .join(', ')
    );
  } catch (e) {
    logger.log('warn', '[Core] Unable to check account indexes: ' + e.message);
  }
}

module.exports = {
  CASE_INSENSITIVE,
  INDEXES,
  isDuplicateKeyError,
  describeAccountIndexes,
  createAccountIndexes,
  logAccountIndexStatus,
};
