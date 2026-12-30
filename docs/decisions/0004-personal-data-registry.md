# 4. Personal-data registry

- Status: proposed
- Date: 2026-12-30

## Context

Personal data is held in several MongoDB collections, in retained broker messages, in Redis sessions and in logs and backups.
Three routes delete an account: My Account, the unused-account task and, from 0.61, the Admin privacy requests page.
The export (`src/services/account-export.js`) and the deletion (`src/services/account-deletion.js`) each name the stores they handle, and `docs/operations/data-retention.md` lists them again in prose.
Nothing fails when a new collection holds personal data and none of these three is updated. 0.62 adds several such stores (pending registrations, install records, traffic counters, an email queue).

## Options

- A. Keep the lists where they are, and rely on review.
- B. One registry module listing every store: what it holds, its section in the export, a delete function or the reason it is kept, and a count for the Admin confirmation. Collections with no personal data are listed with the reason. The deletion runs the registry's delete functions. A test fails when a Mongoose model or collection is missing from it.
- C. An option on each Mongoose schema. It does not cover the broker, Redis, logs or backups.
- D. A generic sweep that deletes every document with a `user` or `username` field. It misses stores keyed another way and gives no reason for what is kept.

## Decision

B. `src/services/personal-data.js` holds the registry.
Each store has a name, a description, its export section (or why it is not exported), and either a delete function with a stage (`before` the records, or `records`) or the reason it is kept.
`account-deletion.js` keeps its order (mark, before, records, account, records again) and takes the store functions from the registry, so every route that deletes an account reaches the same end state.
The registry also lists, as text, the stores outside the service's control (logs, backups, the mailbox, Amazon and Google), for the Admin page and the export header.

## Consequences

- A new collection fails the coverage test until it is added, with a delete function or a reason.
- `docs/operations/data-retention.md` points to the registry instead of repeating it.
- Stores keyed by something other than the account id (an HMAC of the address) declare their own lookup.
