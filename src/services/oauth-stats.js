'use strict';
///////////////////////////////////////////////////////////////////////////
// OAuth services figures for Refresh analytics: per client, the accounts
// linked (holding a refresh token), those that linked in the last 30
// days (a new link replaces the account's earlier tokens, so this counts
// links and links made again), and the last token issued; and the accounts where the linked
// platforms (activeServices) and the tokens do not agree. Counts and
// client ids only. Nightly, so a scan of the token collections is fine:
// no new index (only user is indexed).
///////////////////////////////////////////////////////////////////////////
const mongoose = require('mongoose');

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_TIME_MS = 60000;
// The platform names activeServices holds (services/func-services.js)
const PLATFORMS = ['Amazon', 'Google'];

const idAt = (date) => mongoose.Types.ObjectId.createFromTime(Math.floor(date.getTime() / 1000));

/**
 * { clients: { <application id>: { linked, newLinks, lastIssued } },
 *   platformNoToken, tokenNoPlatform }
 */
async function oauthStatsAsync({ RefreshToken, AccessToken, Account }, at, reads) {
  const read = (work) => (reads ? reads.read(work) : work());
  const since = idAt(new Date(at.getTime() - 30 * DAY_MS));
  const [links, issued, platformNoToken, tokenNoPlatform] = await Promise.all([
    read(() =>
      RefreshToken.aggregate([
        { $group: { _id: { a: '$application', u: '$user' }, first: { $min: '$_id' } } },
        {
          $group: {
            _id: '$_id.a',
            linked: { $sum: 1 },
            newLinks: { $sum: { $cond: [{ $gte: ['$first', since] }, 1, 0] } },
          },
        },
      ]).option({ maxTimeMS: MAX_TIME_MS, allowDiskUse: true })
    ),
    read(() =>
      AccessToken.aggregate([{ $group: { _id: '$application', last: { $max: '$_id' } } }]).option({ maxTimeMS: MAX_TIME_MS })
    ),
    // A platform named on the account, and no refresh token from any client
    read(() =>
      Account.aggregate([
        { $match: { activeServices: { $in: PLATFORMS } } },
        // $lookup with let and pipeline, not localField with pipeline: the
        // live database runs at feature compatibility 4.4, which refuses
        // the shorter form
        {
          $lookup: {
            from: RefreshToken.collection.name,
            let: { id: '$_id' },
            pipeline: [{ $match: { $expr: { $eq: ['$user', '$$id'] } } }, { $limit: 1 }, { $project: { _id: 1 } }],
            as: 't',
          },
        },
        { $match: { 't.0': { $exists: false } } },
        { $count: 'n' },
      ]).option({ maxTimeMS: MAX_TIME_MS })
    ),
    // A refresh token, and no platform named on the account
    read(() =>
      RefreshToken.aggregate([
        { $group: { _id: '$user' } },
        {
          $lookup: {
            from: Account.collection.name,
            let: { id: '$_id' },
            pipeline: [{ $match: { $expr: { $eq: ['$_id', '$$id'] } } }, { $project: { activeServices: 1 } }],
            as: 'acc',
          },
        },
        { $match: { 'acc.0': { $exists: true }, 'acc.activeServices': { $nin: PLATFORMS } } },
        { $count: 'n' },
      ]).option({ maxTimeMS: MAX_TIME_MS, allowDiskUse: true })
    ),
  ]);
  const clients = {};
  for (const row of links) {
    if (!row._id) continue;
    clients[String(row._id)] = { linked: row.linked, newLinks: row.newLinks, lastIssued: null };
  }
  for (const row of issued) {
    if (!row._id || !row.last) continue;
    const c = (clients[String(row._id)] = clients[String(row._id)] || { linked: 0, newLinks: 0, lastIssued: null });
    c.lastIssued = row.last.getTimestamp();
  }
  return {
    clients,
    platformNoToken: (platformNoToken[0] && platformNoToken[0].n) || 0,
    tokenNoPlatform: (tokenNoPlatform[0] && tokenNoPlatform[0].n) || 0,
  };
}

module.exports = { oauthStatsAsync };
