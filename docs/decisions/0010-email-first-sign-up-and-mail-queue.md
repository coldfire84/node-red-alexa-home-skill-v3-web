# 10. Email-first sign-up, one mail queue and new passwords

- Status: accepted
- Date: 2027-01-01

## Context

Sign-up took a username, email address, country and password in one step and
created an unverified account at once. Anyone could start an account on an
address they did not hold, and sign-in could then tell whether that address had
an account. Each email was sent straight from the code that needed it: a send
that failed was lost unless its own job tried again, and the hourly limit was
counted in memory, so a restart began a fresh hour. Verification and reset
tokens were stored as they were sent. The password rule asked for 12 characters
with mixed character types.

Current practice: registration and reset give the same answer whatever the
address, in about the same time, and tokens are random, long, stored securely,
single use and short lived (OWASP Authentication and Forgot Password cheat
sheets). A password used on its own has at least 15 characters, at least 64 are
allowed, there are no composition rules, all characters are accepted, nothing is
truncated, and new passwords are compared against breached passwords (NIST SP
800-63B-4 section 3.1.1.2; OWASP Authentication cheat sheet).

## Options

- A. Keep the one-step form and add checks around it. Smallest change, but an
  account still exists before its address is proven.
- B. Email first: the address is proven by a link, then the person chooses a
  username, password and country and the account is created verified. All
  mail goes through one queue in MongoDB with one sender, over the existing
  SMTP settings.
- C. B with separate adapters for each mail provider (an SDK for Amazon SES),
  provider quota discovery and an admin console for mail. More code and
  dependencies, for a provider not used yet.

## Decision

B.

- Sign-up asks only for an email address and always answers "Check your
  email". A new address gets a link that works once, for 12 hours; an address
  with an account gets the existing "you already have an account" email. The
  account is created on the finish page, verified, and the person is signed in
  with a new session.
- Unverified accounts made before this change keep their verification, resend
  and reset paths. Nothing is asked of them.
- Sign-up, verification and reset links are 32 random bytes; only their
  SHA-256 is stored, and each is used up by one atomic update. Links sent
  before the change work until they expire.
- Every email is written to one queue and sent by one sender within the
  existing hourly limits and lanes, with bounded retries. Delivery is at least
  once: a send interrupted after the mail server took it may be sent again.
  Only route and job code can queue mail; no admin page or script can queue,
  change or resend it. The admin view is read-only.
- An address the mail server refuses for good is not mailed for 180 days.
- A finished queue record loses its address at once and is deleted after 7
  days. Daily totals per kind and outcome, with no personal data, are kept to
  size a later move to Amazon SES, which will be SMTP settings only.
- Every new password (sign-up, reset, change, the admin reset script): 15 to
  128 characters, no composition rules, any printable character and the space,
  never truncated, and checked against breached passwords behind one function
  (checkPassword: breached, ok or unavailable). The first implementation is the
  Pwned Passwords range API: only the first 5 characters of the SHA-1 are sent,
  with padding, no key and no cost. If the check is unavailable the password is
  accepted and the event is logged without the password. Existing passwords are
  not checked and keep working.
- The mail queue has no switch; the new sign-up has a kill switch, on by
  default.
- The rate limiter is not changed.

## Consequences

- No account exists before its address is proven, so sign-in no longer tells
  whether an address has an account for anything created from now on.
- Delivery now decides sign-up. Retries, the resend button and the admin view
  reduce this.
- Going back to the previous release breaks links sent by this one (people ask
  again) and drops mail still queued.
- Users whose password is older than this change keep it; the new rule applies
  when they next set one.
- The PBKDF2 settings shared with the broker are unchanged and need their own
  decision.
