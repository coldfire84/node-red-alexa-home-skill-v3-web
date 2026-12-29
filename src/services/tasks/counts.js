'use strict';
///////////////////////////////////////////////////////////////////////////
// The counts behind Statistics and Unused accounts as scheduled tasks
// (services/scheduled-tasks.js): daily, on from the start, Count
// statistics at 01:00 UTC and Count unused accounts at 02:00 UTC, before
// Delete unused accounts at 03:00. Each run counts, keeps the result in
// MongoDB (services/count-results.js), and records a summary: how many
// accounts (and devices) it counted and how long the count took, numbers
// only. The pages show the last stored result, and their Count again
// button asks for a run (Run now).
//
// They only read data: no test run, no email, and Run now works while
// the task is switched off. A run stops at its next pause when the app
// stops (ctx.signal), and keeps nothing when its lease could have
// expired (ctx.live()).
///////////////////////////////////////////////////////////////////////////

function countTask({
  name,
  title,
  description,
  hourUtc,
  page,
  facts,
  service,
}) {
  return {
    name,
    title,
    description,
    hourUtc,
    readOnly: true,
    onByDefault: true,
    page,
    confirm:
      'A run counts again and replaces the figures on the ' +
      page.title +
      ' page.',
    facts: () => facts,
    async run(ctx) {
      return service().countAndSaveAsync({
        signal: ctx.signal,
        live: ctx.live,
        runId: ctx.runId,
      });
    },
  };
}

const statistics = countTask({
  name: 'count-statistics',
  title: 'Count statistics',
  description: 'Counts accounts, devices and commands for the Statistics page.',
  hourUtc: 1,
  page: { href: '/admin/stats', title: 'Statistics' },
  facts: [
    'Count again on the Statistics page starts a run.',
    'A run only reads data.',
  ],
  service: () => require('../admin-stats'),
});

const unusedAccounts = countTask({
  name: 'count-unused-accounts',
  title: 'Count unused accounts',
  description:
    'Counts accounts never set up and accounts not used for 3 to 12 months, for the Unused accounts page.',
  hourUtc: 2,
  page: { href: '/admin/unused-accounts', title: 'Unused accounts' },
  facts: [
    'Count again on the Unused accounts page starts a run.',
    'A run only reads data.',
  ],
  service: () => require('../unused-accounts-report'),
});

module.exports = { statistics, unusedAccounts, countTask };
