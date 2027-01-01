'use strict';
// Amazon's Alexa Smart Home message schema, as the oracle for every Alexa
// message this service builds. The file is vendored byte for byte, with its
// licence (Amazon Software License) and source, in
// test/specs/vendor/alexa-smarthome (README.md there): alexa/
// alexa-smarthome validation_schemas/alexa_smart_home_message_schema.json at
// commit d592bcfa2576eefe8dc3d29efc33142f276698ad. The SHA-256 is checked
// against source.json before use.
//
// A message is checked against the schema branch for its header namespace
// and name, which keeps errors readable.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Ajv = require('ajv-draft-04');
const addFormats = require('ajv-formats');
const { supplement } = require('./alexa-schema-supplement');

const VENDOR = path.join(__dirname, 'vendor', 'alexa-smarthome');
const SCHEMA_FILE = path.join(VENDOR, 'alexa_smart_home_message_schema.json');

function enumAt(node, keys) {
  let current = node;
  for (const key of keys)
    current = current && current.properties && current.properties[key];
  return ((current && current.enum) || []).filter((v) => typeof v === 'string');
}

function indexMessages(root) {
  const index = new Map();
  (root.oneOf || []).forEach((branch, i) => {
    const leaves = branch.oneOf || [branch];
    leaves.forEach((leaf, j) => {
      const pointer = branch.oneOf
        ? '/oneOf/' + i + '/oneOf/' + j
        : '/oneOf/' + i;
      for (const namespace of enumAt(leaf, ['event', 'header', 'namespace'])) {
        for (const name of enumAt(leaf, ['event', 'header', 'name'])) {
          const key = namespace + '/' + name;
          if (!index.has(key)) index.set(key, pointer);
        }
      }
    });
  });
  return index;
}

let loaded;
function load() {
  if (loaded) return loaded;
  const source = JSON.parse(
    fs.readFileSync(path.join(VENDOR, 'source.json'), 'utf8')
  );
  const bytes = fs.readFileSync(SCHEMA_FILE);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  // Interfaces newer than the pinned schema (alexa-schema-supplement.js)
  const root = supplement(JSON.parse(bytes.toString('utf8')));
  const ajv = new Ajv({
    allErrors: true,
    strict: false,
    // The schema's patterns use escapes (such as \_) that are invalid with
    // the u flag; compile them without it
    code: {
      regExp: Object.assign(
        (pattern, flags) => new RegExp(pattern, flags.replace('u', '')),
        { code: 'RegExp' }
      ),
    },
  });
  addFormats(ajv);
  for (const format of ['double', 'int32']) ajv.addFormat(format, true);
  ajv.addSchema(root, 'alexa');
  const compiled = new Map();
  loaded = {
    source,
    sha256,
    root,
    ajv,
    compiled,
    messages: indexMessages(root),
  };
  return loaded;
}

/** The pinned commit, the expected and the actual SHA-256 of the file. */
function provenance() {
  const { source, sha256 } = load();
  return { source, sha256 };
}

/** Whether the schema defines a message type. */
function defines(namespace, name) {
  return load().messages.has(namespace + '/' + name);
}

/**
 * Errors for one message, as readable strings (path and message); empty
 * when the schema accepts it. Throws for a message type the schema does
 * not define.
 */
function validate(message) {
  const { ajv, compiled, messages } = load();
  const header = (message && message.event && message.event.header) || {};
  const key = header.namespace + '/' + header.name;
  const pointer = messages.get(key);
  if (!pointer) throw new Error('the schema defines no message ' + key);
  let check = compiled.get(pointer);
  if (!check) {
    check = ajv.compile({ $ref: 'alexa#' + pointer });
    compiled.set(pointer, check);
  }
  // Validate what would be sent: JSON, without undefined values
  if (check(JSON.parse(JSON.stringify(message)))) return [];
  const seen = new Set();
  return (check.errors || [])
    .filter((e) => !['oneOf', 'anyOf', 'if'].includes(e.keyword))
    .map(
      (e) =>
        (e.instancePath || '/') +
        ' ' +
        e.message +
        (e.params && e.params.allowedValues
          ? ' ' + JSON.stringify(e.params.allowedValues).slice(0, 120)
          : '')
    )
    .filter((line) => !seen.has(line) && seen.add(line));
}

module.exports = { validate, defines, provenance, SCHEMA_FILE };
