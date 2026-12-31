'use strict';
///////////////////////////////////////////////////////////////////////////
// Help articles: Markdown files in src/content/help/<language>/<section>/
// <slug>.md, read and rendered once at start-up and kept in memory.
//
// - English (en) holds every article. Another language holds translations
//   of some of them; a page asks for an article in its language and falls
//   back to the same language's other variant (es-MX and es-ES, pt-PT and
//   pt-BR), then to English (the page then says the article is in English).
// - Front matter (between --- lines, "key: value"): title, summary, order,
//   step (a step number shown in Get started), contexts and related (comma
//   separated), revision (English) or source (a translation: the English
//   revision it was made from).
// - Markdown is rendered by markdown-it with raw HTML turned off, then the
//   result is sanitised with an allow-list (sanitize-html), although the
//   content comes from this repository. Code blocks in JavaScript, JSON,
//   shell or YAML are highlighted on the server (code-highlight.js) with
//   class names only. A few fenced blocks have meanings
//   of their own: note, tip, warning and check (callouts), diagram, say
//   (phrases to say), and flow <id> (a Node-RED flow from flows/<id>.json,
//   drawn and offered for copying when the page is shown). An empty sources
//   block stands for the picture of where devices come from, the same
//   partial as on the landing page.
// - [[username]] and [[device]] mark where a signed-in person's own
//   username and device name go (filled in per request, escaped); signed
//   out, the username is left out and the device is an example name. A
//   device name goes in only when the device suits the article: one the
//   article's first flow is for, with every interface its "device" front
//   matter lists; an article with neither keeps its example name.
///////////////////////////////////////////////////////////////////////////
const fs = require('fs');
const path = require('path');
const MarkdownIt = require('markdown-it');
const sanitizeHtml = require('sanitize-html');
const { icon } = require('./icons');
const { asset } = require('./assets');
const { highlight } = require('./code-highlight');
const i18n = require('./i18n');

const CONTENT_DIR = path.join(__dirname, '..', 'content', 'help');
const FLOWS_DIR = path.join(CONTENT_DIR, 'flows');
const SOURCE = 'en';

// The sections, in the order the help lists them, with their icons
const SECTIONS = [
  { id: 'start', icon: 'rocket' },
  { id: 'devices', icon: 'light-bulb' },
  { id: 'recipes', icon: 'workflow' },
  { id: 'state', icon: 'pulse' },
  { id: 'troubleshoot', icon: 'tools' },
  { id: 'reference', icon: 'book' },
  { id: 'account', icon: 'gear' },
  { id: 'guides', icon: 'telescope' },
];
const SECTION_IDS = SECTIONS.map((s) => s.id);

// Icons an article may name (diagram lines, callouts)
const ICONS = {
  voice: 'comment-discussion',
  cloud: 'cloud',
  server: 'server',
  workflow: 'workflow',
  'light-bulb': 'light-bulb',
  plug: 'plug',
  info: 'info',
  tip: 'light-bulb',
  alert: 'alert',
  check: 'check-circle',
  say: 'comment',
  device: 'device-mobile',
  gear: 'gear',
  house: 'house-simple',
  broker: 'broadcast',
};
const CALLOUTS = { note: 'info', tip: 'tip', warning: 'alert', check: 'check' };
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ACCENTS = /[\u{300}-\u{36f}]/gu;

/** Front matter and body of one Markdown file. */
function parseFile(text) {
  const meta = {};
  let body = text.replace(/^\u{FEFF}/u, '').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(body);
  if (m) {
    for (const line of m[1].split('\n')) {
      const i = line.indexOf(':');
      if (i < 1) continue;
      // A value may be in double quotes (for a title with a colon)
      meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"(.*)"$/, '$1');
    }
    body = body.slice(m[0].length);
  }
  return { meta, body };
}

const list = (value) =>
  String(value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);

