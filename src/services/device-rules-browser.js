'use strict';
///////////////////////////////////////////////////////////////////////////
// device-rules.js for the browser: the same file, wrapped to run as a
// classic script that sets window.DeviceRules. Built from the file the
// server uses, so the portal's form and the server cannot disagree.
// Served at /static/js/device-rules.js (src/server/create-app.js).
///////////////////////////////////////////////////////////////////////////
const fs = require('fs');
const path = require('path');

const PATH = '/static/js/device-rules.js';
let source;

/** The script the browser loads. */
function browserSource() {
  if (!source) {
    const rules = fs.readFileSync(
      path.join(__dirname, 'device-rules.js'),
      'utf8'
    );
    source =
      "(function () {\n'use strict';\nvar module = { exports: {} };\n" +
      rules +
      '\nwindow.DeviceRules = module.exports;\n})();\n';
  }
  return source;
}

module.exports = { PATH, browserSource };
