'use strict';
///////////////////////////////////////////////////////////////////////////
// Versioned addresses for the site's static files. asset('/static/css/
// site.css') gives '/static/css/site.css?v=<hash>', the hash of the file's
// contents, so a changed file gets a new address. Browsers and Cloudflare
// may then keep a file for a year without asking again (served()):
// Cloudflare keys its cache on the whole address, query included, so an
// old copy is never served for a new version. The year-long header is set
// only as the file is sent, and only when v is the hash of that file as it
// is then; an address without v, with another v, or with no file behind it
// (a 404 or an error) gets the usual headers (max-age=0, or none).
//
// Fonts and photos are not versioned here: site.css names the fonts, and
// both get a new file name when they change (create-app.js keeps fonts for
// 30 days and photos for 7).
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const STATIC = path.join(__dirname, '..', 'interfaces', 'static');
const YEAR = 365 * 24 * 60 * 60;
const IMMUTABLE = 'public, max-age=' + YEAR + ', immutable';

// The folders behind each address prefix, the most specific first (the
// same as create-app.js serves)
const ROOTS = [
  ['/static/vendor/bootstrap/', () => path.join(path.dirname(require.resolve('bootstrap/package.json')), 'dist')],
  ['/static/vendor/jquery/', () => path.dirname(require.resolve('jquery'))],
  ['/static/', () => STATIC],
];

// Files the app builds instead of reading from a folder
const BUILT = {
  '/static/js/device-rules.js': () => require('./device-rules-browser').browserSource(),
};

const HASH_LENGTH = 12;
function hash(content) {
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, HASH_LENGTH);
}

/** The file behind a /static address, or null (outside its folder, or none). */
function fileOf(address) {
  for (const [prefix, root] of ROOTS) {
    if (!address.startsWith(prefix)) continue;
    const base = root();
    const file = path.resolve(base, '.' + path.posix.normalize('/' + address.slice(prefix.length)));
    if (file !== base && !file.startsWith(base + path.sep)) return null;
    return file;
  }
  return null;
}

// Resolved file path (or built address) -> { mtimeMs, size, version }:
// worked out again when the file changes (so a running dev server sees
// edits). Keyed by the file, so other spellings of one address (such as
// /static/./css/site.css) share an entry; at most one entry per file.
const known = new Map();

/** The version of a file, given its stat, or null when it is not a file. */
function versionOfFile(file, stat) {
  if (!stat || !stat.isFile()) return null;
  const entry = known.get(file);
  if (entry && entry.mtimeMs === stat.mtimeMs && entry.size === stat.size) return entry.version;
  let content;
  try {
    content = fs.readFileSync(file);
  } catch (e) {
    return null;
  }
  const version = hash(content);
  known.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, version });
  return version;
}

/** The current version of a /static address, or null when there is no such file. */
function versionOf(address) {
  if (typeof address !== 'string') return null;
  if (BUILT[address]) {
    let entry = known.get(address);
    if (!entry) {
      entry = { version: hash(BUILT[address]()) };
      known.set(address, entry);
    }
    return entry.version;
  }
  const file = fileOf(address);
  if (!file) return null;
  let stat;
  try {
    stat = fs.statSync(file);
  } catch (e) {
    return null;
  }
  return versionOfFile(file, stat);
}

/**
 * The address of a static file with its version, for the views. An address
 * with no file behind it is given back as it is.
 */
function asset(address) {
  const version = versionOf(address);
  return version ? address + '?v=' + version : address;
}

// A GET or HEAD request's v, or null
function wanted(req) {
  if (!req || (req.method !== 'GET' && req.method !== 'HEAD')) return null;
  const v = req.query && req.query.v;
  return typeof v === 'string' && v ? v : null;
}

/**
 * setHeaders for express.static: called as it sends a file, with the file
 * and its stat. A request whose v is that file's version may keep it for a
 * year and never check again; anything else keeps the usual headers.
 */
function served(res, file, stat) {
  const v = wanted(res.req);
  if (v && v === versionOfFile(file, stat)) res.setHeader('Cache-Control', IMMUTABLE);
}

/** For a built file (BUILT), as its route sends it. */
function servedBuilt(req, res, address) {
  const v = wanted(req);
  if (v && v === versionOf(address)) res.setHeader('Cache-Control', IMMUTABLE);
}

module.exports = { asset, versionOf, served, servedBuilt, IMMUTABLE, hash, known };
