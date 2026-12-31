// The account forms that answer on the page (pages/verify.ejs,
// verify-resend.ejs and change-password.ejs): the browser's own checks,
// then the form is sent and the answer shown in a live region instead of a
// pop-up. Once an account is verified or a password set, the button that
// sent the form gives way to a link on to sign in. While the form is sent,
// a button with a busy label shows it (busy-button.js); another is
// disabled.
(function () {
  'use strict';
  var status = document.getElementById('form-status');
  if (!status) return;

  function show(text, ok) {
    status.textContent = text;
    status.hidden = false;
    status.classList.toggle('auth-message-ok', ok);
    status.focus();
  }

  // Mark the field a problem is about
  var marked = null;
  function mark(field) {
    if (marked) marked.removeAttribute('aria-invalid');
    marked = field;
    if (field) field.setAttribute('aria-invalid', 'true');
  }

  // The first field that fails the browser's checks: its own description
  // of the format when it has one (in the page's language), else the
  // browser's message
  function firstProblem(form) {
    var fields = form.querySelectorAll('input[required]');
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      if (!f.checkValidity()) {
        show((f.validity.patternMismatch && f.title) || f.validationMessage || f.title, false);
        mark(f);
        f.focus();
        return true;
      }
    }
    mark(null);
    return false;
  }

  function done(form) {
    var next = document.getElementById('form-next');
    if (!next) return;
    var inputs = form.querySelectorAll('input');
    for (var i = 0; i < inputs.length; i++) inputs[i].disabled = true;
    document.getElementById('submit').hidden = true;
    next.hidden = false;
  }

  function noAnswer() {
    return window.siteNoAnswer ? window.siteNoAnswer() : 'The service could not be reached. Reload the page to see whether your change was saved before you try again.';
  }

  function send(form, url, params, finishes) {
    var button = document.getElementById('submit');
    var busy = window.siteBusy;
    if (busy && !busy.start(button)) return;
    button.disabled = !(busy && busy.isBusy(button));
    var xhr = new XMLHttpRequest();
    xhr.open('POST', window.siteText && window.siteText.path ? window.siteText.path(url) : url, true);
    xhr.setRequestHeader('Content-type', 'application/x-www-form-urlencoded');
    if (window.siteCsrf && window.siteCsrf()) xhr.setRequestHeader('X-CSRF-Token', window.siteCsrf());
    // No time limit: a slow answer shows a notice and is still handled
    // when it comes; status 0 is a failed request (site.js)
    var slow = window.siteSlow ? window.siteSlow() : function () {};
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      slow();
      if (busy) busy.stop(button);
      button.disabled = false;
      if (xhr.status === 0) return show(noAnswer(), false);
      var ok = xhr.status === 202;
      show(xhr.responseText || String(xhr.status), ok);
      if (ok && finishes) done(form);
    };
    xhr.send(params);
  }

  function value(id) {
    var el = document.getElementById(id);
    return el ? el.value : '';
  }

  // Account verification
  var verify = document.getElementById('form-verifySend');
  if (verify) {
    verify.addEventListener('submit', function (e) {
      e.preventDefault();
      if (firstProblem(verify)) return;
      send(verify, '/verify', 'token=' + encodeURIComponent(value('token').trim()), true);
    });
  }

  // A new verification email
  var resend = document.getElementById('form-verifyResend');
  if (resend) {
    resend.addEventListener('submit', function (e) {
      e.preventDefault();
      if (firstProblem(resend)) return;
      send(resend, '/verify-resend', 'email=' + encodeURIComponent(value('email').trim()), false);
    });
  }

  // A new password: by the reset code, or with the current password
  var change = document.getElementById('form-changePassword');
  if (change) {
    var password = document.getElementById('password');
    var again = document.getElementById('verify');
    var match = function () {
      var text = window.siteText ? window.siteText.t('client.passwordsDontMatch') : 'The passwords do not match';
      again.setCustomValidity(password.value !== again.value ? text : '');
    };
    password.addEventListener('change', match);
    again.addEventListener('input', match);
    change.addEventListener('submit', function (e) {
      e.preventDefault();
      match();
      if (firstProblem(change)) return;
      var params = 'password=' + encodeURIComponent(password.value);
      if (document.getElementById('token') && document.getElementById('email')) {
        params += '&email=' + encodeURIComponent(value('email').trim()) + '&token=' + encodeURIComponent(value('token').trim());
      } else {
        params += '&currentPassword=' + encodeURIComponent(value('currentPassword'));
      }
      send(change, '/change-password', params, true);
    });
  }
})();
