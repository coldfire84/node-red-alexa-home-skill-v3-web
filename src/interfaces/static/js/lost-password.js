// Password reset request (pages/lost-password.ejs): sends the form and shows
// the answer on the page, in a live region, instead of a pop-up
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
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var email = document.getElementById('email');
    if (!email.checkValidity()) {
      show(email.validationMessage, false);
      email.focus();
      return;
    }
    var button = document.getElementById('submit');
    button.disabled = true;
    var xhr = new XMLHttpRequest();
    xhr.open('POST', form.getAttribute('action') || '/lost-password', true);
    xhr.setRequestHeader('Content-type', 'application/x-www-form-urlencoded');
    if (window.siteCsrf && window.siteCsrf())
      xhr.setRequestHeader('X-CSRF-Token', window.siteCsrf());
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      button.disabled = false;
      show(xhr.responseText || String(xhr.status), xhr.status === 202);
    };
    xhr.send('email=' + encodeURIComponent(email.value.trim()));
  });
})();
