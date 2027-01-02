/* Count now (admin-count-none.ejs) and Refresh now (fragments/count-refresh.ejs)
   on the Admin pages that show a count: asks for a run of the count's
   scheduled task with the task's Run now (POST /admin/tasks/<name>/run).
   Count now then says that the new figures show when the count finishes,
   with a link to load the page again. Refresh now (data-count-poll) reads
   the tasks' state (GET /admin/tasks/status) every 3 seconds, for up to 2
   minutes, and loads the page again once the run has ended. The server
   checks the admin role, the CSRF token, the origin, the task's lock and
   allows one run a minute. */
(function () {
  'use strict';
  // The session's CSRF token, sent with every change (services/csrf.js)
  var csrfMeta = document.querySelector('meta[name="csrf-token"]');
  function withToken(headers) {
    if (csrfMeta) headers['X-CSRF-Token'] = csrfMeta.getAttribute('content');
    return headers;
  }
  var send = window.siteFetch || fetch;
  // What went wrong, in plain words, from the answer's status
  function problem(code) {
    if (code === 401 || code === 403)
      return 'You are no longer signed in as an admin. Sign in again.';
    if (code === 429)
      return 'Too many requests. Wait a minute and try again.';
    if (code >= 500)
      return 'The server returned error ' + code + '. Check the app log.';
    return 'The server refused the request (error ' + code + ').';
  }
  function readJson(r) {
    if (r.redirected && /\/login/.test(r.url))
      throw new Error('Your session has ended. Sign in again.');
    return r.json().then(
      function (data) {
        if (!r.ok) throw new Error((data && data.error) || problem(r.status));
        return data;
      },
      function () {
        throw new Error(problem(r.status));
      }
    );
  }
  function unreachable() {
    throw new Error('The server could not be reached. Check the connection and try again.');
  }

  function setUp(box) {
    var button = box.querySelector('[data-count-start]');
    var message = box.querySelector('[data-count-message]');
    var page = box.getAttribute('data-count-page');
    var task = box.getAttribute('data-count-task');
    var polls = box.hasAttribute('data-count-poll');
    if (!button || !message) return;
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
    // Until the run has ended (no request waiting, no lease), then reload
    function poll(tries) {
      if (tries <= 0) {
        button.disabled = false;
        say(['The refresh is taking longer than usual. ', { href: page, text: 'Reload the page' }, ' later to see the new figures.']);
        return;
      }
      setTimeout(function () {
        send('/admin/tasks/status', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
          .then(readJson, unreachable)
          .then(
            function (data) {
              var list = (data && data.status && data.status.tasks) || [];
              var t = null;
              for (var i = 0; i < list.length; i++) if (list[i].name === task) t = list[i];
              if (t && !t.request && !t.lease) window.location.reload();
              else poll(tries - 1);
            },
            function (e) {
              button.disabled = false;
              say([e.message], true);
            }
          );
      }, 3000);
    }
    button.addEventListener('click', function () {
      button.disabled = true;
      send('/admin/tasks/' + encodeURIComponent(task) + '/run', {
        method: 'POST',
        credentials: 'same-origin',
        headers: withToken({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ mode: 'apply' }),
      })
        .then(readJson, unreachable)
        .then(
          function () {
            if (polls) {
              say(['Refreshing. The page loads again when the new figures are ready.']);
              poll(40);
              return;
            }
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
  }
  var boxes = document.querySelectorAll('[data-count-task]');
  for (var i = 0; i < boxes.length; i++) setUp(boxes[i]);
})();
