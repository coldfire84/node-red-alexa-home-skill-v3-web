'use strict';
///////////////////////////////////////////////////////////////////////////
// Syntax highlighting for code shown on the site, done on the server with
// highlight.js: help article code blocks, the flows in articles and the
// landing page's message. The result is the code, escaped, with <span>s
// that carry class names only (hljs-*): no inline styles and no script in
// the browser, so the content security policy needs nothing extra. The
// colours are the site's own (site.css, "Code highlighting").
//
// Highlighting adds markup only: the text of the result is the code as
// written, so copying it (textContent) gives the plain code.
///////////////////////////////////////////////////////////////////////////
const hljs = require('highlight.js/lib/core');

hljs.registerLanguage('javascript', require('highlight.js/lib/languages/javascript'));
hljs.registerLanguage('json', require('highlight.js/lib/languages/json'));
hljs.registerLanguage('bash', require('highlight.js/lib/languages/bash'));
hljs.registerLanguage('yaml', require('highlight.js/lib/languages/yaml'));

// The names a fenced block may give, and the language each means
const LANGUAGES = {
  js: 'javascript',
  javascript: 'javascript',
  json: 'json',
  sh: 'bash',
  bash: 'bash',
  shell: 'bash',
  console: 'bash',
  yaml: 'yaml',
  yml: 'yaml',
};

/** The language a fence's name means, or undefined for one not highlighted. */
function language(name) {
  return LANGUAGES[String(name || '').toLowerCase()];
}

/**
 * The code as escaped HTML with highlighting spans, or '' for a language
 * that is not highlighted (the caller then escapes the code itself).
 */
function highlight(code, name) {
  const lang = language(name);
  if (!lang) return '';
  return hljs.highlight(String(code), { language: lang, ignoreIllegals: true }).value;
}

module.exports = { highlight, language, LANGUAGES };
