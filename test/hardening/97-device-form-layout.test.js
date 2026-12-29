'use strict';
// The device form (fragments/device-modal.ejs) is one column of sections at
// every width: no grid rows or columns, no justified text, every element
// closed where it opens (a stray closing tag once put the footer inside the
// scrolling body and the last sections side by side), and the State
// reporting help link on its own line under the heading, as Device type
// has it. Rendering in a browser is checked with screenshots (see the pull
// request).
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

// The open elements at each tag, for the container tags the form nests
const NESTED = ['div', 'fieldset', 'section', 'form', 'label', 'p', 'small', 'span'];
function walk(html, visit) {
  const stack = [];
  const re = /<(\/?)([a-z0-9]+)\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(html))) {
    const [, closing, name, attrs] = m;
    const tag = name.toLowerCase();
    if (!NESTED.includes(tag)) continue;
    if (closing) {
      const open = stack.pop();
      assert.ok(open, 'a closing </' + tag + '> with nothing open, at ' + m.index);
      assert.equal(open.tag, tag, '</' + tag + '> closes <' + open.tag + open.attrs + '>, at ' + m.index);
    } else {
      const el = { tag, attrs, id: (attrs.match(/\bid="([^"]*)"/) || [])[1], cls: (attrs.match(/\bclass="([^"]*)"/) || [, ''])[1].split(/\s+/) };
      visit(el, stack);
      stack.push(el);
    }
  }
  assert.equal(stack.length, 0, 'left open: ' + stack.map((e) => e.tag + (e.id ? '#' + e.id : '')).join(' > '));
}

module.exports = async (t, { fixtures, SRC }) => {
  const modal = fixtures.view('fragments/device-modal');
  const css = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'css', 'site.css'), 'utf8');

  await t.test('every element of the form closes where it opens', async () => {
    walk(modal, () => {});
  });

  await t.test('the footer is outside the scrolling body, so Save and Close stay in view', async () => {
    let footers = 0;
    walk(modal, (el, open) => {
      if (!el.cls.includes('modal-footer')) return;
      footers++;
      assert.ok(!open.some((o) => o.cls.includes('modal-body')), 'footer inside .modal-body');
      assert.ok(open.some((o) => o.tag === 'form'), 'footer inside the form (Save submits it)');
    });
    assert.equal(footers, 1);
  });

  await t.test('one column: no grid rows or columns, no justified text', async () => {
    assert.doesNotMatch(modal, /\balign="/);
    assert.doesNotMatch(modal, /class="[^"]*\b(row|col(-[a-z0-9-]+)?)\b[^"]*"/);
    assert.doesNotMatch(css, /text-align\s*:\s*justify/);
  });

  await t.test('each section is a heading then its controls, at the same depth', async () => {
    const sections = [];
    walk(modal, (el, open) => {
      if (el.cls.includes('device-section')) sections.push({ id: el.id, depth: open.length });
    });
    assert.deepEqual(
      sections.map((s) => s.id),
      ['simpleTypes', 'simpleOptions', 'thermostatModeOptions', 'validRangeOptions', 'validRangeScaleOptions', 'ghomeSecurity', 'stateReporting']
    );
    assert.equal(new Set(sections.map((s) => s.depth)).size, 1, 'all at one depth');
  });

  await t.test('the State reporting help link is on its own line, not inside the checkbox row', async () => {
    let seen = false;
    walk(modal, (el, open) => {
      if (el.id !== 'reportStateInfo') return;
      seen = true;
      assert.equal(el.tag, 'p');
      assert.ok(!open.some((o) => o.cls.includes('form-check')), 'inside .form-check');
      assert.equal(open.at(-1).id, 'stateReporting');
    });
    assert.ok(seen);
  });

  await t.test('each thermostat mode is its own row, so the modes wrap on a phone', async () => {
    const rows = modal.match(/<div class="form-check">\s*<input[^>]*name="thermostatModes"/g) || [];
    assert.equal(rows.length, 6);
  });

  await t.test('ids in the form are unique', async () => {
    const ids = [...modal.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
    assert.deepEqual(dupes, []);
  });
};
