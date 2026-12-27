/* Help search: the same code runs in the browser (help pages, as-you-type
   results from /help/search-index.json) and on the server (/help/search,
   which works without JavaScript). No third-party script. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.helpSearch = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var ACCENTS = /[\u{300}-\u{36f}]/gu;
  function normalise(text) {
    return String(text || '').normalize('NFKD').replace(ACCENTS, '').toLowerCase();
  }
  // Words of a query: letters and numbers (any script); a dot or hyphen
  // inside a word is kept, so msg.payload and node-red stay whole
  function terms(query) {
    return normalise(query)
      .split(/[^\p{L}\p{N}.\-]+/u)
      .map(function (t) { return t.replace(/^[.\-]+|[.\-]+$/g, ''); })
      .filter(function (t) { return t.length > 1 || /[^\x00-\x7f]/.test(t); })
      .slice(0, 8);
  }
  var WEIGHTS = { t: 10, h: 4, e: 4, s: 3, c: 1, b: 1 };
  // UK and US spellings find each other: the site writes "colour", the
  // commands and many searchers write "color"
  function spellings(word) {
    if (word.indexOf('colour') >= 0) return [word, word.replace(/colour/g, 'color')];
    if (word.indexOf('color') >= 0) return [word, word.replace(/color/g, 'colour')];
    return [word];
  }
  // A short piece of the text around the first word found
  function snippet(text, found) {
    var plain = String(text || '');
    var lower = normalise(plain);
    var at = -1;
    for (var i = 0; i < found.length && at < 0; i++) at = lower.indexOf(found[i]);
    if (at < 0) return plain.slice(0, 160);
    var start = Math.max(0, at - 60);
    var end = Math.min(plain.length, at + 110);
    // Whole words at both ends where the text has spaces
    if (start > 0) {
      var sp = plain.indexOf(' ', start);
      if (sp > -1 && sp < at) start = sp + 1;
    }
    if (end < plain.length) {
      var ep = plain.lastIndexOf(' ', end);
      if (ep > at + 20) end = ep;
    }
    return (start > 0 ? '… ' : '') + plain.slice(start, end).trim() + (end < plain.length ? ' …' : '');
  }
  /** Entries matching every word, best first: [{ entry, score, snippet }]. */
  function search(index, query, limit) {
    var words = terms(query);
    if (!words.length) return [];
    var results = [];
    for (var i = 0; i < index.length; i++) {
      var entry = index[i];
      var score = 0;
      var all = true;
      for (var w = 0; w < words.length; w++) {
        var hit = 0;
        var forms = spellings(words[w]);
        for (var field in WEIGHTS) {
          if (!entry[field]) continue;
          var text = normalise(entry[field]);
          for (var f = 0; f < forms.length; f++) {
            if (text.indexOf(forms[f]) >= 0) { hit += WEIGHTS[field]; break; }
          }
        }
        if (!hit) { all = false; break; }
        score += hit;
      }
      if (all) results.push({ entry: entry, score: score, order: i });
    }
    results.sort(function (a, b) { return b.score - a.score || a.order - b.order; });
    return results.slice(0, limit || 20).map(function (r) {
      return { entry: r.entry, score: r.score, snippet: snippet(r.entry.b, [].concat.apply([], words.map(spellings))) };
    });
  }
  return { normalise: normalise, terms: terms, spellings: spellings, search: search };
});
