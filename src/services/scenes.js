'use strict';
///////////////////////////////////////////////////////////////////////////
// Scenes that can be turned off
///////////////////////////////////////////////////////////////////////////
// A scene (Activity / scene, SceneController) can be set to "Can be turned
// off" on the device form (attributes.sceneReversible). Alexa is then told
// supportsDeactivation and sends Deactivate; Google is told sceneReversible
// and sends ActivateScene with deactivate true, which the add-in passes to
// the flow as Deactivate. Both are offered only while the account's
// bridges take Deactivate (services/bridge-support.js). The flow decides
// what "off" means. Existing scenes are stored with false, so they stay as
// they were.

const SCENE = 'SceneController';
// Stored in attributes, as the form writes it (true or false)
const REVERSIBLE_ATTRIBUTE = 'sceneReversible';
// Alexa.SceneController events: "ActivationStarted" for Activate,
// "DeactivationStarted" for Deactivate
const DEACTIVATE = 'Deactivate';
const ALEXA_EVENTS = Object.freeze({
  Activate: 'ActivationStarted',
  [DEACTIVATE]: 'DeactivationStarted',
});

/** Whether the device is a scene set to "Can be turned off". */
function canTurnOff(device) {
  return (
    Boolean(device) &&
    Array.isArray(device.capabilities) &&
    device.capabilities.includes(SCENE) &&
    Boolean(device.attributes) &&
    device.attributes[REVERSIBLE_ATTRIBUTE] === true
  );
}

/** The Alexa event that answers a SceneController directive. */
const alexaEventName = (directiveName) =>
  ALEXA_EVENTS[directiveName === DEACTIVATE ? DEACTIVATE : 'Activate'];

module.exports = {
  SCENE,
  REVERSIBLE_ATTRIBUTE,
  DEACTIVATE,
  canTurnOff,
  alexaEventName,
};
