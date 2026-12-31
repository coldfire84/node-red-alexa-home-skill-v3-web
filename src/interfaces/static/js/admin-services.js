/* OAuth services (/admin/services): add, edit and delete the clients
   Alexa and Google use to link accounts. Same requests as before:
   PUT /admin/services to add, POST /admin/service/:id to edit,
   DELETE /admin/service/:id to delete; the page reloads after each. */
(function () {
  'use strict';
  // The session's CSRF token, sent with every change (services/csrf.js)
  var csrfMeta = document.querySelector('meta[name="csrf-token"]');
  function withToken(headers) {
    if (csrfMeta) headers['X-CSRF-Token'] = csrfMeta.getAttribute('content');
    return headers;
  }

  var root = document.getElementById('admin-services');
  if (!root) return;
  var modalEl = document.getElementById('newServiceModal');
  var field = function (id) {
    return document.getElementById(id);
  };
  function modal() {
    return window.bootstrap.Modal.getOrCreateInstance(modalEl);
  }
  // The secret field always starts empty: the page never holds a stored
  // secret. When editing, an empty field keeps the current secret.
  function fill(id, title, hint, domains, redirects) {
    field('servID').value = id || '';
    field('title').value = title || '';
    field('secret').value = '';
    var help = field('secretHint');
    help.textContent = hint || '';
    help.classList.toggle('d-none', !hint);
    field('domains').value = domains || '';
    field('redirectUris').value = redirects || '';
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
    return (window.siteFetch || fetch)(url, {
      method: method,
      credentials: 'same-origin',
      headers: withToken(body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  function secretHint(button) {
    if (button.getAttribute('data-secret-set') !== 'yes') {
      return 'No secret is set. Leave the field empty to keep it unset.';
    }
    var end = button.getAttribute('data-secret-end');
    return end
      ? 'Leave the field empty to keep the current secret (ending ' + end + ').'
      : 'Leave the field empty to keep the current secret.';
  }
  root.addEventListener('click', function (e) {
    var add = e.target.closest('[data-service-add]');
    var edit = e.target.closest('[data-service-edit]');
    var del = e.target.closest('[data-service-delete]');
    if (add) {
      fill('', '', '', '', '');
      modal().show();
    } else if (edit) {
      fill(
        edit.getAttribute('data-service-edit'),
        edit.getAttribute('data-title'),
        secretHint(edit),
        edit.getAttribute('data-domains'),
        edit.getAttribute('data-redirects')
      );
      modal().show();
    } else if (del) {
      var id = del.getAttribute('data-service-delete');
      window.siteDialog.confirm('Delete the service ' + del.getAttribute('data-title') + '?', { ok: 'Delete service' }).then(function (answer) {
        if (!answer) return;
        var failed = function () {
          window.siteDialog.alert('The service was not deleted. Check the connection and try again.');
        };
        // A refusal and a request that never reached the server both say so
        send('/admin/service/' + encodeURIComponent(id), 'DELETE').then(function (res) {
          if (res.ok) document.location.reload();
          else failed();
        }, failed);
      });
    }
  });
  modalEl.querySelector('[data-service-save]').addEventListener('click', function () {
    var id = field('servID').value;
    var service = {
      title: field('title').value,
      oauth_secret: field('secret').value,
      domains: field('domains').value.split(','),
      redirect_uris: field('redirectUris').value.split('\n'),
    };
    // Editing: leave the secret out when the field is empty, so the server
    // keeps the stored one
    if (id !== '' && service.oauth_secret.trim() === '') delete service.oauth_secret;
    var request = id === ''
      ? send('/admin/services', 'PUT', service)
      : send('/admin/service/' + encodeURIComponent(id), 'POST', service);
    request.then(function (res) {
      if (res.ok) document.location.reload();
      else if (res.status === 400) res.text().then(fail);
      else fail('The service was not saved.');
    }, function () {
      fail('The service was not saved.');
    });
  });
})();