// A heading's id: {#id} at its end, else made from its text
function slugify(text) {
  return (
    String(text)
      .normalize('NFKD')
      .replace(ACCENTS, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'section'
  );
}

const HEADING_ID = /\s*\{#([A-Za-z][A-Za-z0-9-]*)\}\s*$/;

function markdown() {
  // Code blocks in a language code-highlight.js knows get highlighting
  // spans (escaped by highlight.js); others are escaped by markdown-it
  const md = new MarkdownIt({ html: false, linkify: false, typographer: false, highlight: (code, lang) => highlight(code, lang) });
  // Heading ids, and the headings for "On this page"
  md.core.ruler.push('heading_ids', (state) => {
    const used = new Set();
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type !== 'heading_open') continue;
      const inline = tokens[i + 1];
      let id;
      const m = HEADING_ID.exec(inline.content);
      if (m) {
        id = m[1];
        inline.content = inline.content.slice(0, m.index);
        const last = inline.children[inline.children.length - 1];
        if (last && last.type === 'text') last.content = last.content.replace(HEADING_ID, '');
      } else {
        id = slugify(inline.content);
      }
      let unique = id;
      for (let n = 2; used.has(unique); n++) unique = id + '-' + n;
      used.add(unique);
      tokens[i].attrSet('id', unique);
      if (state.env && state.env.toc && (tokens[i].tag === 'h2' || tokens[i].tag === 'h3')) {
        state.env.toc.push({ id: unique, level: Number(tokens[i].tag[1]), text: inline.content.trim() });
      }
    }
  });
  const fence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const [kind, arg] = token.info.trim().split(/\s+/);
    if (CALLOUTS[kind]) {
      const label = env.t('help.callout.' + kind);
      // The callout's own text: no headings in "On this page"
      const inner = Object.assign({}, env, { toc: undefined });
      // Straight after a heading that already says the same ("Check it
      // worked"), the label is left out rather than repeated
      const before = tokens[idx - 1] && tokens[idx - 1].type === 'heading_close' ? tokens[idx - 2] : undefined;
      const repeats = before && before.content.trim().toLowerCase() === String(label).trim().toLowerCase();
      return (
        '<div class="help-callout help-callout-' + kind + '"><span class="help-icon" data-icon="' + CALLOUTS[kind] + '"></span>' +
        '<div class="help-callout-body">' + (repeats ? '' : '<p class="help-callout-label">' + escapeHtml(label) + '</p>') +
        md.render(token.content, inner) + '</div></div>\n'
      );
    }
    if (kind === 'diagram') {
      const items = token.content
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => {
          // Split on the bars between the parts, not those inside [[device|Name]]
          const [icon, label, text] = line.split(/\|(?![^[\]]*\]\])/).map((s) => s.trim());
          return (
            '<li><span class="help-icon" data-icon="' + (ICONS[icon] ? icon : 'gear') + '"></span>' +
            '<strong>' + md.renderInline(label || '', env) + '</strong><span>' + md.renderInline(text || '', env) + '</span></li>'
          );
        });
      return '<ol class="help-diagram">' + items.join('') + '</ol>\n';
    }
    if (kind === 'say') {
      const items = token.content
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => '<li><span class="help-icon" data-icon="say"></span><span>' + md.renderInline(line, env) + '</span></li>');
      return '<ul class="help-say">' + items.join('') + '</ul>\n';
    }
    if (kind === 'sources') {
      // Where devices come from: the same flow picture as the landing page,
      // filled in by the article view
      return '<div class="help-sources"></div>\n';
    }
    if (kind === 'flow') {
      if (!SLUG.test(arg || '')) throw new Error('A flow block needs a flow name: ' + token.info);
      if (env.flows) env.flows.push(arg);
      return '<div class="help-flow" data-flow="' + arg + '"></div>\n';
    }
    return fence(tokens, idx, options, env, self);
  };
  return md;
}

// What the rendered HTML may hold: the elements Markdown produces, the
// help's own blocks, and nothing that runs (no scripts, styles, handlers,
// frames or forms). Images come from this site's help folder only.
const IMAGE = /^\/static\/help\/[a-z0-9-]+\.(webp|png|jpg|svg|gif)$/;
const SANITIZE = {
  allowedTags: ['h2', 'h3', 'h4', 'p', 'ul', 'ol', 'li', 'a', 'strong', 'em', 'code', 'pre', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'img', 'hr', 'br', 'div', 'span', 's'],
  allowedAttributes: {
    a: ['href', 'title'],
    img: ['src', 'alt', 'title'],
    h2: ['id'],
    h3: ['id'],
    h4: ['id'],
    div: ['class', 'data-flow'],
    span: ['class', 'data-icon'],
    ol: ['class', 'start'],
    ul: ['class'],
    p: ['class'],
    code: ['class'],
    th: ['style'],
    td: ['style'],
  },
  allowedStyles: { th: { 'text-align': [/^(left|right|center)$/] }, td: { 'text-align': [/^(left|right|center)$/] } },
  allowedClasses: {
    div: ['help-callout', 'help-callout-note', 'help-callout-tip', 'help-callout-warning', 'help-callout-check', 'help-callout-body', 'help-flow', 'help-sources'],
    // help-icon, and highlight.js's token classes (hljs-string, and a
    // second class such as function_ on some)
    span: ['help-icon', /^hljs-[a-z_]+$/, /^[a-z]+_$/],
    ol: ['help-diagram'],
    ul: ['help-say'],
    p: ['help-callout-label'],
    code: [/^language-[a-z0-9-]+$/],
  },
  allowedSchemes: ['https', 'http', 'mailto'],
  allowedSchemesByTag: { img: [] },
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  exclusiveFilter: (frame) => frame.tag === 'img' && !IMAGE.test(frame.attribs.src || ''),
};

