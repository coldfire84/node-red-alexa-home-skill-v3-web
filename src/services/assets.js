'use strict';
///////////////////////////////////////////////////////////////////////////
// Versioned addresses for the site's static files. asset('/static/css/
// site.css') gives '/static/css/site.css?v=<hash>', the hash of the file's
// contents, so a changed file gets a new address. Browsers and Cloudflare
// may then keep a file for a year without asking again (cacheHeaders):
// Cloudflare keys its cache on the whole address, query included, so an
// old copy is never served for a new version. An address without v, or
// with a v that is not the file's current one, is checked on each visit
// as before (max-age=0).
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

// address -> { mtimeMs, size, version }: worked out again when the file
// changes (so a running dev server sees edits)
const known = new Map();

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
  if (!stat.isFile()) return null;
  const entry = known.get(address);
  if (entry && entry.mtimeMs === stat.mtimeMs && entry.size === stat.size) return entry.version;
  const version = hash(fs.readFileSync(file));
  known.set(address, { mtimeMs: stat.mtimeMs, size: stat.size, version });
  return version;
}

/**
 * The address of a static file with its version, for the views. An address
 * with no file behind it is given back as it is.
 */
function asset(address) {
  const version = versionOf(address);
  return version ? address + '?v=' + version : address;
}

/**
 * Middleware for /static: a request for a file at its current version may
 * be kept for a year and never checked again. Anything else is left to the
 * usual headers.
 */
function cacheHeaders() {
  return function versionedAssets(req, res, next) {
    if ((req.method === 'GET' || req.method === 'HEAD') && typeof req.query.v === 'string') {
      const address = req.baseUrl + req.path;
      if (req.query.v === versionOf(address)) res.setHeader('Cache-Control', IMMUTABLE);
    }
    next();
  };
}

module.exports = { asset, versionOf, cacheHeaders, IMMUTABLE, hash };
