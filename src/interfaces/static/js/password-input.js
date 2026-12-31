// Show and hide for every password field, as the GOV.UK Design System's
// password input does it: a Show button after the field switches it
// between hidden and shown, says so to screen readers ("Your password is
// visible"), and hides it again when the form is sent or the page comes
// back from the browser's cache. Without JavaScript the field stays an
// ordinary password field. The button's name is its text and the field's
// label ("Show Password"), so each one on a page is told apart.
(function () {
  'use strict';
  function t(key, fallback) {
    return window.siteText ? window.siteText.t(key, null, fallback) : fallback;
  }
  var inputs = document.querySelectorAll('input[type="password"][id]');
  Array.prototype.forEach.call(inputs, function (input) {
    if (input.closest('.password-input')) return;
    var label = document.querySelector('label[for="' + input.id + '"]');
    if (label && !label.id) label.id = input.id + '-label';
    var wrap = document.createElement('div');
    wrap.className = 'password-input';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    // Read after the field, before the button, as GOV.UK places it
    var status = document.createElement('div');
    status.className = 'visually-hidden';
    status.setAttribute('aria-live', 'polite');
    wrap.appendChild(status);
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn-pill btn-quiet password-toggle';
    button.id = input.id + '-toggle';
    button.setAttribute('aria-controls', input.id);
    button.setAttribute('aria-labelledby', button.id + (label ? ' ' + label.id : ''));
    button.textContent = t('client.showPassword', 'Show');
    wrap.appendChild(button);

    function show(on) {
      if ((input.type === 'text') === on) return;
      input.type = on ? 'text' : 'password';
      button.textContent = on ? t('client.hidePassword', 'Hide') : t('client.showPassword', 'Show');
      status.textContent = on
        ? t('client.passwordShown', 'Your password is visible')
        : t('client.passwordHidden', 'Your password is hidden');
    }
    button.addEventListener('click', function (e) {
      e.preventDefault();
      show(input.type === 'password');
    });
    if (input.form) {
      input.form.addEventListener('submit', function () {
        show(false);
      });
    }
    window.addEventListener('pageshow', function (e) {
      if (e.persisted) show(false);
    });
  });
})();
