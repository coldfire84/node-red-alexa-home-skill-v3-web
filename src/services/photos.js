'use strict';
///////////////////////////////////////////////////////////////////////////
// The site's photos (static/images/photos, credited in content/image-credits.json)
///////////////////////////////////////////////////////////////////////////
// Each photo is served in AVIF and WebP at several widths, with a JPEG
// fallback. Photos are cached for 7 days (server/create-app.js), so a file
// whose content changes gets a new name: the version is part of every file
// name, <name>-<version>-<width>.<format>.
const DIR = '/static/images/photos/';
const STANDARD = { version: 'v2', widths: [640, 800, 1200], jpeg: [800, 1200] };
// width and height: the largest file's, for the img element's aspect ratio
const PHOTOS = {
  hero: { version: 'v2', widths: [640, 800, 1280, 1920, 2560], jpeg: [800, 1280], width: 2560, height: 1707 },
  blinds: Object.assign({ width: 1200, height: 1800 }, STANDARD),
  kitchen: Object.assign({ width: 1200, height: 1800 }, STANDARD),
  evening: Object.assign({ width: 1200, height: 1800 }, STANDARD),
  heating: Object.assign({ width: 1200, height: 798 }, STANDARD),
  door: Object.assign({ width: 1200, height: 800 }, STANDARD),
  hall: Object.assign({ width: 1200, height: 1800 }, STANDARD),
  radiator: Object.assign({ width: 1200, height: 1800 }, STANDARD),
  'bedside-lamp': Object.assign({ width: 1200, height: 1600 }, STANDARD),
};

const escapeAttr = (text) =>
  String(text).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');

/** A photo file's address. */
function photoUrl(name, width, format) {
  const p = PHOTOS[name];
  return DIR + name + '-' + p.version + '-' + width + '.' + format;
}

/**
 * The picture element for a photo. sizes: the width the photo is drawn at
 * (the srcset sizes attribute). alt: its text alternative ('' for a
 * decorative photo). eager: above the fold (the largest image of the page),
 * loaded first; every other photo is loaded lazily.
 */
function photo(name, { sizes, alt = '', eager = false }) {
  const p = PHOTOS[name];
  if (!p) throw new Error('No such photo: ' + name);
  const set = (format, widths) =>
    widths.map((w) => photoUrl(name, w, format) + ' ' + w + 'w').join(', ');
  const fallback = p.jpeg[p.jpeg.length - 1];
  return (
    '<picture>' +
    '<source type="image/avif" srcset="' + set('avif', p.widths) + '" sizes="' + sizes + '">' +
    '<source type="image/webp" srcset="' + set('webp', p.widths) + '" sizes="' + sizes + '">' +
    '<img src="' + photoUrl(name, fallback, 'jpg') + '" srcset="' + set('jpg', p.jpeg) + '" sizes="' + sizes + '"' +
    ' width="' + p.width + '" height="' + p.height + '" alt="' + escapeAttr(alt) + '"' +
    (eager ? ' fetchpriority="high"' : ' loading="lazy"') +
    ' decoding="async"></picture>'
  );
}

module.exports = { photo, photoUrl, PHOTOS };
