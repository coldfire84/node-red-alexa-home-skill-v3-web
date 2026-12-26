'use strict';
// Code on the site is highlighted on the server with highlight.js class
// names only: help article code blocks, the flows in articles and the
// landing page's message. Highlighting adds markup only, so the text of a
// block (what Copy takes) is the code as written, HTML-looking code stays
// escaped, and every token colour reads at 4.5:1 on its code background.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const request = require('supertest');

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#x27;': "'" };
// The text a browser shows for a piece of HTML (tags out, entities decoded)
const textOf = (html) => html.replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|#39|#x27);/g, (m) => ENTITIES[m]);

module.exports = async (t, { app, SRC }) => {
  const help = require(path.join(SRC, 'services', 'help'));
  const { highlight } = require(path.join(SRC, 'services', 'code-highlight'));
  const md = help.markdown();
  const render = (src) => help.sanitize(md.render(src, { toc: [], flows: [], t: (k) => k }));
  const html = (url) => request(app).get(url).set('Accept', 'text/html');

  await t.test('JavaScript, JSON, shell and YAML blocks get class-only highlighting', () => {
    const out = render([
      '```js', 'const on = msg.payload === "ON"; // a note', 'return null;', '```',
      '```json', '{ "name": "Hall", "on": true, "level": 80 }', '```',
      '```sh', 'cd ~/.node-red && npm install node-red-contrib-alexa-smart-home', '```',
      '```yaml', 'alias: "Lights" # a note', '```',
    ].join('\n'));
    for (const cls of ['hljs-keyword', 'hljs-string', 'hljs-comment', 'hljs-literal', 'hljs-attr', 'hljs-number', 'hljs-built_in']) {
      assert.ok(out.includes('class="' + cls), cls);
    }
    assert.doesNotMatch(out, /style=/);
    assert.match(out, /<pre><code class="language-js">/);
  });

  await t.test('HTML-looking code inside a block stays escaped, highlighted or not', () => {
    for (const lang of ['js', 'json', 'sh', 'yaml', 'html', '']) {
      const code = lang === 'json' ? '{ "x": "</code></pre><script>alert(1)</script>" }' : '<script>alert(1)</script><img src=x onerror=alert(1)> & </code>';
      const out = render('```' + lang + '\n' + code + '\n```');
      assert.doesNotMatch(out, /<script|<img|onerror=alert\(1\)>|<\/code><\/pre><script/i, lang || 'no language');
      assert.ok(out.includes('&lt;script&gt;'), lang || 'no language');
      // The block's text is the code exactly
      const inner = /<code[^>]*>([\s\S]*)<\/code><\/pre>/.exec(out)[1];
      assert.equal(textOf(inner), code + '\n', lang || 'no language');
    }
    // Inline code too
    assert.ok(render('Say `<b>hi</b>` here').includes('<code>&lt;b&gt;hi&lt;/b&gt;</code>'));
  });

  await t.test('every article code block reads as the Markdown wrote it', () => {
    const store = help.load();
    let blocks = 0;
    for (const lang of Object.keys(store.byLang)) {
      for (const a of Object.values(store.byLang[lang])) {
        const file = path.join(help.CONTENT_DIR, lang, a.section, a.slug + '.md');
        const fences = [...fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').matchAll(/^```(js|javascript|json|sh|bash|shell|yaml|yml)\n([\s\S]*?)^```$/gm)];
        const shown = [...a.html.matchAll(/<pre><code class="language-[a-z]+">([\s\S]*?)<\/code><\/pre>/g)];
        for (const [, , code] of fences) {
          blocks += 1;
          assert.ok(shown.some((s) => textOf(s[1]) === code), lang + ' ' + a.url);
        }
        if (fences.length) assert.match(a.html, /class="hljs-/, lang + ' ' + a.url);
      }
    }
    assert.ok(blocks > 10, 'code blocks checked: ' + blocks);
  });

  await t.test('a flow in an article is highlighted, and its text is the JSON a download gives', async () => {
    const res = await html('/help/start/first-flow');
    assert.equal(res.status, 200);
    const code = /<code id="flow-json-first-flow"[^>]*>([\s\S]*?)<\/code>/.exec(res.text);
    assert.ok(code, 'flow JSON shown');
    assert.match(code[1], /<span class="hljs-attr">/);
    const download = await request(app).get('/help/flows/first-flow.json');
    assert.equal(download.status, 200);
    const downloaded = typeof download.body === 'object' && !Buffer.isBuffer(download.body) && Object.keys(download.body).length ? JSON.stringify(download.body, null, 2) : download.text;
    assert.deepEqual(JSON.parse(textOf(code[1])), JSON.parse(downloaded));
    // The JSON is still one copyable text with the Copy button pointing at it
    assert.match(res.text, /data-copy="#flow-json-first-flow"/);
  });

  await t.test('a flow highlighted after a device change keeps its text: string spans line up with the JSON strings', () => {
    const json = JSON.stringify([{ type: 'function', func: 'msg.payload = "a\\"b";\nreturn msg;', name: 'Say "hi" <now>' }, { n: 1, ok: true, list: ['x', 'y:'] }], null, 2);
    const out = highlight(json, 'json');
    const spans = [...out.matchAll(/<span class="hljs-string">([\s\S]*?)<\/span>/g)].map((m) => textOf(m[1]));
    // The same pattern help.js uses for the string values
    const values = [...json.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/g)].filter((m) => !m[1]).map((m) => m[0]);
    assert.deepEqual(spans, values);
    assert.equal(textOf(out), json);
    const script = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'js', 'help.js'), 'utf8');
    assert.ok(script.includes(String.raw`var STRING = /"(?:[^"\\]|\\.)*"(\s*:)?/g;`));
  });

  await t.test('the landing message is highlighted with the same classes, and monospace is for code only', async () => {
    const res = await html('/');
    const msg = /<pre id="msgjson"[^>]*>([\s\S]*?)<\/pre>/.exec(res.text)[1];
    assert.match(msg, /<span class="hljs-attr">"command"<\/span>/);
    assert.match(msg, /<span class="hljs-string">"SetBrightness"<\/span>/);
    const css = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'css', 'site.css'), 'utf8');
    // The last rule for each label sets Funnel Sans with tabular numerals
    const last = (sel) => { const all = [...css.matchAll(new RegExp('(^|})' + sel.replace(/[.*+?^$()|[\]\\]/g, '\\$&') + '\\{([^}]*)\\}', 'gm'))]; return all[all.length - 1][2]; };
    for (const sel of ['.day-controls .seg .t', '.time', '.bridge-item .via']) {
      assert.match(last(sel), /font-family:var\(--f-text\)/, sel);
    }
    assert.match(last('.day-controls .seg .t'), /tabular-nums/);
    assert.match(last('.time'), /tabular-nums/);
  });

  await t.test('every token colour is at least 4.5:1 on its code background in both themes', () => {
    const css = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'css', 'site.css'), 'utf8');
    const sets = [...css.matchAll(/\{(--code-key:[^}]*)\}/g)].map((m) => Object.fromEntries(m[1].split(';').filter(Boolean).map((d) => d.split(':'))));
    assert.equal(sets.length, 2);
    const [light, dark] = sets;
    const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const blend = (fg, a, bg) => '#' + rgb(fg).map((v, i) => Math.round(v * a + rgb(bg)[i] * (1 - a)).toString(16).padStart(2, '0')).join('');
    const backgrounds = [
      [light, ['#F8F7F5', '#FFFFFF']],
      [dark, ['#1B1C1F', '#0E0F10', '#202125', blend('#A9B4FF', 0.14, '#1B1C1F'), blend('#A9B4FF', 0.14, '#0E0F10')]],
    ];
    for (const [set, bgs] of backgrounds) {
      for (const [name, colour] of Object.entries(set)) {
        for (const bg of bgs) assert.ok(ratio(colour, bg) >= 4.5, name + ' ' + colour + ' on ' + bg + ': ' + ratio(colour, bg).toFixed(2));
      }
    }
  });
};
