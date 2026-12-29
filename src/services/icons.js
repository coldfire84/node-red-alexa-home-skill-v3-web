'use strict';
///////////////////////////////////////////////////////////////////////////
// Icons: Phosphor Icons (regular weight, MIT License), served from this
// site as one sprite (interfaces/static/icons.svg) and drawn with <use>, so
// an icon takes the text colour and costs no request after the first.
// Hidden from screen readers: the text next to an icon names it.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SPRITE = path.join(__dirname, '..', 'interfaces', 'static', 'icons.svg');
const SPRITE_TEXT = fs.readFileSync(SPRITE, 'utf8');

// The sprite's address carries a hash of its contents. Browsers and
// Cloudflare may keep an .svg file for a long time, so a sprite with a new
// icon needs a new address: at an unchanged one, a kept copy without that
// icon draws nothing where it should be.
const VERSION = crypto.createHash('sha256').update(SPRITE_TEXT).digest('hex').slice(0, 12);
const URL = '/static/icons.svg?v=' + VERSION;

// The icons in the sprite
const NAMES = new Set(
  [...SPRITE_TEXT.matchAll(/<symbol id="i-([a-z0-9-]+)"/g)].map((m) => m[1])
);

// Names the site used before (Primer Octicons), for the views and help
// articles that still name an icon that way
const ALIASES = {
  'device-desktop': 'desktop',
  globe: 'globe-simple',
  'chevron-down': 'caret-down',
  'chevron-right': 'caret-right',
  gear: 'gear-six',
  person: 'user-circle',
  rocket: 'rocket-launch',
  'light-bulb': 'lightbulb',
  workflow: 'flow-arrow',
  tools: 'lifebuoy',
  book: 'book-open',
  telescope: 'wrench',
  'comment-discussion': 'chat-circle-text',
  comment: 'chat-circle',
  server: 'hard-drives',
  alert: 'warning-circle',
  'check-circle-fill': 'check-circle',
  history: 'clock-counter-clockwise',
  file: 'printer',
  download: 'download-simple',
  search: 'magnifying-glass',
  'list-unordered': 'list-bullets',
  'mark-github': 'github-logo',
  link: 'link-simple',
  flame: 'fire',
  sliders: 'sliders-horizontal',
  shield: 'shield-check',
  checklist: 'list-checks',
  'repo-forked': 'git-fork',
};

/** The sprite's name for an icon (its own name or a former one). */
function iconName(name) {
  const n = ALIASES[name] || name;
  return NAMES.has(n) ? n : 'info';
}

/** An icon, inline; extra classes (ic-sm, ic-lg) size it. */
function icon(name, extra) {
  return (
    '<svg class="ic' + (extra ? ' ' + extra : '') + '" aria-hidden="true" focusable="false">' +
    '<use href="' + URL + '#i-' + iconName(name) + '"></use></svg>'
  );
}

module.exports = { icon, iconName, NAMES, ALIASES, URL, VERSION };
