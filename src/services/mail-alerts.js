'use strict';
///////////////////////////////////////////////////////////////////////////
// The mail queue's alerts to the admins (services/notifications.js):
// mail.backlog when account emails wait too long, mail.failing when the
// mail server keeps refusing. Defined here, outside services/mail, so the
// mail package never requires notifications (which sends through mail);
// attach() hands the notifications module to the sender.
///////////////////////////////////////////////////////////////////////////
const notifications = require('./notifications');
const mail = require('./mail');
const { timeText } = notifications;

notifications.defineType('mail.backlog', {
  severity: 'warning',
  facts: { since: 'date' },
  link: '/admin/mail',
  linkText: 'Open Mail',
  subject: () => 'Mail: account emails are waiting',
  summary: (f) =>
    'Account emails have been waiting in the mail queue since ' +
    timeText(f.since) +
    '.',
  text: (f) =>
    'Account emails (sign-up, verification, password reset) have been waiting in the mail queue since ' +
    timeText(f.since) +
    '. Check Admin, Mail.',
});
notifications.defineType('mail.failing', {
  severity: 'warning',
  facts: { count: 'number' },
  link: '/admin/mail',
  linkText: 'Open Mail',
  subject: () => 'Mail: the mail server is not taking email',
  summary: (f) =>
    'The mail server did not take the last ' + f.count + ' emails.',
  text: (f) =>
    'The mail server did not take the last ' +
    f.count +
    ' emails. They are tried again. Check the mail settings and Admin, Mail.',
});

/** The sender's alerts go to notifications from now on. */
function attach() {
  mail.useNotifications(notifications);
}

module.exports = { attach };
