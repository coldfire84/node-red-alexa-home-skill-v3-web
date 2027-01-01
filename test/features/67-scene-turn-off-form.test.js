'use strict';
// The device form's "Can be turned off" option for Activity / scene
// (attributes.sceneReversible, src/services/scenes.js): a sub-option shown
// only for scenes, with both assistants' icons, saved with the device and
// loaded again on edit. An API client's non-boolean counts as false.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  const scenes = require(path.join(SRC, 'services', 'scenes'));
  const { SITE_ORIGIN } = fixtures;
  const user = await fixtures.createUser();
  const agent = await fixtures.login(app, user);
  const save = async (name, reversible) => {
    const res = await agent.put('/devices').set('Origin', SITE_ORIGIN).send({
      friendlyName: name,
      description: 'Node-RED device',
      capabilities: ['SceneController'],
      displayCategories: ['ACTIVITY_TRIGGER'],
      reportState: false,
      attributes: { sceneReversible: reversible },
    });
    assert.ok(res.status < 300, 'saved: ' + res.status + ' ' + JSON.stringify(res.body));
    return fixtures.Devices.findOne({ username: user.username, friendlyName: name }).lean();
  };

  await t.test('the choice is saved with the scene', async () => {
    assert.equal((await save('Movie Time', true)).attributes.sceneReversible, true);
    assert.equal((await save('Good Night', false)).attributes.sceneReversible, false);
    assert.equal(scenes.canTurnOff(await save('Odd Scene', 'true')), false);
  });

  await t.test('the form offers it under Activity / scene, hidden until that type is chosen', async () => {
    const page = (await agent.get('/devices').set('Accept', 'text/html')).text;
    const option = page.match(/<div class="form-check ms-4" id="sceneReversibleOption" hidden>[\s\S]*?<\/div>\s*<\/div>/);
    assert.ok(option, 'the option is there');
    assert.match(option[0], /id="SceneReversible"/);
    assert.match(option[0], /Can be turned off/);
    assert.match(option[0], /alt="Alexa"/);
    assert.match(option[0], /alt="Google"/);
    assert.match(option[0], /aria-describedby="SceneReversibleHelp"/);
    assert.match(option[0], /add-in 0\.5\.0/);
    assert.doesNotMatch(option[0], /name="appType"|name="capabilities"/, 'not a type or an interface');
    assert.ok(page.indexOf('id="sceneReversibleOption"') > page.indexOf('id="ACTIVITY_TRIGGER"'));
    // Sent with the device, loaded again on edit, reset for a new device
    assert.match(page, /device\.attributes\.sceneReversible = \$\('#SceneReversible'\)\.prop\('checked'\) === true/);
    assert.match(page, /\$\('#SceneReversible'\)\.prop\('checked', \(device\.attributes \|\| \{\}\)\.sceneReversible === true\)/);
    assert.match(page, /\$\('#SceneReversible'\)\.prop\('checked', false\)/);
  });
};
