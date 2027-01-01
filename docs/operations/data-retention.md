# Data retention for release 0.58

From 0.61 the list of every store that holds personal data, with how each is exported, deleted or kept, is in code: `src/services/personal-data.js` (docs/decisions/0004-personal-data-registry.md). A test fails when a collection is missing from it. The sections below describe the 0.58 additions in more detail.
0.61 adds `deletedaccounts`: the id of each deleted account, when and why, for 60 days, to delete it again after a backup restore (docs/operations/data-requests.md).

This page lists each collection and field that release 0.58 adds to the database.
For each one it says how long the data is kept, how it gets into a data export, and how it is removed.
The export is made on Admin, Data requests or with `scripts/export-account.js` (`services/account-export.js`).
Deleting an account, in My Account, by the unused-account task or on Admin, Data requests, runs `services/account-deletion.js`.

## Account fields

These fields are part of the account document.
Deleting the account removes the document, so they all go with it.

| Field | What it holds | Kept | Export |
|---|---|---|---|
| `emailChange.previous` | The last verified email address while a changed address is not verified | Until the new address is verified or the account is deleted | `account.emailChange.previousEmail` |
| `emailChange.at` | When the address was last changed | As `emailChange.previous` | `account.emailChange.changedAt` |
| `emailRevision` | A number raised by each verification of a changed address and by a reset that cancels a change | While the account exists | Not exported. It is an internal counter and holds no personal data. |
| `passwordRevision` | A number raised by each password change and reset | While the account exists | Not exported. It is an internal counter and holds no personal data. |
| `addresses` | The addresses the account holds, its address and, while a change is pending, its last verified address | Replaced by each change, verification and reset. Removed with the account. | Not exported on its own. It repeats `email` and `emailChange.previous`. |
| `addInVersion` | The add-in version group, such as 0.5.x | While the account exists, replaced by each report | `account.addInVersion` |
| `lastPresenceAt` | When the add-in last reported its version | As `addInVersion` | `account.lastAddInPresence` |
| `duplicateInstallNotice.sentAt` | When the email about two copies of one install was sent | While the account exists | `account.duplicateInstallEmail` |
| `duplicateInstallNotice.reservedAt` | When a run started to send that email | While the account exists | Not exported. It is a lock for the sender. |
| `inactivity.warnedAddress` | A short fingerprint of the address the unused-account warning went to | Until the warning is cleared or the account is deleted | Not exported. It holds no address. |
| `inactivity.warnedRevision` | The account's `emailRevision` when the unused-account warning was recorded | As `inactivity.warnedAddress` | Not exported. It is an internal counter and holds no personal data. |
| `inactivity.refused` | An unused-account email refused by the mail server for the address. It holds which email, on how many runs, the first attempt, the period of inactivity and a short fingerprint of the address. | Until the email is sent, the address changes or the account is used again | `deletionWarning.refused` |
| `inactivity.undeliverable` | Whether the warning or reminder email was recorded as sent after three refused runs | Until the account is used again | `deletionWarning.undeliverable` |
| `inactivity.sending` | When a run claimed the account to send it an email | Until the email is recorded or fails | Not exported. It is a lock for the sender. |

The previous email address is kept until the new address is verified or the account is deleted.
The owner decided this, so that password reset keeps working with the last address the person proved they own.
Only one account can hold an address, as its address or its previous address. A unique index on `addresses`, ignoring case, enforces this. The lists are in lower case.
Accounts get the field at sign-up and when they change their address. `scripts/backfill-addresses.js` sets it for every other account and then builds the index.

## Collections

