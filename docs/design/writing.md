# Writing for the interface

Rules for every word on the site and in emails: page titles, headings, labels, buttons, notices, help text.
The aim is text a busy person reads once and acts on. Base: GOV.UK "Writing for user interfaces".

## Rules

1. One idea per sentence. Full sentences in help text; short noun labels in tables and tiles.
2. Put the important words first. Lead with the fact or the action, not the context.
3. Headings say what the section is about, in plain words: "Run history", not "Recent runs, newest first".
4. Labels are nouns; buttons are verbs that say what happens: "Start test run", "Delete accounts now".
5. Sentence case. No full stop on headings, labels or buttons.
6. Say a thing once. Do not repeat on every page that only counts are shown or that nothing changes.
7. Explain only what the interface cannot show. If text explains how a control works, fix the control.
8. Use the same word for the same thing everywhere (one name per concept; see the glossary below).
9. Numbers as figures. Dates as "28 Dec 2026, 15:10 UTC". Show an empty value as a dash, not a sentence.
10. Be boring. No humour, no drama, no reassurance.

## Patterns to remove

These read as machine-written. Rewrite any text that has them.

| Pattern | Example | Write instead |
|---|---|---|
| Colon or semicolon joining two clauses | "Real runs are off until ...; dry runs work." | Two sentences, or "and" / "but". |
| "Not X but Y", "X, not Y" | "Counts to plan from, not a list." | Say only what it is. |
| Paired or tripled negatives | "Sends nothing and changes nothing." | "Makes no changes." |
| Punchy fragments | "Counts only." "None yet." | A full sentence, or a dash for an empty value. |
| Lists of three for rhythm | "Warns, reminds, then deletes" | Say what happens, in order, if it matters. |
| Coined labels | "Set up but silent", "Real runs", "observation period" | The plain description: "Accounts with devices and no use". |
| Abstract things acting | "The forecast says", "the page lists" | Name the person or the system, or drop the subject. |
| Compressed noun stacks | "Last real run", "unverified-email count" | "Last run that sent email", "Email not verified". |
| Meta text about the page | "No account is listed here", "Counted at ..., from the 10 minute cache" | Remove, or one small line in the page footer. |
| Status words for history | "Revised", "Replaced", "now", "so far", "in this build" | State the current fact. |
| Stock vocabulary | load-bearing, gated, surface, signal, honest, real, full stop | Plain verbs: "needs", "shows", "blocks". |
| Em or en dashes in prose | | Commas, brackets or a new sentence. |
| Hedges and filler | "please note", "simply", "just", "essentially", "at the moment" | Remove. |

## Glossary

| Use | Not |
|---|---|
| test run (sends no email, changes nothing) | dry run, preview |
| run | job execution, real run |
| unused account | inactive, silent, dormant |
| warning email, reminder email | notice, alert (to users) |
| Node-RED add-in (the nodes installed in Node-RED) | client |
| bridge (one Node-RED install with the add-in, "Bridge 3f2a") | install, install record, client |

## Check before commit

Read each page aloud. If a sentence would sound odd said to a colleague, rewrite it.
Search the change for ": " and "; " in prose, " not ", "nothing", and the words in the stock vocabulary row.
