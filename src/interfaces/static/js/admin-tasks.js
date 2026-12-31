/* Scheduled tasks (/admin/tasks) and a task's page (/admin/tasks/<name>):
   turn a task on or off, set its run time, Run now and Dry run. Run now of
   Delete unused accounts opens a typed confirmation and sends the counts
   it confirmed. The pages are drawn by the server; after an action, or
   when a poll sees that a run started or finished, the page is loaded
   again. While a run is going its progress is updated in place. */
(function () {
  'use strict';
  // The session's CSRF token, sent with every change (services/csrf.js)
  var csrfMeta = document.querySelector('meta[name="csrf-token"]');
  function withToken(headers) {
    if (csrfMeta) headers['X-CSRF-Token'] = csrfMeta.getAttribute('content');
    return headers;
  }

  var root = document.querySelector('[data-status-url]');
  if (!root) return;
  var dialog = document.getElementById('task-confirm');
  var busy = false;
  var $ = function (id) {
    return document.getElementById(id);
  };
  function message(text) {
    var box = $('tasks-message');
    box.className = 'alert alert-danger' + (text ? '' : ' d-none');
    box.textContent = text;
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
  function request(method, url, body) {
    return (window.siteFetch || fetch)(url, {
      method: method,
      credentials: 'same-origin',
      headers: withToken(body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
    }).then(
      function (r) {
        if (r.redirected && /\/login/.test(r.url))
          throw new Error('Your session has ended. Sign in again.');
        return r.json().then(
          function (data) {
            if (!r.ok)
              throw new Error((data && data.error) || problem(r.status));
            return data;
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
    );
  }
  // Asks with the page's dialog; resolves true when confirmed
  function confirmed(text) {
    if (!text) return Promise.resolve(true);
    if (!dialog || typeof dialog.showModal !== 'function')
      return window.siteDialog.confirm(text, { ok: 'Confirm' });
    $('task-confirm-text').textContent = text;
    dialog.returnValue = '';
    dialog.showModal();
    $('task-confirm-ok').focus();
    return new Promise(function (resolve) {
      dialog.addEventListener(
        'close',
        function () {
          resolve(dialog.returnValue === 'ok');
        },
        { once: true }
      );
    });
  }
  function act(section, button) {
    var name = section.getAttribute('data-task');
    var version = Number(section.getAttribute('data-version'));
    var kind = button.getAttribute('data-action');
    var url = '/admin/tasks/' + encodeURIComponent(name) + '/' + kind;
    var body;
    if (kind === 'enabled')
      body = {
        enabled: button.getAttribute('data-value') === 'true',
        version: version,
      };
    else if (kind === 'schedule')
      body = {
        hourUtc: Number(section.querySelector('[data-hour]').value),
        version: version,
      };
    else {
      body = { mode: button.getAttribute('data-value') };
      if (button.getAttribute('data-expect'))
        body.expect = JSON.parse(button.getAttribute('data-expect'));
    }
    return confirmed(button.getAttribute('data-confirm')).then(function (ok) {
      if (!ok) return;
      busy = true;
      message('');
      button.disabled = true;
      $('tasks-live').textContent = 'Working…';
      return request('POST', url, body).then(
        function () {
          window.location.reload();
        },
        function (e) {
          busy = false;
          button.disabled = false;
          $('tasks-live').textContent = '';
          message(e.message);
        }
      );
    });
  }
  root.addEventListener('click', function (e) {
    var open = e.target.closest('[data-open-confirm]');
    var close = e.target.closest('[data-close-confirm]');
    var box = root.querySelector('[data-confirm-box]');
    if (open && box && !open.disabled) {
      box.hidden = false;
      box.querySelector('[data-typed]').focus();
      return;
    }
    if (close && box) {
      box.hidden = true;
      box.querySelector('[data-typed]').value = '';
      box.querySelector('[data-expect]').disabled = true;
      var opener = root.querySelector('[data-open-confirm]');
      if (opener) opener.focus();
      return;
    }
    var b = e.target.closest('button[data-action]');
    if (!b || b.disabled || busy) return;
    var section = b.closest('[data-task]');
    if (section) act(section, b);
  });
  // The typed confirmation: the button works once the text matches
  root.addEventListener('input', function (e) {
    var input = e.target.closest('[data-typed]');
    if (!input) return;
    var box = input.closest('[data-confirm-box]');
    box.querySelector('[data-expect]').disabled =
      input.value.trim().replace(/\s+/g, ' ') !== input.getAttribute('data-typed');
  });
  // A switch: the change is made by the server, so the box goes back to
  // its state until the page is loaded again
  root.addEventListener('change', function (e) {
    var input = e.target.closest('input[data-action="enabled"]');
    if (!input) return;
    input.checked = !input.checked;
    if (busy) return;
    var section = input.closest('[data-task]');
    if (section) act(section, input);
  });

  // Polls: every 5 seconds while a run is going, every minute otherwise
  // Count names in words, as on the page (views/pages/admin-tasks.ejs)
  var COUNT_WORDS = JSON.parse(root.getAttribute('data-count-words') || '{}');
  var words = function (name) {
    if (COUNT_WORDS[name]) return COUNT_WORDS[name];
    var w = name.replace(/([A-Z])/g, ' $1').toLowerCase();
    return w.charAt(0).toUpperCase() + w.slice(1);
  };
  function fingerprint(task) {
    return [
      task.version,
      task.lease && task.lease.startedAt
        ? new Date(task.lease.startedAt).getTime()
        : '',
      task.request ? task.request.mode : '',
      task.runs[0] ? task.runs[0]._id : '',
    ].join('|');
  }
  // One check at a time, and none while the tab is hidden: the next is
  // asked for when the tab is shown again
  var timer = null;
  var checking = false;
  function poll() {
    timer = null;
    if (busy) return schedule();
    checking = true;
    request('GET', root.getAttribute('data-status-url')).then(
      function (data) {
        checking = false;
        var changed = false;
        var running = false;
        data.status.tasks.forEach(function (task) {
          // Only the task on this page, or each row of the list
          var section = document.getElementById('task-' + task.name);
          if (!section) return;
          if (section.getAttribute('data-fingerprint') !== fingerprint(task))
            changed = true;
          if (task.lease) {
            running = true;
            var counts =
              section && section.querySelector('[data-progress-counts]');
            if (counts) {
              var parts = Object.keys(task.lease.counts || {})
                .filter(function (k) {
                  return task.lease.counts[k];
                })
                .map(function (k) {
                  return (
                    words(k) +
                    ': ' +
                    Number(task.lease.counts[k]).toLocaleString('en-GB')
                  );
                });
              counts.textContent = parts.join(', ');
            }
          }
        });
        if (changed && !busy) return window.location.reload();
        root.setAttribute('data-busy', running ? '1' : '0');
        schedule();
      },
      function () {
        checking = false;
        schedule();
      }
    );
  }
  function schedule() {
    if (timer) clearTimeout(timer);
    timer = null;
    if (document.hidden === true) return;
    timer = setTimeout(
      poll,
      root.getAttribute('data-busy') === '1' ? 5000 : 60000
    );
  }
  if (document.addEventListener) {
    document.addEventListener('visibilitychange', function () {
      if (document.hidden === true) {
        if (timer) clearTimeout(timer);
        timer = null;
      } else if (!timer && !checking) {
        poll();
      }
    });
  }
  schedule();
})();