| Collection | What it holds | Kept | Export | Deletion |
|---|---|---|---|---|
| `lostpasswords` (new field `revision`) | The account's `emailRevision` when a password reset link was made | 24 hours, removed by MongoDB. A link is also removed once used, and all the account's links when its address changes or a changed address is verified. | Not exported. Links are secrets. | Removed with the account |
| `verifyemails` (new fields `email`, `revision`) | The address a verification link was sent to, and the change it belongs to | 12 hours, removed by MongoDB. A link is also removed once used. | Not exported. Links are secrets. | Removed with the account |
| `deletionnotices` | The address, language and username for the email that confirms an unused-account deletion | Until the email is sent or refused, and 30 days at most (removed by MongoDB) | Not exported. The account no longer exists. Answer a request in that time from this collection by hand. | Removed when the email is sent, or after 30 days. A deletion asked for (My Account, Admin, Data requests) removes it at once. |
| `mailadmissions` | How many emails went to an address on a UTC day, keyed by an HMAC of the address, for the limits per address | 2 days, removed by MongoDB | Not exported. It holds no address. | Removed with the account, unless another account still holds the address |
| `mailmessages` | An email waiting to be sent: its kind, the address, the account's internal ID and the values it needs (no link, no password). Once finished the address and values are removed; the kind, outcome and times stay | Finished: 7 days, removed by MongoDB. Waiting: at most 3 days, then expired | Not exported | Waiting emails removed with the account; finished ones lose the account's ID |
| `signups` | A sign-up not finished: the address, the language, how many times it was asked for and the hashes of the links sent (never a link) | 12 hours after the latest request, removed by MongoDB; removed at once when the account is created | Not exported | Removed with an account that holds the address |
| `mailsuppressions` | An address the mail server refused for good, keyed by an HMAC of the address | 180 days, removed by MongoDB | Not exported. It holds no address. | Removed with the account |
| `maildailytotals` | Emails a day by kind and outcome | Kept | Counts only | Not linked to an account |
| `mailsends` | Before 0.66: one record per account email, keyed by an HMAC of the address | 1 day, removed by MongoDB | Not exported. It holds no address. | Removed with the account |
| `adminaudits` | Changes made on the Admin page for scheduled tasks, with the admin's username | 2 years, removed by MongoDB | Not in the account export. An admin's entries can be listed by username. | Kept for the audit period, also after the admin's account is deleted |
| `taskruns` | One record per scheduled task run. It holds counts, fixed reason texts and, for a run an admin started, the admin's username. | The newest 100 per task, and 400 days at most | Not in the account export | Kept for that period |
| `scheduledtasks` | One document per task with its settings and the run in progress. `updatedBy` and `request.by` hold an admin's username. | `updatedBy` until the next change. `request.by` until the run it asked for starts. | Not in the account export | Replaced by the next change |
| `countresults` | The last result of the Refresh analytics and Find unused accounts tasks, one document each. Counts only, no personal data. | Until the next count replaces it | Not exported | Not needed |
| `notifications` | Alerts for admins about failed task runs. `dismissedBy` holds the admin who hid one. | While the alert exists. The next occurrence clears `dismissedBy`. | Not in the account export | Replaced by the next occurrence |
| `dailycounts` | Counts per day, such as emails about duplicate installs. No personal data. | 40 days, removed by MongoDB | Not exported | Not needed |

Admin usernames in audit entries are kept for the audit period of 2 years.
They show who changed a task, so they stay for that period even if the admin's account is deleted.

## Data outside MongoDB

| Data | Kept | Notes |
|---|---|---|
| Retained availability messages on the MQTT broker (`availability/<username>/<install>`) | While the add-in is connected | The add-in clears its message when it disconnects, with an empty retained message on a clean close or its Last Will when the connection drops. The web app does not store them. |
| Add-in availability counts in the web app | In memory until the app restarts | Counts only, shown on the Admin statistics page |
| The `privacy_notice` cookie | 400 days in the browser | Set when a signed-in person closes the notice about the Privacy Policy change. It holds only the policy's effective date. Nothing is stored on the account. |
| The sign-out token | Not stored | Worked out from the session ID each time |
| The list of devices whose last Alexa or Google report failed | In memory until the app restarts | Lost on restart. The next change of state is reported as usual. |
