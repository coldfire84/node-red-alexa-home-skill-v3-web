'use strict';
///////////////////////////////////////////////////////////////////////////
// Graceful shutdown: on SIGTERM or SIGINT (docker stop, Ctrl+C) run the
// shutdown tasks together, wait for them for at most budgetMs, then end
// the process. A task still running then is abandoned.
///////////////////////////////////////////////////////////////////////////
const logger = require('./logger');

/**
 * Runs tasks (functions returning promises) together. Resolves 'done'
 * when all have settled, or 'timeout' after budgetMs, whichever is first.
 */
function runTasksAsync(tasks, budgetMs) {
  let timer;
  const wait = new Promise((resolve) => {
    timer = setTimeout(() => resolve('timeout'), budgetMs);
    if (timer.unref) timer.unref();
  });
  const all = Promise.all(
    tasks.map((task) =>
      Promise.resolve()
        .then(task)
        .catch((e) =>
          logger.log('warn', '[Core] Shutdown task failed', {
            error: e.message,
          })
        )
    )
  ).then(() => 'done');
  return Promise.race([all, wait]).finally(() => clearTimeout(timer));
}

/** Runs tasks on the first of signals, then calls exit(0). */
function onSignals({ signals, tasks, budgetMs, exit = process.exit }) {
  for (const signal of signals) {
    process.once(signal, () => {
      logger.log('info', '[Core] ' + signal + ' received, stopping');
      runTasksAsync(tasks, budgetMs).then((outcome) => {
        if (outcome === 'timeout') {
          logger.log('warn', '[Core] Stopped before shutdown tasks finished');
        }
        exit(0);
      });
    });
  }
}

module.exports = { runTasksAsync, onSignals };
