// Password reset request (pages/lost-password.ejs): sends the form and shows
// the answer on the page, in a live region, instead of a pop-up. While it
// is sent, the button says so (busy-button.js)
(function () {
  'use strict';
  var form = document.getElementById('form-lostPassword');
  var status = document.getElementById('lost-password-status');
  if (!form || !status) return;
  function show(text, ok) {
    status.textContent = text;
    status.hidden = false;
    status.classList.toggle('auth-message-ok', ok);
    status.focus();
  }
  function noAnswer() {
    return window.siteNoAnswer ? window.siteNoAnswer() : 'The service did not answer. Check your connection and try again.';
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var email = document.getElementById('email');
    if (!email.checkValidity()) {
      show(email.validationMessage, false);
      email.focus();
      return;
    }
    var button = document.getElementById('submit');
    var busy = window.siteBusy;
    if (busy && !busy.start(button)) return;
    // A busy button keeps its focus (aria-disabled); any other is disabled
    button.disabled = !(busy && busy.isBusy(button));
    var xhr = new XMLHttpRequest();
    xhr.open('POST', form.getAttribute('action') || '/lost-password', true);
    xhr.setRequestHeader('Content-type', 'application/x-www-form-urlencoded');
    if (window.siteCsrf && window.siteCsrf())
      xhr.setRequestHeader('X-CSRF-Token', window.siteCsrf());
    // No answer in time, or no connection: status 0 (site.js)
    xhr.timeout = window.siteRequestTimeoutMs || 30000;
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (busy) busy.stop(button);
      button.disabled = false;
      if (xhr.status === 0) return show(noAnswer(), false);
      show(xhr.responseText || String(xhr.status), xhr.status === 202);
    };
    xhr.send('email=' + encodeURIComponent(email.value.trim()));
  });
})();
