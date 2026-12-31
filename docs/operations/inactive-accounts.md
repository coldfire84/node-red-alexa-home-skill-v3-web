# Unused accounts and data requests

The unused-account task and two maintenance scripts, all run inside the
app's container (`red`) with the app's own settings and database.

## What "last used" means

An account counts as used on a day when any of these happened: a website sign-in, the add-in's editor calling the device or state API with the account's password, a message from the account's Node-RED on the broker (state, responses, its "online" message), or a call from Alexa or Google. MQTT logins themselves aren't recorded (the broker checks passwords in the database directly), so a Node-RED that connects counts from its first message. That mixes identity use and account activity; it is close enough to tell used accounts from unused ones, and it is not a last-login date.

## Deleting accounts not used for one year

The app deletes accounts that have not been used for 12 months, after two
email warnings. It runs as a scheduled task inside the app (**Admin,
Scheduled tasks**); `scripts/inactive-accounts.js` is kept for manual dry
runs and runs.

**Last use** is the latest of the account's `lastSeen` days (Alexa, Google,
Node-RED, a sign-in to the site). Tracking started with release 0.55
(deployed 24 December 2026). An account with no `lastSeen` counts from
that day, or from the moment it was created if that is later (a created
date in the future counts as now). Older use is not inferred and nothing
is rounded down, so nothing can be deleted before 24 December 2027.

The period, the warning and reminder days and the tracking start are
constants in `src/services/inactive-accounts.js` (`SETTINGS`), not
settings: they are what the privacy notice and the emails promise.

**New deletions of unused accounts are off for now.** From 0.58 the privacy
notice and the emails state one year, and the notice takes effect on its
effective date (`src/services/privacy-notice.js`). Until a change released
on or after that date sets `NOTICE_LIVE` to `true` in
`src/services/inactive-accounts.js`, a real run only finishes deletions
that have already started, including accounts whose owners asked for
deletion in My Account, and sends their confirmation emails. Warning and
reminder emails and new deletions of unused accounts start with that change.
The task can be switched on, and **Run now**, `--apply` and test runs work
as usual. All feature switches are listed together in
[Feature switches](feature-flags.md).

**Timeline**

| When | What happens |
| --- | --- |
| 30 days before one year without use | First warning email; the deletion day is set (`inactivity.deleteOn`) |
| 7 days before the deletion day | Reminder email |
| The deletion day, and 7 days after the reminder | Account deleted, then a short confirmation email |

The deletion day is a time: the full notice period from when the mail
server accepted the email, rounded up to the next 03:00 UTC (the run
time). The email states that day, the account stores it, and the job
deletes on the first run at or after it. If acceptance is delayed past a
run time, the stored day moves on with it, never earlier than the day the
email stated.

- Every warning gives at least 30 days' notice, counted from when the mail
  server accepted it. A deletion needs all of: one year since last use,
  30 days since the warning, the deletion day stated in the warning, and a
  reminder sent at least 7 days before. If the job has not run for a while
  and finds an account already past the year, it sends the first warning
  and deletes 30 days later at the earliest. A reminder sent late moves the
  deletion day to 7 days after it.
- Before each email the job claims the account, reads the address again
  and records the email once sent, so overlapping runs send it once. A
  claim left by a run that stopped is taken over after a day.
- Just before a deletion the account is read and checked again, and marked
  as being deleted only if it has not been used since. If it has, nothing
  is touched and it counts as "used again just before deletion".
- Any use after the warning (a sign-in, or a device used through Alexa,
  Google Home or Node-RED) keeps the account: the next run clears the
  warning.
- Emails are in the account's chosen language (English if none). They go to
  the last verified address. While a change of address is pending, that is
  the address before the change.
- If the last verified address changes after the warning, the next run
  clears the warning. The run after that warns the new address.
- Superuser accounts are never warned or deleted. Accounts with no verified
  email address cannot be warned, so they are kept and counted.
- Deletion removes the same data as **Delete account** in My Account
  (`src/services/account-deletion.js`): its devices and their state, its
  Alexa and Google Home links and tokens, the Login with Amazon tokens, its
  MQTT topics entry and any verification or password reset codes, then the
  account record last. A deletion that stops part way (in the job or in My
  Account) leaves the account marked; the next run finishes it, 15 minutes
  or more after it started.

### Sending pace and mail errors

Emails go out at a steady pace inside a daily sending window, so a backlog
never meets the mail provider's limits:

| Setting | Default | Meaning |
| --- | --- | --- |
| `INACTIVE_SEND_WINDOW` | `03:00-07:00` | UTC window for emails; nothing is sent outside it |
| `INACTIVE_SEND_PER_HOUR` | `30` | emails per hour (one every 2 minutes) |
| `INACTIVE_MAX_DELETIONS` | `50` | deletions per run |

A run sends at most the window's hours times the hourly pace (120 at the
defaults), which is well under the provider's daily limit. Reminders go
first, then deletions, then new warnings (oldest last use first); the rest
wait for the next run, and a late warning still gives 30 days' notice. A
value that does not parse refuses the run ("bad limit"), shown on the
Admin page, where the settings are named in words (the sending window,
the emails an hour, the deletions a run). The run time should be inside
the window; the page warns when it is not.