function sanitize(html) {
  return sanitizeHtml(html, SANITIZE);
}

// After sanitising: icons drawn, placeholders for personal text, images
// loaded lazily, tables that scroll on narrow screens, links to other sites
// marked
function finish(html, exampleDevice) {
  return html
    .replace(/<span class="help-icon" data-icon="([a-z-]+)"><\/span>/g, (m, name) =>
      ICONS[name] ? '<span class="help-icon">' + icon(ICONS[name]) + '</span>' : ''
    )
    // Help images at their version (services/assets.js)
    .replace(/<img src="([^"]*)"/g, (m, src) => '<img loading="lazy" decoding="async" src="' + asset(src) + '"')
    .replace(/<table>/g, '<div class="help-table"><table class="table">')
    .replace(/<\/table>/g, '</table></div>')
    .replace(/<a href="(https?:\/\/[^"]+)"/g, '<a href="$1" class="help-external" rel="noopener"')
    .replace(/\[\[username\]\]/g, '<span class="help-you" data-you="username"></span>')
    // [[topic]]: the MQTT topic in the article's flow, from the chosen device
    .replace(/\[\[topic\]\]/g, '<code class="help-you" data-you="topic"></code>')
    // [[device]], or [[device|Hall Thermostat]] where the usual example
    // name would read oddly
    .replace(/\[\[device(?:\|([^\]<>]{1,40}))?\]\]/g, (m, name) => '<span class="help-you" data-you="device">' + escapeHtml(name || exampleDevice) + '</span>');
}

const ENTITIES = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
// Plain text of rendered HTML, for search
function plainText(html) {
  return sanitizeHtml(html.replace(/<\/(p|li|h2|h3|h4|td|th|pre|strong)>(?=<span)|<\/(p|li|h2|h3|h4|td|th|pre)>/g, '$& '), { allowedTags: [], allowedAttributes: {} })
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m])
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (m, n) => String.fromCodePoint(n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

function readDir(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return [];
  }
}

/** One article from its file, rendered. */
function readArticle(md, lang, section, slug, file) {
  const { meta, body } = parseFile(fs.readFileSync(file, 'utf8'));
  const { t } = i18n.translator(lang);
  const env = { toc: [], flows: [], t };
  const html = finish(sanitize(md.render(body, env)), t('help.exampleDevice'));
  return {
    lang,
    section,
    slug,
    url: '/help/' + section + '/' + slug,
    title: meta.title || slug,
    summary: meta.summary || '',
    order: Number(meta.order) || 999,
    step: meta.step ? Number(meta.step) : undefined,
    contexts: list(meta.contexts),
    related: list(meta.related),
    // The interfaces a device needs before its name replaces the example
    // name in the text (all of them; English front matter)
    device: list(meta.device),
    revision: meta.revision ? Number(meta.revision) : undefined,
    source: meta.source ? Number(meta.source) : undefined,
    html,
    toc: env.toc.filter((h) => h.level === 2),
    flows: env.flows,
    text: plainText(html),
  };
}

/** Every flow in flows/: { id: { id, name, match, nodes } }. */
function readFlows() {
  const flows = {};
  for (const entry of readDir(FLOWS_DIR)) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const id = entry.name.slice(0, -5);
    const data = JSON.parse(fs.readFileSync(path.join(FLOWS_DIR, entry.name), 'utf8'));
    // personal: false for a flow with several devices (not set up for one)
    // topic: the example MQTT topic its nodes use, replaced by one made from
    // the chosen device's name
    flows[id] = { id, name: data.name, match: data.match || [], personal: data.personal !== false, topic: data.topic, nodes: data.nodes };
  }
  return flows;
}

