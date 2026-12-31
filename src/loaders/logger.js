///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
const config = require('../config/settings');
const { format, createLogger, transports } = require('winston');
const fs = require('fs');
const crypto = require('crypto');
const { redactValue } = require('../services/log-redact');
///////////////////////////////////////////////////////////////////////////
// Variables
///////////////////////////////////////////////////////////////////////////
var debug = config.get().ALEXA_DEBUG || false;
// var awscredentials = '/root/.aws/credentials'
var logGroup = config.get().WEB_HOSTNAME || 'node-red';
var startTime = new Date().toISOString();
var consoleLoglevel = 'info';
if (debug == 'true') {
  consoleLoglevel = 'debug';
}
///////////////////////////////////////////////////////////////////////////
// Exports
///////////////////////////////////////////////////////////////////////////
// Applied before every transport, so no credential reaches any log level.
// Every field is redacted: text (including the stack trace that is logged
// with uncaught exceptions), and metadata objects, which are replaced by
// redacted copies (services/log-redact.js).
const redactCredentials = format((info) => {
  for (const key of Object.keys(info)) {
    info[key] = redactValue(info[key], key == 'message' ? undefined : key);
  }
  return info;
});
const logger = createLogger({
  format: redactCredentials(),
  transports: [
    // Console Transport
    new transports.Console({
      level: consoleLoglevel,
      format: format.combine(
        format.timestamp(),
        format.colorize(),
        format.simple()
      ),
      handleExceptions: true,
    }),
  ],
});
// Create logger stream object for use with morgan
logger.stream = {
  write: function (message, encoding) {
    // use the 'verbose' log level
    logger.verbose(message);
  },
};

// Output Log Level
logger.log('info', '[Core] Log Level set to: ' + consoleLoglevel);

module.exports = logger;
