'use strict';
///////////////////////////////////////////////////////////////////////////
// Two read-only scheduled tasks (services/scheduled-tasks.js), daily and
// on from the start:
// - Refresh analytics, 01:00 UTC: updates the figures on Service
//   analytics, Accounts and Devices (services/admin-stats.js).
// - Find unused accounts, 02:00 UTC, before Delete unused accounts at
//   03:00: counts unused accounts (services/unused-accounts-report.js) and
//   what Delete unused accounts would do now (warning emails, final
//   warnings, deletions), for that task's page.
// Each run counts, keeps the result in MongoDB (services/count-results.js)
// and records a summary, numbers only. Run now works while the task is
// switched off; a run only reads data, so there is no dry run. A run
// stops at its next pause when the app stops (ctx.signal), and keeps
// nothing when its lease could have expired (ctx.live()).
// Renamed in 0.62 (formerNames): their documents and run history move to
// the new names once.
///////////////////////////////////////////////////////////////////////////

function countTask({
  name,
  formerNames,
  title,
  description,
  hourUtc,
  page,
  facts,
  service,
  preview,
}) {
  return {
    name,
    formerNames,
    title,
    description,
    hourUtc,
    readOnly: true,
    onByDefault: true,
    page,
    confirm: 'A run counts again and replaces the figures on ' + page.title + '.',
    facts: () => facts,
    async run(ctx) {
      return service().countAndSaveAsync({
        signal: ctx.signal,
        live: ctx.live,
        runId: ctx.runId,
        previewAsync: preview ? () => preview(ctx) : undefined,
      });
    },
  };
}

const refreshAnalytics = countTask({
  name: 'refresh-analytics',
  formerNames: ['count-statistics'],
  title: 'Refresh analytics',
  description: 'Updates the figures on Service analytics, Accounts and Devices.',
  hourUtc: 1,
  page: { href: '/admin/analytics', title: 'Service analytics' },
  facts: ['Refresh on Service analytics starts a run.', 'A run only reads data.'],
  service: () => require('../admin-stats'),
});

// What Delete unused accounts would do now, with its own limits and run
// hour (services/tasks/inactive-accounts.js)
async function deletionPreview(ctx) {
  const scheduled = require('../scheduled-tasks');
  const del = require('./inactive-accounts');
  let limits = {};
  try {
    limits = del.limitsFrom();
  } catch (e) {
    return null;
  }
  const state = await scheduled.runStateAsync(del.task.name);
  return del.previewAsync({
    clock: ctx.clock,
    limits,
    signal: ctx.signal,
    hourUtc: state ? state.hourUtc : del.task.hourUtc,
  });
}

const findUnusedAccounts = countTask({
  name: 'find-unused-accounts',
  formerNames: ['count-unused-accounts'],
  title: 'Find unused accounts',
  description: 'Lists accounts unused for a year, for Delete unused accounts.',
  hourUtc: 2,
  page: { href: '/admin/tasks/inactive-accounts', title: 'Delete unused accounts' },
  facts: [
    'Its counts are what Delete unused accounts shows before you run it.',
    'A run only reads data.',
  ],
  service: () => require('../unused-accounts-report'),
  preview: deletionPreview,
});

module.exports = {
  refreshAnalytics,
  findUnusedAccounts,
  countTask,
  // The names used before 0.62
  statistics: refreshAnalytics,
  unusedAccounts: findUnusedAccounts,
};
