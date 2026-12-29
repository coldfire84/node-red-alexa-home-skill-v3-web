# Release 0.58 checklist

Steps for the 0.58 release of the web app, in order.

## Before the release

1. Set the effective date of the Privacy Policy. In
   `src/services/privacy-notice.js`, change `EFFECTIVE` from `'YYYY-MM-DD'`
   to the day 30 days after the planned release day, for example
   `'2027-01-27'` for a release on 28 Dec 2026. Commit it and build the image
   from that commit. While the value is not a date, the policy page shows a
   dash for the date and the site notice is not shown. The site notice is
   published 30 days before that date, on the release day, and shows until
   30 days after it. `NOTICE_DAYS` in the same file sets both.
2. Take a backup with `scripts/backup/backup.sh`. Check that the run ends
   with exit code 0 and that `SHA256SUMS` lists both encrypted files.
3. Note the tag of the image that runs now (0.57.1). You need it to roll back.

## Release

1. Give every account its address list, as the next section describes,
   before you start 0.58.
2. Deploy the 0.58 image and restart the web app.
3. Check the web app log for the broker subscriptions. Each of `state/#`,
   `response/#` and `presence/+/+` should show as granted.
4. The web app log shows the address index `accounts_addresses_ci_unique`
   as present.

## Give every account its address list

Each account now lists the addresses it holds in `addresses`, in lower case:
its address and, while a change is pending, its previous address. A unique
index on the lists keeps two accounts from holding one address. The script
compares addresses as the index does (ignoring case and character width).

Older accounts, created before the cutoff of the account email index
`accounts_email_ci_unique_new`, can already share an address with another
account. They keep working. The script moves that address to the account's
`sharedAddresses` and leaves it out of the index, and counts these accounts.
Nobody else can take the address: the app checks every account's address
before a change. If the account email index does not exist, every shared
address counts as a clash.

Run the script from the 0.58 image, in a one-off container with the same
`.env` and network as the web container, before the web container runs 0.58.

1. Run `node scripts/backfill-addresses.js` with no flag. This is a test run.
   It changes nothing and prints counts.
2. Check the counts. "Older accounts sharing an address, left out of the
   index" is a count only and needs nothing. "Addresses held by more than one
   account" must be 0. If it is not, the line after it lists the ids of the
   accounts involved. No address is printed. Resolve those accounts first,
   then run the test run again.
3. Run `node scripts/backfill-addresses.js --apply`. It sets the lists and
   then builds the index. It ends with `Index accounts_addresses_ci_unique:
   built`. If an address is still held by two accounts it sets the lists,
   does not build the index and exits with status 1. If the database refuses
   the index, it prints the ids of the accounts involved and exits with
   status 1.
4. Run the test run again. It should show `Lists to set: 0` and the index as
   present. In the MongoDB shell, `db.accounts.getIndexes()` lists it.

Once the index exists, the script corrects lists only with the web app
stopped, because it has to drop the index to do so. Without `--app-stopped`
it refuses, changes nothing and says to stop the web container first. With
`--apply --app-stopped` it drops the index, corrects the lists and builds the
index again. If that build fails, it puts the lists back, builds the index
as it was and exits with status 1.

## Add the presence topic to existing accounts

Run the script inside the web app container.

1. Run `node scripts/add-presence-topic.js` with no flag. This is a test run.
   It changes nothing and prints counts.
2. Check the counts. Accounts that share a topics document and accounts with
   a missing document are left alone and counted.
3. Run `node scripts/add-presence-topic.js --apply` to add the entries.
4. Run the test run again. It should find nothing left to add.

Details are in [Add-in versions and presence](add-in-versions.md).

## Checks after the release

1. Open Admin, Scheduled tasks. Count statistics (01:00 UTC) and Count unused
   accounts (02:00 UTC) are listed and on. They only read data. Delete unused
   accounts stays off.
2. Open Admin, Statistics. Until the first count the page has no figures.
   Select Count now, wait a minute and reload the page. Node-RED add-ins
   connected should show a count, and the note at the bottom gives the time
   of the count.
3. Open Admin, Unused accounts and do the same. The Node-RED add-ins section
   should show a count.
4. Open the Count statistics task. The run history shows the runs from Count
   now, started by your username, with the accounts and devices counted.
5. Ask for a password reset for a test account, then change its email
   address. The old address gets an email, and the new address gets a
   verification link. The reset link from before the change still works,
   and using it cancels the change. Change the address again and verify the
   new one. A reset link from before the verification no longer works.
6. Open the Privacy Policy. It shows the effective date and the list of
   changes under it.
7. Sign in with a test account created before the release day. Every page
   shows the notice that the Privacy Policy changes on the effective date.
   Accounts created from the release day on never see it. Select Dismiss.
   The notice does not come back in that browser. The browser now has a
   `privacy_notice` cookie holding the effective date, and the account is
   unchanged. Opening the Privacy Policy does not hide the notice. Dismiss
   works with JavaScript turned off.

## On or after the effective date

The new Privacy Policy describes the add-in version group, the problem emails
and the one-year limit for unused accounts. None of them starts before the
policy takes effect. The switches are described in
[Feature switches](feature-flags.md). Each is off in this release.

1. Set `RECORD_ADDIN_VERSIONS=1` and restart the web app.
2. Set `EMAIL_DUPLICATE_INSTALLS=1` and restart the web app.
3. Set `NOTICE_LIVE` to `true` in a code change and release it. Until then,
   the unused-account task only finishes deletions that have already
   started, including those owners asked for. Warning emails and new
   deletions of unused accounts start with that release.

## Roll back

1. Deploy the previous image (0.57.1) and restart the web app.
2. Leave the database as it is. The presence topic entries and the new
   account fields stay in place, and 0.57.1 does not use them.
3. 0.57.1 does not keep the `addresses` lists up to date, and the index stays
   in place. Before you upgrade to 0.58 again:
   1. Stop the web container.
   2. Run the test run, then `node scripts/backfill-addresses.js --apply
      --app-stopped` from the 0.58 image, in a one-off container as above.
      It works out every list again, so it also corrects the lists 0.57.1
      left out of date.
   3. Start the web container on 0.58.
4. If the database needs to go back too, restore the backup taken before the
   release.
