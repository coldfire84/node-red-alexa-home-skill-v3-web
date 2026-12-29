# Account linking changes in 0.60

Release 0.60 tightens the OAuth server that Alexa and Google link
accounts through. Links that already exist keep working: refreshing a
token never uses the redirect URL or the authorisation code, and the
grant each link refreshes against is kept as it is.

| What                                   | Before 0.60                                       | From 0.60                                                                                     |
| -------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Redirect check at the start of linking | The redirect host only, any scheme and path       | The client's exact list of redirect URLs. While a list is empty: the host, https only, logged |
| Authorisation code                     | One per account and client, reused, never expires | New on every authorisation, works once, expires after 10 minutes                              |
| PKCE                                   | Ignored                                           | S256 supported; plain refused at the start                                                    |
| redirect_uri at the token endpoint     | Ignored                                           | Compared with the one the code was issued for; a difference is **logged only**                |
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

## The follow-up patch (0.60.1)

About a week after 0.60, once every client has a list and the log shows
no `Code exchange redirect_uri differs` lines, the 0.60.1 patch:

- refuses a code exchange whose redirect_uri differs from the one the
  code was issued for (invalid_grant), and
- ends the host match: a client with an empty list can no longer start
  linking.

The code marks both places with `TODO(0.60.1)`, and the conformance
test AL-AUTHZ-13 stays a todo until then.

## Rollback

- **A redirect URL is missing or wrong.** Edit the client's list on
  Admin, Services, or empty it to go back to the host match (https only).
  No deploy is needed. Existing links are not affected either way.
- **Anything else.** Roll the image back to 0.59.0, with one step first.
  0.59 ignores the new fields and goes back to handing out and accepting
  the code stored on each grant, with no expiry. Left as it is, the last
  code 0.60 wrote on a grant would work again under 0.59, even one already
  used or issued with PKCE. So, inside the running 0.60 container, just
  before the image is switched:

  ```
  node scripts/retire-linking-codes.js            # dry run: counts only
  node scripts/retire-linking-codes.js --apply    # replace the codes
  ```

  It gives every grant a new random code that nobody holds, marked used.
  Grant ids, scopes and refresh tokens are not touched, so existing links
  keep refreshing, and a new linking under 0.59 gets the new code as
  usual. Output is counts only. Then switch the image straight away; a
  linking that starts in between fails once and the person links again.
  Tokens 0.60 issued live out their hour. Basic credentials, PKCE, scope
  strings and the 400 statuses go back to their 0.59 behaviour.
