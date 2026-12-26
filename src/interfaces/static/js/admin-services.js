/* OAuth services (/admin/services): add, edit and delete the clients
   Alexa and Google use to link accounts. Same requests as before:
   PUT /admin/services to add, POST /admin/service/:id to edit,
   DELETE /admin/service/:id to delete; the page reloads after each. */
(function () {
  'use strict';
  var root = document.getElementById('admin-services');
  if (!root) return;
  var modalEl = document.getElementById('newServiceModal');
  var field = function (id) {
    return document.getElementById(id);
  };
  function modal() {
    return window.bootstrap.Modal.getOrCreateInstance(modalEl);
  }
  function fill(id, title, secret, domains) {
    field('servID').value = id || '';
    field('title').value = title || '';
    field('secret').value = secret || '';
    field('domains').value = domains || '';
    var error = field('serviceError');
    error.textContent = '';
    error.classList.add('d-none');
  }
  function fail(text) {
    var error = field('serviceError');
    error.textContent = text;
    error.classList.remove('d-none');
  }
  function send(url, method, body) {
    return fetch(url, {
      method: method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  root.addEventListener('click', function (e) {
    var add = e.target.closest('[data-service-add]');
    var edit = e.target.closest('[data-service-edit]');
    var del = e.target.closest('[data-service-delete]');
    if (add) {
      fill('', '', '', '');
      modal().show();
    } else if (edit) {
      fill(
        edit.getAttribute('data-service-edit'),
        edit.getAttribute('data-title'),
        edit.getAttribute('data-secret'),
        edit.getAttribute('data-domains')
      );
      modal().show();
    } else if (del) {
      if (!window.confirm('Are you sure you want to delete this service?')) return;
      send('/admin/service/' + encodeURIComponent(del.getAttribute('data-service-delete')), 'DELETE').then(function (res) {
        if (res.ok) document.location.reload();
        else window.alert('The service was not deleted.');
      });
    }
  });
  modalEl.querySelector('[data-service-save]').addEventListener('click', function () {
    var id = field('servID').value;
    var service = {
      title: field('title').value,
      oauth_secret: field('secret').value,
      domains: field('domains').value.split(','),
    };
    var request = id === ''
      ? send('/admin/services', 'PUT', service)
      : send('/admin/service/' + encodeURIComponent(id), 'POST', service);
    request.then(function (res) {
      if (res.ok) document.location.reload();
      else fail('The service was not saved.');
    }, function () {
      fail('The service was not saved.');
    });
  });
})();
