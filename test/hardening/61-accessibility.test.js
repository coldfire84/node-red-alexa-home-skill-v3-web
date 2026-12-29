'use strict';
// Accessibility (WCAG 2.2 AA) in the pages sent: a skip link to the main
// content and the header, main and footer landmarks on every page, one h1,
// labels and descriptions on form fields, the page language and English
// titles marked as English on other-language pages, a place for dialog
// errors to be announced, and the contrast of chart lines and field edges.
// axe-core and the keyboard checks run in a browser outside this suite
// (npm run a11y, scripts/a11y.js).
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const page = async (agent, url) => {
    const res = await agent.get(url).set('Accept', 'text/html');
    return res.text;
  };
  const signedIn = async (superuser) => {
    const user = await fixtures.createUser();
    if (superuser)
      await fixtures.Account.updateOne(
        { _id: user._id },
        { $set: { superuser: true } }
      );
    const agent = request.agent(app);
    await agent
      .post('/login')
      .type('form')
      .send({ username: user.username, password: fixtures.PASSWORD });
    return agent;
  };

  // The page without its dialogs (a dialog's content has its own headings)
  const withoutDialogs = (html) => {
    let out = html;
    for (
      let at = out.indexOf('<div class="modal');
      at >= 0;
      at = out.indexOf('<div class="modal')
    ) {
      const tags = /<div[\s>]|<\/div>/g;
      tags.lastIndex = at;
      let depth = 0;
      let end = out.length;
      for (let m; (m = tags.exec(out));) {
        depth += m[0] === '</div>' ? -1 : 1;
        if (depth === 0) {
          end = tags.lastIndex;
          break;
        }
      }
      out = out.slice(0, at) + out.slice(end);
    }
    return out;
  };
  const landmarks = (html, url) => {
    const before = html.slice(0, html.indexOf('<main'));
    assert.match(before, /<a class="skip" href="#main">/, url + ': skip link');
    assert.equal(
      (before.match(/<header[\s>]/g) || []).length,
      1,
      url + ': the page header, before the main content'
    );
    assert.equal(
      (html.match(/<main[\s>]/g) || []).length,
      1,
      url + ': one main'
    );
    assert.match(
      html,
      /<main[^>]*\sid="main"/,
      url + ': the skip link target is the main'
    );
    assert.match(html, /<footer[\s>]/, url + ': footer');
    assert.equal(
      (withoutDialogs(html).match(/<h1[\s>]/g) || []).length,
      1,
      url + ': one h1'
    );
  };

  // Colours in site.css and their contrast ratio (WCAG relative luminance)
  const css = fs.readFileSync(
    path.join(SRC, 'interfaces', 'static', 'css', 'site.css'),
    'utf8'
  );
  const value = (block, name) => {
    const m = new RegExp('--' + name + ':(#[0-9A-Fa-f]{6})').exec(block);
    assert.ok(m, '--' + name);
    return m[1];
  };
  const lum = (hex) => {
    const c = hex
      .slice(1)
      .match(/../g)
      .map((x) => parseInt(x, 16) / 255)
      .map((v) =>
        v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
      );
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };

  await t.test(
    'public pages: skip link, header, main, footer and one h1',
    async () => {
      const agent = request(app);
      for (const url of [
        '/',
        '/about',
        '/credits',
        '/privacy',
        '/tos',
        '/help',
        '/help/start',
        '/login',
        '/new-user',
        '/verify',
        '/verify/a11y-token',
        '/verify-resend',
        '/lost-password',
        '/change-password/a11y-token',
        '/no-such-page',
      ]) {
        landmarks(await page(agent, url), url);
      }
    }
  );

  await t.test('signed-in and admin pages: the same landmarks', async () => {
    const user = await signedIn(false);
    for (const url of ['/devices', '/my-account', '/change-password'])
      landmarks(await page(user, url), url);
    const admin = await signedIn(true);
    for (const url of [
      '/admin/services',
      '/admin/users',
      '/admin/user-devices',
      '/admin/stats',
      '/admin/resend',
      '/admin/tasks',
      '/admin/tasks/inactive-accounts',
      '/admin/unused-accounts',
    ])
      landmarks(await page(admin, url), url);
  });

  await t.test(
    'terms: the title is the h1 and the sections are listed',
    async () => {
      const html = await page(request(app), '/tos');
      assert.match(html, /<h1>[^<]*Terms of Service<\/h1>/);
      const listed = html.match(/<a href="#section-\d+">/g) || [];
      assert.ok(listed.length >= 5, 'the contents list names the sections');
      assert.match(html, /<h2 id="section-1">/);
    }
  );

  await t.test('the page language is the html lang', async () => {
    for (const lang of ['en', 'de', 'ja']) {
      const html = (
        await request(app)
          .get(lang === 'en' ? '/about' : '/' + lang + '/about')
          .set('Accept', 'text/html')
      ).text;
      assert.match(html, new RegExp('<html lang="' + (lang === 'en' ? 'en-GB' : lang) + '"'));
    }
  });

  await t.test(
    'verify and password pages: every field has a label',
    async () => {
      const user = await signedIn(false);
      const pages = [
        [request(app), '/verify/a11y-token', ['token']],
        [request(app), '/verify', ['token']],
        [
          request(app),
          '/change-password/a11y-token',
          ['email', 'token', 'password', 'verify'],
        ],
        [user, '/change-password', ['currentPassword', 'password', 'verify']],
      ];
      for (const [agent, url, ids] of pages) {
        const html = await page(agent, url);
        for (const id of ids)
          assert.match(
            html,
            new RegExp('<label[^>]*for="' + id + '"'),
            url + ': label for ' + id
          );
      }
      const reset = await page(request(app), '/change-password/a11y-token');
      assert.match(
        reset,
        /id="password"[^>]*aria-describedby="passwordHelpBlock"/
      );
      assert.match(reset, /id="email"[^>]*aria-describedby="emailHelpBlock"/);
    }
  );

  await t.test(
    'a failed sign-in: the message is tied to both fields, which are marked invalid',
    async () => {
      const user = await fixtures.createUser();
      const agent = request.agent(app);
      await agent
        .post('/login')
        .type('form')
        .send({ username: user.username, password: 'Wrong-Password-99' });
      const html = await page(agent, '/login');
      assert.match(html, /id="login-error" role="alert"/);
      assert.match(
        html,
        /id="username"[^>]*aria-describedby="login-error" aria-invalid="true"/
      );
      assert.match(
        html,
        /id="password"[^>]*aria-describedby="login-error" aria-invalid="true"/
      );
    }
  );

  await t.test(
    'help titles shown in English on a page in another language are marked lang="en"',
    async () => {
      for (const url of [
        '/help?lang=de',
        '/help/start?lang=de',
        '/help?lang=ja',
      ]) {
        const html = await page(request(app), url);
        // Every English badge follows a title marked as English
        const badges = [
          ...html.matchAll(/<span class="help-en" lang="en"/g),
        ].map((m) => m.index);
        for (const at of badges) {
          const before = html.slice(Math.max(0, at - 400), at);
          assert.match(
            before,
            /<span lang="en">[^<]*<\/span>\s*$/,
            url + ': the title before an EN badge'
          );
        }
      }
    }
  );

  await t.test(
    'admin user dialog: an alert region for save errors',
    async () => {
      const admin = await signedIn(true);
      const html = await page(admin, '/admin/users');
      assert.match(html, /<p[^>]*id="userError"[^>]*role="alert"/);
      assert.match(html, /\$\('#userError'\)\.text\(/);
    }
  );

  await t.test(
    'device saved and device count messages exist in every language',
    async () => {
      const dir = path.join(SRC, 'locales');
      for (const file of fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.json') && f !== 'glossary.json')) {
        const client =
          JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).client ||
          {};
        const regional = /-/.test(file);
        if (regional && !client.deviceSaved) continue;
        assert.match(
          client.deviceSaved || '',
          /\{\{name\}\}/,
          file + ': deviceSaved'
        );
        assert.match(
          client.devicesShown_other || '',
          /\{\{count\}\}/,
          file + ': devicesShown_other'
        );
      }
    }
  );

  await t.test(
    'chart lines and field edges: at least 3:1 (WCAG 1.4.11)',
    async () => {
      const light = css.slice(css.indexOf(':root{--viz-alexa'));
      const dark = css.slice(css.indexOf('[data-bs-theme=dark]{--viz-alexa'));
      for (const name of ['viz-alexa', 'viz-google']) {
        assert.ok(
          ratio(value(light, name), '#FFFFFF') >= 3,
          name + ' on white'
        );
        assert.ok(
          ratio(value(dark, name), '#1B1C1F') >= 3,
          name + ' on the dark sheet'
        );
      }
      const fieldLight = value(
        css.slice(css.indexOf(':root{--field-line')),
        'field-line'
      );
      const fieldDark = value(
        css.slice(css.indexOf('[data-bs-theme=dark]{--field-line')),
        'field-line'
      );
      for (const ground of ['#FFFFFF', '#F3F2EF'])
        assert.ok(ratio(fieldLight, ground) >= 3, 'field edge on ' + ground);
      for (const ground of ['#1B1C1F', '#121315', '#202125'])
        assert.ok(
          ratio(fieldDark, ground) >= 3,
          'dark field edge on ' + ground
        );
    }
  );

  await t.test(
    'a ticked check box: the tick at least 3:1 on its fill in both themes, the system box in forced colours',
    async () => {
      // Light: Bootstrap's white tick on --ink
      assert.match(
        css,
        /\.form-check-input:checked\{background-color:var\(--ink\)/
      );
      assert.ok(
        ratio('#FFFFFF', value(css, 'ink')) >= 3,
        'white tick on light --ink'
      );
      // Dark: --ink is light, so the tick is drawn in --on-ink
      const dark = css.slice(css.indexOf('[data-bs-theme=dark]{\n  --ground'));
      const rule =
        /\[data-bs-theme=dark\] \.form-check-input:checked\[type=checkbox\]\{--bs-form-check-bg-image:url\("[^"]*stroke='%23([0-9A-Fa-f]{6})'[^"]*d='m6 10 3 3 6-6'/.exec(
          css
        );
      assert.ok(rule, 'a dark-theme tick for checked check boxes');
      const stroke = '#' + rule[1];
      assert.equal(
        stroke.toUpperCase(),
        value(dark, 'on-ink').toUpperCase(),
        'the tick is --on-ink'
      );
      assert.ok(
        ratio(stroke, value(dark, 'ink')) >= 3,
        'dark tick on dark --ink'
      );
      // Forced colours: the box is the system check box, so the tick follows
      // the system colours instead of a fixed white or dark image
      const forced = css.slice(
        css.indexOf('@media (forced-colors:active){\n  :focus-visible')
      );
      assert.match(
        forced.slice(0, forced.indexOf('\n}')),
        /\.form-check-input\{appearance:auto\}/
      );
    }
  );
};
