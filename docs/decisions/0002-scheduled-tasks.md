# 2. Scheduled tasks

- Status: proposed
- Date: 2026-12-27

## Context

The unused-account job (scripts/inactive-accounts.js, src/services/inactive-accounts.js,
docs/operations/inactive-accounts.md) ships in 0.57 without a schedule. It is run
by hand inside the app's container. It has to run every day once accounts start
falling due, and nobody should have to remember it.

From 0.58 an account not used for one year is deleted (0.57 said two years),
after a warning email 30 days before and a reminder 7 days before. The privacy
notice and the emails change with the release. Tracking started on 24 December
2026, so the first warnings fall due on 24 November 2027 and nothing can be
deleted before 24 December 2027. Because every account without a recorded use
counts from that same day, many accounts fall due on the same day.

The outbound mail provider limits outgoing mail per rolling hour and does not
allow bursts, and the job shares that allowance with the site's verification
and password reset emails.

The job already protects itself: before each email it claims the account, it
checks an account again just before deleting it, it takes over a claim left by
a stopped run after a day, and it stops at a limit of emails and deletions a
run. It refuses to run in preview mode, and refuses to act without the mail
settings.

What a scheduler has to give us:

- The job runs inside the app, daily, with no setup on the host.
- One run at a time, across processes. Today there is one app process, but a
  second process, a restart during a run, the preview copy (which shares the
  database) or the command-line script must never run the job at the same time
  as another run.
- Shutdown during a run stops it cleanly, and a run cut off by a crash is
  noticed and run again.
- No blocking of the event loop: requests keep being served during a run.
- Times in UTC: no daylight saving surprises.
- Nothing runs in preview mode; a job that needs mail does not run without the
  mail settings.
- A failed run is recorded and retried, and the admin is told at once.
- Every job is off until an admin switches it on.
- An Admin page: switch a job on and off, set its run time, run it now or as a
  dry run, see recent runs, and see who changed what.
- Run records and alerts hold counts only, never user names, addresses or ids.

## Options for the runner

### A. Our own small runner

