/* The admins' alerts at the top of the Admin pages: Dismiss hides one
   until it happens again. */
(function () {
  'use strict';
  var root = document.getElementById('admin-notices');
  if (!root) return;
  root.addEventListener('click', function (e) {
    var b = e.target.closest('[data-dismiss-notice]');
    if (!b || b.disabled) return;
    b.disabled = true;
    var id = b.getAttribute('data-dismiss-notice');
    fetch('/admin/notifications/' + encodeURIComponent(id) + '/dismiss', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
      .then(function (r) {
        if (!r.ok) throw new Error('error ' + r.status);
        var item = b.closest('.admin-notice');
        if (item) item.remove();
        if (!root.querySelector('.admin-notice')) root.remove();
      })
      .catch(function (err) {
        b.disabled = false;
        var box = document.getElementById('admin-notice-error');
        box.textContent =
          'The alert could not be dismissed (' +
          err.message +
          '). Reload the page and try again.';
        box.classList.remove('d-none');
      });
  });
})();