let store;
/** Read and render everything (once). */
function load() {
  if (store) return store;
  const md = markdown();
  const byLang = {};
  const languages = [SOURCE].concat(
    readDir(CONTENT_DIR)
      .filter((e) => e.isDirectory() && e.name !== SOURCE && i18n.supported(e.name) === e.name)
      .map((e) => e.name)
  );
  for (const lang of languages) {
    byLang[lang] = {};
    for (const sectionEntry of readDir(path.join(CONTENT_DIR, lang))) {
      const section = sectionEntry.name;
      if (!sectionEntry.isDirectory() || !SECTION_IDS.includes(section)) continue;
      for (const fileEntry of readDir(path.join(CONTENT_DIR, lang, section))) {
        if (!fileEntry.isFile() || !fileEntry.name.endsWith('.md')) continue;
        const slug = fileEntry.name.slice(0, -3);
        const key = section + '/' + slug;
        // Only articles English has (a translation of nothing is ignored)
        if (!SLUG.test(slug) || (lang !== SOURCE && !byLang[SOURCE][key])) continue;
        byLang[lang][key] = readArticle(md, lang, section, slug, path.join(CONTENT_DIR, lang, section, fileEntry.name));
      }
    }
  }
  const english = byLang[SOURCE];
  const sections = SECTIONS.map((s) => ({
    id: s.id,
    icon: s.icon,
    keys: Object.keys(english)
      .filter((k) => english[k].section === s.id)
      .sort((a, b) => english[a].order - english[b].order || a.localeCompare(b)),
  }));
  store = { byLang, english, sections, flows: readFlows(), indexes: new Map() };
  return store;
}

// The languages to look in, in order, for a page in this language: the
// language itself, its other variants, then English
function chain(locale) {
  const code = i18n.supported(locale) || SOURCE;
  const base = code.split('-')[0];
  const siblings = i18n.LANGUAGES.map((l) => l.code).filter((c) => c !== code && c.split('-')[0] === base);
  return [code, ...siblings, SOURCE].filter((c, i, all) => all.indexOf(c) === i);
}

/**
 * The article for a page in this language: { article, english, fallback },
 * fallback true when it is shown in English on a page in another language;
 * undefined when there is no such article.
 */
function article(locale, section, slug) {
  const s = load();
  const key = section + '/' + slug;
  if (!s.english[key]) return undefined;
  const code = i18n.supported(locale) || SOURCE;
  for (const lang of chain(code)) {
    const found = s.byLang[lang] && s.byLang[lang][key];
    if (found) return { article: found, english: s.english[key], fallback: lang === SOURCE && code.split('-')[0] !== SOURCE };
  }
  return undefined;
}

/** Sections with their articles, for a page in this language. */
function sections(locale) {
  const s = load();
  return s.sections.map((section) => ({
    id: section.id,
    icon: section.icon,
    articles: section.keys.map((key) => {
      const [sec, slug] = key.split('/');
      const found = article(locale, sec, slug);
      return Object.assign({}, found.article, { fallback: found.fallback });
    }),
  }));
}

/** Is there a help page (and the anchor in it) at this address? */
function exists(url) {
  const m = /^\/help(?:\/([a-z]+)(?:\/([a-z0-9-]+))?)?\/?(?:#([A-Za-z][A-Za-z0-9-]*))?$/.exec(url);
  if (!m) return false;
  const s = load();
  if (!m[1]) return !m[3];
  if (!SECTION_IDS.includes(m[1])) return false;
  if (!m[2]) return !m[3] && s.sections.find((x) => x.id === m[1]).keys.length > 0;
  const a = s.english[m[1] + '/' + m[2]];
  if (!a) return false;
  return !m[3] || a.html.includes(' id="' + m[3] + '"');
}

/** The search index for a page in this language (built once). */
function searchIndex(locale) {
  const s = load();
  const code = i18n.supported(locale) || SOURCE;
  if (s.indexes.has(code)) return s.indexes.get(code);
  const { t } = i18n.translator(code);
  const entries = [];
  for (const section of sections(code)) {
    for (const a of section.articles) {
      const english = s.english[a.section + '/' + a.slug];
      entries.push({
        u: a.url,
        t: a.title,
        s: a.summary,
        c: t('help.sections.' + section.id + '.title'),
        h: a.toc.map((h) => h.text).join(' · '),
        // English words also find a translated article (Node-RED labels and
        // error messages stay in English)
        e: a.lang === SOURCE ? '' : [english.title, english.summary].concat(english.toc.map((h) => h.text)).join(' · '),
        b: a.text.slice(0, 4000),
        l: a.lang,
      });
    }
  }
  s.indexes.set(code, entries);
  return entries;
}

function flow(id) {
  // Only the flows themselves, never an inherited property such as "constructor"
  const flows = load().flows;
  return Object.prototype.hasOwnProperty.call(flows, id) ? flows[id] : undefined;
}

module.exports = {
  CONTENT_DIR,
  FLOWS_DIR,
  SECTIONS,
  SECTION_IDS,
  SANITIZE,
  ICONS,
  // For tests: the Markdown renderer and the sanitiser articles go through
  markdown,
  sanitize,
  load,
  chain,
  article,
  sections,
  exists,
  searchIndex,
  flow,
  parseFile,
  sanitize,
  markdown,
  plainText,
};