A timer in the app (unref'd, so it never keeps the process alive) checks shortly
after start and then every hour. Each job is one document in a
`scheduledtasks` collection. A run starts only by taking the job's lease: one
`findOneAndUpdate` that matches when the job is due and no live lease is held,
and sets the owner, the run id and an expiry. The running process renews the
lease (a heartbeat) while the job works. Each run leaves a record with its
outcome and counts, and only the newest records are kept.

Good:

- No new dependency. Built from what the app already does: the device list
  resend (src/services/admin-resend.js) already keeps one run in one document,
  taken in one write, with an owner per process.
- The lease, the schedule and the audit sit in one small model we can read and
  test with the in-memory MongoDB the tests already use.
- The schedule we need is "daily at an hour, UTC". Working out the next run is
  a few lines of date arithmetic; no cron parser is needed.
- Preview mode, mail settings and the Admin page fit in without working
  around a library's own collections and start-up.

Bad:

- We write and own the lease and heartbeat code (roughly 200 lines with the
  run records), and its tests: races, expiry, shutdown.
- No cron expressions, retry strategies or job queues. If those are wanted
  later they have to be written, or this replaced.

### B. Agenda 6.x

agenda 6.2.9 (MIT, published 9 December 2026) is a job scheduler with locks
held in the database: a running job holds a lock for `lockLifetime`, extends
it with `job.touch()`, and is given an AbortSignal that is aborted when the
lock expires or the scheduler stops. It has `drain()` for shutdown, retry with
backoff, and optional job logs stored in the database.

Good:

- Locking, expiry, cancellation, retry and shutdown are written and used
  elsewhere.
- Cron and interval schedules with time zones, should they be needed.

Bad:

- Since 6.0 (January 2026) the storage is a separate package:
  `@agendajs/mongo-backend` 4.0.6, with `mongodb` ^6 or ^7 as a peer. agenda's
  own dependencies are debug, luxon, cron-parser, date.js and human-interval,
  the last two for schedules written in words, which we would not use. Two
  packages, about 450 kB unpacked, for one daily job.
- ESM only. It loads through Node's `require(esm)` on Node 26, but the app is
  CommonJS throughout.
- Its own collection and document shape; the run history in our shape, the
  audit, the alerts and the Admin page are still ours to write. The library
  replaces the lease and the timer, the smaller part of the work.
- It starts polling when started, so preview mode, the mail check and
  "off by default" sit around it rather than in it.
- The 6.x line has had twelve releases since 6.0.0 in January 2026.
  Upgrades would need watching.

### C. croner 11.x and our own lease

croner 11.2.1 (MIT, no dependencies, CommonJS build available) turns cron
patterns into run times, with time zones, unref'd timers and protection from
overlapping runs within one process.

Good:

- Small and dependency-free; well-defined daylight saving rules if we ever
  schedule in local time.
- Cron patterns on the Admin page, if wanted.

Bad:

- Timing only. Its overlap protection works inside one process, so the lease,
  heartbeat, run records and the rest are the same work as option A.
- For "daily at an hour, UTC" it replaces a few lines of arithmetic. It pays
  only if we need cron patterns, and we do not.

### D. Host cron calling the command-line script

A crontab entry on the host runs `docker exec red node
scripts/inactive-accounts.js --apply` once a day.

Rejected by the owner:

- The schedule lives outside the repository and the app: it has to be set up
  on every host, and is easily lost when the app moves.
- The Admin page cannot see it, switch it, or show its runs; the output goes
  to the host's mail or nowhere.
- It depends on the container's name and on `docker exec`.
- Nothing stops it running alongside a manual run or a second process except
  the job's own claims.

## Options for the job's settings

1. **Settings on the Admin page.** The inactivity period, the warning and
   reminder windows and the tracking start editable by an admin, within floors
   fixed in code, with the privacy notice and emails worded from the stored
   values. Flexible, but it needs a settings schema, guard rails, an audit of
   values, and every notice sentence rebuilt from plural fragments in 17
   languages, so that legal text changes without a release.
2. **Constants in code.** The period, the windows and the tracking start live in
   one module, next to the notice's wording. Changing them is a code change
   and a notice change, reviewed and released together.

Chosen: constants in code. The values are unlikely to change, and a change to
them is a change to what the notice promises, which belongs in a release. Only
the sending window, the hourly pace and the deletion cap are settings,
through the environment, because they depend on the mail provider's limits.

## Decision

Proposed: option A, our own small runner, with the job's values as constants.
Neither library pays for itself: Agenda brings two packages and an ESM-only
core to replace the smallest part of the work, and croner solves a scheduling
problem we do not have. Revisit if jobs ever need cron patterns, many jobs need
to run side by side, or the runner grows past the lease, timer and run records.

The design is in docs/design/0.58-scheduled-tasks.md. In short:

- Event loop: jobs are I/O bound and work in batches (cursor reads, one email
  or deletion at a time, awaited), and yield between items. One job runs at a
  time in a process. No worker threads: the work is waiting on MongoDB and the
  mail server, and a worker would need its own database connection and mailer.
  A job that needs real CPU work would justify one, and none does.
- One run at a time: an atomic lease in the job's document, renewed by a
  heartbeat, with the run id checked on every write. A process that loses its
  lease aborts the run. Jobs keep their own per-item guards, so the short
  overlap a lost lease can allow does no harm.
- Shutdown: the app's shutdown tasks abort the run, wait briefly, record it as
  interrupted and release the lease, so the next process start runs it again.
  After a crash the lease expires and the next check takes it over, recording
  the old run as interrupted.
- Clock: every time is UTC. Runs are "daily at an hour, UTC" (03:00 by
  default), so there is no daylight saving shift; the page says UTC wherever
  it shows a time.
- Preview mode: the runner does not start, and the page is read-only.
- Mail: a job can declare that it needs mail; without `MAIL_SERVER` and
  `MAIL_USER` it cannot be switched on, and a run is refused and recorded.
- Failure: a failed run is retried after an hour, at most twice, then waits
  for its next run time. Every failed run raises an alert through a small
  notification service (src/services/notifications.js): an email to each admin
  account with an address, at most one a day per task while it keeps failing,
  and a notice on the Admin pages until a run succeeds. Alerts name the task,
  the outcome and counts only.
- Every job is off until switched on, and switching on never starts a run;
  the first run is at the next run time, or when Run now is pressed.
- Paced sending: the unused-account job sends in a window (03:00 to 07:00
  UTC by default) at a steady hourly pace (40 by default), well below the
  provider's allowance so the site's own mail has room. The first limit or
  temporary SMTP error stops sending for the run; the rest waits for the next
  run, and the admins are alerted.
- Backlog: each account's deletion date comes from when its own warning was
  sent, a late reminder moves it later, and no account is deleted until 7
  days after its reminder was sent, so it always has both emails. A backlog
  drains over as many days as the pace needs, safely; the dry run forecasts
  how many.
- Undeliverable warnings: an email the mail server accepted counts as sent.
  One refused outright for that address is tried again on the next run;
  after three refused runs, the first attempt is recorded as our best
  attempt and the countdown runs from it, so an account with a dead address
  is still deleted, with both steps recorded. Bounces, once the mail
  provider reports them, count the same way, and are used only in a form
  any provider that reports bounces can supply.

## Consequences

- New collections: `scheduledtasks`, `taskruns`, `adminaudits`,
  `notifications` and `sitenotices`. They are created by the live app, never by preview mode.
- The privacy notice and the unused-account emails change from two years to
  one year in every language, with a new effective date at release. The
  notice adds that accounts never set up or used, or with no use at all since
  24 December 2026, may be deleted without notice. People are told by a
  "What changed" line on the privacy page and a site notice for a few weeks,
  not by email.
- The pace must sit below the mail provider's hourly allowance, with room
  left for the site's other mail (verification and password reset).
- The mail provider can be changed later by changing the SMTP settings (and
  the pace and window to suit its limits); no code changes.
- A read-only Unused accounts report on the Admin page gives counts to plan
  from. Removing never-used accounts is a later, separately approved one-off
  run through the job's own deletion code, after a dry run and a backup; it
  is not built in 0.58.
- The command-line script stays for manual runs and takes the same lease, so a
  manual run and a scheduled run cannot overlap.
- New jobs register with the runner; a job must be safe to stop between items
  and safe to run twice. Later features can raise their own alerts through the
  notification service.
