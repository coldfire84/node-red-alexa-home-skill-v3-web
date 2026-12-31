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
