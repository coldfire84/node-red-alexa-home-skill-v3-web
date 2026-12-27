'use strict';
///////////////////////////////////////////////////////////////////////////
// A Node-RED flow drawn as an SVG picture, from the flow's own JSON (the
// node positions and wires Node-RED exports), the way the editor shows it:
// readable at any size, with a text description of the wiring for screen
// readers. Labels are escaped.
///////////////////////////////////////////////////////////////////////////
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeXml = (s) => String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);

// Node colours, as in the Node-RED palette
const COLOURS = {
  'alexa-smart-home-v3': '#d3d3d3',
  'alexa-smart-home-v3-state': '#d3d3d3',
  'alexa-smart-home-v3-resp': '#d3d3d3',
  function: '#fdd0a2',
  change: '#e2d96e',
  switch: '#e2d96e',
  debug: '#87a980',
  inject: '#a6bbcf',
  'mqtt in': '#d8bfd8',
  'mqtt out': '#d8bfd8',
  'http request': '#e7e7ae',
  delay: '#e6e0f8',
  trigger: '#e6e0f8',
  rbe: '#e2d96e',
  filter: '#e2d96e',
};
// Nodes with no input port
const NO_INPUT = new Set(['alexa-smart-home-v3', 'inject', 'mqtt in']);

function label(node) {
  return node.name || node.type;
}

/** Nodes drawn on the canvas (config nodes have no position). */
function drawn(nodes) {
  return nodes.filter((n) => typeof n.x === 'number' && typeof n.y === 'number' && n.type !== 'tab');
}

/** A plain description of the wiring, one line per node that sends on. */
function describe(nodes) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const lines = [];
  for (const n of drawn(nodes)) {
    const targets = (n.wires || []).flat().map((id) => byId.get(id)).filter(Boolean);
    if (targets.length) lines.push(label(n) + ' → ' + targets.map(label).join(', '));
  }
  return lines;
}

/** The SVG markup for a flow; title names it for screen readers. */
function picture(nodes, { title, id }) {
  const H = 30;
  // Wide enough for the label in a wide sans-serif font
  const width = (n) => Math.max(110, Math.round(label(n).length * 8.4) + 54);
  // Spread the columns out if wired nodes would overlap at their editor
  // positions
  const raw = drawn(nodes);
  const ids = new Map(raw.map((n) => [n.id, n]));
  let factor = 0;
  for (const n of raw) {
    for (const to of (n.wires || []).flat().map((i) => ids.get(i)).filter(Boolean)) {
      const gap = to.x - n.x;
      const need = (width(n) + width(to)) / 2 + 50;
      if (gap > 0) factor = Math.max(factor, need / gap);
    }
  }
  // (and drawn closer together when the editor spread them far apart)
  factor = factor || 1;
  const list = raw.map((n) => Object.assign({}, n, { x: n.x * factor }));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of list) {
    const w = width(n);
    minX = Math.min(minX, n.x - w / 2);
    maxX = Math.max(maxX, n.x + w / 2);
    minY = Math.min(minY, n.y - H / 2);
    maxY = Math.max(maxY, n.y + H / 2);
  }
  const pad = 24;
  const vbW = Math.round(maxX - minX + pad * 2);
  const vbH = Math.round(maxY - minY + pad * 2);
  const X = (x) => Math.round(x - minX + pad);
  const Y = (y) => Math.round(y - minY + pad);
  const byId = new Map(list.map((n) => [n.id, n]));
  const wires = [];
  for (const n of list) {
    for (const id of (n.wires || []).flat()) {
      const to = byId.get(id);
      if (!to) continue;
      const x1 = X(n.x + width(n) / 2), y1 = Y(n.y);
      const x2 = X(to.x - width(to) / 2), y2 = Y(to.y);
      const dx = Math.max(40, Math.abs(x2 - x1) / 2);
      wires.push('<path class="fp-wire" d="M' + x1 + ' ' + y1 + ' C' + (x1 + dx) + ' ' + y1 + ' ' + (x2 - dx) + ' ' + y2 + ' ' + x2 + ' ' + y2 + '"/>');
    }
  }
  const boxes = list.map((n) => {
    const w = width(n);
    const x = X(n.x - w / 2), y = Y(n.y - H / 2);
    const fill = COLOURS[n.type] || '#e8e8e8';
    const parts = [
      '<g class="fp-node">',
      '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + H + '" rx="5" fill="' + fill + '"/>',
      '<rect x="' + x + '" y="' + y + '" width="26" height="' + H + '" rx="5" class="fp-icon"/>',
      '<text x="' + (x + 36) + '" y="' + (y + 19) + '"' + (n.type === 'alexa-smart-home-v3' ? ' data-fp-alexa="command"' : n.type === 'alexa-smart-home-v3-state' ? ' data-fp-alexa="state"' : '') + '>' + escapeXml(label(n)) + '</text>',
    ];
    if (!NO_INPUT.has(n.type)) parts.push('<rect class="fp-port" x="' + (x - 5) + '" y="' + (y + 10) + '" width="10" height="10" rx="3"/>');
    if ((n.wires || []).length) parts.push('<rect class="fp-port" x="' + (x + w - 5) + '" y="' + (y + 10) + '" width="10" height="10" rx="3"/>');
    parts.push('</g>');
    return parts.join('');
  });
  const titleId = 'fp-title-' + id;
  const descId = 'fp-desc-' + id;
  return (
    '<svg class="flow-picture" viewBox="0 0 ' + vbW + ' ' + vbH + '" width="' + vbW + '" height="' + vbH + '" style="min-width:' + Math.min(vbW, 560) + 'px" role="img" aria-labelledby="' + titleId + ' ' + descId + '" xmlns="http://www.w3.org/2000/svg">' +
    '<title id="' + titleId + '">' + escapeXml(title) + '</title>' +
    '<desc id="' + descId + '">' + escapeXml(describe(nodes).join('; ')) + '</desc>' +
    wires.join('') + boxes.join('') +
    '</svg>'
  );
}

module.exports = { picture, describe, drawn };
