// Site-wide behaviour: the live region for short notes and the device list.
// No inline scripts: everything here works from data attributes.
(function () {
  'use strict';
  // One polite live region for short notes such as "Copied" (WCAG 4.1.3)
  var live = document.createElement('p');
  live.className = 'visually-hidden';
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('data-site-live', '');
  document.body.appendChild(live);
  var announce = function (text) {
    live.textContent = '';
    setTimeout(function () { live.textContent = text; }, 50);
  };
  window.siteAnnounce = announce;

  // The session's CSRF token (services/csrf.js), sent with every change
  // this site's scripts make: siteCsrf() for XMLHttpRequest and fetch, and
  // a jQuery prefilter for the pages' $.ajax calls to this site
  var csrfMeta = document.querySelector('meta[name="csrf-token"]');
  window.siteCsrf = function () {
    return csrfMeta ? csrfMeta.getAttribute('content') : '';
  };
  if (window.jQuery && csrfMeta)
    window.jQuery.ajaxPrefilter(function (options, original, jqXHR) {
      var type = String(options.type || 'GET').toUpperCase();
      var url = String(options.url || '');
      if (type === 'GET' || type === 'HEAD') return;
      if (!/^\/(?!\/)/.test(url) && url.indexOf(location.origin + '/') !== 0) return;
      jqXHR.setRequestHeader('X-CSRF-Token', window.siteCsrf());
    });

  // Requests from this site's scripts are never given up on: a change the
  // server makes late must still be shown, and must not be sent twice. A
  // request with no answer after 30 seconds shows a notice that it is slow
  // (a status region at the foot of the page) while the form stays locked
  // and the answer is still handled when it comes. Only a request that
  // failed (no connection) ends with siteNoAnswer(), which asks to check
  // whether the change was made before trying again.
  // siteSlow() starts the wait for one request and answers done(), called
  // when its answer (or failure) comes. siteFetch is fetch with that wait;
  // the pages' $.ajax calls get it too.
  var SLOW_MS = 30000;
  window.siteRequestSlowMs = SLOW_MS;
  window.siteNoAnswer = function () {
    var english = 'The service could not be reached. Reload the page to see whether your change was saved before you try again.';
    return window.siteText ? window.siteText.t('client.noAnswer', {}, english) : english;
  };
  window.siteSlowAnswer = function () {
    var english = 'The service is taking longer than usual. Wait for its answer before you try again.';
    return window.siteText ? window.siteText.t('client.slowAnswer', {}, english) : english;
  };
  var slowBox = null;
  var slowCount = 0;
  function slowNotice() {
    if (!slowBox && document.body) {
      slowBox = document.createElement('div');
      slowBox.className = 'site-slow';
      slowBox.setAttribute('role', 'status');
      document.body.appendChild(slowBox);
    }
    if (slowBox) slowBox.textContent = slowCount > 0 ? window.siteSlowAnswer() : '';
  }
  slowNotice();
  window.siteSlow = function () {
    var shown = false;
    var timer = setTimeout(function () {
      shown = true;
      slowCount += 1;
      slowNotice();
    }, SLOW_MS);
    return function done() {
      clearTimeout(timer);
      if (!shown) return;
      shown = false;
      slowCount -= 1;
      slowNotice();
    };
  };
  if (window.jQuery) {
    window.jQuery(document)
      .ajaxSend(function (e, jqXHR) {
        jqXHR.siteSlowDone = window.siteSlow();
      })
      .ajaxComplete(function (e, jqXHR) {
        if (jqXHR.siteSlowDone) jqXHR.siteSlowDone();
      });
  }
  window.siteFetch = function (url, options) {
    var done = window.siteSlow();
    return fetch(url, options).then(
      function (r) {
        done();
        return r;
      },
      function (e) {
        done();
        // No connection; the caller's own stop (AbortError) is passed on
        if (e && e.name === 'TypeError') throw new Error(window.siteNoAnswer());
        throw e;
      }
    );
  };

  // The site's own dialogs, in place of the browser's alert and confirm
  // boxes: drawn like the rest of the site, labelled in the page's
  // language by the caller, and closed with Escape (which cancels).
  // siteDialog.confirm, given the text and labels { ok, cancel }, resolves
  // true when confirmed; siteDialog.alert, given the text and { ok },
  // resolves once it is closed. A browser without showModal() gets its own
  // confirm and alert boxes instead, with the same answers.
  var dialogCount = 0;
  function openDialog(text, buttons) {
    var dialog = document.createElement('dialog');
    if (typeof dialog.showModal !== 'function') {
      if (buttons.length > 1) return Promise.resolve(window.confirm(text) ? 'ok' : 'cancel');
      window.alert(text);
      return Promise.resolve('ok');
    }
    var id = 'site-dialog-text-' + ++dialogCount;
    dialog.className = 'site-dialog';
    dialog.setAttribute('aria-labelledby', id);
    var form = document.createElement('form');
    form.method = 'dialog';
    var p = document.createElement('p');
    p.id = id;
    p.textContent = text;
    var actions = document.createElement('div');
    actions.className = 'site-dialog-actions';
    buttons.forEach(function (b) {
      var button = document.createElement('button');
      button.type = 'submit';
      button.value = b.value;
      button.className = b.className;
      button.textContent = b.label;
      actions.appendChild(button);
    });
    form.appendChild(p);
    form.appendChild(actions);
    dialog.appendChild(form);
    document.body.appendChild(dialog);
    var opener = document.activeElement;
    return new Promise(function (resolve) {
      dialog.addEventListener('close', function () {
        var value = dialog.returnValue;
        dialog.remove();
        if (opener && document.body.contains(opener) && typeof opener.focus === 'function') opener.focus();
        resolve(value);
      }, { once: true });
      dialog.showModal();
      // The first button: Cancel for a question, so a slip of Enter keeps things as they are
      actions.firstChild.focus();
    });
  }
  window.siteDialog = {
    confirm: function (text, labels) {
      labels = labels || {};
      return openDialog(text, [
        { value: 'cancel', label: labels.cancel || 'Cancel', className: 'btn-pill btn-quiet' },
        { value: 'ok', label: labels.ok || 'OK', className: 'btn-pill btn-ink' },
      ]).then(function (value) { return value === 'ok'; });
    },
    alert: function (text, labels) {
      labels = labels || {};
      return openDialog(text, [
        { value: 'ok', label: labels.ok || 'OK', className: 'btn-pill btn-ink' },
      ]).then(function () {});
    },
  };

  // The collapsed menu on narrow screens closes like the dropdowns do:
  // Escape closes it and returns focus to its button, and so does a click
  // or tap outside it
  var navbar = document.getElementById('navbar');
  var toggler = document.querySelector('[data-bs-target="#navbar"]');
  var closeNav = function (refocus) {
    if (!navbar || !navbar.classList.contains('show') || !window.bootstrap) return;
    window.bootstrap.Collapse.getOrCreateInstance(navbar, { toggle: false }).hide();
    if (refocus && toggler) toggler.focus();
  };
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && navbar && navbar.contains(document.activeElement || null)) closeNav(true);
    else if (e.key === 'Escape' && document.activeElement === toggler) closeNav(true);
  });
  document.addEventListener('click', function (e) {
    if (navbar && !e.target.closest('.site-nav')) closeNav(false);
  });
  // Back and Forward can restore the page from the browser's cache as it
  // was left, menu open: close it at once, without the animation
  window.addEventListener('pageshow', function (e) {
    if (!e.persisted || !navbar || !navbar.classList.contains('show')) return;
    navbar.classList.remove('show');
    if (toggler) {
      toggler.classList.add('collapsed');
      toggler.setAttribute('aria-expanded', 'false');
    }
  });

  // My devices: edit, delete and add use the page's own functions
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-device-edit],[data-device-delete],[data-device-add]');
    if (!el) return;
    // An item in a device's menu hands the focus back to the menu's button
    var menu = el.closest('.dropdown');
    var opener = menu && el.closest('.dropdown-menu') ? menu.querySelector('[data-device-menu]') : el;
    if (el.hasAttribute('data-device-edit') && typeof window.edit === 'function') {
      window.deviceModalOpener = opener;
      window.edit(el.getAttribute('data-device-edit'), el.hasAttribute('data-review') ? { review: true } : undefined);
    } else if (el.hasAttribute('data-device-delete') && typeof window.deleteDevice === 'function') {
      window.deleteDevice(el.getAttribute('data-device-delete'));
      // From a menu, the focus goes back to its button; the Edit form's own
      // Delete asks in the form, which places the focus itself
      if (menu && opener && document.contains(opener)) opener.focus();
    } else if (el.hasAttribute('data-device-add') && typeof window.addDevice === 'function') {
      window.deviceModalOpener = el;
      window.addDevice();
    }
  });

  // My devices: filter by type and find by name. The type is kept in the
  // address (?type=lights) so it survives a reload and the back button
  var typer = document.querySelector('[data-device-type]');
  var finder = document.querySelector('[data-device-search]');
  var tiles = document.querySelectorAll('.grid-dev > li[data-k]');
  var counter = document.querySelector('[data-device-count]');
  var clearer = document.querySelector('[data-device-clear]');
  var kind = 'all';
  var showDevices = function (quiet) {
    var q = finder ? finder.querySelector('input').value.trim().toLowerCase() : '';
    var shown = 0;
    tiles.forEach(function (li) {
      var show = (kind === 'all' || li.getAttribute('data-k') === kind) && (!q || li.getAttribute('data-name').indexOf(q) >= 0);
      li.hidden = !show;
      if (show) shown += 1;
    });
    document.querySelectorAll('.room').forEach(function (room) { room.hidden = !room.querySelector('li[data-k]:not([hidden])'); });
    var none = document.querySelector('[data-device-none]');
    if (none) none.hidden = shown > 0;
    var filtered = kind !== 'all' || q !== '';
    if (typer) typer.closest('.type-pill').classList.toggle('is-filtered', kind !== 'all');
    if (counter) counter.hidden = !filtered;
    if (counter && filtered) {
      var nf = window.Intl ? new Intl.NumberFormat(document.documentElement.lang || undefined) : null;
      counter.querySelector('[data-device-count-text]').textContent = counter.getAttribute('data-of').replace('{{shown}}', nf ? nf.format(shown) : String(shown));
    }
    // How many are shown, said once typing or choosing pauses (WCAG 4.1.3)
    clearTimeout(countTimer);
    if (quiet === true) return;
    countTimer = setTimeout(function () {
      if (window.siteText) announce(window.siteText.t('client.devicesShown', { count: shown }, String(shown)));
    }, 500);
  };
  var countTimer;
  // A device was just saved (the page reloaded): say so and put the focus
  // back on its Edit button
  try {
    var savedName = sessionStorage.getItem('device-saved');
    if (savedName !== null) {
      sessionStorage.removeItem('device-saved');
      var editButton = [].slice.call(document.querySelectorAll('.dev-open[data-device-edit]')).filter(function (b) {
        return (b.getAttribute('aria-label') || '').indexOf(savedName) >= 0;
      })[0];
      if (editButton) editButton.focus({ preventScroll: false });
      setTimeout(function () {
        announce(window.siteText ? window.siteText.t('client.deviceSaved', { name: savedName }, savedName) : savedName);
      }, 400);
    }
  } catch (e) {}
  var setType = function (value) {
    kind = typer && /^[a-z]+$/.test(value) && typer.querySelector('option[value="' + value + '"]') ? value : 'all';
    if (typer) typer.value = kind;
    try {
      var params = new URLSearchParams(window.location.search);
      if (kind === 'all') params.delete('type'); else params.set('type', kind);
      var query = params.toString();
      window.history.replaceState(window.history.state, '', window.location.pathname + (query ? '?' + query : '') + window.location.hash);
    } catch (e) {}
  };
  if (typer) {
    try { setType(new URLSearchParams(window.location.search).get('type') || 'all'); } catch (e) {}
    if (kind !== 'all') showDevices(true);
    typer.addEventListener('change', function () { setType(typer.value); showDevices(); });
  }
  if (finder) {
    finder.addEventListener('submit', function (e) { e.preventDefault(); });
    finder.querySelector('input').addEventListener('input', showDevices);
  }
  if (clearer) {
    clearer.addEventListener('click', function () {
      if (finder) finder.querySelector('input').value = '';
      setType('all');
      showDevices();
      if (finder) finder.querySelector('input').focus();
    });
  }

  // My devices: cards or a list, and the order. Both are kept in this
  // browser. Sorted by room, the devices sit under their room headings as
  // the server drew them; any other order is one list with the room shown
  // on each device. Only the page changes: nothing is sent anywhere
  var VIEW_KEY = 'site-devices-view';
  var SORT_KEY = 'site-devices-sort';
  var store = {
    get: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
  };
  var viewButtons = document.querySelectorAll('[data-device-views] [data-view]');
  var sorter = document.querySelector('[data-device-sort]');
  var flat = document.querySelector('[data-device-flat]');
  var page = document.querySelector('.devices-page');
  tiles.forEach(function (li, i) { li.siteHome = li.parentNode; li.siteIndex = i; });
  var setView = function (view, say) {
    view = view === 'list' ? 'list' : 'cards';
    if (view === 'list') document.documentElement.setAttribute('data-devices-view', 'list');
    else document.documentElement.removeAttribute('data-devices-view');
    var label = '';
    viewButtons.forEach(function (b) {
      var on = b.getAttribute('data-view') === view;
      b.setAttribute('aria-pressed', String(on));
      if (on) label = b.textContent.trim();
    });
    store.set(VIEW_KEY, view);
    if (say) announce(window.siteText ? window.siteText.t('client.viewShown', { view: label }, label) : label);
  };
  var collator = window.Intl ? new Intl.Collator(document.documentElement.lang || undefined, { sensitivity: 'base', numeric: true }) : null;
  var byText = function (a, b) { return collator ? collator.compare(a, b) : (a < b ? -1 : a > b ? 1 : 0); };
  var ORDERS = {
    name: function (a, b) { return byText(a.getAttribute('data-sort-name'), b.getAttribute('data-sort-name')); },
    type: function (a, b) { return byText(a.getAttribute('data-type'), b.getAttribute('data-type')) || ORDERS.name(a, b); },
    newest: function (a, b) { return (Number(b.getAttribute('data-created')) - Number(a.getAttribute('data-created'))) || ORDERS.name(a, b); }
  };
  var setSort = function (order, say) {
    if (!sorter || !flat) return;
    if (!ORDERS[order]) order = 'room';
    sorter.value = order;
    var list = [].slice.call(tiles);
    if (order === 'room') {
      list.sort(function (a, b) { return a.siteIndex - b.siteIndex; }).forEach(function (li) { li.siteHome.appendChild(li); });
      if (page) page.removeAttribute('data-sort');
    } else {
      var ul = flat.querySelector('ul');
      list.sort(ORDERS[order]).forEach(function (li) { ul.appendChild(li); });
      if (page) page.setAttribute('data-sort', 'flat');
    }
    store.set(SORT_KEY, order);
    showDevices(true);
    if (say) {
      var name = sorter.options[sorter.selectedIndex].text;
      announce(window.siteText ? window.siteText.t('client.sortedBy', { order: name }, name) : name);
    }
  };
  if (viewButtons.length) {
    setView(store.get(VIEW_KEY));
    viewButtons.forEach(function (b) { b.addEventListener('click', function () { setView(b.getAttribute('data-view'), true); }); });
  }
  if (sorter) {
    if (store.get(SORT_KEY) && store.get(SORT_KEY) !== 'room') setSort(store.get(SORT_KEY));
    sorter.addEventListener('change', function () { setSort(sorter.value, true); });
  }

  // Dialogs opened from a script (the admin pages) give the focus back to
  // the control that opened them when they close (WCAG 2.4.3)
  document.addEventListener('show.bs.modal', function (e) {
    var from = document.activeElement;
    if (from && from !== document.body && !e.target.contains(from)) e.target.siteOpener = from;
  });
  document.addEventListener('hidden.bs.modal', function (e) {
    var from = e.target.siteOpener;
    e.target.siteOpener = null;
    if (from && document.contains(from) && (document.activeElement === document.body || !document.activeElement)) from.focus();
  });

  // Regions that scroll sideways (a wide table, a flow picture, a code
  // block) can be reached with Tab and scrolled with the arrow keys
  // (WCAG 2.1.1); each is named by its caption or the heading before it
  var labelFor = function (el) {
    var caption = el.querySelector('caption, figcaption, .flow-title');
    var heading = caption;
    for (var n = el; !heading && n && n !== document.body; n = n.parentElement) {
      for (var p = n.previousElementSibling; p && !heading; p = p.previousElementSibling) {
        heading = /^H[2-4]$/.test(p.tagName) ? p : p.querySelector && p.querySelector('h2, h3, h4');
        if (heading && !/^H[2-4]$/.test(heading.tagName)) heading = null;
      }
    }
    if (!heading) return null;
    if (!heading.id) heading.id = 'scroll-label-' + Math.random().toString(36).slice(2, 8);
    return heading.id;
  };
  var scrollers = function () {
    document.querySelectorAll('.flow-canvas, .help-table, .table-responsive, main pre').forEach(function (el) {
      var scrolls = el.scrollWidth > el.clientWidth + 1;
      if (scrolls && !el.hasAttribute('tabindex')) {
        el.tabIndex = 0;
        el.setAttribute('data-scroll-focus', '');
        var label = labelFor(el);
        if (label) {
          el.setAttribute('role', 'region');
          el.setAttribute('aria-labelledby', label);
        }
      } else if (!scrolls && el.hasAttribute('data-scroll-focus')) {
        ['tabindex', 'data-scroll-focus', 'role', 'aria-labelledby'].forEach(function (a) { el.removeAttribute(a); });
      }
    });
  };
  scrollers();
  var scrollTimer;
  window.addEventListener('resize', function () { clearTimeout(scrollTimer); scrollTimer = setTimeout(scrollers, 150); });
  document.addEventListener('toggle', scrollers, true);

  // "/" moves to the page's search box
  document.addEventListener('keydown', function (e) {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    var active = document.activeElement;
    if (active && (/^(input|textarea|select)$/i.test(active.tagName) || active.isContentEditable)) return;
    var search = document.querySelector('main input[type=search]');
    if (search) { search.focus(); e.preventDefault(); }
  });
  // My Devices: the connection history opens under the Node-RED panel
  var historyButton = document.querySelector('[data-bridge-history]');
  var historyPanel = document.getElementById('bridge-history');
  if (historyButton && historyPanel) {
    var setHistory = function (open) {
      historyPanel.hidden = !open;
      historyButton.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) historyPanel.querySelector('h2').focus();
      else historyButton.focus();
    };
    historyButton.addEventListener('click', function () { setHistory(historyPanel.hidden); });
    var historyClose = historyPanel.querySelector('[data-bridge-history-close]');
    if (historyClose) historyClose.addEventListener('click', function () { setHistory(false); });
  }
})();
