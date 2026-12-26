// Site-wide behaviour for the landing page and the device list.
// No inline scripts: everything here works from data attributes.
(function () {
  'use strict';
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Landing hero: the voice card, then the message, land once
  document.querySelectorAll('.land').forEach(function (el) {
    var delay = still ? 0 : Number(el.getAttribute('data-delay') || 0);
    setTimeout(function () {
      el.classList.add('is-in');
      var arrived = el.querySelector('[data-arrive]');
      if (arrived && !still) arrived.classList.add('is-new');
    }, delay);
  });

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

  // Copy buttons outside help (help.js handles its own): shown only when
  // the clipboard can be used
  document.querySelectorAll('[data-copy][data-copied]').forEach(function (button) {
    if (navigator.clipboard && window.isSecureContext !== false) button.hidden = false;
    button.addEventListener('click', function () {
      var source = document.querySelector(button.getAttribute('data-copy'));
      if (!source) return;
      var label = button.querySelector('span');
      navigator.clipboard.writeText(source.textContent.trim()).then(function () {
        if (!label) return;
        var text = label.textContent;
        label.textContent = button.getAttribute('data-copied');
        announce(button.getAttribute('data-copied'));
        setTimeout(function () { label.textContent = text; }, 1600);
      }).catch(function () {});
    });
  });

  // Day rail: each time is a button that scrolls to its moment
  var rail = document.querySelector('.rail');
  if (rail) {
    var buttons = document.querySelectorAll('[data-go]');
    var moments = rail.querySelectorAll('.moment');
    var current = 0;
    var offset = function (i) { return moments[i].offsetLeft - rail.firstElementChild.offsetLeft; };
    var mark = function (i) {
      current = i;
      buttons.forEach(function (b, j) { b.setAttribute('aria-pressed', String(j === i)); });
      moments.forEach(function (m, j) { m.classList.toggle('is-current', j === i); });
    };
    var go = function (i, smooth) {
      i = Math.max(0, Math.min(moments.length - 1, i));
      rail.scrollTo({ left: offset(i), behavior: smooth && !still ? 'smooth' : 'auto' });
      mark(i);
    };
    buttons.forEach(function (b, i) { b.addEventListener('click', function () { go(i, true); }); });
    document.querySelectorAll('[data-step]').forEach(function (b) {
      b.addEventListener('click', function () { go(current + Number(b.getAttribute('data-step')), true); });
    });
    rail.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { go(current + 1, true); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { go(current - 1, true); e.preventDefault(); }
    });
    var timer;
    rail.addEventListener('scroll', function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        var best = 0;
        var distance = Infinity;
        moments.forEach(function (m, j) {
          var d = Math.abs(offset(j) - rail.scrollLeft);
          if (d < distance) { distance = d; best = j; }
        });
        mark(best);
      }, 90);
    });
    mark(0);
  }

  // Same message from either assistant
  var json = document.getElementById('msgjson');
  var sheet = json && json.closest('.code-sheet');
  if (sheet) {
    var extra = json.querySelector('.changed');
    var alexaExtra = extra.innerHTML;
    var googleExtra = '<span class="hljs-attr">"params"</span><span class="hljs-punctuation">:</span> <span class="hljs-punctuation">{</span> <span class="hljs-attr">"brightness"</span><span class="hljs-punctuation">:</span> <span class="hljs-number">80</span> <span class="hljs-punctuation">}</span>';
    var heard = document.getElementById('heard');
    sheet.querySelectorAll('[data-heard]').forEach(function (b) {
      b.addEventListener('click', function () {
        var google = b.getAttribute('data-heard') === 'google';
        sheet.querySelectorAll('[data-heard]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        extra.innerHTML = google ? googleExtra : alexaExtra;
        heard.textContent = '“' + sheet.getAttribute(google ? 'data-heard-google' : 'data-heard-alexa') + '”';
      });
    });
  }

  // My devices: edit, delete and add use the page's own functions
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-device-edit],[data-device-delete],[data-device-add]');
    if (!el) return;
    if (el.hasAttribute('data-device-edit') && typeof window.edit === 'function') {
      window.deviceModalOpener = el;
      window.edit(el.getAttribute('data-device-edit'));
    } else if (el.hasAttribute('data-device-delete') && typeof window.deleteDevice === 'function') {
      window.deleteDevice(el.getAttribute('data-device-delete'));
    } else if (el.hasAttribute('data-device-add') && typeof window.addDevice === 'function') {
      window.deviceModalOpener = el;
      window.addDevice();
    }
  });

  // My devices: filter by kind and find by name
  var filterButtons = document.querySelectorAll('.filters [data-f]');
  var finder = document.querySelector('[data-device-search]');
  var tiles = document.querySelectorAll('.grid-dev > li[data-k]');
  var kind = 'all';
  var showDevices = function () {
    var q = finder ? finder.querySelector('input').value.trim().toLowerCase() : '';
    var shown = 0;
    tiles.forEach(function (li) {
      var show = (kind === 'all' || li.getAttribute('data-k') === kind) && (!q || li.getAttribute('data-name').indexOf(q) >= 0);
      li.hidden = !show;
      if (show) shown += 1;
    });
    document.querySelectorAll('.room').forEach(function (room) { room.hidden = !room.querySelector('li:not([hidden])'); });
    var none = document.querySelector('[data-device-none]');
    if (none) none.hidden = shown > 0;
    // How many are shown, said once typing or choosing pauses (WCAG 4.1.3)
    clearTimeout(countTimer);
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
      var editButton = [].slice.call(document.querySelectorAll('.device-manage [data-device-edit], [data-device-edit]')).filter(function (b) {
        return (b.getAttribute('aria-label') || '').indexOf(savedName) >= 0;
      })[0];
      if (editButton) editButton.focus({ preventScroll: false });
      setTimeout(function () {
        announce(window.siteText ? window.siteText.t('client.deviceSaved', { name: savedName }, savedName) : savedName);
      }, 400);
    }
  } catch (e) {}
  filterButtons.forEach(function (b) {
    b.addEventListener('click', function () {
      kind = b.getAttribute('data-f');
      filterButtons.forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      showDevices();
    });
  });
  if (finder) {
    finder.addEventListener('submit', function (e) { e.preventDefault(); });
    finder.querySelector('input').addEventListener('input', showDevices);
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
})();