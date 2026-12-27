# Unused accounts and data requests

Two maintenance scripts, both run inside the app's container (`red`) with
the app's own settings and database.

## What "last used" means

An account counts as used on a day when any of these happened: a website sign-in, the add-in's editor calling the device or state API with the account's password, a message from the account's Node-RED on the broker (state, responses, its "online" message), or a call from Alexa or Google. MQTT logins themselves aren't recorded (the broker checks passwords in the database directly), so a Node-RED that connects counts from its first message. That mixes identity use and account activity; it is close enough to tell used accounts from unused ones, and it is not a last-login date.

## Deleting accounts not used for two years

`scripts/inactive-accounts.js` deletes accounts that have not been used for
24 months, after two email warnings.

**Last use** is the latest of the account's `lastSeen` days (Alexa, Google,
Node-RED, a sign-in to the site). Tracking started with release 0.55
(deployed 24 December 2026). An account with no `lastSeen` counts from
that day, or from the moment it was created if that is later (a created
date in the future counts as now). Older use is not inferred and nothing
is rounded down, so nothing can be deleted before 24 December 2028.

**Timeline**

| When | What happens |
| --- | --- |
| 30 days before two years without use | First warning email; the deletion day is set (`inactivity.deleteOn`) |
| 7 days before the deletion day | Reminder email |
| The deletion day | Account deleted, then a short confirmation email |

- Every warning gives at least 30 days' notice, counted from when the mail
  server accepted it. A deletion needs all three: two years since last use,
  30 days since the warning, and the deletion day stated in the warning
  (worked out again if it is missing). If the job has not run for a while
  and finds an account already past two years, it sends the first warning
  and deletes 30 days later.
- Before each email the job claims the account, reads the address again
  and records the email once sent, so overlapping runs send it once. A
  claim left by a run that stopped is taken over after a day.
- Just before a deletion the account is read and checked again, and marked
  as being deleted only if it has not been used since. If it has, nothing
  is touched and it counts as "used again just before deletion".
- Any use after the warning (a sign-in, or a device used through Alexa,
  Google Home or Node-RED) keeps the account: the next run clears the
  warning.
- Emails are in the account's chosen language (English if none) and go to
  unverified addresses too.
- Superuser accounts are never warned or deleted. Accounts with no email
  address cannot be warned, so they are kept and counted.
- A warning that fails to send is not recorded; the next run tries again,
  and the 30 days start from the warning that was sent.
- Deletion removes the same data as **Delete account** in My Account
  (`src/services/account-deletion.js`): its devices and their state, its
  Alexa and Google Home links and tokens, the Login with Amazon tokens, its
  MQTT topics entry and any verification or password reset codes, then the
  account record last. A deletion that stops part way (in the job or in My
  Account) leaves the account marked; the next run finishes it, 15 minutes
  or more after it started.

### Running it

Try a dry run first. It changes nothing and sends nothing:

```sh
docker exec red node scripts/inactive-accounts.js
```

It is not scheduled yet. Nothing can be due before late 2028 (tracking started on 2026-12-24), so 0.57 ships the job without a schedule. The next release runs it inside the app (a database-held daily run with a lease, so only one process runs it), with an Admin page to switch it on, see a dry-run forecast and recent runs, and change its settings within what the privacy notice promises. Until then, run it by hand as above if needed.

Options:

- `--apply`: send the emails and delete. Without it, the script only counts.
- `--limit <n>`: delete at most n accounts in one run (default 50).
- `--max-emails <n>`: send at most n warnings and reminders in one run
  (default 200). The rest go on later runs, each still with 30 days'
  notice. The first warnings for accounts with no `lastSeen` all fall due
  on 24 November 2028, so this cap spreads them out.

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
Used again just before deletion (kept): 0
Being emailed by another run (skipped): 0
Warnings cleared (used again): 1
Due a warning but no email address (kept): 0
Left for a later run (over the limits): 0 warnings, 0 deletions
Failed: 0 warnings, 0 reminders, 0 deletions, 0 confirmations
```

- **Accounts checked**: accounts that might have something due (warned, or
  old enough to be close). This is not the number of accounts on the site.
- **Left for a later run**: over `--limit` or `--max-emails`. These are
  handled on the next runs.
- **Being emailed by another run**: another run (or one that stopped less
  than a day ago) holds the account's email claim.
- Mail log lines name the subject and, on failure, the error code only
  (such as `EENVELOPE, SMTP 550`), never the address or the server's text.
- **Failed**: exit status 1. Failed warnings and reminders are retried on
  the next run. A failed deletion leaves the account in place and is
  retried. A failed confirmation is not retried, because the account is
  already gone. If failures repeat, check the mail settings and the app's
  log.

In a dry run, the same lines read "due" instead of "sent" or "deleted".

Exit status: 0 done; 1 something failed, or the run was refused; 2 the
arguments were wrong.

## Data export on request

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
