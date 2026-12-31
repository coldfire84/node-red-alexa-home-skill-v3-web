'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Help (/help): articles from src/content/help (services/help.js) in the
// site's layout, language and theme. Public pages; a signed-in person also
// sees their own username and device names in the examples, and flows set
// up for their devices (rendered for that request only, escaped, never
// cached or indexed).
///////////////////////////////////////////////////////////////////////////
const express = require('express');
const router = express.Router();
const help = require('../services/help');
const { picture, describe } = require('../services/flow-picture');
const { highlight } = require('../services/code-highlight');
const helpSearch = require('../interfaces/static/js/help-search');
const Devices = require('../models/devices');
const { problems } = require('../services/device-rules');
const { pageLanguage } = require('../services/request-language');
const { LANGUAGES, supported } = require('../services/i18n');
const siteAddress = require('../services/site-address');
const logger = require('../loaders/logger');
const defaultLimiter = require('../loaders/limiter').defaultLimiter;

const MAX_QUERY = 200;
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);
const ALEXA_NODES = new Set(['alexa-smart-home-v3', 'alexa-smart-home-v3-state']);

// The signed-in person's devices whose names Alexa and Google accept as
// they are (no review issue on the name), by name
async function ownDevices(req) {
  if (!req.user) return [];
  try {
    const devices = await Devices.find({ username: req.user.username })
      .select('endpointId friendlyName capabilities displayCategories description reportState attributes cookie')
      .lean();
    return devices
      .filter((d) => d.friendlyName && !problems(d).some((p) => p.field === 'friendlyName'))
      .sort((a, b) => String(a.friendlyName).localeCompare(String(b.friendlyName)));
  } catch (e) {
    logger.log('warn', '[Help] Could not read devices for examples: ' + e.name);
    return [];
  }
}

// A page opened with ?lang= keeps that language for its search box and
// as-you-type results (the language applied by pageLanguage)
function withPageLanguage(req, res) {
  pageLanguage(req, res);
  const code = supported(req.query.lang);
  if (code) res.locals.helpLang = code;
}

// Devices with one of the interfaces a flow is for (all, when it names none)
function matching(devices, match) {
  if (!match || !match.length) return devices;
  return devices.filter((d) => (d.capabilities || []).some((c) => match.includes(c)));
}

// An MQTT topic made from a device's name: "Bedside Lamp" is bedside-lamp
function topicFor(device, example) {
  const topic = String((device && device.friendlyName) || '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return topic || example;
}

// A flow's nodes with the device filled in (a copy); with an example topic,
// the function and MQTT nodes use one made from the device's name
function withDevice(nodes, device, example) {
  const topic = device && example ? topicFor(device, example) : undefined;
  const swap = (s) => (typeof s === 'string' && topic ? s.split(example).join(topic) : s);
  return nodes.map((n) => {
    if (!device) return n;
    if (ALEXA_NODES.has(n.type)) {
      return Object.assign({}, n, { device: String(device.endpointId), name: n.type === 'alexa-smart-home-v3-state' ? device.friendlyName + ' (state)' : device.friendlyName });
    }
    if (topic && n.type === 'function') return Object.assign({}, n, { func: swap(n.func) });
    if (topic && (n.type === 'mqtt in' || n.type === 'mqtt out')) return Object.assign({}, n, { topic: swap(n.topic), name: swap(n.name) });
    return n;
  });
}

function flowView(id, devices, t, preferred) {
  const flow = help.flow(id);
  if (!flow) return undefined;
  const choices = flow.personal ? matching(devices, flow.match) : [];
  const selected = (preferred && choices.find((d) => d === preferred)) || choices[0];
  const json = JSON.stringify(withDevice(flow.nodes, selected, flow.topic), null, 2);
  return {
    id,
    name: flow.name,
    file: id + '.json',
    picture: picture(withDevice(flow.nodes, selected, flow.topic), { id, title: t('help.flow.pictureTitle', { name: flow.name }) }),
    json,
    // The same JSON, escaped, with highlighting spans
    jsonHtml: highlight(json, 'json'),
    example: flow.topic || '',
    topic: flow.topic ? topicFor(selected, flow.topic) : '',
    template: JSON.stringify(flow.nodes),
    // With the picture's description for each device, from the same nodes
    // as the flow to copy, for when the person picks another one
    devices: choices.map((d) => ({ id: String(d.endpointId), name: d.friendlyName, desc: describe(withDevice(flow.nodes, d, flow.topic)).join('; ') })),
    selected: selected ? String(selected.endpointId) : '',
    personal: flow.personal,
  };
}

// The person's device to name in an article's examples: one its first flow
// is for, with every interface the article's "device" front matter lists.
// An article with no flow and no such list, or no device that suits it,
// keeps its own example name.
function exampleDevice(devices, article, english) {
  const need = (english && english.device) || [];
  const firstFlow = article.flows.length ? help.flow(article.flows[0]) : undefined;
  if (!firstFlow && !need.length) return undefined;
  if (firstFlow && !firstFlow.personal) return undefined;
  const choices = firstFlow ? matching(devices, firstFlow.match) : devices;
  return choices.find((d) => need.every((c) => (d.capabilities || []).includes(c)));
}

// The article with its links to the site's pages in the page's language
function localLinks(article, href) {
  const html = article.html.replace(/href="(\/[^"]*)"/g, (m, url) => 'href="' + href(url) + '"');
  return Object.assign({}, article, { html });
}

