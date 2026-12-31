'use strict';
// Records, over a whole run, what the app asks of MongoDB:
// - the aggregation call sites in src/ that ran (Model.aggregate and the
//   driver's Collection.aggregate, called from src/), as file:line;
// - every command the server refused, with its name and error code.
// test/features/99-server-calls.test.js reads both: every pipeline in
// src/ must run at least once, and no command may fail for a reason a
// server version change can cause. Run with test/prod-mongo.sh, that
// is the check of a new server version or feature compatibility.
const path = require('path');

function create(SRC) {
  const sites = new Set();
  const failed = [];
  const inSrc = (file) => file.startsWith(SRC + path.sep) && !file.includes(path.sep + 'node_modules' + path.sep);
  // The first stack frame in src/: where the pipeline is written
  function siteOf() {
    for (const line of new Error().stack.split('\n').slice(2)) {
      const m = line.match(/\(?((?:\/|[A-Za-z]:\\)[^()]*?):(\d+):\d+\)?$/);
      if (m && inSrc(m[1])) return path.relative(SRC, m[1]).split(path.sep).join('/') + ':' + m[2];
    }
    return null;
  }
  function wrap(owner, name) {
    const real = owner[name];
    owner[name] = function recorded(...args) {
      const site = siteOf();
      if (site) sites.add(site);
      return real.apply(this, args);
    };
  }
  const mongoosePath = require.resolve('mongoose', { paths: [SRC] });
  const mongoose = require(mongoosePath);
  const driver = require(require.resolve('mongodb', { paths: [path.dirname(mongoosePath)] }));
  wrap(mongoose.Model, 'aggregate');
  wrap(driver.Collection.prototype, 'aggregate');

  /** Listens to a MongoClient made with monitorCommands: true. */
  function watch(client) {
    client.on('commandFailed', (event) => {
      const failure = event.failure || {};
      failed.push({
        command: event.commandName,
        code: failure.codeName || failure.code || failure.name,
      });
    });
  }
  return { sites, failed, watch };
}

let current = null;
module.exports = {
  start(SRC) {
    current = create(SRC);
    return current;
  },
  /** The recorder of this run, or null when run.js did not start one. */
  get: () => current,
};
