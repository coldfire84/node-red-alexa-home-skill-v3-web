/* Sync devices to Alexa and Google (/admin/resend), the superuser's resend
   of device lists: counts only. */
(function () {
  'use strict';
  // The session's CSRF token, sent with every change (services/csrf.js)
  var csrfMeta = document.querySelector('meta[name="csrf-token"]');
  function withToken(headers) {
    if (csrfMeta) headers['X-CSRF-Token'] = csrfMeta.getAttribute('content');
    return headers;
  }

  var root = document.getElementById('admin-resend');
  if (!root) return;
  var status = JSON.parse(root.getAttribute('data-status'));
  var poll = null;
  var busy = false;
  // The button whose action is in progress, and what it says meanwhile
  var pending = null;
  var $ = function (id) {
    return document.getElementById(id);
  };
  var fmt = function (n) {
    return Number(n || 0).toLocaleString('en-GB');
  };
  var day = function (d) {
    return d
      ? new Date(d).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
      : '';
  };
  var show = function (el, on) {
    el.classList.toggle('d-none', !on);
  };
  function figures(dl, rows) {
    dl.textContent = '';
    rows.forEach(function (row) {
      var item = document.createElement('div');
      item.className = 'resend-figure';
      var dt = document.createElement('dt');
      dt.textContent = row[0];
      var dd = document.createElement('dd');
      dd.textContent = fmt(row[1]);
      if (row[2]) item.title = row[2];
      item.appendChild(dt);
      item.appendChild(dd);
      dl.appendChild(item);
    });
  }
  function message(text, tone) {
    var box = $('resend-message');
    box.className = 'alert alert-' + (tone || 'danger');
    box.textContent = text;
    show(box, Boolean(text));
  }
  var STATES = {
    running: 'Sending',
    finished: 'Finished',
    stopped: 'Stopped after too many failures',
    interrupted: 'Interrupted',
  };
  // The first words of a count, by the selection counted
  function previewLead(p) {
    if (p.kind === 'retry') return 'Failed accounts from the last run: ';
    if (p.kind === 'google-linked')
      return 'Accounts linked to Google, sent to Google only: ';
    return 'Accounts used since ' + day(p.since) + ': ';
  }
  // The first words of a run, by what it sends to
  var RUN_LEADS = {
    retry: 'Retry of failed accounts. ',
    'google-linked': 'Every Google-linked account, Google only. ',
  };
  function render() {
    var p = status.preview;
    var run = status.run;
    var running = run && run.state === 'running';
    show($('resend-preview'), Boolean(p) && !running);
    if (p) {
      var f = p.figures;
      $('resend-preview-intro').textContent =
        previewLead(p) +
        fmt(f.accounts) +
        '. Sending takes about ' +
        fmt(f.seconds) +
        ' s.';
      figures($('resend-preview-figures'), [
        ['To send', f.toSend],
        ['Alexa', f.alexa],
        ['Google', f.google],
        [
          'Alexa endpoints',
          f.endpoints,
          fmt(f.devices) +
            ' devices. ' +
            fmt(f.leftOut) +
            ' left out as invalid or over the limit.',
        ],
        ['No devices to send', f.nothingToSend],
      ]);
      var notes = [];
      if (!f.alexaReady)
        notes.push(
          'Alexa is skipped because the Login with Amazon client ID or secret is missing.'
        );
      if (!f.googleReady)
        notes.push('Google is skipped because the Home Graph key is missing.');
      $('resend-preview-notes').textContent = notes.join(' ');
      // Counts the same selection again
      $('resend-count-again').setAttribute('data-dry-run', p.kind);
      var start = $('resend-start');
      start.textContent = 'Send to ' + fmt(f.toSend) + ' accounts';
      start.disabled = f.toSend === 0;
    }
    show($('resend-run'), Boolean(run));
    if (run) {
      var c = run.counts;
      var state = STATES[run.state] || run.state;
      $('resend-run-heading').textContent =
        p && !running ? 'Last run ' + state.toLowerCase() : state;
      $('resend-run-intro').textContent =
        (RUN_LEADS[run.kind] || '') +
        'Started ' +
        day(run.startedAt) +
        (run.finishedAt
          ? ' and finished ' + day(run.finishedAt)
          : run.updatedAt
            ? '. Progress saved ' + day(run.updatedAt)
            : '') +
        '. Visited ' +
        fmt(c.visited) +
        ' of ' +
        fmt(run.total) +
        ' accounts' +
        (run.reason ? ' (' + run.reason + ')' : '') +
        '.';
      var bar = $('resend-progress-bar');
      var pct = run.total ? Math.round((100 * c.visited) / run.total) : 100;
      bar.style.width = pct + '%';
      bar.textContent = pct + '%';
      bar.classList.toggle('progress-bar-striped', running);
      bar.classList.toggle('progress-bar-animated', running);
      $('resend-progress').setAttribute('aria-valuemax', String(run.total));
      $('resend-progress').setAttribute('aria-valuenow', String(c.visited));
      figures($('resend-run-figures'), [
        ['Visited', c.visited],
        ['Alexa sent', c.alexaSent],
        ['Google sent', c.googleSent],
        [
          'Unlinked',
          c.alexaUnlinked + c.googleUnlinked,
          'Alexa ' + fmt(c.alexaUnlinked) + ', Google ' + fmt(c.googleUnlinked),
        ],
        ['Failed', c.failed],
        ['Skipped', c.skipped, 'No devices left to send'],
      ]);
    }
    show($('resend-count'), !running && !p);
    show($('resend-count-google'), !running && !p);
    var retry = $('resend-retry');
    // A retry replaces the run, so only once it has finished
    show(
      retry,
      Boolean(run) && run.state === 'finished' && run.failedAccounts > 0
    );
    if (run)
      retry.textContent =
        'Retry ' +
        fmt(run.failedAccounts) +
        (run.failedAccounts === 1 ? ' failed account' : ' failed accounts');
    show(
      $('resend-resume'),
      Boolean(run) && (run.state === 'interrupted' || run.state === 'stopped')
    );
    document.querySelectorAll('#admin-resend button').forEach(function (b) {
      // Labels the script does not set are restored after an action
      if (
        !b.hasAttribute('data-label') &&
        b.id !== 'resend-start' &&
        b.id !== 'resend-retry'
      )
        b.setAttribute('data-label', b.textContent);
      if (busy && pending && pending.button === b) busyLabel(b, pending.label);
      else if (b.hasAttribute('data-label'))
        b.textContent = b.getAttribute('data-label');
      if (busy) b.disabled = true;
      else if (b.id !== 'resend-start') b.disabled = false;
    });
    if (running && !poll) poll = setInterval(refresh, 2000);
    if (!running && poll) {
      clearInterval(poll);
      poll = null;
    }
  }
  // A spinner and a short text in place of the button's label
  function busyLabel(b, text) {
    b.textContent = '';
    var spin = document.createElement('span');
    spin.className = 'spinner-border spinner-border-sm me-2';
    spin.setAttribute('aria-hidden', 'true');
    b.appendChild(spin);
    b.appendChild(document.createTextNode(text));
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
  var INCOMPLETE = 'The server sent an incomplete answer. Reload the page.';
  function request(method, url, body) {
    // No time limit (a test run reads every active account): a slow
    // answer shows a notice and is still handled when it comes (site.js)
    return (window.siteFetch || fetch)(url, {
      method: method,
      credentials: 'same-origin',
      headers: withToken(body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
    })
      .then(
        function (r) {
          // A session that has ended is sent to the login page
          if (r.redirected && /\/login/.test(r.url))
            throw new Error('Your session has ended. Sign in again.');
          return r.json().then(
            function (data) {
              if (!r.ok)
                throw new Error((data && data.error) || problem(r.status));
              if (!data || !data.status) throw new Error(INCOMPLETE);
              return data.status;
            },
            function (e) {
              if (e && e.name === 'AbortError') throw e;
              throw new Error(r.ok ? INCOMPLETE : problem(r.status));
            }
          );
        },
        function (e) {
          if (e && e.name === 'AbortError') throw e;
          throw new Error(
            'The server could not be reached. Reload the page to see the current state before you try again.'
          );
        }
      );
  }
  // An action: the button shows it is working at once, and a failure is
  // said plainly
  function act(url, body, button, busyText, failText) {
    busy = true;
    pending = { button: button, label: busyText };
    version += 1;
    pollWarning = false;
    message('');
    $('resend-live').textContent = busyText;
    render();
    return request('POST', url, body)
      .then(function (next) {
        status = next;
        $('resend-live').textContent = 'Done.';
      })
      .catch(function (e) {
        $('resend-live').textContent = '';
        message(failText + ' ' + e.message);
      })
      .then(function () {
        busy = false;
        pending = null;
        render();
      });
  }
  // Progress reads: one at a time, and an answer is used only if no action
  // has started since it was asked for. Failures are said after a few in a
  // row (the run goes on in the app either way).
  var version = 0;
  var reading = false;
  var refreshFailures = 0;
  var pollWarning = false;
  // None while the tab is hidden; one at once when it is shown again
  function refresh() {
    if (reading || document.hidden === true) return;
    reading = true;
    var asked = version;
    request('GET', '/admin/resend/status')
      .then(
        function (next) {
          refreshFailures = 0;
          if (pollWarning) {
            pollWarning = false;
            message('');
          }
          if (asked !== version || busy) return;
          status = next;
          render();
        },
        function (e) {
          refreshFailures += 1;
          if (refreshFailures === 3 && !busy) {
            pollWarning = true;
            message(
              'The progress could not be read. ' +
                e.message +
                ' Sending continues in the app. Reload the page to check.',
              'warning'
            );
          }
        }
      )
      .then(function () {
        reading = false;
      });
  }
  if (document.addEventListener) {
    document.addEventListener('visibilitychange', function () {
      if (document.hidden !== true && poll) refresh();
    });
  }
  root.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.hasAttribute('data-dry-run'))
      act(
        '/admin/resend/dry-run',
        { kind: b.getAttribute('data-dry-run') },
        b,
        'Counting…',
        'The test run failed.'
      );
    else if (b.id === 'resend-start')
      act(
        '/admin/resend/start',
        {
          previewId: status.preview.id,
          toSend: status.preview.figures.toSend,
        },
        b,
        'Starting…',
        'Sending did not start.'
      );
    else if (b.id === 'resend-resume')
      act(
        '/admin/resend/resume',
        {},
        b,
        'Resuming…',
        'Sending did not resume.'
      );
  });
  render();
})();
