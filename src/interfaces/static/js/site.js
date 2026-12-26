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