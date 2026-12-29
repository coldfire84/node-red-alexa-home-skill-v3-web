# Email address changes

What happens when an account's email address is changed on the account
page (`src/services/email-change.js`).

## What happens

- The user enters their current password. A superuser changing another
  account's address does not.
- The last verified address gets an email first. It says when the address
  changed and shows the new address with its local part hidden
  (`***@example.com`). If that email cannot be sent, the change is refused.
- The account is then marked not verified and a verification link goes to
  the new address. The link works once, for 12 hours.
- The account can still sign in, link Alexa and Google Home, and use
  Node-RED while the new address is unverified.
- Password reset uses the last verified address until the new one is
  verified. A reset cancels the change, and the account goes back to the
  last verified address.
- Starting or replacing a change does not end the account's password reset
  links. A reset link sent to the last verified address still works, and
  using it cancels the change.
- Verifying the new address ends the reset links sent before it. A link
  asked for after it still works. A reset ends every reset link of the
  account, including one asked for while the reset was being saved.
- A reset link sent by a release before 0.58 works only while no change is
  pending and the address has not changed since.
- If the password is changed or reset while a change is being saved, the
  change is refused and can be made again.
- Each account can change its address 3 times a day. The sign-up limit by
  client address applies too.

## Settings

`SUPPORT_EMAIL` is the address the email to the old address gives for
help. It defaults to `support@cb-net.co.uk`. All feature switches are listed
together in [Feature switches](feature-flags.md).