// The article's HTML with personal text filled in, split around its flows
function parts(article, user, device, flows) {
  // The topic in the article's first flow that has one
  const withTopic = Object.values(flows).find((f) => f && f.topic);
  let html = article.html.replace(
    /<code class="help-you" data-you="topic"><\/code>/g,
    // Replacement functions, so "$&" or "$1" in a name stays as written
    () => (withTopic ? '<code class="help-you" data-you="topic" translate="no">' + escapeHtml(withTopic.topic) + '</code>' : '')
  );
  html = html.replace(
    /<span class="help-you" data-you="username"><\/span>/g,
    () => (user ? '<strong class="help-you" translate="no">' + escapeHtml(user.username) + '</strong>' : '')
  );
  if (device) {
    html = html.replace(
      /<span class="help-you" data-you="device">[^<]*<\/span>/g,
      () => '<span class="help-you" translate="no">' + escapeHtml(device.friendlyName) + '</span>'
    );
  }
  const out = [];
  const re = /<div class="help-flow" data-flow="([a-z0-9-]+)"><\/div>|<div class="help-sources"><\/div>/g;
  let last = 0;
  let m;
  while ((m = re.exec(html))) {
    out.push({ html: html.slice(last, m.index) });
    if (!m[1]) out.push({ sources: true });
    else if (flows[m[1]]) out.push({ flow: flows[m[1]] });
    last = re.lastIndex;
  }
  out.push({ html: html.slice(last) });
  return out;
}

function render(req, res, view, data) {
  const brand = config.get().BRAND;
  res.render(
    view,
    Object.assign(
      {
        user: req.user,
        brand,
        help: true,
        helpSections: help.sections(res.locals.locale),
        languageCount: LANGUAGES.length,
        // The search box looks in this language's index
        helpLang: res.locals.helpLang || res.locals.locale,
      },
      data,
      { title: (data.title ? data.title + ' | ' : '') + req.t('help.title') + ' | ' + brand }
    )
  );
}

// What the signed-in person has set up, for the help home page
async function setup(req) {
  if (!req.user) return undefined;
  let all;
  try {
    // One query, only the fields the device checks read
    all = await Devices.find({ username: req.user.username })
      .select('endpointId friendlyName capabilities displayCategories description reportState attributes cookie')
      .lean();
  } catch (e) {
    // Without the devices, show no progress rather than wrong progress
    logger.log('warn', '[Help] Could not read devices for the checklist: ' + e.name);
    return undefined;
  }
  const services = req.user.activeServices || [];
  const state = {
    verified: req.user.isVerified === true,
    devices: all.length,
    review: all.filter((d) => problems(d).length > 0).length,
    alexa: services.includes('Amazon'),
    google: services.includes('Google'),
    // Node-RED has connected or sent anything (the nodes are installed and
    // signed in), and has answered a command or reported state (a flow works)
    flow: Boolean(req.user.firstResponse),
    nodeRed: Boolean(
      req.user.firstResponse || (req.user.lastSeen && req.user.lastSeen.nodeRed)
    ),
  };
  // The first thing still to do
  if (!state.verified) state.next = 'verify';
  else if (!state.devices) state.next = 'device';
  else if (!state.alexa && !state.google) state.next = 'link';
  else if (state.review) state.next = 'review';
  return state;
}

