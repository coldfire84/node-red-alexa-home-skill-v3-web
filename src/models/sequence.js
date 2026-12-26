'use strict';
// Numbers that increase by one for each new document (device endpointId,
// OAuth application oauth_id, topics _id), kept in the "counters" collection.
//
// Replaces the mongoose-sequence plugin, which does not work with Mongoose 9,
// and reads and writes the same counter documents it did: one
// { id: <field name>, reference_value: null, seq: <last number used> } per
// field, unique on (id, reference_value). Existing counters carry on from
// their last number; a missing counter starts at 1.
const COLLECTION = 'counters';
// Preview mode (services/preview.js) creates no index: the live app has
const preview = require('../services/preview');

/**
 * Mongoose plugin: give each new document the next number in `field`.
 * @param {import('mongoose').Schema} schema
 * @param {{ inc_field: string }} options
 */
function sequence(schema, options) {
  const field = options.inc_field;
  if (!schema.path(field)) schema.add({ [field]: Number });
  else if (schema.path(field).instance !== 'Number')
    throw new Error('Sequence field ' + field + ' must be a Number');

  schema.pre('save', async function () {
    if (!this.isNew) return;
    this.set(field, await nextValue(this.constructor.db, field));
  });
}

const indexed = new WeakMap();

// The next number for a field. One atomic update; an upsert that loses a race
// to create the counter is retried, and then finds it.
async function nextValue(connection, field) {
  const counters = connection.collection(COLLECTION);
  if (!indexed.has(connection) && preview.enabled()) {
    indexed.set(connection, Promise.resolve());
  } else if (!indexed.has(connection)) {
    indexed.set(
      connection,
      counters
        .createIndex({ id: 1, reference_value: 1 }, { unique: true })
        .catch((error) => {
          // Try again on the next allocation; do not hand out numbers
          // without the unique index
          indexed.delete(connection);
          throw error;
        })
    );
  }
  await indexed.get(connection);
  for (let attempt = 0; ; attempt++) {
    try {
      const counter = await counters.findOneAndUpdate(
        { id: field, reference_value: null },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' }
      );
      return counter.seq;
    } catch (e) {
      if (e && e.code === 11000 && attempt < 3) continue;
      throw e;
    }
  }
}

module.exports = sequence;
module.exports.nextValue = nextValue;
