// A submit button that shows the form is being sent. Its button
// (data-busy-label) shows that label, such as "Signing in…", with a small
// spinner, from the moment it is clicked (or Enter is pressed in the form)
// once the form passes its own checks, so a browser add-on that holds the
// form before it is sent (a password manager, say) does not leave the page
// looking idle. A second click does not send the form again. Screen
// readers hear the label from a status region that is on the page from the
// start. The button keeps its focus: it is marked aria-disabled, not
// disabled, and its look does not fade.
//
// A form the browser sends (sign-in) is handled here. A page script that
// sends its form itself (sign-up, password forms) calls
// window.siteBusy.start(button) before it sends, which answers false while
// the form is already being sent, and window.siteBusy.stop(button) when the
// answer comes.
//
// The button gets its own label back when the page is shown again from
// the browser's back-forward cache, when the page script ends the wait,
// and whenever nothing is being sent: no submit event follows the click in
// the same task, or the submit event was stopped (by the page script that
// found a problem, or by a password manager or other listener, before or
// after this one) and no page script took the form over with start(). A
// listener that holds the form and sends it later fires a new submit
// event, which shows the busy label again. It never goes back on a timer
// while the form is being sent, so a slow answer is not sent twice. If the
// person stops the page loading, reloading the page resets it. Without
// JavaScript the form is sent as usual.
(function () {
  'use strict';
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
    while (button.firstChild) button.removeChild(button.firstChild);
    button.appendChild(button._busyContent);
    button._busyContent = null;
    button._busyClick = null;
    button._busySubmit = null;
    button.classList.remove('is-busy');
    button.removeAttribute('aria-disabled');
    regionOf(button).textContent = '';
  }

  function show(button) {
    var label = button.getAttribute('data-busy-label');
    if (!label) return false;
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
    return true;
  }

  // Busy from a click whose submit has not been sent yet
  function waiting(button) {
    return Boolean(button && button._busyClick && isBusy(button));
  }

  // false when the form is being sent already: do not send again. The
  // first start after a click takes over the busy state the click showed.
  function start(button) {
    if (!button) return true;
    // A page script sends the form: it owns the wait and ends it
    button._busySubmit = null;
    if (waiting(button)) {
      button._busyClick = null;
      return true;
    }
    if (isBusy(button)) return false;
    show(button);
    return true;
  }

  // The busy button a click or submit event is about, or null
  function buttonOf(form, submitter) {
    var button = submitter || (form.querySelector && form.querySelector(SELECTOR));
    if (
      !button ||
      !button.matches ||
      !button.matches(SELECTOR) ||
      button.form !== form
    )
      return null;
    return button;
  }

  // The click (Enter in a field clicks the form's first submit button too):
  // busy at once when the form passes its own checks
  document.addEventListener('click', function (e) {
    var target = e.target;
    var button = target && target.closest ? target.closest(SELECTOR) : null;
    if (!button || !button.form || button.type !== 'submit') return;
    if (isBusy(button)) {
      // Being sent: a second click sends nothing
      e.preventDefault();
      return;
    }
    if (e.defaultPrevented) return;
    var form = button.form;
    if (form.checkValidity && !form.checkValidity()) return;
    if (!show(button)) return;
    var click = { seen: false };
    button._busyClick = click;
    // The submit event follows in the same task; when it did not come,
    // nothing is sent
    setTimeout(function () {
      if (button._busyClick === click && !click.seen) stop(button);
    }, 0);
  });

  // The submit event that follows the click. Once every listener has run
  // (the end of the task), a submit that was stopped and that nothing took
  // over (no start(), so no page script or send by the browser) sends
  // nothing: the button is released. Checked from here, so a listener
  // that also stops the event going further still gets it released.
  document.addEventListener(
    'submit',
    function (e) {
      var button = buttonOf(e.target, e.submitter);
      if (!button || !waiting(button)) return;
      var click = button._busyClick;
      click.seen = true;
      setTimeout(function () {
        if (button._busyClick === click && e.defaultPrevented) stop(button);
      }, 0);
    },
    true
  );

  // A form the browser sends: the submit event comes only once the
  // browser's own checks pass. A page script that sends the form itself
  // has stopped the event already, and uses start() and stop().
  document.addEventListener('submit', function (e) {
    var button = buttonOf(e.target, e.submitter);
    if (!button) return;
    if (e.defaultPrevented) {
      // Stopped before here and not taken over by start(): nothing is
      // being sent
      if (waiting(button)) stop(button);
      return;
    }
    if (!start(button)) {
      e.preventDefault();
      return;
    }
    // The browser sends it, unless a listener after this one stops it;
    // then, at the end of the task, nothing is being sent
    button._busySubmit = e;
    setTimeout(function () {
      if (button._busySubmit !== e) return;
      button._busySubmit = null;
      if (e.defaultPrevented) stop(button);
    }, 0);
  });

  window.addEventListener('pageshow', function (e) {
    if (!e.persisted) return;
    Array.prototype.forEach.call(document.querySelectorAll(SELECTOR), stop);
  });

  window.siteBusy = { start: start, stop: stop, isBusy: isBusy };
})();
