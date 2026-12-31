/* Help pages: copy buttons, flows set up for one of your devices, results
   as you type, and printing. Everything works without it: the search form
   posts to /help/search, flows can be downloaded and selected by hand. */
(function () {
  'use strict';
  var say = function (key, fallback, values) {
    return window.siteText ? window.siteText.t(key, values, fallback) : fallback;
  };

  // Copy: the target's text to the clipboard, with a short "Copied" note
  function copyText(value) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(value);
    return new Promise(function (resolve, reject) {
      var area = document.createElement('textarea');
      area.value = value;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try { document.execCommand('copy') ? resolve() : reject(new Error('copy')); } catch (e) { reject(e); }
      document.body.removeChild(area);
    });
  }
  var live = document.createElement('p');
  live.className = 'visually-hidden';
  live.setAttribute('aria-live', 'polite');
  document.body.appendChild(live);
  function wireCopy(button, getText) {
    button.hidden = false;
    var label = button.querySelector('[data-copy-label]') || button;
    var original = label.textContent;
    button.addEventListener('click', function () {
      copyText(getText()).then(function () {
        label.textContent = say('helpClient.copied', 'Copied');
        live.textContent = say('helpClient.copied', 'Copied');
        button.classList.add('copied');
      }, function () {
        live.textContent = say('helpClient.copyFailed', 'Could not copy');
      });
      setTimeout(function () { label.textContent = original; button.classList.remove('copied'); }, 2000);
    });
  }
  document.querySelectorAll('[data-copy]').forEach(function (button) {
    var target = document.querySelector(button.getAttribute('data-copy'));
    if (target) wireCopy(button, function () { return target.textContent; });
  });
  // Code blocks in articles get a copy button too
  document.querySelectorAll('.help-body pre > code').forEach(function (code) {
    if (code.closest('.help-flow-card')) return;
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-sm btn-outline-secondary help-code-copy';
    button.innerHTML = '<span data-copy-label></span>';
    button.querySelector('[data-copy-label]').textContent = say('helpClient.copy', 'Copy');
    // The button sits in a wrapper above the code, so it neither covers the
    // first line nor scrolls away with long lines
    var pre = code.parentNode;
    var wrap = document.createElement('div');
    wrap.className = 'help-code-wrap';
    pre.parentNode.insertBefore(wrap, pre);
    wrap.appendChild(pre);
    pre.classList.add('help-code');
    wrap.appendChild(button);
    wireCopy(button, function () { return code.textContent; });
  });

  // The flow's JSON is highlighted on the server. Another device changes
  // only string values, so the new values go into the existing string
  // spans in order and the highlighting stays; if the shape differs, the
  // plain JSON replaces it. Either way the text is exactly the new JSON.
  var STRING = /"(?:[^"\\]|\\.)*"(\s*:)?/g;
  function setJson(code, text) {
    var spans = code.querySelectorAll('.hljs-string');
    var values = [];
    var m;
    STRING.lastIndex = 0;
    while ((m = STRING.exec(text))) if (!m[1]) values.push(m[0]);
    if (spans.length === values.length) {
      for (var i = 0; i < spans.length; i++) spans[i].textContent = values[i];
      if (code.textContent === text) return;
    }
    code.textContent = text;
  }

  // Flows: choosing one of your devices sets it in the copied flow
  document.querySelectorAll('[data-flow-card]').forEach(function (card) {
    var select = card.querySelector('[data-flow-device]');
    var template = card.querySelector('[data-flow-template]');
    var code = card.querySelector('code');
    var download = card.querySelector('[data-flow-download]');
    if (!select || !template || !code) return;
    var nodes = JSON.parse(template.textContent);
    // The flow's example MQTT topic, replaced by one made from the device's
    // name (as the server does)
    var example = card.getAttribute('data-flow-topic');
    var topicFor = function (name) {
      var t = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
      return t || example;
    };
    select.addEventListener('change', function () {
      var option = select.options[select.selectedIndex];
      var name = option.textContent;
      var topic = example ? topicFor(name) : '';
      var swap = function (s) { return typeof s === 'string' && topic ? s.split(example).join(topic) : s; };
      var out = nodes.map(function (n) {
        var copy = Object.assign({}, n);
        if (n.type === 'alexa-smart-home-v3' || n.type === 'alexa-smart-home-v3-state') {
          copy.device = select.value;
          copy.name = n.type === 'alexa-smart-home-v3-state' ? name + ' (state)' : name;
        } else if (topic && n.type === 'function') {
          copy.func = swap(n.func);
        } else if (topic && (n.type === 'mqtt in' || n.type === 'mqtt out')) {
          copy.topic = swap(n.topic);
          copy.name = swap(n.name);
        } else {
          return n;
        }
        return copy;
      });
      if (topic) document.querySelectorAll('[data-you="topic"]').forEach(function (el) { el.textContent = topic; });
      setJson(code, JSON.stringify(out, null, 2));
      card.querySelectorAll('[data-fp-alexa]').forEach(function (text) {
        text.textContent = text.getAttribute('data-fp-alexa') === 'state' ? name + ' (state)' : name;
      });
      // The picture's accessible description names the same nodes
      var desc = card.querySelector('svg.flow-picture desc');
      if (desc && option.hasAttribute('data-fp-desc')) desc.textContent = option.getAttribute('data-fp-desc');
      if (download) download.href = download.href.split('?')[0] + '?device=' + encodeURIComponent(select.value);
    });
  });

  // Print
  document.querySelectorAll('[data-help-print]').forEach(function (button) {
    button.hidden = false;
    button.addEventListener('click', function () { window.print(); });
  });

  // Narrow screens: the navigation starts folded
  var fold = document.querySelector('[data-help-nav]');
  if (fold && window.matchMedia && window.matchMedia('(max-width: 991.98px)').matches) fold.open = false;

  // Results as you type, from the page language's index
  var index = null;
  var loading = null;
  var searchForm = document.querySelector('[data-help-search][data-help-lang]');
  var pageLang = searchForm ? searchForm.getAttribute('data-help-lang') : '';
  // A result's address in the page's language (site-text.js)
  function withLang(u) {
    return window.siteText && window.siteText.path ? window.siteText.path(u) : u;
  }
  function loadIndex() {
    if (index) return Promise.resolve(index);
    if (!loading) {
      loading = (window.siteFetch || fetch)('/help/search-index.json' + (pageLang ? '?lang=' + encodeURIComponent(pageLang) : ''), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (data) { index = data; return data; })
        .catch(function () { loading = null; return []; });
    }
    return loading;
  }
  document.querySelectorAll('[data-help-search]').forEach(function (form) {
    var input = form.querySelector('input[type="search"]');
    var box = form.querySelector('.help-search-results');
    var status = form.querySelector('[data-help-search-status]');
    if (!input || !box || !window.helpSearch) return;
    var active = -1;
    function close() { box.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; }
    function show(results, query) {
      // A new list: no option is active until the arrow keys pick one
      active = -1;
      input.removeAttribute('aria-activedescendant');
      box.innerHTML = '';
      if (!query) { close(); status.textContent = ''; return; }
      // A list box holds options only: "No articles match" shows in the
      // same panel without the list box role
      if (results.length) box.setAttribute('role', 'listbox');
      else box.removeAttribute('role');
      results.slice(0, 8).forEach(function (r, i) {
        var a = document.createElement('a');
        a.href = withLang(r.entry.u);
        a.id = input.id + '-r' + i;
        a.className = 'help-search-result';
        a.setAttribute('role', 'option');
        var title = document.createElement('span');
        title.className = 'help-search-result-title';
        title.textContent = r.entry.t;
        var meta = document.createElement('span');
        meta.className = 'help-search-result-meta';
        meta.textContent = r.entry.c;
        a.appendChild(title);
        a.appendChild(meta);
        box.appendChild(a);
      });
      if (!results.length) {
        var none = document.createElement('p');
        none.className = 'help-search-none';
        none.textContent = say('helpClient.noResults', 'No articles match');
        box.appendChild(none);
      } else if (results.length > 8) {
        var all = document.createElement('a');
        all.href = withLang('/help/search?q=' + encodeURIComponent(query));
        all.className = 'help-search-all help-search-result';
        all.id = input.id + '-all';
        all.setAttribute('role', 'option');
        all.textContent = say('helpClient.allResults', 'See all results');
        box.appendChild(all);
      }
      box.hidden = false;
      input.setAttribute('aria-expanded', results.length ? 'true' : 'false');
      status.textContent = results.length ? say('helpClient.resultsFound', String(results.length), { count: results.length }) : say('helpClient.noResults', '');
    }
    // Each search has a turn; Escape or a click elsewhere ends the current
    // one, so a search still waiting (its timer, or the index loading)
    // does not open the list again once it is closed
    var timer;
    var turn = 0;
    function dismiss() { clearTimeout(timer); turn += 1; close(); }
    input.addEventListener('input', function () {
      clearTimeout(timer);
      var query = input.value.trim();
      var mine = ++turn;
      timer = setTimeout(function () {
        loadIndex().then(function (data) {
          if (mine === turn) show(window.helpSearch.search(data, query, 30), query);
        });
      }, 120);
    });
    input.addEventListener('focus', loadIndex);
    input.addEventListener('keydown', function (e) {
      var options = box.querySelectorAll('[role="option"]');
      if (e.key === 'Escape') { dismiss(); return; }
      if (box.hidden || !options.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
        options.forEach(function (o, i) { o.classList.toggle('active', i === active); o.setAttribute('aria-selected', i === active ? 'true' : 'false'); });
        input.setAttribute('aria-activedescendant', options[active].id);
      } else if (e.key === 'Enter' && active >= 0 && options[active]) {
        e.preventDefault();
        window.location.href = options[active].href;
      }
    });
    document.addEventListener('click', function (e) { if (!form.contains(e.target)) dismiss(); });
  });
})();