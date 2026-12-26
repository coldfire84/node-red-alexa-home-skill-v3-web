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
  };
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

  // "/" moves to the page's search box
  document.addEventListener('keydown', function (e) {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    var active = document.activeElement;
    if (active && (/^(input|textarea|select)$/i.test(active.tagName) || active.isContentEditable)) return;
    var search = document.querySelector('main input[type=search]');
    if (search) { search.focus(); e.preventDefault(); }
  });
})();
