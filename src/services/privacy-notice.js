'use strict';
///////////////////////////////////////////////////////////////////////////
// The Privacy Policy's effective date, and the site notice that tells
// signed-in users about a change to the policy before it takes effect.
//
// EFFECTIVE is the day the current policy takes effect (YYYY-MM-DD, UTC).
// The release that changes the policy sets it, 30 days after the release
// (docs/operations/release-0.58.md). While it holds no date, the policy
// page shows a dash for the date and the site notice is not shown.
//
// The notice is shown on every page to signed-in users until they dismiss
// it or open the Privacy Policy. Either one stores EFFECTIVE on the account
// (privacyNoticeSeen), so the notice comes back only when the date changes.
///////////////////////////////////////////////////////////////////////////

const EFFECTIVE = 'YYYY-MM-DD';

/** The effective date as a Date (UTC midnight), or null while it is unset. */
function effectiveDate() {
  const value = module.exports.EFFECTIVE;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return null;
  const at = new Date(value + 'T00:00:00Z');
  return Number.isNaN(at.getTime()) ? null : at;
}

/** True when the signed-in user should see the notice. */
function pending(user) {
  if (!user || !effectiveDate()) return false;
  return user.privacyNoticeSeen !== module.exports.EFFECTIVE;
}

/** Records that the user has seen the notice for the current date. */
async function markSeenAsync(Account, user) {
  if (!pending(user)) return false;
  const seen = module.exports.EFFECTIVE;
  await Account.updateOne(
    { _id: user._id },
    { $set: { privacyNoticeSeen: seen } }
  );
  user.privacyNoticeSeen = seen;
  return true;
}

module.exports = { EFFECTIVE, effectiveDate, pending, markSeenAsync };
