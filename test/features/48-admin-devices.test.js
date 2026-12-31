'use strict';
// Admin, Devices: admins only; views with counts, search, an exact
// account filter, a category filter, sorting with aria-sort, newest first,
// and no device state on the page. Synthetic devices only.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { Account } = fixtures;
  const Devices = require(path.join(SRC, 'models', 'devices'));
  const admin = await fixtures.createUser({ admin: true });
  const owner = await fixtures.createUser({ username: 'zz-dev-owner' });
  const other = await fixtures.createUser({ username: 'zz-dev-owner2' });
  const lamp = await fixtures.createDevice(owner, { friendlyName: 'Zz Lamp', displayCategories: ['LIGHT'] });
  const lock = await fixtures.createDevice(owner, { friendlyName: 'Zz Lock', displayCategories: ['SMARTLOCK'] });
  await fixtures.createDevice(other, { friendlyName: 'Zz Plug', displayCategories: ['SMARTPLUG'] });
  await Devices.updateOne({ _id: lamp._id }, { $set: { reportState: true, state: { power: 'secret-state-value' } } });
  await Devices.updateOne({ _id: lock._id }, { $set: { reportState: false } });
  const agent = await fixtures.login(app, admin);
  const page = async (q) => (await agent.get('/admin/user-devices' + q)).text;

  await t.test('only admins see the page', async () => {
    const user = await fixtures.login(app, owner);
    const res = await user.get('/admin/user-devices');
    assert.equal(res.status, 403);
    assert.doesNotMatch(res.text, /Zz Plug/);
  });

  await t.test('newest first; views, search and filters narrow the list', async () => {
    const html = await page('?q=Zz');
    assert.ok(html.indexOf('Zz Plug') < html.indexOf('Zz Lamp'), 'newest first');
    assert.match(html, /<th scope="col" class="n" aria-sort="descending"><a [^>]*>Endpoint/);
    const exact = await page('?account=zz-dev-owner');
    assert.ok(exact.includes('Zz Lamp') && exact.includes('Zz Lock') && !exact.includes('Zz Plug'), 'the exact account only');
    assert.match(exact, /Devices of <b translate="no">zz-dev-owner<\/b>\./);
    const on = await page('?q=Zz&view=reporting');
    assert.ok(on.includes('Zz Lamp') && !on.includes('Zz Lock'));
    const cat = await page('?q=Zz&category=SMARTLOCK');
    assert.ok(cat.includes('Zz Lock') && !cat.includes('Zz Lamp'));
    assert.match(await page('?q=' + encodeURIComponent('.*')), /No devices match\./);
    assert.equal((await agent.get('/admin/user-devices?category=' + encodeURIComponent('<x>') + '&page=x&sort=nope&view=nope')).status, 200);
  });

  await t.test('names sort both ways and the header says which', async () => {
    let html = await page('?account=zz-dev-owner&sort=name&dir=asc');
    assert.match(html, /aria-sort="ascending"><a href="[^"]*sort=name&amp;dir=desc[^"]*">Name/);
    assert.ok(html.indexOf('Zz Lamp') < html.indexOf('Zz Lock'));
    html = await page('?account=zz-dev-owner&sort=name&dir=desc');
    assert.ok(html.indexOf('Zz Lock') < html.indexOf('Zz Lamp'));
  });

  await t.test('no device state or credential fields on the page', async () => {
    const html = await page('?q=Zz');
    assert.ok(!html.includes('secret-state-value'));
    assert.doesNotMatch(html, /viewState|"state":/);
  });

  await t.test('the device figures from Refresh analytics sit under the list', async () => {
    const adminStats = require(path.join(SRC, 'services', 'admin-stats'));
    await adminStats.countAndSaveAsync();
    const html = await page('?q=no-such-device');
    assert.match(html, /<section class="pnl" id="devices-figures" aria-labelledby="devices-figures-h">/);
    assert.match(html, /Devices by display category/);
    assert.match(html, /<svg class="viz [^"]*"[^>]*role="img"/);
    assert.match(html, /<div class="kpi-l"><span>With a problem<\/span>/);
  });

  await Devices.deleteMany({ username: { $in: [owner.username, other.username] } });
  await Account.deleteMany({ _id: { $in: [admin._id, owner._id, other._id] } });
};
