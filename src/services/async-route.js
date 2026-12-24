'use strict';
///////////////////////////////////////////////////////////////////////////
// Express 4 does not handle a rejected promise from an async route
// handler: the request is never answered, and Node.js (15 and later) ends
// the process on the unhandled rejection. asyncRoute passes the rejection
// to Express's error handling (next) instead.
///////////////////////////////////////////////////////////////////////////
function asyncRoute(handler) {
  return function (req, res, next) {
    Promise.resolve()
      .then(() => handler(req, res, next))
      .catch(next);
  };
}

module.exports = asyncRoute;
