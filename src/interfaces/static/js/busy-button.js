// A submit button that shows the form is being sent. Once a form passes
// its own checks and is sent, its button (data-busy-label) shows that
// label, such as "Signing in…", with a small spinner. A second click does
// not send the form again. Screen readers hear the label from a status
// region that is on the page from the start. The button keeps its focus:
// it is marked aria-disabled, not disabled, and its look does not fade.
//
// A form the browser sends (sign-in) is handled here. A page script that
// sends its form itself (sign-up, password forms) calls
// window.siteBusy.start(button) before it sends, which answers false while
// the button is already busy, and window.siteBusy.stop(button) when the
// answer comes.
//
// The button gets its own label back when the page is shown again from
// the browser's back-forward cache, and, for a form the browser sends,
// after 10 seconds, in case the person stopped the page loading. Without
// JavaScript the form is sent as usual.
(function () {
  'use strict';
  var WAIT_MS = 10000;
  var SELECTOR = 'button[data-busy-label]';

  // A status region next to each button, there before it is used
  function regionOf(button) {
    if (button._busyRegion) return button._busyRegion;
    var region = document.createElement('span');
    region.className = 'visually-hidden';
    region.setAttribute('role', 'status');
    button.parentNode.insertBefore(region, button.nextSibling);
    button._busyRegion = region;
    return region;
  }
  Array.prototype.forEach.call(document.querySelectorAll(SELECTOR), regionOf);

  function isBusy(button) {
    return (
      button.getAttribute('aria-disabled') === 'true' &&
      button.classList.contains('is-busy')
    );
  }

  function stop(button) {
    if (!button || !isBusy(button)) return;
    clearTimeout(button._busyTimer);
    while (button.firstChild) button.removeChild(button.firstChild);
    button.appendChild(button._busyContent);
    button._busyContent = null;
    button.classList.remove('is-busy');
    button.removeAttribute('aria-disabled');
    regionOf(button).textContent = '';
  }

  // false when the button is busy already: do not send again
  function start(button, waitMs) {
    if (!button) return true;
    if (isBusy(button)) return false;
    var label = button.getAttribute('data-busy-label');
    if (!label) return true;
    var region = regionOf(button);
    var content = document.createDocumentFragment();
    while (button.firstChild) content.appendChild(button.firstChild);
    button._busyContent = content;
    var spinner = document.createElement('span');
    spinner.className = 'busy-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    var text = document.createElement('span');
    text.textContent = label;
    button.appendChild(spinner);
    button.appendChild(text);
    button.classList.add('is-busy');
    button.setAttribute('aria-disabled', 'true');
    region.textContent = label;
    if (waitMs) {
      button._busyTimer = setTimeout(function () {
        stop(button);
      }, waitMs);
    }
    return true;
  }

  // A form the browser sends: the submit event comes only once the
  // browser's own checks pass. A page script that sends the form itself
  // has stopped the event already, and uses start() and stop().
  document.addEventListener('submit', function (e) {
    if (e.defaultPrevented) return;
    var form = e.target;
    var button =
      e.submitter || (form.querySelector && form.querySelector(SELECTOR));
    if (
      !button ||
      !button.matches ||
      !button.matches(SELECTOR) ||
      button.form !== form
    )
      return;
    if (!start(button, WAIT_MS)) e.preventDefault();
  });

  window.addEventListener('pageshow', function (e) {
    if (!e.persisted) return;
    Array.prototype.forEach.call(document.querySelectorAll(SELECTOR), stop);
  });

  window.siteBusy = { start: start, stop: stop, isBusy: isBusy };
})();