///////////////////////////////////////////////////////////////////////////
// Help home
///////////////////////////////////////////////////////////////////////////
router.get('/', defaultLimiter, async (req, res) => {
  render(req, res, 'pages/help-home', {
    title: '',
    setup: await setup(req),
  });
});

///////////////////////////////////////////////////////////////////////////
// Search: results without JavaScript, and the index for as-you-type results
///////////////////////////////////////////////////////////////////////////
router.get('/search', defaultLimiter, (req, res) => {
  withPageLanguage(req, res);
  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, MAX_QUERY) : '';
  const results = q ? helpSearch.search(help.searchIndex(res.locals.locale), q, 30) : [];
  render(req, res, 'pages/help-search', {
    title: req.t('help.search.title'),
    q,
    results,
  });
});

router.get('/search-index.json', defaultLimiter, (req, res) => {
  withPageLanguage(req, res);
  res.json(help.searchIndex(res.locals.locale));
});

///////////////////////////////////////////////////////////////////////////
// A flow as a file to import (set up for one of the person's devices when
// signed in and ?device= names one of theirs)
///////////////////////////////////////////////////////////////////////////
router.get('/flows/:file', defaultLimiter, async (req, res, next) => {
  const m = /^([a-z0-9-]+)\.json$/.exec(req.params.file);
  const flow = m && help.flow(m[1]);
  if (!flow) return next();
  const devices = flow.personal ? matching(await ownDevices(req), flow.match) : [];
  const device = devices.find((d) => String(d.endpointId) === String(req.query.device)) || devices[0];
  res.attachment(m[1] + '.json');
  res.type('application/json').send(JSON.stringify(withDevice(flow.nodes, device, flow.topic), null, 2) + '\n');
});

///////////////////////////////////////////////////////////////////////////
// A section: its articles
///////////////////////////////////////////////////////////////////////////
router.get('/:section', defaultLimiter, (req, res, next) => {
  const section = help.sections(res.locals.locale).find((s) => s.id === req.params.section);
  if (!section || !section.articles.length) return next();
  render(req, res, 'pages/help-section', {
    title: req.t('help.sections.' + section.id + '.title'),
    section,
  });
});

///////////////////////////////////////////////////////////////////////////
// An article (?lang=en: the English version, as for the policies)
///////////////////////////////////////////////////////////////////////////
router.get('/:section/:slug', defaultLimiter, async (req, res, next) => {
  withPageLanguage(req, res);
  const found = help.article(res.locals.locale, req.params.section, req.params.slug);
  if (!found) return next();
  const { article, english, fallback } = found;
  // For search engines: an article shown in English on another language's
  // page points to the English one; a written one lists the languages it is
  // written in
  if (res.locals.seo) {
    if (fallback) res.locals.seo.canonical = siteAddress.absolute('en', english.url);
    else {
      res.locals.seo.languages = LANGUAGES.map((l) => l.code).filter((code) => {
        const version = help.article(code, req.params.section, req.params.slug);
        return version && !version.fallback;
      });
    }
  }
  const devices = await ownDevices(req);
  const device = exampleDevice(devices, article, english);
  const flows = {};
  for (const id of article.flows) flows[id] = flowView(id, devices, req.t, device);
  const section = help.sections(res.locals.locale).find((s) => s.id === article.section);
  const index = section.articles.findIndex((a) => a.slug === article.slug);
  const related = article.related
    .map((key) => key.split('/'))
    .map(([s, slug]) => help.article(res.locals.locale, s, slug))
    .filter(Boolean)
    .map((r) => Object.assign({}, r.article, { fallback: r.fallback }));
  render(req, res, 'pages/help-article', {
    title: article.title,
    metaDescription: article.summary,
    article,
    fallback,
    // A translation made from an older English text
    outdated: article.lang !== english.lang && (article.source || 0) < (english.revision || 1),
    section,
    parts: parts(localLinks(article, req.href), req.user, device, flows),
    previous: section.articles[index - 1],
    next: section.articles[index + 1],
    related,
  });
});

module.exports = router;
// For the tests: the personal text filled in to an article
module.exports.parts = parts;
