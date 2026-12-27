# 1. The site's languages

- Status: accepted
- Date: 2026-12-25

## Context

The site offered other languages through the Google Translate widget: a
machine translation of each page in the browser, with a flag picker that
loaded scripts, styles and frames from Google on every page, the sign-in
and account linking pages included. The translations were uneven, the
picker was hard to use (and did not work well on phones), form checks and
emails stayed English, and the account linking pages (opened by the Alexa
and Google apps) loaded third-party code where people type their password.

We want the site in the languages of the markets it serves, translated
properly, with a language picker that fits the header and works on every
screen size.

Requirements:

- Native translations kept in the repository, one message file per
  language, with English as the fallback. Plural forms and escaped values.
- Languages: English, German, French, Spanish (Spain and Mexico),
  Portuguese (Brazil and Portugal), Italian, Japanese, Norwegian Bokmål,
  Swedish, Finnish, Polish, Lithuanian, Latvian and Danish. A regional
  variant only holds what differs from its base language.
- The language comes from an explicit choice when there is one, else from
  the browser, else English.
- The account linking pages are fully translated, rendered on the server,
  load nothing from other sites and work without JavaScript; changing the
  language there must not break the linking flow.
- Each language is named in its own language; no flags (a flag is a
  country, not a language).

## Options

1. **i18next (core) with our own request middleware.** i18next has no
   runtime dependencies, handles fallback chains (es-MX to es to en), JSON plurals
   from Intl.PluralRules and interpolation. We write the small part that
   picks the language for a request.
2. **i18next with i18next-http-middleware and i18next-fs-backend.** The
   same core plus ready-made Express detection (query string, cookie,
   header, session) and file loading. More moving parts; its detection
   order and cookie handling would need configuring around the account
   setting, and the query-string detector would let any link change the
   language for good.
3. **i18n (the "i18n" package).** Express-oriented, simple API, but it
   pulls in six dependencies (make-plural, mustache, @messageformat/core
   and others), writes missing keys back to the message files at run time
   unless turned off, and offers three message syntaxes side by side.
4. **intl-messageformat (FormatJS).** Full ICU MessageFormat, the most
   expressive plurals and selects. It formats single messages only: loading,
   fallback between languages and request handling would all be ours, and
   ICU syntax in JSON is harder for translators to keep intact.

## Decision

Option 1: i18next core with our own middleware
(src/services/i18n.js, src/services/request-language.js,
src/routes/language.js).

- Message files: src/locales/<language>.json; es.json is Spanish as in
  Spain, pt.json Portuguese as in Brazil; es-MX.json and pt-PT.json only
  hold what differs. i18next plural suffixes (_one, _few, _many, _other)
  follow Intl.PluralRules for each language.
- Escaping: EJS escapes every message (<%= t(...) %>). Messages with inline
  markup are output with tHtml, which escapes the values put into them.
- Which language a page gets, first that applies:
  1. the language saved on the account (signed in);
  2. the language chosen in this browser (lang cookie, a year,
     HttpOnly, SameSite=Lax);
  3. on the account linking start page only, the platform's language for
     the person: Google's user_locale (one language tag, matched as below);
  4. the browser's Accept-Language, matched by weight: an exact match, then
     the base language (de-AT to German), then the regional choice (es-419
     or es-US to Mexican Spanish, other Spanish to Spain; pt-BR or plain pt
     to Brazil, other Portuguese to Portugal; no and nn to Bokmål). A range
     with q=0 rules that language out; a range with a broken parameter is
     ignored;
  5. English.
- Choosing a language (the header menu or the footer) posts to /language,
  which sets the cookie, saves the language on the account when signed in,
  and returns to the page it came from (only paths on this site; a form
  post returns home). A choice made while signed out is also marked as
  new (a short-lived lang_new cookie). At sign in a new choice is saved on
  the account and the mark removed; otherwise the account's language is
  brought to this browser, so an old cookie never overwrites it.
- Pages carry html lang and dir, Content-Language and Vary:
  Accept-Language, Cookie. Cache-Control keeps them out of shared caches:
  private, no-cache on the public pages for signed-out visitors (home,
  about, docs, privacy, terms); private, no-store on every other page and
  on every page when signed in. Static files keep their own headers. Dates and numbers use Intl in the page's language.
- Emails (verification, password reset) use the language saved on the
  account, else the language of the request that sent them.
