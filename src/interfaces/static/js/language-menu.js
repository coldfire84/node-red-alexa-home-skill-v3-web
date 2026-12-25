/* The header's language menu (language-menu.ejs) is a <details> element and
   works without this script. With it: Escape closes the menu and returns to
   its button, a click elsewhere closes it, opening it moves to the current
   language, and Up, Down, Home and End move between the languages. */
(function () {
  'use strict';
  var menus = Array.prototype.slice.call(document.querySelectorAll('[data-lang-menu]'));
  menus.forEach(function (menu) {
    var summary = menu.querySelector('summary');
    var items = Array.prototype.slice.call(menu.querySelectorAll('.lang-menu-item'));
    menu.addEventListener('toggle', function () {
      summary.setAttribute('aria-expanded', menu.open ? 'true' : 'false');
      if (!menu.open) return;
      var current = menu.querySelector('[aria-current="true"]') || items[0];
      if (current) current.focus();
    });
    summary.setAttribute('aria-expanded', 'false');
    menu.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && menu.open) {
        menu.open = false;
        summary.focus();
        return;
      }
      var index = items.indexOf(document.activeElement);
      if (index < 0) return;
      var next = null;
      if (e.key === 'ArrowDown') next = items[(index + 1) % items.length];
      else if (e.key === 'ArrowUp') next = items[(index - 1 + items.length) % items.length];
      else if (e.key === 'Home') next = items[0];
      else if (e.key === 'End') next = items[items.length - 1];
      if (next) {
        e.preventDefault();
        next.focus();
      }
    });
    document.addEventListener('click', function (e) {
      if (menu.open && !menu.contains(e.target)) menu.open = false;
    });
    menu.addEventListener('focusout', function (e) {
      if (menu.open && e.relatedTarget && !menu.contains(e.relatedTarget)) menu.open = false;
    });
  });
})();
