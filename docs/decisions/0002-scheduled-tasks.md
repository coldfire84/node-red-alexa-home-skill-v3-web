# 2. Scheduled tasks

- Status: proposed
- Date: 2026-12-27

## Context

The unused-account job (scripts/inactive-accounts.js, src/services/inactive-accounts.js,
docs/operations/inactive-accounts.md) ships in 0.57 without a schedule. It is run
by hand inside the app's container. The privacy notice
(src/interfaces/views/fragments/privacy-policy.ejs) promises that an account not
used for two years is deleted, after a warning email 30 days before and a
reminder 7 days before. Tracking started on 24 December 2026, so nothing can be
due before late 2028, but the job has to run every day from then on, and nobody
should have to remember it.

The job already protects itself: before each email it claims the account, it
checks an account again just before deleting it, it takes over a claim left by
a stopped run after a day, and it stops at a limit (50 deletions and 200 emails
a run by default). It refuses to run in preview mode, and refuses to act
without the mail settings.

What a scheduler has to give us:

- The job runs inside the app, on a daily schedule, with no setup on the host.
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
- Failures are recorded, retried a limited number of times, and the admin is
  told when they repeat.
- Every job is off until an admin switches it on.
- An Admin page: switch a job on and off, change its schedule and settings
  within fixed limits, run it now or as a dry run, see recent runs, and see who
  changed what.
- Run records hold counts only, never user names, addresses or ids.

## Options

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
- The lease, the schedule, the settings and the audit sit in one small model
  we can read and test with the in-memory MongoDB the tests already use.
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
- Its own collection and document shape; the settings, guard rails, audit,
  run history in our shape and the Admin page are still ours to write. The
  library replaces the lease and the timer, the smaller part of the work.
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

## Decision

Proposed: option A, our own small runner. Neither library pays for itself:
Agenda brings two packages and an ESM-only core to replace the smallest part of
the work, and croner solves a scheduling problem we do not have. Revisit if
jobs ever need cron patterns, many jobs need to run side by side, or the
runner grows past the lease, timer and run records.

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
- Clock: every time is UTC. Schedules are "daily at an hour, UTC", so there is
  no daylight saving shift; the page says UTC wherever it shows a time.
- Preview mode: the runner does not start, and the page is read-only.
- Mail: a job can declare that it needs mail; without `MAIL_SERVER` and
  `MAIL_USER` it cannot be switched on, and a run is refused and recorded.
- Failure: a failed run is retried after an hour, at most twice, then waits
  for its next scheduled time. Three failed runs in a row send one email to
  the admin accounts and show a notice on the Admin pages until a run
  succeeds.
- Every job is off until switched on, and switching on never starts a run;
  the first run is at the next scheduled time, or when Run now is pressed.

## Consequences

- New collections: `scheduledtasks`, `taskruns` and `taskaudits`. They are
  created by the live app, never by preview mode.
- The unused-account job takes its settings from the Admin page instead of
  constants, within floors fixed in code that match what the privacy notice
  promised in 0.57. The notice and the warning emails show the current
  settings.
- The command-line script stays for manual runs and takes the same lease, so a
  manual run and a scheduled run cannot overlap.
- New jobs register with the runner; a job must be safe to stop between items
  and safe to run twice.
