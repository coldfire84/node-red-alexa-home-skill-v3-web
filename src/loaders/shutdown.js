'use strict';
///////////////////////////////////////////////////////////////////////////
// Graceful shutdown: on SIGTERM or SIGINT (docker stop, Ctrl+C) run the
// shutdown tasks together, wait for them for at most budgetMs, then close
// the database connection (close), then end the process. A task still
// running then is abandoned.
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

/**
 * The shutdown: tasks together (runTasksAsync), then close (the database
 * connection), so nothing still running uses it; close gets at most
 * closeMs. Resolves the tasks' outcome.
 */
async function shutdownAsync({ tasks, budgetMs, close, closeMs = 1000 }) {
  const outcome = await runTasksAsync(tasks, budgetMs);
  if (outcome === 'timeout') {
    logger.log('warn', '[Core] Stopped before shutdown tasks finished');
  }
  if (close) await runTasksAsync([close], closeMs);
  return outcome;
}

/** Runs the shutdown on the first of signals, then calls exit(0). */
function onSignals({ signals, tasks, budgetMs, close, exit = process.exit }) {
  for (const signal of signals) {
    process.once(signal, () => {
      logger.log('info', '[Core] ' + signal + ' received, stopping');
      shutdownAsync({ tasks, budgetMs, close }).then(() => exit(0));
    });
  }
}

module.exports = { runTasksAsync, shutdownAsync, onSignals };
