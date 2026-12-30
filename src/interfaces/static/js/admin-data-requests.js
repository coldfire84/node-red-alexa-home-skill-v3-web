/* Admin, Data requests (/admin/data-requests): find an account, show what
   is held about it, download its data or delete it. Every request is a
   JSON POST with the session's CSRF token in the X-CSRF-Token header.
   Account details are written with textContent only. */
(function () {
  'use strict';
  var root = document.getElementById('admin-data-requests');
  if (!root) return;
  var csrf = root.getAttribute('data-csrf');
  var admin = root.getAttribute('data-admin');
  var DASH = '—';
  var $ = function (id) {
    return document.getElementById(id);
  };
  var show = function (el, on) {
    el.classList.toggle('d-none', !on);
  };
  var when = function (d) {
    return d
      ? new Date(d).toLocaleString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'UTC',
        }) + ' UTC'
      : DASH;
  };
  var day = function (d) {
    return d
      ? new Date(d).toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        })
      : DASH;
  };
  var fmt = function (n) {
    return n === null || n === undefined
      ? DASH
      : Number(n).toLocaleString('en-GB');
  };
  var ACTIONS = { export: 'Data downloaded', delete: 'Account deleted' };
  var OUTCOMES = { done: 'Done', failed: 'Failed', started: 'Not finished' };
  var STATUS = {
    active: 'Active',
    disabled: 'Disabled',
    deleting: 'Being deleted',
  };
  var current = null;
  var busy = false;

  function message(text) {
    $('dr-message').textContent = text || '';
    show($('dr-message'), Boolean(text));
  }
  function announce(text) {
    $('dr-live').textContent = text;
  }
  function focus(el) {
    if (el) el.focus();
  }

  function post(path, data) {
    return fetch('/admin/data-requests/' + path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrf,
        Accept: 'application/json',
      },
      body: JSON.stringify(data),
    }).then(function (res) {
      if (res.ok) return res;
      return res
        .json()
        .catch(function () {
          return {};
        })
        .then(function (body) {
          throw new Error(body.error || 'The request failed. Try again.');
        });
    });
  }
  function postJson(path, data) {
    return post(path, data).then(function (res) {
      return res.json();
    });
  }

  function cell(tag, text, className, label) {
    var el = document.createElement(tag);
    el.textContent = text;
    if (className) el.className = className;
    if (label) el.setAttribute('data-label', label);
    if (tag === 'th') el.scope = 'row';
    return el;
  }
  function holdRows(tbody, rows) {
    tbody.textContent = '';
    rows.forEach(function (row) {
      var tr = document.createElement('tr');
      tr.appendChild(cell('th', row.label, 'who', 'Data'));
      tr.appendChild(
        cell(
          'td',
          fmt(row.count),
          row.count === 0 ? 'num dr-zero' : 'num',
          'Items'
        )
      );
      tbody.appendChild(tr);
    });
  }
  function fact(dl, term, value) {
    var dt = document.createElement('dt');
    dt.textContent = term;
    var dd = document.createElement('dd');
    dd.textContent = value;
    dl.appendChild(dt);
    dl.appendChild(dd);
  }

  function hideResults() {
    ['dr-none', 'dr-matches', 'dr-account', 'dr-result'].forEach(function (id) {
      show($(id), false);
    });
    closeConfirm(false);
  }

  function find(event) {
    event.preventDefault();
    if (busy) return;
    var query = $('dr-query').value.trim();
    message('');
    if (!query) {
      message('Enter a username or email address.');
      focus($('dr-query'));
      return;
    }
    busy = true;
    $('dr-find-button').disabled = true;
    postJson('find', { query: query })
      .then(function (out) {
        hideResults();
        if (out.matches.length === 0) {
          show($('dr-none'), true);
          focus($('dr-none-heading'));
          return;
        }
        if (out.matches.length === 1) return open(out.matches[0].id);
        listMatches(out);
      })
      .catch(function (e) {
        message(e.message);
      })
      .then(function () {
        busy = false;
        $('dr-find-button').disabled = false;
      });
  }

  function listMatches(out) {
    var tbody = $('dr-match-rows');
    tbody.textContent = '';
    out.matches.forEach(function (m) {
      var tr = document.createElement('tr');
      tr.appendChild(cell('th', m.username, 'who', 'Username'));
      tr.appendChild(cell('td', m.email || DASH, 'mail', 'Email address'));
      tr.appendChild(cell('td', day(m.created), 'date', 'Created'));
      var td = cell('td', '', 'row-actions');
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-sm btn-outline-secondary';
      button.textContent = 'Open';
      var hidden = document.createElement('span');
      hidden.className = 'visually-hidden';
      hidden.textContent = ' ' + m.username;
      button.appendChild(hidden);
      button.addEventListener('click', function () {
        open(m.id);
      });
      td.appendChild(button);
      tr.appendChild(td);
      tbody.appendChild(tr);
    });
    show($('dr-more'), out.more);
    show($('dr-matches'), true);
    focus($('dr-matches-heading'));
  }

  function open(id) {
    message('');
    return postJson('detail', { id: id })
      .then(function (out) {
        hideResults();
        render(out);
        show($('dr-account'), true);
        focus($('dr-account-heading'));
      })
      .catch(function (e) {
        message(e.message);
      });
  }

  function render(out) {
    var a = out.account;
    current = a;
    $('dr-account-heading').textContent = a.username;
    var dl = $('dr-facts');
    dl.textContent = '';
    fact(dl, 'Email address', a.email || DASH);
    if (a.previousEmail)
      fact(
        dl,
        'Previous email address',
        a.previousEmail + ' (until the new one is verified)'
      );
    fact(dl, 'Created', day(a.created));
    fact(dl, 'Email verified', a.verified ? 'Yes' : 'No');
    fact(
      dl,
      'Status',
      a.status === 'deleting'
        ? 'Being deleted since ' + when(a.deletingSince)
        : STATUS[a.status]
    );
    fact(dl, 'Last used', day(a.lastUsed));
    holdRows($('dr-hold-rows'), out.holds);
    var kept = $('dr-kept');
    kept.textContent = '';
    out.kept.forEach(function (k) {
      var li = document.createElement('li');
      var strong = document.createElement('strong');
      strong.textContent = k.label + '. ';
      li.appendChild(strong);
      li.appendChild(document.createTextNode(k.kept));
      kept.appendChild(li);
    });
    show($('dr-protected'), Boolean(a.protected));
    show($('dr-actions'), !a.protected);
    var deleting = a.status === 'deleting';
    show($('dr-export'), !deleting);
    $('dr-delete-open-text').textContent = deleting
      ? 'Finish deletion'
      : 'Delete account';
    $('dr-check-address').textContent = a.email || a.username;
    $('dr-checked').checked = false;
    $('dr-confirm-username').value = '';
    syncButtons();
  }

  function syncButtons() {
    var checked = $('dr-checked').checked;
    $('dr-export').disabled = !checked || busy;
    $('dr-delete-open').disabled = !checked || busy;
    $('dr-actions-help').textContent = checked
      ? 'The file holds personal data. Send it to the address above only.'
      : 'Tick the box above to download or delete.';
    var typed = $('dr-confirm-username').value;
    $('dr-delete').disabled =
      !checked || busy || !current || typed !== current.username;
    if (!checked) closeConfirm(false);
  }

  function download() {
    if (!current || busy) return;
    busy = true;
    syncButtons();
    message('');
    post('export', { id: current.id, email: current.email })
      .then(function (res) {
        var name = /filename="([^"]+)"/.exec(
          res.headers.get('Content-Disposition') || ''
        );
        name = name ? name[1] : 'data-export.json';
        return res.blob().then(function (blob) {
          var url = URL.createObjectURL(blob);
          var link = document.createElement('a');
          link.href = url;
          link.download = name;
          document.body.appendChild(link);
          link.click();
          link.remove();
          setTimeout(function () {
            URL.revokeObjectURL(url);
          }, 1000);
          announce('Downloaded ' + name + '.');
          addRecent({
            at: new Date().toISOString(),
            by: admin,
            action: 'export',
            outcome: 'done',
          });
        });
      })
      .catch(function (e) {
        message(e.message);
      })
      .then(function () {
        busy = false;
        syncButtons();
      });
  }

  function openConfirm() {
    show($('dr-confirm'), true);
    $('dr-delete-open').setAttribute('aria-expanded', 'true');
    focus($('dr-confirm-heading'));
  }
  function closeConfirm(returnFocus) {
    var wasOpen = !$('dr-confirm').classList.contains('d-none');
    show($('dr-confirm'), false);
    $('dr-delete-open').setAttribute('aria-expanded', 'false');
    $('dr-confirm-username').value = '';
    $('dr-delete').disabled = true;
    if (wasOpen && returnFocus) focus($('dr-delete-open'));
  }

  function erase() {
    if (!current || busy) return;
    busy = true;
    $('dr-delete').disabled = true;
    message('');
    var username = $('dr-confirm-username').value;
    var name = current.username;
    postJson('delete', {
      id: current.id,
      username: username,
      email: current.email,
    })
      .then(function (out) {
        hideResults();
        $('dr-result-text').textContent =
          'The account ' + name + ' was deleted at ' + when(out.at) + '.';
        holdRows($('dr-removed-rows'), out.removed);
        renderRecent(out.recent);
        current = null;
        $('dr-query').value = '';
        show($('dr-result'), true);
        focus($('dr-result-heading'));
      })
      .catch(function (e) {
        message(e.message);
      })
      .then(function () {
        busy = false;
        if (current) syncButtons();
      });
  }

  function recentRow(r) {
    var tr = document.createElement('tr');
    tr.appendChild(cell('td', when(r.at), 'date', 'Date'));
    tr.appendChild(cell('td', ACTIONS[r.action] || r.action, '', 'Request'));
    tr.appendChild(cell('td', r.by || DASH, '', 'Admin'));
    tr.appendChild(
      cell('td', OUTCOMES[r.outcome] || r.outcome || DASH, '', 'Outcome')
    );
    return tr;
  }
  function renderRecent(list) {
    var tbody = $('dr-recent-rows');
    tbody.textContent = '';
    (list || []).forEach(function (r) {
      tbody.appendChild(recentRow(r));
    });
    show($('dr-recent-table'), tbody.children.length > 0);
    show($('dr-recent-empty'), tbody.children.length === 0);
  }
  function addRecent(r) {
    var tbody = $('dr-recent-rows');
    tbody.insertBefore(recentRow(r), tbody.firstChild);
    while (tbody.children.length > 20) tbody.removeChild(tbody.lastChild);
    show($('dr-recent-table'), true);
    show($('dr-recent-empty'), false);
  }

  $('dr-find').addEventListener('submit', find);
  $('dr-checked').addEventListener('change', syncButtons);
  $('dr-confirm-username').addEventListener('input', syncButtons);
  $('dr-export').addEventListener('click', download);
  $('dr-delete-open').addEventListener('click', openConfirm);
  $('dr-cancel').addEventListener('click', function () {
    closeConfirm(true);
  });
  $('dr-delete').addEventListener('click', erase);
  $('dr-confirm').addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closeConfirm(true);
    if (
      event.key === 'Enter' &&
      event.target.id === 'dr-confirm-username' &&
      !$('dr-delete').disabled
    )
      erase();
  });
})();