- Account linking: the Alexa and Google apps open the linking page in a
  browser view:
  - Amazon lists the parameters it sends (state, client_id,
    response_type, scope, redirect_uri, and code_challenge and
    code_challenge_method with PKCE) and asks for the sign-in page to be
    in the user's language, taken from the Accept-Language header
    (fallback: the browser's language):
    https://developer.amazon.com/en-US/docs/alexa/account-linking/configure-authorization-code-grant.html
    https://developer.amazon.com/en-US/docs/alexa/account-linking/account-linking-best-practices.html
    https://developer.amazon.com/en-US/docs/alexa/account-linking/requirements-account-linking.html
  - Google's account linking API reference lists client_id,
    redirect_uri, state, response_type, an optional scope, PKCE
    (code_challenge, code_challenge_method) and an optional user_locale,
    "the Google Account language setting" as a BCP 47 tag; the Google
    Home and OAuth linking pages list the first five only:
    https://developers.google.com/identity/account-linking/your-api-reference
    https://developers.home.google.com/cloud-to-cloud/project/authorization
    https://developers.google.com/identity/account-linking/oauth-linking
  So the linking page follows Google's user_locale when sent, else
  Accept-Language (the app's language), unless the person has chosen
  otherwise. The language menu on the linking page
  is a plain form: it returns to the same authorization request, which
  starts again in the new language; a failed sign-in returns there too.
- The Google Translate widget, its flags and its Content-Security-Policy
  entries are removed. Bootstrap is served from this site, so the sign-in
  and linking pages load nothing from other sites.
- The privacy policy and terms are translated faithfully; each translated
  page says, in its language, that it is a translation for convenience and
  that the English version is binding and prevails, and links to it
  (?lang=en shows that page in English without changing the choice). The
  policy's Preference Cookies clause already covers the language cookie.

## Not translated

- The admin pages, which stay English (header included).
- Messages to Node-RED over MQTT, logs, and the APIs called by Alexa,
  Google and Node-RED (no language headers there).
- The documentation site (docs.cb-net.co.uk), which is English; links to it
  say so in other languages. The old in-app documentation view is not
  served (/docs redirects there).
- Device names and descriptions people enter.

## Consequences

- Every new message goes into en.json and each language file; the tests
  (test/hardening/54-locale-files.test.js, using test/locale-check.js)
  fail on a missing or extra message, a changed placeholder or markup, a
  wrong plural form or English left in another language.
- A pseudo-language (tests only) marks every message, so a test can scan
  the pages for text that does not come from the message files.
- Changes to the English privacy policy or terms need the translations
  updated before release; until then the English version prevails anyway.

## Addendum: English (UK) and English (US)

Added in 0.57. en.json is UK English and stays the base for every language.
en-US.json is a regional file like es-MX.json: it holds only the messages
that differ (US spelling such as color and customizable, and words such as
outlet and faucet). A browser asking for en-US gets it; every other English
gets UK English. Pages say lang="en-GB" or lang="en-US", and dates follow
(22 December 2026, December 22, 2026). The help has no US articles: US
readers get the English help with no "in English" notice.

Messages are display text only. Nothing sent to Alexa, Google, MQTT or the
Node-RED nodes comes from them, and the device form posts interface and type
names, never their labels. A test (hardening/62) checks that discovery and
SYNC are byte-identical whichever language the account uses.

## Addendum: the language in the address

Added in 0.57. Each language has its own addresses, following Google's
guidance for multilingual sites: a separate URL for each language, hreflang
alternates with x-default, and no automatic redirect or content switch
based on the browser's language:
https://developers.google.com/search/docs/specialty/international/managing-multi-regional-sites
https://developers.google.com/search/docs/specialty/international/localized-versions

Options considered: one address per page with the language negotiated (what
0.56 did: search engines see one language only); a prefix for every
language including English (changes every existing link, including the
links in the Node-RED nodes); English (UK) unprefixed and every other
language prefixed. The owner chose the last option.

- Addresses (src/services/site-address.js): English (UK) keeps the site's
  own addresses; every other language has the same pages under its code in
  lower case (/de/, /en-us/, /es-es/, /es-mx/, /pt-br/, /pt-pt/...). Another
  letter case, or "/de" without its slash, moves there with a 301. An
  unknown code is an unknown path (404). Only pages carry a code: account
  linking (/auth), the APIs, the admin pages, /language, static files,
  robots.txt, the sitemap and the help's flow files and search index keep
  one address each, and are not found under a code.
- The address decides the language. The order above now applies to
  account linking only (and, for a form sent without naming the page it
  came from, the account's language or the menu choice, never
  Accept-Language). A
  form sent from a page answers in that page's language.
- A language chosen in the menu or saved on the account moves a page
  address without a code to that language's address (302, Vary: Cookie),
  unless the person came from a link on this site (the links to a policy's
  or article's English version). The browser's language alone never moves
  anyone; instead, when it is one of the site's languages other than
  English and the page is in another, a notice at the top links to the
  same page in that language, in that language (not for en-US, which
  differs in spelling only). Closing it keeps the page's language as the
  choice. The menu goes to the same page in the chosen language.
- The old ?lang= addresses move (301) to that language's address.
- Pages for search engines (the public pages that read the same for
  everyone) carry a canonical link to themselves and an alternate for every
  language: hreflang "en" (any English but the United States') and
  "x-default" for the unprefixed pages, "en-US", "es-ES", "pt-PT", and
  both "es-MX" and "es", "pt-BR" and "pt", so speakers in other regions are
  matched. Signed-in pages, links with a code, search results and errors
  carry neither. A help article shown in English on another language's
  page points its canonical to the English article. The sitemap lists every
  language's address with the same alternates. Pages keep html
  lang="en-GB" for UK English.
- Views link with href(path), the help's Markdown links are rewritten when
  shown, scripts use siteText.path(), and emails link to the email
  language's pages. Preview mode ignores a language code when it checks
  for server paths.
