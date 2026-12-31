// The country field (fragments/country-field.ejs): keeps the flag beside
// the select on the chosen country. The flag is decoration only; the form
// sends the select's own value. Browsers that fill the field in fire input
// and change; a page restored from the back-forward cache is checked again.
(function () {
  'use strict';
  function sync(select) {
    var field = select.closest('.country-field');
    var flag = field && field.querySelector('.country-flag');
    if (!flag) return;
    var code = /^[A-Za-z]{2}$/.test(select.value) ? select.value.toLowerCase() : '';
    flag.className = 'country-flag' + (code ? ' ' + code : '');
    field.classList.toggle('has-flag', Boolean(code));
  }
  function syncAll() {
    document.querySelectorAll('.country-field select').forEach(sync);
  }
  document.addEventListener('change', function (e) {
    if (e.target.closest && e.target.closest('.country-field')) sync(e.target);
  });
  document.addEventListener('input', function (e) {
    if (e.target.closest && e.target.closest('.country-field')) sync(e.target);
  });
  window.addEventListener('pageshow', syncAll);
  syncAll();
  // For a script that sets the value itself (the admin account dialog)
  window.siteCountryField = { sync: sync };
})();
