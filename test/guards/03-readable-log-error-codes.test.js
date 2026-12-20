'use strict';
// Log redaction must not hide Alexa error codes, which support relies on.
// Held before the change too.
const assert = require('assert/strict');
const path = require('path');
const { Writable } = require('stream');

module.exports = async (t, { SRC }) => {
  const winston = require(require.resolve('winston', { paths: [SRC] }));
  const logger = require(path.join(SRC, 'loaders', 'logger'));
  const lines = [];
  const capture = new winston.transports.Stream({
    level: 'silly',
    format: winston.format.simple(),
    stream: new Writable({
      write(chunk, encoding, done) {
        lines.push(chunk.toString());
        done();
      },
    }),
  });
  logger.add(capture);
  try {
    await t.test('Alexa error codes stay readable', async () => {
      lines.length = 0;
      logger.log('warn', '[Test] response: ' + JSON.stringify({ payload: { code: 'SKILL_DISABLED_EXCEPTION', description: 'x' } }));
      assert.ok(lines.join('\n').includes('SKILL_DISABLED_EXCEPTION'));
    });
  } finally {
    logger.remove(capture);
  }
};
