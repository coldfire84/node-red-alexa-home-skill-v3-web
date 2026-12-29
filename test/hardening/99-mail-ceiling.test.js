'use strict';
// All mail the app sends stays under one hourly ceiling
// (services/mail-budget.js, MAIL_HOURLY_LIMIT), below the mail provider's
// lowest hourly limit. The mailer takes a place before each email; past
// the ceiling it sends nothing and reports 'limit', so a paced job stops
// its run.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { SRC }) => {
  const mailBudget = require(path.join(SRC, 'services', 'mail-budget'));

  await t.test('all outgoing mail stays under an hourly ceiling', async () => {
    const budget = mailBudget.create({ perHour: 3 });
    let now = 0;
    const clock = () => now;
    assert.equal(budget.take(clock()), true);
    assert.equal(budget.take(clock()), true);
    assert.equal(budget.take(clock()), true);
    assert.equal(budget.take(clock()), false);
    now += 60 * 60 * 1000 + 1;
    assert.equal(budget.take(clock()), true);
    assert.equal(budget.stats.refused, 1);
    // Below the provider's lowest hourly limit (about 50) by default
    assert.ok(mailBudget.defaultPerHour() < 50);
    // The real mailer asks it before each email, and answers 'limit'
    // (paced jobs stop their run) when the hour's mail is used up
    const file = require.resolve(path.join(SRC, 'services', 'sendemail'));
    const stubbed = require.cache[file];
    delete require.cache[file];
    try {
      const Mailer = require(file);
      const shared = mailBudget.shared();
      const saved = shared.perHour;
      shared.perHour = 0;
      try {
        const outcome = await new Promise((resolve) => new Mailer().send('a@example.test', 'b@example.test', 's', 't', 'h', (ok, info) => resolve({ ok, info })));
        assert.equal(outcome.ok, false);
        assert.equal(outcome.info.outcome, 'limit');
      } finally {
        shared.perHour = saved;
      }
    } finally {
      require.cache[file] = stubbed;
    }
  });
};
