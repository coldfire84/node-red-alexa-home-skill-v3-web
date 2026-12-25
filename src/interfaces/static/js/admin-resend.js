/* The superuser's resend of device lists (/admin/resend): counts only. */
(function () {
  'use strict';
  var root = document.getElementById('admin-resend');
  if (!root) return;
  var status = JSON.parse(root.getAttribute('data-status'));
  var poll = null;
  var busy = false;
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
      if (busy) b.disabled = true;
      else if (b.id !== 'resend-start') b.disabled = false;
    });
    if (running && !poll) poll = setInterval(refresh, 2000);
    if (!running && poll) {
      clearInterval(poll);
      poll = null;
    }
  }
  function request(method, url, body) {
    return fetch(url, {
      method: method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) {
      return r.json().then(
        function (data) {
          if (!r.ok) throw new Error(data.error || 'failed');
          return data.status;
        },
        function () {
          throw new Error('failed (' + r.status + ')');
        }
      );
    });
  }
  function act(url, body) {
    busy = true;
    message('');
    render();
    return request('POST', url, body)
      .then(function (next) {
        status = next;
      })
      .catch(function (e) {
        message(e.message);
      })
      .then(function () {
        busy = false;
        render();
      });
  }
  function refresh() {
    request('GET', '/admin/resend/status').then(
      function (next) {
        status = next;
        render();
      },
      function () {}
    );
  }
  root.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.hasAttribute('data-dry-run'))
      act('/admin/resend/dry-run', { kind: b.getAttribute('data-dry-run') });
    else if (b.id === 'resend-start')
      act('/admin/resend/start', {
        previewId: status.preview.id,
        toSend: status.preview.figures.toSend,
      });
    else if (b.id === 'resend-resume') act('/admin/resend/resume', {});
  });
  render();
})();
