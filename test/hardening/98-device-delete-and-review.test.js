'use strict';
// Delete in the device form (devices.ejs deleteDevice): the question's
// buttons are described by the question, so a screen reader names the
// device and what deleting does when either is focused; Delete device is
// disabled while its request runs, so a double click sends one DELETE, and
// enabled again if the request fails.
const assert = require('assert/strict');
const vm = require('vm');

module.exports = async (t, { app, fixtures }) => {
  const modal = fixtures.view('fragments/device-modal');
  const user = await fixtures.createUser();
  const agent = await fixtures.login(app, user);
  await fixtures.createDevice(user, { friendlyName: 'Hall Lamp' });
  const page = await agent.get('/devices');
  assert.equal(page.status, 200);

  await t.test('both answers to the Delete question are described by it', async () => {
    const box = (modal.match(/<div class="del-confirm" id="deviceDeleteConfirm"[\s\S]*?<\/div>/) || [])[0];
    assert.ok(box, 'the question is in the form');
    assert.match(box, /<p id="deviceDeleteText"/);
    assert.match(box, /<button[^>]*data-delete-keep[^>]*aria-describedby="deviceDeleteText"|<button[^>]*aria-describedby="deviceDeleteText"[^>]*data-delete-keep/);
    assert.match(box, /<button[^>]*data-delete-go[^>]*aria-describedby="deviceDeleteText"|<button[^>]*aria-describedby="deviceDeleteText"[^>]*data-delete-go/);
  });

  // deleteDevice and closeDeleteConfirm from the page, run against a small
  // stand-in for the form
  function harness() {
    const source = page.text.match(/function deleteDevice\(id\) \{[\s\S]*?\nfunction closeDeleteConfirm\(refocus\) \{[\s\S]*?\n\}\n/);
    assert.ok(source, 'deleteDevice is on the page');
    const element = () => ({ hidden: true, disabled: false, textContent: '', innerHTML: '', appendChild() {}, focus() {} });
    const keep = element();
    const go = element();
    const box = Object.assign(element(), { querySelector: (s) => (s === '[data-delete-keep]' ? keep : s === '[data-delete-go]' ? go : null) });
    const els = { deviceDeleteConfirm: box, deviceDeleteText: element() };
    const requests = [];
    const $ = () => ({ hasClass: () => true, addClass() { return this; }, removeClass() { return this; }, trigger() { return this; } });
    $.ajax = (options) => {
      const request = { options };
      requests.push(request);
      return { fail(fn) { request.fail = fn; return this; } };
    };
    const ctx = {
      $,
      document: { getElementById: (id) => els[id], createElement: element, createTextNode: (s) => ({ textContent: s }), location: { reload() {} } },
      siteText: { t: (k, v, english) => english || k },
      devices: { d1: { friendlyName: 'Hall Lamp' } },
      confirm: () => true,
      siteDialog: { alert: (text) => { requests.alerts = (requests.alerts || []).concat(text); } },
      siteNoAnswer: () => 'No answer',
    };
    vm.runInNewContext(source[0], ctx);
    return { ctx, go, requests };
  }

  await t.test('a double click on Delete device sends one request', async () => {
    const { ctx, go, requests } = harness();
    ctx.deleteDevice('d1');
    go.onclick();
    assert.equal(go.disabled, true, 'disabled while the request runs');
    go.onclick();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].options.type, 'DELETE');
    assert.equal(requests[0].options.url, '/device/d1');
  });

  await t.test('Delete device works again after a failed request', async () => {
    const { ctx, go, requests } = harness();
    ctx.deleteDevice('d1');
    go.onclick();
    assert.equal(typeof requests[0].fail, 'function', 'the request handles failure');
    requests[0].fail({ status: 500 });
    assert.equal(go.disabled, false);
    go.onclick();
    assert.equal(requests.length, 2);
  });

  await t.test('asking again after a failure starts with Delete device enabled', async () => {
    const { ctx, go, requests } = harness();
    ctx.deleteDevice('d1');
    go.onclick();
    ctx.closeDeleteConfirm(false);
    ctx.deleteDevice('d1');
    assert.equal(go.disabled, true, 'still running: stays disabled');
    requests[0].fail({ status: 503 });
    ctx.deleteDevice('d1');
    assert.equal(go.disabled, false);
  });
};
