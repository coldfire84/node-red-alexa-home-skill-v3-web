# Translating the site and the help

For anyone translating this site, people or machine translation. English
(UK) is the source. Every other language is translated from it.

## Where the text is

- Site messages: `src/locales/<file>.json`, one file per language
  (`en.json` is UK English). `es.json` is Spanish as written in Spain and
  `pt.json` is Brazilian Portuguese. The regional files `en-US.json`,
  `es-MX.json` and `pt-PT.json` hold only the messages that differ from
  `en`, `es` and `pt`. See docs/decisions/0001-site-languages.md.
- Help articles: `src/content/help/<language>/<section>/<slug>.md`. English
  articles have `revision: N` in their front matter. A translation has
  `source: N`, the English revision it was made from.
- Terms: `src/locales/glossary.json`.

## The glossary

- `neverTranslate`: product and protocol names, Node-RED node names and the
  Node-RED editor's labels (**Import**, **Deploy**, **Done**, **Auto
  Acknowledge**, **Server**, **Device**...). Write them exactly as listed,
  in bold where the English has them in bold. Many people run Node-RED in
  English. Node names in the example flows (`src/content/help/flows`)
  also stay as they are.
- `neverTranslate.terms`: Bridge, the word for one Node-RED install with
  the add-in. It stays in English in every language, as Philips Hue keeps
  Hue Bridge. Translate the words around it and inflect it as your
  language does an English loanword. `conventions.all.bridge` gives the
  gender and endings for each language.
- `appLabels`: labels in the Alexa and Google Home apps, Home Assistant,
  Zigbee2MQTT and Tasmota. Use the label the app shows in your language
  only if you are sure of it. Otherwise keep the English one in bold.
- `uiTerms`: the message keys whose text names something on this site
  (menu items, buttons, device types, interfaces, **Report state**, **Needs
  review**, **My Devices**, **Remove the links**...). When the help names
  one of them, use that message's text from your language's file, word for
  word, so the help matches the screen. For a regional file, use its text
  where it has the key, otherwise the base file's.
- `conventions`: register (formal or informal), quote marks, how Alexa and
  Google phrases are handled, and example device names, for each language.

## Rules

1. Keep code exactly as it is: anything in backticks, fenced code and flow
   blocks, `{{placeholders}}`, HTML tags and their attributes,
   `[[username]]`, `[[device]]` and `[[device|Example]]` (the example name
   may be translated, see conventions).
2. Keep the Markdown structure: headings and their `{#ids}`, lists, tables,
   fence names (note, tip, warning, check, say, diagram, flow), link
   targets and image paths. Translate link text and image alt text.
3. Plural messages: use the plural forms your language needs (`_one`,
   `_few`, `_many`, `_other`...). `test/locale-check.js` lists any missing.
4. Plain, short, friendly sentences. Say what to do. Add nothing and leave
   nothing out.
5. Help front matter: translate title and summary only. Set `source` to
   the English `revision` you translated from.

## Keeping translations up to date

Each message file has a record in `src/locales/.source/<file>.json`: for
each message, a hash of the English it was translated from. When the
English of a message changes, every translation of it becomes stale.

- `npm run i18n:status` lists, per language, stale, unrecorded, missing
  and orphaned messages; help articles made from an older English
  revision; translated help that uses an English label where the language
  has its own; and bold text in the English help that looks like a label
  but is not one of this site's (a sign the help and the screen differ).
  Add `--keys` to list every key, or name files (`-- de fr`).
- After updating or reviewing a translation:
  `npm run i18n:mark -- <file> <key...>`, or
  `npm run i18n:mark -- <file> --all` when the whole file has been checked
  against the current English.
- The tests (test/hardening/64-translations-up-to-date.test.js) fail when a
  base language (not en-US, es-MX or pt-PT) has a stale or unrecorded
  message, and when translated help uses an English label. To release an
  English change before its translations, add the keys to
  `src/locales/.source/stale-allowed.json` (`{ "de": ["devices.add"] }`)
  and remove them once translated.
- A help article: update the translation, then set its `source` to the
  English `revision`. When you change an English article in a way that
  matters to readers, raise its `revision`.
- Bold text in the English help that is emphasis, not a label, goes in
  `notLabels.terms` in the glossary.
