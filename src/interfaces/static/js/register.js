// Registration (pages/register.ejs): sends the form, then shows the "Check
// your email" state on the same page instead of a pop-up. Problems show in
// a summary at the top of the form and above their fields; the resend
// answer appears in a live region. While the form is sent, its button says
// so (busy-button.js).
(function () {
  'use strict';
  var form = document.getElementById('form-register');
  var done = document.getElementById('register-done');
  if (!form || !done) return;
  var status = document.getElementById('register-done-status');
  var resend = document.getElementById('register-resend');
  var email = '';

  if (window.jQuery) {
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

  function noAnswer() {
    return window.siteNoAnswer ? window.siteNoAnswer() : 'The service could not be reached. Reload the page to see whether your change was saved before you try again.';
  }

  function post(url, params, then) {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', window.siteText && window.siteText.path ? window.siteText.path(url) : url, true);
    xhr.setRequestHeader('Content-type', 'application/x-www-form-urlencoded');
    xhr.setRequestHeader('Accept', 'application/json');
    if (window.siteCsrf && window.siteCsrf()) xhr.setRequestHeader('X-CSRF-Token', window.siteCsrf());
    // No time limit: a slow answer shows a notice and is still handled
    // when it comes; status 0 is a failed request (site.js)
    var slow = window.siteSlow ? window.siteSlow() : function () {};
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      slow();
      then(xhr.status, xhr.status === 0 ? noAnswer() : xhr.responseText);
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

  // A failed sign-up, as the GOV.UK Design System shows one: every problem
  // in a summary at the top ("There is a problem"), each a link to its
  // field, with the focus moved to the summary; each problem again above
  // its field, which is marked invalid; and "Error:" before the page
  // title. Checked on the server only, when the form is sent.
  var FIELDS = ['username', 'email', 'country', 'password'];
  var summary = document.getElementById('register-problems');
  var list = document.getElementById('register-problem-list');
  var prefix = summary.getAttribute('data-prefix') || 'Error:';
  var title = document.title;

  function describedBy(field, id, on) {
    var ids = (field.getAttribute('aria-describedby') || '')
      .split(' ')
      .filter(function (d) { return d && d !== id; });
    if (on) ids.push(id);
    field.setAttribute('aria-describedby', ids.join(' '));
  }
  function fieldProblem(id, text) {
    var field = document.getElementById(id);
    var note = document.getElementById(id + '-problem');
    if (!field || !note) return false;
    note.textContent = '';
    note.hidden = !text;
    field.closest('.field').classList.toggle('has-problem', Boolean(text));
    describedBy(field, note.id, Boolean(text));
    if (!text) {
      field.removeAttribute('aria-invalid');
      return true;
    }
    var hidden = document.createElement('span');
    hidden.className = 'visually-hidden';
    hidden.textContent = prefix + ' ';
    note.appendChild(hidden);
    note.appendChild(document.createTextNode(text));
    field.setAttribute('aria-invalid', 'true');
    return true;
  }
  function clearProblems() {
    FIELDS.forEach(function (id) { fieldProblem(id, ''); });
    list.textContent = '';
    summary.hidden = true;
    document.title = title;
  }
  // problems: [{ field, message }]
  function showProblems(problems) {
    clearProblems();
    problems.forEach(function (p) {
      var li = document.createElement('li');
      if (p.field && FIELDS.indexOf(p.field) !== -1 && fieldProblem(p.field, p.message)) {
        var a = document.createElement('a');
        a.href = '#' + p.field;
        a.textContent = p.message;
        li.appendChild(a);
      } else {
        li.textContent = p.message;
      }
      list.appendChild(li);
    });
    // A password is typed again after a failed attempt
    document.getElementById('password').value = '';
    document.title = prefix + ' ' + title;
    summary.hidden = false;
    summary.focus();
  }
  // A link in the summary moves to its field, with the label in view
  list.addEventListener('click', function (e) {
    var a = e.target.closest ? e.target.closest('a') : null;
    if (!a) return;
    var field = document.getElementById(a.getAttribute('href').slice(1));
    if (!field) return;
    e.preventDefault();
    var label = form.querySelector('label[for="' + field.id + '"]');
    (label || field).scrollIntoView();
    field.focus({ preventScroll: true });
  });
  // The answer as a list of problems: JSON from this route, else the text
  // of another answer (a limit, an expired page)
  function problemsOf(code, text) {
    try {
      var data = JSON.parse(text);
      if (data && Array.isArray(data.errors) && data.errors.length) return data.errors;
    } catch (e) {}
    return [{ message: text || String(code) }];
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var button = document.getElementById('submit');
    var busy = window.siteBusy;
    if (busy && !busy.start(button)) return;
    var username = document.getElementById('username').value.trim().toLowerCase();
    // Sent as typed: spaces are part of a password
    var password = document.getElementById('password').value;
    email = document.getElementById('email').value.trim();
    // The select's own value: the country the field shows
    var country = document.getElementById('country').value;
    // A busy button keeps its focus (aria-disabled); any other is disabled
    button.disabled = !(busy && busy.isBusy(button));
    post(
      '/new-user',
      'username=' + encodeURIComponent(username) +
        '&password=' + encodeURIComponent(password) +
        '&email=' + encodeURIComponent(email) +
        '&country=' + encodeURIComponent(country),
      function (code, text) {
        if (busy) busy.stop(button);
        button.disabled = false;
        if (code === 201) return showDone();
        showProblems(problemsOf(code, text));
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
