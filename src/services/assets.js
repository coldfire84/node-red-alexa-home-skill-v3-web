'use strict';
///////////////////////////////////////////////////////////////////////////
// Versioned addresses for the site's static files. asset('/static/css/
// site.css') gives '/static/css/site.css?v=<hash>', the hash of the file's
// contents, so a changed file gets a new address. Browsers and Cloudflare
// may then keep a file for a year without asking again (versioned()):
// Cloudflare keys its cache on the whole address, query included, so an
// old copy is never served for a new version. The year-long header is set
// only when the bytes sent are the bytes whose hash is v; an address without v, with another v, or with no file behind it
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

// Resolved file path (or built address) -> { mtimeMs, size, version,
// content }: content, the bytes hashed, kept for files up to KEEP_BYTES:
// worked out again when the file changes (so a running dev server sees
// edits). Keyed by the file, so other spellings of one address (such as
// /static/./css/site.css) share an entry; at most one entry per file.
const known = new Map();
const KEEP_BYTES = 1024 * 1024;

/**
 * A file's version and the bytes it was worked out from ({ version,
 * content }), given its stat, or null when it is not a file. fresh: read
 * the bytes again unless they are kept.
 */
function contentOf(file, stat, fresh = false) {
  if (!stat || !stat.isFile()) return null;
  const entry = known.get(file);
  const same = entry && entry.mtimeMs === stat.mtimeMs && entry.size === stat.size;
  if (same && (entry.content || !fresh)) return entry;
  let content;
  try {
    content = fs.readFileSync(file);
  } catch (e) {
    return null;
  }
  const next = {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    version: hash(content),
    content: content.length <= KEEP_BYTES ? content : null,
  };
  known.set(file, next);
  return { version: next.version, content };
}

function versionOfFile(file, stat) {
  const entry = contentOf(file, stat);
  return entry ? entry.version : null;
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
 * Middleware for the /static folders, before express.static: a request at
 * a file's current version is sent here, from the very bytes that were
 * hashed, and may be kept for a year (immutable). Anything else (no v,
 * another v, no such file, a dotfile, a built file) goes on to the usual
 * handlers and headers, with no year-long header.
 */
function versioned() {
  return function versionedAssets(req, res, next) {
    const v = wanted(req);
    if (!v) return next();
    let address;
    try {
      address = path.posix.normalize(decodeURIComponent(req.baseUrl + req.path));
    } catch (e) {
      return next();
    }
    // Dotfiles are not served (as express.static); built files have routes
    if (address.split('/').some((s) => s.startsWith('.')) || BUILT[address]) return next();
    const file = fileOf(address);
    if (!file) return next();
    fs.stat(file, (err, stat) => {
      if (err) return next();
      const entry = contentOf(file, stat, true);
      if (!entry || entry.version !== v || !entry.content) return next();
      res.setHeader('Cache-Control', IMMUTABLE);
      res.setHeader('Last-Modified', stat.mtime.toUTCString());
      res.type(path.extname(file) || 'application/octet-stream');
      res.send(entry.content);
    });
  };
}

/** For a built file (BUILT): the content its route sends. */
function servedBuilt(req, res, content) {
  const v = wanted(req);
  if (v && v === hash(content)) res.setHeader('Cache-Control', IMMUTABLE);
}

module.exports = { asset, versionOf, versioned, servedBuilt, IMMUTABLE, hash, known };
