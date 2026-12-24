'use strict';
// Calls a Node-style callback with the outcome of a promise, the way Mongoose
// 6 called the callbacks it accepted: on a later tick, so an exception thrown
// by the callback is not turned into a rejection or a second call. Mongoose 7
// and later return promises only; this keeps the existing callback code
// (OAuth server, bearer strategy) as it is.
function withCallback(promise, callback) {
  promise.then(
    (result) => process.nextTick(callback, null, result),
    (error) => process.nextTick(callback, error)
  );
}

module.exports = withCallback;
