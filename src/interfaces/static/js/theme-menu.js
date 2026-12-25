/* The header's theme menu: System (the device's setting), Light or Dark.
   The choice is kept and applied by the script in the page's head
   (window.siteTheme); this marks the chosen item and the button's icon. */
(function () {
  'use strict';
  var button = document.getElementById('theme-menu');
  var list = document.getElementById('theme-menu-list');
  if (!button || !list || !window.siteTheme) return;
  var items = Array.prototype.slice.call(
    list.querySelectorAll('[data-theme-value]')
  );
  // The names, in the page's language, from the menu itself
  var NAMES = {};
  items.forEach(function (item) {
    var name = item.querySelector('[data-theme-name]');
    NAMES[item.getAttribute('data-theme-value')] = name ? name.textContent : '';
  });
  var LABEL = list.getAttribute('data-theme-label') || 'Theme';
  function show(choice) {
    items.forEach(function (item) {
      var on = item.getAttribute('data-theme-value') === choice;
      item.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    button.querySelectorAll('[data-theme-icon]').forEach(function (icon) {
      icon.hidden = icon.getAttribute('data-theme-icon') !== choice;
    });
    var name = button.querySelector('[data-theme-current]');
    if (name) name.textContent = NAMES[choice];
    button.title = LABEL + ': ' + NAMES[choice];
  }
  items.forEach(function (item) {
    item.addEventListener('click', function () {
      window.siteTheme.set(item.getAttribute('data-theme-value'));
      // The menu closes; the focus goes back to its button
      button.focus();
    });
  });
  // Home and End move to the first and last choice, and Tab closes the menu
  // and moves on from the button's place in the page (Bootstrap's dropdown
  // already moves with the arrow keys and closes with Escape)
  list.addEventListener('keydown', function (e) {
    if (e.key === 'Tab') {
      if (window.bootstrap)
        window.bootstrap.Dropdown.getOrCreateInstance(button).hide();
      button.focus();
      return;
    }
    if (e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    items[e.key === 'Home' ? 0 : items.length - 1].focus();
  });
  // Opening the menu puts the focus on the chosen item
  button.addEventListener('shown.bs.dropdown', function () {
    var chosen = list.querySelector('[aria-checked="true"]');
    if (chosen) chosen.focus();
  });
  document.addEventListener('site-theme', function (e) {
    show(e.detail.choice);
  });
  show(window.siteTheme.choice());
})();
