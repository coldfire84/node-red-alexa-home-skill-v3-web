'use strict';
// Admin tables: a Details button opens the row under it (aria-expanded,
// aria-controls) and closes it again. A link to #<row id> opens that row.
(function () {
  function setOpen(button, open) {
    var row = document.getElementById(button.getAttribute('aria-controls'));
    if (!row) return;
    button.setAttribute('aria-expanded', open ? 'true' : 'false');
    row.hidden = !open;
    var tr = button.closest('tr');
    if (tr) tr.classList.toggle('is-open', open);
  }
  document.addEventListener('click', function (e) {
    var button = e.target.closest && e.target.closest('.row-toggle');
    if (button) setOpen(button, button.getAttribute('aria-expanded') !== 'true');
  });
  var id = location.hash.slice(1);
  if (id) {
    var button = document.querySelector('.row-toggle[aria-controls="' + CSS.escape(id) + '-detail"]');
    if (button) setOpen(button, true);
  }
})();
