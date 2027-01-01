# Data requests

How to answer a request about a person's data: a copy of it, or its deletion.
The page is **Admin, Data requests** (`/admin/data-requests`). What is held where, and how each part is exported, deleted or kept, is declared in `src/services/personal-data.js` (decision 0004).

## Before anything

1. Find the account by the username or email address in the request.
2. Compare the sender of the request with the account's email address on the page. If they differ, ask the person to write from the account's address, or to sign in and use My Account.
3. Tick "The request came from ..." only when they match.

## A copy of the data

1. Select **Export JSON**. The file is `data-export-<date>-<time>Z.json`.
2. Reply to the account's email address with the file attached. Do not send it to any other address.
3. Delete the downloaded file once it is sent.

The file holds the account, last-used days, linked services, devices with their state, and a list of what is not in the file and why.
Logs are not in the file. If the person asks for them, search the logs of the last 30 days by hand for their username and IP address.

## Erasing an account

1. Select **Erase account**, type the username, and select **Erase account** again.
2. The page shows what was removed and whether the confirmation email went. The service emails the account's verified address once the account has gone, reading the address before the deletion and keeping no copy afterwards. If the page says it was not sent, or the address was not verified, reply to the person from the privacy mailbox.

Afterwards a search by the username or email address finds nothing. The account, its email limit records, any email still queued to it and any queued deletion email are gone. Only the deleted account's internal ID (60 days) and the request record (2 years, no details of the person) are kept. Email limit records are keyed by a keyed hash of the address and expire within 2 days, so records for a former address, or one written in a race with an erasure, disappear within 2 days; this is accepted. The deletion confirmation is queued like any email; once it is sent or given up, its record keeps neither the address nor the username.

This is the same deletion as My Account and the unused-account task.
An account shown as "Being erased" had a deletion stopped part way. **Finish erasure** completes it. The unused-account task also finishes these on its next run.

Admin and service accounts cannot be exported or erased on this page.

## Restoring a database backup

A backup from before a deletion has the account again. The database keeps the id of every deleted account for 60 days, longer than backups are kept.

1. Before the restore, save the list from the live database:
   `(umask 077; docker exec red node scripts/reapply-deletions.js --list > deleted.json)`
2. Restore the backup. Do not open the site yet.
3. Count, then delete again:
   `docker exec -i red node scripts/reapply-deletions.js --from /dev/stdin < deleted.json`
   `docker exec -i red node scripts/reapply-deletions.js --from /dev/stdin --apply < deleted.json`
4. Delete `deleted.json`.

## Records

Each download and deletion is recorded with the date, the admin and the outcome, under **Recent requests**. The record is written before the action. "Not finished" means the action stopped part way. Find the account again to check.
The record holds no username, address or id of the person, and is kept for 2 years.
