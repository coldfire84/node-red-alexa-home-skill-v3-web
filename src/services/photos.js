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
  hero: {
    version: 'v2', widths: [640, 800, 1280, 1920, 2560], jpeg: [800, 1280], width: 2560, height: 1707,
    // Tall windows (phones and tablets held upright) get a 3:4 crop of the
    // same photo: the wide one, cropped to fill a tall window, would be drawn
    // far wider than the window and fetched at that width. Drawn at the
    // window's width, or 3/4 of the photo's height (100vh less the 80px peek)
    // when that is wider (cover). 4/5 is the CSS --hero-pos break as well
    tall: {
      version: 'v2-portrait', widths: [640, 960, 1280], jpeg: [640, 960], width: 1280, height: 1707,
      media: '(max-aspect-ratio: 4/5)', sizes: 'max(100vw, calc(75vh - 60px))',
    },
  },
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
function photoUrl(name, width, format, version = PHOTOS[name].version) {
  return DIR + name + '-' + version + '-' + width + '.' + format;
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
  const set = (format, widths, version) =>
    widths.map((w) => photoUrl(name, w, format, version) + ' ' + w + 'w').join(', ');
  const fallback = p.jpeg[p.jpeg.length - 1];
  const n = p.tall;
  const tall = n
    ? ['avif', 'webp', 'jpeg'].map((type) =>
        '<source media="' + n.media + '" type="image/' + type + '" srcset="' +
        set(type === 'jpeg' ? 'jpg' : type, type === 'jpeg' ? n.jpeg : n.widths, n.version) +
        '" sizes="' + n.sizes + '" width="' + n.width + '" height="' + n.height + '">').join('')
    : '';
  return (
    '<picture>' + tall +
    '<source type="image/avif" srcset="' + set('avif', p.widths) + '" sizes="' + sizes + '">' +
    '<source type="image/webp" srcset="' + set('webp', p.widths) + '" sizes="' + sizes + '">' +
    '<img src="' + photoUrl(name, fallback, 'jpg') + '" srcset="' + set('jpg', p.jpeg) + '" sizes="' + sizes + '"' +
    ' width="' + p.width + '" height="' + p.height + '" alt="' + escapeAttr(alt) + '"' +
    (eager ? ' fetchpriority="high"' : ' loading="lazy"') +
    ' decoding="async"></picture>'
  );
}

/**
 * A preload link for a page's largest photo, so the browser fetches it with
 * the page's first requests: the AVIF set (browsers without AVIF ignore it
 * and take the picture element's next source).
 */
function preload(name, sizes) {
  const p = PHOTOS[name];
  const link = (widths, version, sz, media) =>
    '<link rel="preload" as="image" type="image/avif" imagesrcset="' +
    widths.map((w) => photoUrl(name, w, 'avif', version) + ' ' + w + 'w').join(', ') +
    '" imagesizes="' + sz + '"' + (media ? ' media="' + media + '"' : '') + ' fetchpriority="high">';
  if (!p.tall) return link(p.widths, p.version, sizes);
  // One link per crop, each only where its crop is drawn
  return link(p.tall.widths, p.tall.version, p.tall.sizes, p.tall.media) +
    link(p.widths, p.version, sizes, 'not all and ' + p.tall.media);
}

// The landing photo fills the first screen less an 80px peek: drawn at the
// window's width, or at 3/2 of its height when that is wider (cover)
const HERO_SIZES = 'max(100vw, calc(150vh - 120px))';

module.exports = { photo, photoUrl, preload, PHOTOS, HERO_SIZES };
