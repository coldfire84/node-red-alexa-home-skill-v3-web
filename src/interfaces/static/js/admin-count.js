/* Count now on Service analytics before its first count
   (admin-count-none.ejs): asks for a run of the count's scheduled task
   with the task's Run now
   (POST /admin/tasks/<name>/run), then says that the new figures show
   when the count finishes, with a link to load the page again. */
(function () {
  'use strict';
  // The session's CSRF token, sent with every change (services/csrf.js)
  var csrfMeta = document.querySelector('meta[name="csrf-token"]');
  function withToken(headers) {
    if (csrfMeta) headers['X-CSRF-Token'] = csrfMeta.getAttribute('content');
    return headers;
  }

  var box = document.querySelector('[data-count-task]');
  if (!box) return;
  var button = box.querySelector('[data-count-start]');
  var message = box.querySelector('[data-count-message]');
  var page = box.getAttribute('data-count-page');
  function say(parts, failed) {
    message.textContent = '';
    parts.forEach(function (part) {
      if (typeof part === 'string')
        message.appendChild(document.createTextNode(part));
      else {
        var a = document.createElement('a');
        a.href = part.href;
        a.textContent = part.text;
        message.appendChild(a);
      }
    });
    message.className = failed ? 'alert alert-danger mt-3' : 'stats-note';
    message.setAttribute('role', failed ? 'alert' : 'status');
  }
  // What went wrong, in plain words, from the answer's status
  function problem(code) {
    if (code === 401 || code === 403)
      return 'You are no longer signed in as an admin. Sign in again.';
    if (code === 429)
      return 'Too many requests from this address. Wait a few minutes and try again.';
    if (code >= 500)
      return 'The server returned error ' + code + '. Check the app log.';
    return 'The server refused the request (error ' + code + ').';
  }
  button.addEventListener('click', function () {
    button.disabled = true;
    var url =
      '/admin/tasks/' +
      encodeURIComponent(box.getAttribute('data-count-task')) +
      '/run';
    (window.siteFetch || fetch)(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: withToken({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ mode: 'apply' }),
    })
      .then(
        function (r) {
          if (r.redirected && /\/login/.test(r.url))
            throw new Error('Your session has ended. Sign in again.');
          return r.json().then(
            function (data) {
              if (!r.ok)
                throw new Error((data && data.error) || problem(r.status));
            },
            function () {
              throw new Error(problem(r.status));
            }
          );
        },
        function () {
          throw new Error(
            'The server could not be reached. Check the connection and try again.'
          );
        }
      )
      .then(
        function () {
          say([
            'The count has started. The new figures show when it finishes. ',
            { href: page, text: 'Reload the page' },
            ' to see them.',
          ]);
        },
        function (e) {
          button.disabled = false;
          say([e.message], true);
        }
      );
  });
})();
