'use strict';
// The access log never holds a verification or password link's code
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, SRC }) => {
  const { redactCodes } = require(path.join(SRC, 'services', 'access-log'));
  const logger = require(path.join(SRC, 'loaders', 'logger'));

  await t.test('verification and password codes are replaced in URLs and Referers', () => {
    assert.equal(redactCodes('/verify/abc123'), '/verify/[code]');
    assert.equal(redactCodes('/de/change-password/0f9e-11aa?x=1'), '/de/change-password/[code]?x=1');
    assert.equal(redactCodes('https://red.example.test/verify/tok#top'), 'https://red.example.test/verify/[code]#top');
    assert.equal(redactCodes('/verify-resend'), '/verify-resend', 'other pages unchanged');
    assert.equal(redactCodes('/change-password'), '/change-password', 'the signed-in form unchanged');
    assert.equal(redactCodes(undefined), undefined);
  });

  await t.test('the access log line for a verification link holds no code', async () => {
    const lines = [];
    const write = logger.stream.write;
    logger.stream.write = (line) => { lines.push(String(line)); };
    try {
      await request(app).get('/verify/secret-code-123').set('Referer', 'https://mail.example.test/change-password/other-code-9');
    } finally {
      logger.stream.write = write;
    }
    const line = lines.find((l) => l.includes('/verify/'));
    assert.ok(line, 'logged');
    assert.ok(!line.includes('secret-code-123') && !line.includes('other-code-9'), line);
    assert.ok(line.includes('/verify/[code]') && line.includes('/change-password/[code]'));
  });
  await t.test('Admin search terms are replaced, other query values kept', () => {
    assert.equal(redactCodes('/admin/users?q=a%40b.test&view=all'), '/admin/users?q=[search]&view=all');
    assert.equal(
      redactCodes('https://red.example.test/admin/user-devices?view=all&q=bob&account=a%40b.test&page=2'),
      'https://red.example.test/admin/user-devices?view=all&q=[search]&account=[search]&page=2'
    );
    assert.equal(redactCodes('/admin/users?xq=1'), '/admin/users?xq=1');
    assert.equal(redactCodes('/help?q=lamp'), '/help?q=lamp', 'not an Admin page');
  });
};
