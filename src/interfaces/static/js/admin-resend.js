/* Sync devices to Alexa and Google (/admin/resend), the superuser's resend
   of device lists: counts only. */
(function () {
  'use strict';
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
    stopped: 'Stopped: too many failures',
    interrupted: 'Interrupted',
  };
  function render() {
    var p = status.preview;
    var run = status.run;
    var running = run && run.state === 'running';
    show($('resend-preview'), Boolean(p) && !running);
    if (p) {
      var f = p.figures;
      $('resend-preview-intro').textContent =
        (p.kind === 'retry'
          ? "The last run's failed accounts: "
          : 'Accounts active since ' + day(p.since) + ': ') +
        fmt(f.accounts) +
        '. About ' +
        fmt(f.seconds) +
        ' s to send.';
      figures($('resend-preview-figures'), [
        ['To send', f.toSend],
        ['Alexa', f.alexa],
        ['Google', f.google],
        [
          'Alexa endpoints',
          f.endpoints,
          fmt(f.devices) +
            ' devices; ' +
            fmt(f.leftOut) +
            ' left out by the Alexa builder (invalid or over the limit)',
        ],
        ['Nothing to send', f.nothingToSend],
      ]);
      var notes = [];
      if (!f.alexaReady)
        notes.push(
          'No Login with Amazon client id or secret: Alexa is skipped.'
        );
      if (!f.googleReady) notes.push('No Home Graph key: Google is skipped.');
      $('resend-preview-notes').textContent = notes.join(' ');
      var start = $('resend-start');
      start.textContent = 'Send to ' + fmt(f.toSend) + ' accounts';
      start.disabled = f.toSend === 0;
    }
    show($('resend-run'), Boolean(run));
    if (run) {
      var c = run.counts;
      $('resend-run-heading').textContent =
        (p && !running ? 'Last run: ' : '') + (STATES[run.state] || run.state);
      $('resend-run-intro').textContent =
        (run.kind === 'retry' ? 'Retry of failed accounts. ' : '') +
        'Started ' +
        day(run.startedAt) +
        (run.finishedAt
          ? ', finished ' + day(run.finishedAt)
          : run.updatedAt
            ? ', last saved ' + day(run.updatedAt)
            : '') +
        '. ' +
        fmt(c.visited) +
        ' of ' +
        fmt(run.total) +
        ' accounts visited' +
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
        ['Failed (to retry)', c.failed],
        ['Skipped', c.skipped, 'Nothing to send any more'],
      ]);
    }
    show($('resend-count'), !running && !p);
    var retry = $('resend-retry');
    // A retry replaces the run, so only once it has finished
    show(
      retry,
      Boolean(run) && run.state === 'finished' && run.failedAccounts > 0
    );
    if (run)
      retry.textContent = 'Retry failed (' + fmt(run.failedAccounts) + ')';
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
      return 'you are not logged in as an administrator any more; log in again';
    if (code === 429)
      return 'too many requests from this address; wait a while and try again';
    if (code >= 500)
      return 'the server had a problem (error ' + code + '); see the app log';
    return 'the request was refused (error ' + code + ')';
  }
  // How long an answer may take (a dry run reads every active account)
  var TIMEOUT_MS = 60000;
  var INCOMPLETE = 'the server sent an incomplete answer; reload the page';
  function request(method, url, body) {
    var abort = window.AbortController ? new AbortController() : null;
    var timer = abort
      ? setTimeout(function () {
          abort.abort();
        }, TIMEOUT_MS)
      : null;
    return fetch(url, {
      method: method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: abort ? abort.signal : undefined,
    })
      .then(
        function (r) {
          // A session that has ended is sent to the login page
          if (r.redirected && /\/login/.test(r.url))
            throw new Error('your session has ended; log in again');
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
            'the server could not be reached; check the connection and try again'
          );
        }
      )
      .catch(function (e) {
        if (e && e.name === 'AbortError')
          throw new Error(
            'the server did not answer in time; reload the page to see where things stand'
          );
        throw e;
      })
      .finally(function () {
        if (timer) clearTimeout(timer);
      });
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
        message(failText + ': ' + e.message + '.');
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
  function refresh() {
    if (reading) return;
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
              'The progress could not be read: ' +
                e.message +
                '. Sending goes on in the app; reload the page to check.',
              'warning'
            );
          }
        }
      )
      .then(function () {
        reading = false;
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
        'The count failed'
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
        'Sending did not start'
      );
    else if (b.id === 'resend-resume')
      act('/admin/resend/resume', {}, b, 'Resuming…', 'Resume failed');
  });
  render();
})();
