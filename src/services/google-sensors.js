'use strict';
///////////////////////////////////////////////////////////////////////////
// Google sensors: the rules for every device Google gets as a SENSOR
///////////////////////////////////////////////////////////////////////////
// Google's sensor guide (developers.home.google.com/cloud-to-cloud/guides/
// sensor): "Sensors that report data covered by another trait should use
// that trait with the queryOnly* attribute for that trait set to true."
// Each sensor interface gives one trait, with its attributes and its
// states. A trait's state is given only when it is complete, so Home Graph
// (which "overwrites all data for that trait") is never sent half a trait.
// Sensors take no commands (func-ghome.js refuses them).

const OPEN_CLOSE = 'action.devices.traits.OpenClose';

// A contact sensor: Alexa's DETECTED is open ("the two pieces of the
// sensor aren't in contact"), NOT_DETECTED closed
const CONTACT_TO_OPEN_PERCENT = Object.freeze({
  DETECTED: 100,
  NOT_DETECTED: 0,
});

const stateOf = (device) => (device && device.state) || {};

function contactStates(device) {
  const contact = stateOf(device).contact;
  return Object.hasOwn(CONTACT_TO_OPEN_PERCENT, contact)
    ? { openPercent: CONTACT_TO_OPEN_PERCENT[contact] }
    : undefined;
}

// Per sensor interface: its trait, the trait's attributes and states, and
// whether QUERY needs its state (required) before the device is ready
const SENSOR_RULES = Object.freeze({
  // "window sensors should use the OpenClose trait with the
  // queryOnlyOpenClose attribute set to true"; open or closed only. A
  // contact sensor with no reading yet has always been answered without
  // openPercent, so it is not required
  ContactSensor: Object.freeze({
    trait: OPEN_CLOSE,
    attributes: () => ({
      discreteOnlyOpenClose: true,
      queryOnlyOpenClose: true,
    }),
    states: contactStates,
    required: false,
  }),
});

const rulesOfTraits = (traits) =>
  Object.values(SENSOR_RULES).filter((rule) => traits.includes(rule.trait));

/** The Google trait for a sensor interface, or undefined for none. */
function sensorTrait(capability) {
  return Object.hasOwn(SENSOR_RULES, capability)
    ? SENSOR_RULES[capability].trait
    : undefined;
}

/** The SYNC attributes of a sensor with these traits. */
function sensorAttributes(traits, device) {
  return Object.assign(
    {},
    ...rulesOfTraits(traits).map((rule) => rule.attributes(device))
  );
}

/** The states of the traits whose state is complete. */
function sensorStates(traits, device) {
  return Object.assign(
    {},
    ...rulesOfTraits(traits).map((rule) => rule.states(device) || {})
  );
}

/** Whether a trait QUERY needs has no complete state yet. */
function notReady(traits, device) {
  return rulesOfTraits(traits).some(
    (rule) => rule.required && rule.states(device) === undefined
  );
}

module.exports = {
  SENSOR_RULES,
  sensorTrait,
  sensorAttributes,
  sensorStates,
  notReady,
};
