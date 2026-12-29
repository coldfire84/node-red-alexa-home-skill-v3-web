'use strict';
// All mail the app sends stays under one hourly ceiling
// (services/mail-budget.js, MAIL_HOURLY_LIMIT), below the mail provider's
// lowest hourly limit, in two lanes: account mail (the default) and
// operational mail (MAIL_OPERATIONAL_PER_HOUR at most). The mailer takes a
// place before each email; past the ceiling it sends nothing and reports
// 'limit', so a paced job stops its run.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { SRC }) => {
  const mailBudget = require(path.join(SRC, 'services', 'mail-budget'));

  await t.test('the operational lane uses at most its share, and account mail the rest', async () => {
    const budget = mailBudget.create({ perHour: 5, operationalPerHour: 3 });
    assert.equal(budget.take(0, { lane: 'operational' }), true);
    assert.equal(budget.take(0, { lane: 'operational' }), true);
    assert.equal(budget.take(0, { lane: 'operational' }), true);
    assert.equal(budget.take(0, { lane: 'operational' }), false, 'operational mail stops at its share');
    assert.equal(budget.take(0), true, 'account mail is the default lane');
    assert.equal(budget.take(0, { lane: 'account' }), true);
    assert.equal(budget.take(0, { lane: 'account' }), false, 'the total is never exceeded');
    assert.equal(budget.take(0, { lane: 'operational' }), false);
    assert.deepEqual(budget.stats.lanes, {
      account: { sent: 2, refused: 1 },
      operational: { sent: 3, refused: 2 },
    });
    assert.deepEqual([budget.stats.sent, budget.stats.refused], [5, 3]);
  });

  await t.test('account mail may use the whole hour, and is never starved by operational mail', async () => {
    const budget = mailBudget.create({ perHour: 4, operationalPerHour: 3 });
    for (let i = 0; i < 4; i++) assert.equal(budget.take(0), true, 'account email ' + (i + 1));
    assert.equal(budget.take(0, { lane: 'operational' }), false, 'nothing left for operational mail');
    // An hour later both lanes have room again; operational mail at its
    // share still leaves room for account mail
    const later = 60 * 60 * 1000 + 1;
    for (let i = 0; i < 5; i++) budget.take(later, { lane: 'operational' });
    assert.equal(budget.stats.lanes.operational.sent, 3);
    assert.equal(budget.take(later), true, 'account mail still has room');
    assert.equal(budget.take(later), false);
    assert.throws(() => budget.take(later, { lane: 'bulk' }), /lane/);
  });

  await t.test('the lane settings: defaults, a share that is too big, and the old reserve', async () => {
    const warnings = [];
    const warn = (m) => warnings.push(m);
    assert.deepEqual(mailBudget.settingsFrom({}, warn), { perHour: 45, operationalPerHour: 30 });
    assert.deepEqual(
      mailBudget.settingsFrom({ MAIL_HOURLY_LIMIT: '40', MAIL_OPERATIONAL_PER_HOUR: '10' }, warn),
      { perHour: 40, operationalPerHour: 10 }
    );
    assert.deepEqual(warnings, []);
    // The share must be below the total: it is clamped, with one warning
    assert.deepEqual(
      mailBudget.settingsFrom({ MAIL_HOURLY_LIMIT: '20', MAIL_OPERATIONAL_PER_HOUR: '20' }, warn),
      { perHour: 20, operationalPerHour: 19 }
    );
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /MAIL_OPERATIONAL_PER_HOUR/);
    // The default share is clamped too under a small total
    warnings.length = 0;
    assert.deepEqual(mailBudget.settingsFrom({ MAIL_HOURLY_LIMIT: '10' }, warn), { perHour: 10, operationalPerHour: 9 });
    assert.equal(warnings.length, 1);
    // MAIL_ACCOUNT_RESERVE is no longer read: it is ignored, with one warning
    warnings.length = 0;
    assert.deepEqual(mailBudget.settingsFrom({ MAIL_ACCOUNT_RESERVE: '15' }, warn), { perHour: 45, operationalPerHour: 30 });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /MAIL_ACCOUNT_RESERVE.*ignored/);
    // The process ceiling warns once, however much mail it then sends
    warnings.length = 0;
    const budget = mailBudget.create({ perHour: 3, operationalPerHour: 5, warn });
    assert.equal(budget.operationalPerHour, 2);
    for (let i = 0; i < 4; i++) budget.take(0, { lane: 'operational' });
    assert.equal(warnings.length, 1);
    // The unused-account job's default pace fits in the operational share,
    // so it does not stop on the ceiling
    const task = require(path.join(SRC, 'services', 'tasks', 'inactive-accounts'));
    assert.ok(task.limitsFrom({}).perHour <= mailBudget.settingsFrom({}, warn).operationalPerHour);
  });

  await t.test('the mailer applies the operational lane to mail sent with { lane: operational }', async () => {
    const file = require.resolve(path.join(SRC, 'services', 'sendemail'));
    const stubbed = require.cache[file];
    delete require.cache[file];
    try {
      const Mailer = require(file);
      const shared = mailBudget.shared();
      const saved = [shared.perHour, shared.operationalPerHour];
      shared.perHour = 2;
      shared.operationalPerHour = 0;
      try {
        const outcome = await new Promise((resolve) => new Mailer().send('a@example.test', 'b@example.test', 's', 't', 'h', (ok, info) => resolve({ ok, info }), { lane: 'operational' }));
        assert.equal(outcome.ok, false);
        assert.equal(outcome.info.outcome, 'limit');
      } finally {
        [shared.perHour, shared.operationalPerHour] = saved;
      }
    } finally {
      require.cache[file] = stubbed;
    }
  });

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
