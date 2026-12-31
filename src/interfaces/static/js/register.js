// Registration (pages/register.ejs): sends the form, then shows the "Check
// your email" state on the same page instead of a pop-up. Problems and the
// resend answer appear on the page, in live regions.
(function () {
  'use strict';
  var form = document.getElementById('form-register');
  var done = document.getElementById('register-done');
  if (!form || !done) return;
  var problem = document.getElementById('register-problem');
  var status = document.getElementById('register-done-status');
  var resend = document.getElementById('register-resend');
  var email = '';

  if (window.jQuery) {
    jQuery('#country').countrySelect();
    jQuery('a[href$="#tosModal"]').on('click', function () {
      jQuery('#tosModal').modal('show');
    });
    jQuery('a[href$="#privacyModal"]').on('click', function () {
      jQuery('#privacyModal').modal('show');
    });
  }

  // A message in a live region: replaced, so it is announced again
  function say(region, text, ok) {
    region.textContent = '';
    if (!text) return;
    var p = document.createElement('p');
    p.className = 'auth-message' + (ok ? ' auth-message-ok' : '');
    p.textContent = text;
    region.appendChild(p);
  }

  function post(url, params, then) {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', window.siteText && window.siteText.path ? window.siteText.path(url) : url, true);
    xhr.setRequestHeader('Content-type', 'application/x-www-form-urlencoded');
    if (window.siteCsrf && window.siteCsrf()) xhr.setRequestHeader('X-CSRF-Token', window.siteCsrf());
    xhr.onreadystatechange = function () {
      if (xhr.readyState === 4) then(xhr.status, xhr.responseText);
    };
    xhr.send(params);
  }

  function showDone() {
    document.getElementById('register-done-email').textContent = email;
    form.hidden = true;
    var links = document.getElementById('register-links');
    if (links) links.hidden = true;
    done.hidden = false;
    if (done.getAttribute('data-title')) document.title = done.getAttribute('data-title');
    // The form (and its h1) is hidden: this heading becomes the page's h1
    var heading = document.getElementById('register-done-heading');
    if (heading.tagName !== 'H1') {
      var h1 = document.createElement('h1');
      h1.id = heading.id;
      h1.tabIndex = -1;
      h1.textContent = heading.textContent;
      heading.parentNode.replaceChild(h1, heading);
      heading = h1;
    }
    heading.focus();
    window.scrollTo(0, 0);
  }

  // Mark the field a problem is about, and tie the message to it
  var marked = null;
  function mark(field) {
    if (marked) {
      marked.removeAttribute('aria-invalid');
      marked.setAttribute('aria-describedby', (marked.getAttribute('aria-describedby') || '').replace(/ ?register-problem/, ''));
      marked = null;
    }
    if (!field) return;
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', ((field.getAttribute('aria-describedby') || '') + ' register-problem').trim());
    marked = field;
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    say(problem, '');
    mark(null);
    // The browser's own checks, shown on the first field that fails
    var fields = form.querySelectorAll('input[required]');
    for (var i = 0; i < fields.length; i++) {
      if (!fields[i].checkValidity()) {
        // The field's own description of the format when it has one (in
        // the page's language), else the browser's message
        var f = fields[i];
        say(problem, (f.validity.patternMismatch && f.title) || f.validationMessage || f.title);
        mark(f);
        f.focus();
        return;
      }
    }
    var username = document.getElementById('username').value.trim().toLowerCase();
    var password = document.getElementById('password').value.trim();
    email = document.getElementById('email').value.trim();
    var countryField = document.getElementById('country_code');
    var country = countryField ? countryField.value.trim() : '';
    var button = document.getElementById('submit');
    button.disabled = true;
    post(
      '/new-user',
      'username=' + encodeURIComponent(username) +
        '&password=' + encodeURIComponent(password) +
        '&email=' + encodeURIComponent(email) +
        '&country=' + encodeURIComponent(country),
      function (code, text) {
        button.disabled = false;
        if (code === 201) return showDone();
        say(problem, text || String(code));
      }
    );
  });

  // For the accessibility check (scripts/a11y.js): the same state, without
  // creating an account
  window.siteRegister = {
    showDone: function (address) {
      email = address;
      showDone();
    },
  };

  resend.addEventListener('click', function () {
    resend.disabled = true;
    say(status, '');
    post('/verify-resend', 'email=' + encodeURIComponent(email), function (code, text) {
      resend.disabled = false;
      say(status, text || String(code), code === 202);
    });
  });
})();
