'use strict';
// Interfaces Amazon documents that the vendored schema (pinned in 2019,
// see alexa-schema.js) predates. Each is added beside the schema's own
// definitions in the same shape, from Amazon's interface page, so a
// message that uses it is still checked in full. The vendored file itself
// is not changed: its SHA-256 is still checked.
//
// Alexa.HumiditySensor (developer.amazon.com/en-US/docs/alexa/device-apis/
// alexa-humiditysensor.html): version 3, one property, relativeHumidity,
// a number from 0 to 100.

const HUMIDITY_INTERFACE = 'Alexa.HumiditySensor';
const HUMIDITY_PROPERTY = 'relativeHumidity';
const HUMIDITY_PERCENT = { minimum: 0, maximum: 100 };

const BOOLEAN_FLAG = {
  oneOf: [
    { type: 'boolean' },
    {
      type: 'string',
      enum: ['true', 'false', 'True', 'False', 'TRUE', 'FALSE'],
    },
  ],
};

function humidityCapability() {
  return {
    type: 'object',
    required: ['interface', 'type', 'version'],
    properties: {
      type: { type: 'string', enum: ['AlexaInterface'] },
      interface: { type: 'string', enum: [HUMIDITY_INTERFACE] },
      version: { type: 'string', enum: ['3'] },
      properties: {
        type: 'object',
        properties: {
          supported: {
            type: 'array',
            items: {
              type: 'object',
              required: ['name'],
              additionalProperties: false,
              properties: { name: { enum: [HUMIDITY_PROPERTY] } },
            },
          },
          proactivelyReported: BOOLEAN_FLAG,
          retrievable: BOOLEAN_FLAG,
        },
      },
    },
  };
}

function humidityState() {
  return {
    type: 'object',
    required: [
      'name',
      'namespace',
      'timeOfSample',
      'uncertaintyInMilliseconds',
      'value',
    ],
    additionalProperties: false,
    properties: {
      namespace: { enum: [HUMIDITY_INTERFACE] },
      name: { enum: [HUMIDITY_PROPERTY] },
      instance: { type: 'string' },
      value: Object.assign({ type: 'number' }, HUMIDITY_PERCENT),
      timeOfSample: {
        $ref: '#/definitions/common/model.StatePropertyBase.TimeOfSample',
      },
      uncertaintyInMilliseconds: {
        $ref: '#/definitions/common/model.StatePropertyBase.UncertaintyInMilliseconds',
      },
    },
  };
}

/** Adds the interfaces above to the parsed schema, in place. */
function supplement(root) {
  root.definitions['endpoint.capabilities'].items.anyOf.push(
    humidityCapability()
  );
  root.definitions['state.properties'].items.anyOf.push(humidityState());
  return root;
}

module.exports = { supplement, HUMIDITY_INTERFACE };
