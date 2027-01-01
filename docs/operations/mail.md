# Mail

Every email the site sends goes through one queue in MongoDB and one sender,
over SMTP. This page covers how that works, what to watch, and how to change
the mail server. The decision is in
[docs/decisions/0010](../decisions/0010-email-first-sign-up-and-mail-queue.md).

## How it works

- Code that needs an email calls `mail.send(kind, ...)` (or
  `mail.sendAndWait` when the page waits for the result) in
  `src/services/mail`. That writes a message to `mailmessages` before the
  page answers. Nothing else sends email: `src/services/mail/smtp.js` is the
  only module that uses nodemailer.
- A message holds its kind, the address, the account's internal ID and the
  values its template needs. It never holds a link, a password or the email
  body: the sender renders the email when it sends it.
- One sender holds a lease (`maillocks`), so an old and a new container
  never both send during a switch. It takes one due message at a time, in
  two lanes (account and operational), within `MAIL_HOURLY_LIMIT`,
  `MAIL_OPERATIONAL_PER_HOUR` and `MAIL_PER_SECOND`. The hour is counted
  from the queue, so a restart does not start a fresh hour.
- A failed send is tried again after 1, 5, 15, 60 and 240 minutes (with
  some jitter), up to the kind's attempts. A 4xx reply, or a 5xx that is not
  about the recipient, is taken as the provider's limit: the sender waits
  15 minutes before it sends anything else.
- An address the mail server refuses for good (at RCPT TO: 5.1.1, 5.1.2,
  5.1.3, 5.1.6, 5.1.10, 5.2.1, or a bare 550) is not mailed again for 180
  days (`mailsuppressions`, keyed by an HMAC of the address).
- A message not sent within 3 days expires. A finished message loses its
  address and values at once and is deleted 7 days later.
- Each outcome adds one to `maildailytotals` (day, kind, lane, outcome, a
  count; no personal data). These are kept to size a move to another
  provider.

### Delivery contract

At least once, with bounded attempts. If the process stops after the mail
server may have taken a message but before the sender recorded it, the
message is tried again at the next start, so that one email can arrive
twice. Nothing else sends a duplicate.

### Sign-up links

Sign-up asks for an email address and always gives the same answer. The
email decides what happens: a new address gets a link that works once, for
12 hours; an address with an account gets "you already have an account".
Only the SHA-256 of each link is stored (`signups`), as for verification and
reset links. Opening the link changes nothing; the account is made, verified,
when the finish form is sent, and the person is signed in.

The flag `email-first-sign-up` is the kill switch: `FLAG_OVERRIDES` with
`email-first-sign-up=off` puts back the older sign-up form. Links already
sent keep working for their 12 hours. The queue has no switch.

## What to watch

- **Admin, Mail** (`/admin/mail`, admin role, read-only): per lane the room
  left this hour, the oldest waiting message, and counts by state for the
  last hour and day; stuck messages (failed in the last day, or waiting
  longer than 15 minutes) with kind, attempts, outcome and SMTP code; the last
  SMTP error; daily and monthly totals. No address, body or link is shown,
  and nothing can be sent, re-sent or released from the page. A person whose
  email did not arrive asks for it again on the site.
- **Alerts** (Admin pages and the admin alert email): `mail.backlog` when the
  oldest account-lane message has waited more than 15 minutes, `mail.failing`
  after 5 sends in a row were not taken. Each clears by itself when its
  condition ends. Admin alert mail never raises a mail alert.
- **Logs**: `[Mail] Sent` with the kind and account ID for each email;
  `[Mail] Refused for good: address suppressed` with the kind. The server's
  reply text is never logged, as it can repeat the address.

## Settings

All in [settings.md](settings.md): `MAIL_SERVER`, `MAIL_PORT` (465),
`MAIL_SECURE` (true), `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM`,
`MAIL_PER_SECOND` (1), `MAIL_HOURLY_LIMIT` (45), `MAIL_OPERATIONAL_PER_HOUR`
(30), `MAIL_SIGNUP_PER_HOUR` (20), `MAIL_LIMIT_SECRET`. The other limits
(per address, queue size, retries, lifetimes) are named defaults in
`src/config/mail-defaults.js`, checked against each other at start.

## Changing the mail server

A change of settings only, then recreate the container:

1. Set `MAIL_SERVER`, `MAIL_PORT`, `MAIL_SECURE` (true for TLS from the start,
   port 465; false for STARTTLS, port 587), `MAIL_USER` and `MAIL_PASSWORD`
   to the new provider's SMTP endpoint and SMTP credentials. For Amazon SES
   these are the region's SMTP endpoint and SES SMTP credentials, once the
   account is out of the sandbox and the From domain is verified.
2. Set `MAIL_HOURLY_LIMIT` and `MAIL_PER_SECOND` to the new provider's limits.
3. `node scripts/check-config.js` (in the container too), recreate the container, and sign up once with a real address. Watch Admin,
   Mail for an hour.

## Local rehearsal

`npm run test:mail` (`test/e2e/mail/run.js`, podman, local only, not in CI)
starts MongoDB, Redis and Mailpit on 127.0.0.2, runs the app from this tree
against Mailpit and checks:

- an account made by 0.64.0 and left unverified: a resend, sign-up with its
  address (the already-have-an-account email) and 0.64.0's own link, which
  still verifies it;
- sign-up and finish; the same address again; a password reset;
- a change of address: the notice to the old address before the link to the
  new one, which verifies it;
- a mail server that does not answer (retried, arrives once); a permanent 550
  (failed, suppressed, nothing sent after);
- a crash with mail queued and one email being sent: after the restart every
  email arrives, the interrupted one at most twice (this waits for the dead
  process's lease, about 2 minutes);
- the sign-up email in every language;
- screenshots of each sign-up screen and email at 1440 and 390 pixels, in
  `MAIL_E2E_SHOTS` (default: a new temporary folder; needs Chromium);
- going back to 0.64.0 on the same database, with mail left queued: links
  sent by this release give 0.64.0's not-found answers, the queued mail is
  not sent, new mail is sent at once, and accounts made by this release sign
  in.

0.64.0 runs from its image (`MAIL_E2E_OLD_IMAGE`, default
`localhost/red:0.64.0`) and sends over SMTPS on port 465, as it always does,
to a second Mailpit with a certificate made for the run. The finish and reset
steps make the breached-password range request, as the live site does;
offline that check is unavailable and the password is accepted.

`npm run test:mail -- --serve` then keeps the stack running and prints the
settings for `npm run a11y`, including a sign-up link for the finish page
(`A11Y_FINISH_PATH`). Stop it with Ctrl+C; the containers are removed.