All mail the web app sends also stays under one hourly limit, shared by
two lanes:

- **Account emails**: the emails a person asked for (sign-up,
  verification, password reset, "you already have an account", address
  changes).
- **Operational emails**: the emails the service sends on its own, such as
  this job's warnings, reminders and confirmations, and the emails about
  two copies of one Node-RED install.

| Setting | Default | Meaning |
| --- | --- | --- |
| `MAIL_HOURLY_LIMIT` | `45` | all emails in any hour, both lanes together (below the provider's lowest hourly limit) |
| `MAIL_OPERATIONAL_PER_HOUR` | `30` | the most operational emails in any hour; it must be below `MAIL_HOURLY_LIMIT` |

Operational emails may use at most their share. Account emails may use
everything the operational emails have not used, so they always have at least
15 an hour at the defaults, and all 45 when nothing else is sending. A
share at or above the total is lowered to one below it, and the log says
so once at start-up. `MAIL_ACCOUNT_RESERVE`, used before 0.60, is no
longer read: if it is still set, the log says once that it is ignored, and
it can be removed. Keep `INACTIVE_SEND_PER_HOUR` at or below
`MAIL_OPERATIONAL_PER_HOUR` (30 at the defaults). An email past the limit
is not sent and counts as a provider limit, so the run stops and the next
run carries on. A sign-up, verification or reset email the ceiling refuses,
or that the mail server refuses, does not count towards the limits per
address, so the person can ask again. The Admin statistics page counts the
emails sent and held back in each lane.

What a failed send means (`src/services/mail-outcome.js`, from the SMTP
codes only):

- **Limit** (a 4xx reply, or a 5xx such as a sending limit): sending stops
  for the run at once; the run is recorded as failed ("mail limit") and
  retried an hour later.
- **Unavailable** (no connection, sign-in refused): the same, as "mail
  unavailable".
- **Refused for the address**: only a permanent failure for the recipient,
  given in answer to `RCPT TO` (5.1.1 unknown mailbox, 5.1.2, 5.1.3,
  5.1.6, 5.1.10 or 5.2.1). Any other 5xx (the sender, the message, a
  policy, or no clear code) counts as a limit and stops the run. The
  warning or reminder is tried again on the next run. After three refused
  runs at the same address, for the same step and the same period of
  inactivity, it is recorded as sent at the first attempt and marked
  undeliverable (`inactivity.undeliverable`), so the account follows the
  same timeline from that first attempt. A new address starts the count
  again; a temporary error in between leaves it as it is. A refused
  confirmation is counted and not retried, because the account is already
  gone. Codes are read strictly (three parts, such as 5.1.1); anything
  else counts as a limit.

Just before each email goes to the mail server the account is read again
(still due, the address as it is now), and the window is checked again at
the hand-off; the next slot counts from the hand-off. For a refusal, the
first attempt is the hand-off time.

A deleted account's records go first; the account record, still marked as
being deleted, holds the confirmation email until it is sent with a slot and
while the run still holds its lease (on a later run if need be), and is
removed then.

### The scheduled task

**Admin, Scheduled tasks** shows the task's state and lets a superuser:

- switch it on or off (it starts off; switching on needs `MAIL_SERVER`
  and `MAIL_USER`, and sets the first run for the next run time; it
  never starts a run at once);
- change the daily run time (UTC, on the hour; default 03:00);
- **Run now** (only when on) and **Start test run** (any time; it changes
  nothing, sends nothing, and records a forecast of what is coming up and how
  long the backlog takes at the pace);
- see the last 20 runs (counts only) and the last 20 changes, each with who
  made it.

How it runs:

- Each app process checks once an hour (and two minutes after start). One
  process at a time holds the task's lease in the database
  (`scheduledtasks`), renewed every minute. Every write a run makes
  matches its lease, so a process that lost it changes nothing. Before
  each email and each deletion the run checks its own deadline and stops
  if its lease could have expired, even if a renewal is still hanging.
- A lease left by a process that stopped expires after 10 minutes; the
  next check clears it, records that run as interrupted, and uses one
  retry, in one update.
- A run that fails, is refused or is interrupted is retried an hour later,
  at most twice, then waits for the next daily run. A run interrupted by
  the app stopping is not counted as a failure; the next check picks it up.
  On shutdown a run stops before its next email or deletion; if it cannot
  stop within 3 seconds, its lease is left to expire.
- The next run time is worked out when a run ends, from the settings as
  they are then (a change on the Admin page meanwhile is kept).
- The send state (the last email, and the emails sent that UTC day) is
  kept in the task's document and shared by every run, whether scheduled,
  from **Run now** or from the script, so a restart or a second run keeps
  the gap and the day's budget. The gap and the closing time are checked
  just before each email goes to the mail server.
- **Run now** and **Start test run** wait one at a time; a second click while one
  waits does nothing.
- Each run leaves a record in `taskruns` (counts only; the last 100 per
  task, and none older than 400 days). Changes go to `adminaudits` (kept
  two years).
- A failed run sends one email to each admin account with an email address (at
  most one a day while it keeps failing; the first failed send stops the
  rest, and at a sending limit nothing more is tried that day; a run that
  failed at the provider's sending limit sends no email, only the notice) and shows a notice on every Admin
  page until a run succeeds or someone dismisses it. The email and the
  notice name the task, the time and the reason only.
- Preview mode (`PREVIEW_MODE=1`) starts no timer and changes nothing; the
  Admin page shows the state read-only.

**Find unused accounts** runs daily at 02:00 UTC, an hour before Delete
unused accounts. It counts accounts never set up, unused since tracking
started, or set up with no use for 3, 6, 9 and 12 months, and works out what
Delete unused accounts would do if it ran now: first warnings, final
warnings and deletions. The Delete unused accounts page shows those three
counts. Run now on that page sends them with the request, and if a count has
changed by the time the run starts, the run stops before any change and
records "The counts changed before the run started". Open the page again to
see the new counts. Counts only, no personal data.

### Running it by hand

A dry run changes nothing and sends nothing, and needs no lease:

```sh
docker exec red node scripts/inactive-accounts.js
```

Options:

- `--apply`: send the emails and delete. It takes the task's lease, so it
  is refused while a scheduled run is going, sends at the same pace and in
  the same window, and leaves a run record shown on the Admin page. It
  does not change the next run time or the failure count.
- `--limit <n>`: delete at most n accounts in this run (only lowers
  `INACTIVE_MAX_DELETIONS`).
- `--max-emails <n>`: send at most n warnings and reminders in this run
  (only lowers the run's budget).

The script refuses to run in preview mode (`PREVIEW_MODE=1`), and refuses
`--apply` when `MAIL_SERVER` or `MAIL_USER` is not set. Mail also goes
through the sender's own preview guard.

`INACTIVE_TRACKING_START` (`YYYY-MM-DD`) can only move the tracking start
day later than 24 December 2026; an earlier or malformed value is ignored.
Set it only if `lastSeen` data was lost.

### Reading the output

The output holds counts only, never user names, email addresses or ids.

```text
Run (--apply)
Accounts checked: 12
First warnings sent: 3
Reminders sent: 1
Accounts deleted: 2
Deletions stopped part way, finished: 0
Deletion confirmations sent: 2
Deletion confirmations waiting for a later run: 0
Used again just before deletion (kept): 0
Being emailed by another run (skipped): 0
Warnings cleared (used again): 1
Due a warning but no email address (kept): 0
Left for a later run (over the limits): 0 warnings, 0 reminders, 0 deletions
Refused for the address (tried again next run): 0 warnings, 0 reminders; 0 confirmations (not retried)
Recorded as undeliverable after three refused runs: 0 warnings, 0 reminders
Failed: 0 warnings, 0 reminders, 0 deletions, 0 confirmations
```

- **Accounts checked**: accounts that might have something due (warned, or
  old enough to be close). This is not the number of accounts on the site.
- **Left for a later run**: over the pace, the window or the caps. These
  are handled on the next runs.
- **Being emailed by another run**: another run (or one that stopped less
  than a day ago) holds the account's email claim.
- Mail log lines name the subject and, on failure, the error code only
  (such as `EENVELOPE, SMTP 550`), never the address or the server's text.
- **Failed**: exit status 1. Failed warnings and reminders are retried on
  the next run. A failed deletion leaves the account in place and is
  retried. If failures repeat, check the mail settings and the app's log.

A dry run reads "due" instead of "sent" or "deleted", and adds the
forecast: what falls due in the next 7, 30 and 90 days, and how long the
backlog takes at the pace.

Exit status: 0 done; 1 something failed, sending stopped at a mail limit,
or the run was refused; 2 the arguments were wrong.

## Data export on request

From 0.61 use **Admin, Data requests** (docs/operations/data-requests.md).
The script below makes the same export from the command line.

`scripts/export-account.js` writes one person's data as JSON to standard
output. Write it to a file only you can read:

```sh
(umask 077; docker exec red node scripts/export-account.js --username <name> > export.json)
(umask 077; docker exec red node scripts/export-account.js --email <address> > export.json)
```

- `--email` matches in any letter case. If more than one account has the
  address, the script stops and asks for `--username`.
- The export contains: an `about` header (what each part is, and when it
  was exported), the account details, the `lastSeen` days, linked services
  (Alexa and Google Home linked or not, and since when), any outstanding
  deletion warning, and every device with its state.
- Left out as secrets: the password hash and salt, the MQTT password, all
  OAuth and Login with Amazon codes and tokens, and device PINs.
- Nothing is logged. Standard output holds the export only. The app's own
  log lines go to standard error, and error messages never repeat the name
  or address given.

Check that the file is the right person's before you send it, and delete
your copy once it has been sent.

Exit status: 0 written; 1 no single account matches, or the export failed;
2 the arguments were wrong.
