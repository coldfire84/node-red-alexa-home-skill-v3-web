# Account linking changes in 0.60

Release 0.60 tightens the OAuth server that Alexa and Google link
accounts through. Links that already exist keep working: refreshing a
token never uses the redirect URL or the authorisation code, and the
grant each link refreshes against is kept as it is.

| What                                   | Before 0.60                                       | From 0.60                                                                                     |
| -------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Redirect check at the start of linking | The redirect host only, any scheme and path       | The client's exact list of redirect URLs. While a list is empty: the host, https only, logged (from 0.62 an empty list refuses linking) |
| Authorisation code                     | One per account and client, reused, never expires | New on every authorisation, works once, expires after 10 minutes                              |
| PKCE                                   | Ignored                                           | S256 supported; plain refused at the start                                                    |
| redirect_uri at the token endpoint     | Ignored                                           | Compared with the one the code was issued for; a difference is **logged only** (refused from 0.62) |
| Client credentials                     | Body only                                         | Body, or an HTTP Basic header                                                                 |
| Error statuses                         | invalid_grant 403, unsupported grant type 501     | 400 for both (and unauthorized_client); server faults stay 500                                |
| scope in token responses               | A JSON array                                      | One space-separated string, left out when empty                                               |
| Access token lifetime                  | 30 minutes                                        | 60 minutes                                                                                    |

## What to enter on Admin, Services

The Services page has a new **Redirect URLs** field per client, one URL
per line. Entries must start with `https://`, and cannot have a
fragment (`#`), a wildcard, a user name or spaces. The host must be
written as clients send it: an entry with capital letters in the host, or
with the default port (`:443`), is refused with a message saying what to
change. Entries are saved exactly as entered, and linking accepts a
redirect_uri only when it is one of these, character for character. A
client with no list shows **Host match only**.

The field exists only from 0.60, so fill it in after the deploy. Leave
**Redirect domains** as they are: the Google checks and the Google
disconnect still read them.

Copy each URL from the platform console, not from here. The vendor and
project IDs are not kept in this repository.

**Amazon client** (the one whose domains include the Amazon hosts): the
three URLs under Build, Account Linking, Alexa Redirect URLs in the
Alexa developer console. In the production access log, every linking
request since the December 2026 restart used one of these three shapes,
all with the same vendor ID:

```
https://pitangui.amazon.com/api/skill/link/<vendor-id>
https://layla.amazon.com/api/skill/link/<vendor-id>
https://alexa.amazon.co.jp/api/skill/link/<vendor-id>
```

**Google client** (the one whose domains include
`oauth-redirect.googleusercontent.com`): the production URL seen in the
access log, and the sandbox URL Google uses for console testing, with
the project ID from the Google Home Developer Console:

```
https://oauth-redirect.googleusercontent.com/r/<project-id>
https://oauth-redirect-sandbox.googleusercontent.com/r/<project-id>
```

No other host, path or plain http address appeared in the log.

## Order

1. Deploy 0.60. All lists are empty, so linking matches the host with
   https only. Only https was seen in the log, so in practice this is the
   behaviour before 0.60.
2. Enter the lists above on Admin, Services. Each client then stops
   showing **Host match only**.
3. Link a test account with Alexa (at least one region; EU and NA if
   possible) and with Google. Unlink and link again once.
4. Run Google's Test Suite once for the refresh check, and note the
   `/auth/exchange` response time (it must stay well under 4.5 seconds).
5. Watch the web app log for a week (`docker logs red 2>&1 | grep ...`):

   | Log line                             | Expected                                                                                                 |
   | ------------------------------------ | -------------------------------------------------------------------------------------------------------- |
   | `Redirect checked by host only`      | None once the lists are in. Any line names the client still without a list                               |
   | `Linking request refused`            | Rare. A burst after step 2 means a missing URL: add it, or empty the list                                |
   | `Code exchange redirect_uri differs` | None. Any line blocks the follow-up patch                                                                |
   | `Code refused, PKCE`                 | None; neither platform sends PKCE today                                                                  |
   | invalid_grant answers for codes      | Rare. Amazon retries a slow exchange with the same code, which is now refused and the person links again |

A linking that was in progress during the deploy fails once (its code
was issued by 0.59). The person links again. Mention it in the release
notes.

## Enforced in 0.62

Release 0.62 (release date: to be filled in at release) makes both checks
strict:

- A code exchange whose redirect_uri differs from the one the code was
  issued for, or has none, is refused with invalid_grant (RFC 6749
  section 4.1.3). The code stays unused, so a retry with the right
  redirect_uri still works. The log line
  `Code exchange redirect_uri differs from the authorisation request`
  stays, at warn, naming the client and never the account, and ends
  with `(refused)`.
- The host match ends. A client with no redirect URLs cannot start
  linking: `/auth/start` shows the linking error page and logs
  `Linking request refused (invalid_request): ERROR: no redirect URLs are
  registered for <client>`. Admin, OAuth services shows
  **No redirect URLs. Linking is refused.** on that client.

