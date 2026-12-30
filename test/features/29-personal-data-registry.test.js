'use strict';
// The personal-data registry (services/personal-data.js) covers every
// store: each Mongoose model's collection and each collection named in
// src/ is declared, as a store or as holding no personal data; each store
// says how it is exported (or why not) and either how it is removed or why
// it is kept; the export carries every section the registry names.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(full);
    return e.name.endsWith('.js') ? [full] : [];
  });
}

module.exports = async (t, { fixtures, SRC }) => {
  const registry = require(path.join(SRC, 'services', 'personal-data'));
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const { exportAccountAsync } = require(path.join(SRC, 'services', 'account-export'));
  const declared = registry.declaredCollections();

  await t.test('every Mongoose model is in the registry', () => {
    // Load every model file, so a model no route has loaded yet counts too
    for (const f of fs.readdirSync(path.join(SRC, 'models')))
      if (f.endsWith('.js')) require(path.join(SRC, 'models', f));
    const missing = mongoose
      .modelNames()
      .map((name) => mongoose.model(name).collection.collectionName)
      .filter((c) => !declared.has(c));
    assert.deepEqual(missing, [], 'add these to services/personal-data.js');
  });

  await t.test('every collection named in src/ is in the registry', () => {
    const named = new Set();
    const pattern = /\bcollection(?:\(\s*|\s*:\s*)['"]([A-Za-z0-9_.-]+)['"]/g;
    for (const file of sourceFiles(SRC)) {
      for (const m of fs.readFileSync(file, 'utf8').matchAll(pattern)) named.add(m[1]);
    }
    assert.ok(named.has('usagedays') && named.has('counters'), 'the search finds collections');
    assert.deepEqual([...named].filter((c) => !declared.has(c)), []);
  });

  await t.test('each store is removed or kept, and exported or says why not', () => {
    for (const s of registry.STORES) {
      assert.ok(s.name && s.label && s.holds, s.name);
      assert.ok(Boolean(s.exported) !== Boolean(s.notExported), s.name + ': exported or notExported');
      if (s.kept) {
        assert.equal(s.stage, undefined, s.name);
        assert.equal(s.remove, undefined, s.name);
      } else {
        assert.ok(['before', 'records', 'account'].includes(s.stage), s.name);
        if (s.stage !== 'account') assert.equal(typeof s.remove, 'function', s.name);
      }
    }
    const names = registry.STORES.map((s) => s.name);
    assert.equal(new Set(names).size, names.length, 'names are unique');
  });

  await t.test('the export has every section the registry names, and what it leaves out', async () => {
    const u = await fixtures.createUser();
    const data = await exportAccountAsync({ username: u.username });
    for (const s of registry.STORES)
      for (const section of s.exported || [])
        if (section !== 'deletionWarning') assert.ok(section in data, section);
    const labels = data.notIncluded.map((n) => n.label);
    for (const s of registry.STORES.filter((x) => x.notExported || x.kept)) assert.ok(labels.includes(s.label), s.label);
    for (const o of registry.OUTSIDE) assert.ok(labels.includes(o.label), o.label);
    assert.equal(typeof data.about.notIncluded, 'string');
  });
};
