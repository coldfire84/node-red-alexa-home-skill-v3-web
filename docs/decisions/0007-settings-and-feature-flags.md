# 7. Settings, feature flags and add-in versions

- Status: accepted
- Date: 2026-12-31

## Context

By 0.62 the web app read 53 environment variables in 57 files, 24 of them
added since 0.55. Eleven were feature switches (`RECORD_TRAFFIC`,
`RECORD_BRIDGES`, `FAST_ANSWERS` ...), one was product data
(`ADD_IN_LATEST`) and one switch was a constant in code (`NOTICE_LIVE`).
Each module parsed its own variables, with its own fallback for a bad value,
so a typing mistake in `.env` was often logged and ignored. Switches tied
to the privacy notice had to be set by hand on its effective date. Nothing
showed an operator what was in effect.

Current practice: settings that differ between deploys belong in the
environment, each independent (Twelve-Factor, III. Config); feature toggles
are classed by kind and lifetime, decided in one place, kept few, given
removal dates, and preferably configured in source control (Hodgson,
martinfowler.com, 2017); OpenFeature defines a vendor-neutral evaluation API
and flagd a file format with `$flagd.timestamp` for time-based rules;
configuration is checked at start-up and the app fails fast.

## Options

- A. Tidy the environment only. One module reads and checks every variable;
  flags stay variables. Smallest change, but flags keep no owner, reason or
  removal date, a date-tied flag still needs someone to set it on the day,
  and release flags can be changed per deploy without review.
- B. Settings in the environment through one checked module; flags in a
  flag file in the repo (flagd format), evaluated by a small local
  evaluator with the OpenFeature result shape; a minimal environment
  override for ops flags; add-in versions in a product data file; a
  read-only Admin, Settings page.
- C. OpenFeature now, with flagd (or a hosted provider) and flags editable
  at run time with an audit log. Run-time changes without a restart, but
  more moving parts and dependencies (gRPC, a JsonLogic engine), an
  asynchronous API on synchronous paths, and an editing UI and audit to
  build and secure, for four flags that change once a release.

## Decision

B.

- `src/config/settings.js` is the only reader of `process.env` (a test
  enforces it; the local accessibility tool is exempt). It checks every
  setting at start-up and stops with one line per problem, naming the
  variable and never its value. Secrets are shown only as set or not set.
  No validation library: the parsers are small and mostly exist.
- Flags in `src/config/flags.json`, flagd format, with metadata kind
  (release, ops, permission), owner, description, created and removeBy.
  The evaluator supports static flags and one rule, on from a date.
  `src/config/features.js` is the one decision point per flag.
- Four flags replace twelve switches: `notice-recording` (bridges,
  account history and add-in version, on from 5 January 2027),
  `unused-account-emails` and `duplicate-bridge-emails` (same date), and
  `fast-answers` (off, log, silent, on). The notification topic switch
  is deleted, and the redirect check at the code exchange is always
  enforced (RFC 6749 4.1.3), with no switch.
- The notice date is enforced twice: start-up refuses a notice flag whose
  rule is not the notice's `EFFECTIVE` date, and the decision functions
  also require that date to have passed. Preview mode records nothing.
- `FLAG_OVERRIDES` overrides an ops flag to any variant, or a release flag
  to off only, at start-up; logged and shown in Admin. Applying it means
  recreating the container.
- `src/config/add-in-releases.json`: latest, oldest supported, release
  lines, known problems. Versions are compared by number. My Devices shows
  update available, known problem or no longer supported.
- In production a `COOKIE_SECRET` under 24 characters stops the start, and
  24 to 31 characters logs a warning recommending rotation, so no deploy
  has to change its secret. `COOKIE_SECRET_PREVIOUS` holds the secret
  before a rotation (the session and the CSRF token accept both), so a
  rotation signs nobody out.
- Old variable names (19) are warned about once and ignored, not translated,
  except a later `INACTIVE_TRACKING_START`, which stops the start.
  `scripts/check-config.js` runs the same start-up checks in the
  production Compose service before a release and lists every retired
  switch whose meaning differs from the new state.

## Consequences

- 53 variables become 35 (with `COOKIE_SECRET_PREVIOUS` and
  `FLAG_OVERRIDES`), and 12 switches 4 flags. A bad `.env` stops
  the start, so the release checks it first with `scripts/check-config.js`.
- Changing a release flag or the add-in versions is a reviewed commit and a
  release. An ops flag can still be changed in an incident with a restart.
- The date rule switches recording on at the notice's effective date with
  no one on hand; a test ties it to `EFFECTIVE`.
- No new runtime dependency.
- Moving to OpenFeature is a change inside `flags.js`: the file is
  already flagd's format and the results already have OpenFeature's shape.

## Revisit

After 0.64: option C, OpenFeature with a provider that allows editing ops
flags at run time, with an audit log of each change, if flags need to
change faster than a restart allows or more flags appear.