The conformance test AL-AUTHZ-13 is an ordinary test.

### Before the release

Read-only, counts only, in the web app log since the 0.60 deploy.
`docker logs red` covers the running container only, which a deploy
replaces; with the journald log driver, journald keeps the earlier
containers' lines too:

```
journalctl -o cat CONTAINER_NAME=red --since <0.60 deploy date> | grep -c 'Code exchange redirect_uri differs'
journalctl -o cat CONTAINER_NAME=red --since <0.60 deploy date> | grep -c 'Redirect checked by host only'
docker logs red 2>&1 | grep -c 'Code exchange redirect_uri differs'
docker logs red 2>&1 | grep -c 'Redirect checked by host only'
```

If neither source reaches back to the 0.60 deploy, count over what there
is and say how many days it covers.

Both must be 0. Admin, OAuth services must show a redirect list on every
client that links (no **Host match only** chip). If the first count is
not 0, find which client and redirect_uri before the 0.62 release: from
0.62 a different redirect_uri is always refused.

### Log mode (0.60 and 0.61 only)

In 0.60 and 0.61, `OAUTH_REDIRECT_CHECK=log` (a restart of the web app)
answers a code exchange with a different redirect_uri and logs it with
`(log only, answered)`. Any other value, or none, refuses. 0.62 no longer
reads it and always refuses. It does
not bring the host match back: a client with no list needs its URLs
entered on Admin, OAuth services (no deploy).

## Rollback

- **A redirect URL is missing or wrong.** Edit the client's list on
  Admin, Services. No deploy is needed. Existing links are not affected
  either way. From 0.62 an empty list refuses linking for the client; it
  no longer goes back to the host match.
- **From 0.62, the token endpoint refuses a platform's exchanges.** Roll
  the image back to 0.61.1 (which reads `OAUTH_REDIRECT_CHECK=log`). No
  data changes.
- **Anything else.** Roll the image back to 0.59.0, with the linking
  codes retired in between. 0.59 ignores the new fields and goes back to
  handing out and accepting the code stored on each grant, with no expiry.
  Left as it is, the last code 0.60 wrote on a grant would work again under
  0.59, even one already used or issued with PKCE. The codes must be
  retired while no web process can issue a new one, so the order is: stop
  0.60, retire the codes, then start 0.59. On the service host, in the
  Compose directory that holds the web service (the one the switch script
  of the platform repository uses):

  1. Stop the 0.60 web container. Linking and the site are down from here
     until step 4.

     ```
     cd <compose-dir>
     docker compose stop red
     docker compose ps red          # must show no running container
     ```

  2. Run the script as a one-off container from the 0.60 image (the
     Compose file still names it), with the web container's `.env` and
     network. First the dry run, then the change:

     ```
     docker compose run --rm --no-deps red node scripts/retire-linking-codes.js
     docker compose run --rm --no-deps red node scripts/retire-linking-codes.js --apply
     ```

  3. Check the `--apply` run. It must exit with status 0 and end with
     `No usable code is left: 0.59 can start`. It gives every grant a new
     random code that nobody holds, marked used, then checks that no grant
     holds an unused code. If one does, a web process issued it while the
     script ran, and the run ends with `A web process is still issuing
     codes` and status 1. Find and stop that process (`docker ps`; the
     preview container counts too), run step 2 again, and do not go on
     until a run succeeds. The script cannot tell on its own whether a web
     process is serving; this check only catches one that issued a code
     during the run, so step 1 is what keeps codes from being issued.

  4. Start 0.59 and clear the service's availability message. The script
     for the switch recreates the stopped service on the old image, waits
     until it is ready, then, with `--clear-availability`, waits until
     0.59 logs its `state/#` subscription grant, clears the retained
     `availability/platform` message (0.60 left it `offline` when it
     stopped, and 0.59 never publishes it) and checks with a fresh
     subscription that nothing is retained, and reloads nginx:

     ```
     switch-web-image.sh --from 0.60.0 --to 0.59.0 --clear-availability
     ```

     It must print `availability/platform cleared and checked empty`.
     Until then add-ins 0.5 hold their state; the clear releases it, and
     0.59 receives it. If it prints `NOT cleared`, fix the cause (the
     broker, or a 0.60 process still running: `docker ps`) and run
     `switch-web-image.sh --from 0.59.0 --to 0.59.0 --clear-availability`:
     with the same tag it changes no image and only clears again. See
     [Availability messages](availability-0.60.md).

  Grant ids, scopes and refresh tokens are not touched, so existing links
  keep refreshing, and a new linking under 0.59 gets a new code as usual.
  Output is counts only. A linking that was in progress when 0.60 stopped
  fails once and the person links again. Tokens 0.60 issued live out their
  hour. Basic credentials, PKCE, scope strings and the 400 statuses go back
  to their 0.59 behaviour.

  Release note: the rollback to 0.59 loses only the statistics and the
  version view of 0.5 add-ins (0.59 reads `presence/`, which 0.5 no longer
  publishes). Commands, responses and state keep working for 0.4 and 0.5
  add-ins.
