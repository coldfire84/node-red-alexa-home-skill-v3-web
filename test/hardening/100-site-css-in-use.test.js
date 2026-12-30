'use strict';
// Every class the site stylesheet styles is one a page, a fragment, a script
// or a help article can put on the page. Bootstrap's own classes (themed here
// for when a page uses them, or added by its script, like modal-open) and the
// code highlighter's classes are allowed without a use in src/.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

// Classes built at run time from a prefix and a value (admin-stats.ejs)
const RUNTIME_PREFIXES = ['hljs-', 'tile-'];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ejs|js|md)$/.test(entry.name)) out.push(full);
  }
  return out;
}

module.exports = async (t, { SRC }) => {
  await t.test('every class in site.css is used by a page, a script or a help article', async () => {
    const css = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'css', 'site.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    // Values like #E4E3E0 and 1.5px hold no class names
    const rules = css.replace(/\{[^{}]*\}/g, '{}');
    const classes = [...new Set([...rules.matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)].map((m) => m[1]))];
    const bootstrap = ['bootstrap/dist/css/bootstrap.css', 'bootstrap/dist/js/bootstrap.bundle.js']
      .map((file) => fs.readFileSync(require.resolve(file), 'utf8')).join('\n');
    const sources = [path.join(SRC, 'interfaces', 'views'), path.join(SRC, 'interfaces', 'static', 'js'), path.join(SRC, 'routes'), path.join(SRC, 'services'), path.join(SRC, 'content')]
      .flatMap((dir) => walk(dir))
      // Translation keys (t('deviceForm.modes.AUTO')) are not class names
      .map((file) => fs.readFileSync(file, 'utf8').replace(/\bt\(\s*(['"])[^'"]*\1/g, ''))
      .join('\n');
    const token = (name) => new RegExp('(^|[^\\w-])' + name.replace(/-/g, '\\-') + '([^\\w-]|$)');
    const unused = classes.filter((name) =>
      !RUNTIME_PREFIXES.some((prefix) => name.startsWith(prefix)) &&
      !token(name).test(bootstrap) &&
      !token(name).test(sources));
    assert.deepEqual(unused, []);
  });
};
