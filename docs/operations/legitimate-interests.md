# Legitimate interests: account history and bridge records

The privacy notice gives legitimate interests as the lawful basis for two kinds of data added in 0.62. This note records
the assessment behind that: purpose, necessity and balance, and the safeguards that the balance depends on. If any of
the safeguards changes, the assessment has to be done again.

## Account history

**What it is.** Per account and per UTC day: how many commands, state updates, state queries, discovery and
device-list requests the service handled, by platform and outcome, and the time commands took (counts in time buckets
and averages of each part). In memory only: the last 20 commands of the account (time, device ID, command name,
platform, outcome, time taken). Code: `src/services/activity.js`, `src/services/recent-commands.js`.

**Purpose.** To show each user how the service is performing for their own account, so that they and support can see
why a command was slow or failed and fix it. The same counts help find faults in the service.

**Necessity.** Users run Node-RED and leave it. When a voice command is slow or fails, the user cannot see where the
time went: in the Alexa relay, in this service or in their own Node-RED and device. Without a per-account history,
support has to ask the user to reproduce the problem, which often cannot be done. Totals for the whole service do not
answer the question for one account. A shorter window than 30 days would miss problems that recur weekly.

**Balance.** The user expects the service to know what it did for them, and benefits directly: the figures are shown
to them. The data is counts and times, not the content of flows or messages. Device names are not stored; the last
commands list looks them up within the account when the page is built.

**Safeguards.**

- Kept for 30 days (a TTL index on the day), then only as part of the anonymous daily totals.
- The last 20 commands are held in memory only, are cleared on restart and are dropped after 24 hours with no command.
- The user sees it in My Account and gets it in the data export.
- Deleted with the account (`src/services/personal-data.js`).
- Not used for marketing or profiling, and not shared.
- Recorded from 5 January 2027 (the flag `notice-recording`).

## Bridge records

**What it is.** One record per Node-RED bridge (a Node-RED install with add-in 0.5 or later): the random ID the add-in
creates, its add-in version, how many devices it reported, its status and since when, when it was first seen, its
online periods in the last 30 days (at most 60), and a 12-character hash of the run ID. For accounts on an older
add-in, one record with the time Node-RED last answered. Code: `src/services/bridges.js`.

**Purpose.** Two purposes:

1. The service's own operation and performance. When every bridge of an account is offline, the service answers
   Alexa and Google Home straight away (`src/services/fast-answers.js`, rules 4 and 5) instead of making them wait
   for an answer that cannot come. This needs the bridges' status to survive a restart of the service.
2. Showing the user the status of their bridges in My Devices, with the connection history of the last 7 days.

**Necessity.** The status is in the broker's retained messages, but the service has to keep it to answer at once after
its own restart and to tell offline from unknown. A count of bridges per account alone cannot say which bridge is
offline. The 90 days after a bridge was last online are what it takes to keep showing an offline bridge in My Devices
and to recognise it when it comes back.

**Balance.** The user benefits directly: commands to an offline bridge fail at once instead of after a wait, and they
can see which bridge is offline and fix it. The records hold no device names, no flow content and no IP addresses.

**Safeguards.**

- At most 20 bridges per account.
- Removed 90 days after the bridge was last online (a TTL index), and with the account.
- Online periods limited to 30 days and 60 entries.
- The user sees them in My Devices and gets them in the data export.
- Not used for marketing or profiling, and not shared.
- Recorded from 5 January 2027 (the flag `notice-recording`).

## Objecting

The privacy notice says how to object: by email to the contact address in the notice. An objection is handled as the
notice describes: the data stops being used unless there is a compelling reason, such as investigating abuse.
