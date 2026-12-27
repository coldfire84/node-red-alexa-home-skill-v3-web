/* The messages the page's scripts show (device form, confirmations), in the
   page's language: read from the page (header.ejs, #site-text), with
   {{name}} values and plural forms chosen by Intl.PluralRules.
   window.siteText.t(key, values, fallback); window.siteText.path(p): a page
   of the site at its address in the page's language ("/help" on a German
   page is "/de/help"), from #site-text's data-base. */
(function () {
  'use strict';
  var data = {};
  var el = document.getElementById('site-text');
  try {
    if (el) data = JSON.parse(el.textContent);
  } catch (e) {}
  var messages = data.messages || {};
  var locale = data.locale || 'en';
  var plural = null;
  try {
    plural = new Intl.PluralRules(locale);
  } catch (e) {}
  function lookup(key) {
    return key.split('.').reduce(function (o, k) {
      return o && typeof o === 'object' ? o[k] : undefined;
    }, messages);
  }
  function t(key, values, fallback) {
    values = values || {};
    var message;
    if (typeof values.count === 'number') {
      var form = plural ? plural.select(values.count) : values.count === 1 ? 'one' : 'other';
      message = lookup(key + '_' + form);
      if (typeof message !== 'string') message = lookup(key + '_other');
    }
    if (typeof message !== 'string') message = lookup(key);
    if (typeof message !== 'string') return fallback !== undefined ? fallback : key;
    return message.replace(/\{\{\s*(\w+)\s*\}\}/g, function (m, name) {
      return values[name] !== undefined && values[name] !== null ? String(values[name]) : m;
    });
  }
  var base = (el && el.getAttribute('data-base')) || '';
  function path(p) {
    return base && p.charAt(0) === '/' && p.charAt(1) !== '/' ? base + (p === '/' ? '/' : p) : p;
  }
  window.siteText = { locale: locale, t: t, path: path };
})();
