import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const content = JSON.parse(readFileSync(new URL('../dist/content.json', import.meta.url)));
const core = readFileSync(new URL('../site/core.js', import.meta.url), 'utf8').replaceAll('export ', '');
const app = readFileSync(new URL('../site/app.js', import.meta.url), 'utf8').split('\n').slice(1).join('\n');
const script = new vm.Script('(async()=>{' + core + '\nconst esc=escapeHTML;\n' + app + '\nreturn {render,switchLanguage,openSearch,about,reader,currentProgress,getState:()=>state};})()');

function fixture() {
  const nodes = new Map(), listeners = { document: {}, window: {} };
  function node(selector) {
    if (!nodes.has(selector)) {
      nodes.set(selector, {
        innerHTML: '', textContent: '', value: '', hidden: false,
        style: { setProperty() {} },
        classList: {
          set: new Set(),
          add(c) { this.set.add(c); },
          remove(c) { this.set.delete(c); },
          toggle(c, force) {
            const next = force !== undefined ? Boolean(force) : !this.set.has(c);
            if (next) this.set.add(c); else this.set.delete(c);
            return next;
          },
          contains(c) { return this.set.has(c); },
        },
        addEventListener(type, fn) { (this.events ??= {})[type] = fn; },
        setAttribute(k, v) { (this.attrs ??= {})[k] = v; },
        getAttribute(k) { return this.attrs?.[k] ?? null; },
        insertAdjacentHTML(pos, html) { this.innerHTML = html + this.innerHTML; },
        showModal() { this.open = true; },
        close() { this.open = false; },
        focus() { this.focused = true; },
        getBoundingClientRect() { return { left: 0, right: 100, top: 0, bottom: 100, width: 100, height: 100 }; },
      });
    }
    return nodes.get(selector);
  }
  const storage = new Map();
  const location = { hash: '#home', protocol: 'file:', reload() {} };
  const document = {
    querySelector: node,
    querySelectorAll: s => s === 'dialog[open]' ? [node('#search-dialog'), node('#about-dialog')].filter(d => d.open) : [node('#search-dialog'), node('#about-dialog')],
    documentElement: { lang: '', style: { setProperty() {} }, scrollHeight: 4000 },
    body: node('body'),
    addEventListener(type, fn) { listeners.document[type] = fn; },
    title: '',
    activeElement: null,
  };
  const window = { CITOYEN_DATA: content, scrollTo() {}, addEventListener(type, fn) { listeners.window[type] = fn; } };
  const errors = [];
  const ctx = vm.createContext({
    document, window, location,
    localStorage: { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v) },
    navigator: { onLine: true },
    console: { error: e => errors.push(e) },
    setTimeout: () => 1, clearTimeout() {}, requestAnimationFrame: fn => fn(),
    scrollY: 0, innerHeight: 800, innerWidth: 1280, Blob, URL,
  });
  return { ctx, nodes, node, storage, location, listeners, errors };
}

test('All 249 reader views and chapter routes generate without runtime errors', async () => {
  const f = fixture(), api = await script.runInContext(f.ctx);
  assert.ok(f.node('#app').innerHTML.includes('Comprendre la France'));
  for (const language of ['fr', 'en', 'both']) {
    api.switchLanguage(language);
    for (const p of content.pages) {
      f.location.hash = '#page/' + p.id;
      api.render();
      const html = f.node('#app').innerHTML;
      assert.ok(html.includes('reading-body'));
      if (language === 'both') {
        assert.ok(html.includes('comparison-pairs'));
        for (const pair of p.pairs) {
          assert.ok(html.includes(pair.frHtml));
          assert.ok(html.includes(pair.enHtml));
        }
      } else {
        assert.ok(html.includes(p[language].html));
      }
    }
    for (const c of content.chapters) {
      f.location.hash = '#chapter/' + c.id;
      api.render();
      assert.ok(f.node('#app').innerHTML.includes('page-list'));
    }
  }
  assert.deepEqual(f.errors, []);
});

test('Read, mark-and-continue, undo, and bookmark labels persist cleanly', async () => {
  const f = fixture(), api = await script.runInContext(f.ctx);
  f.location.hash = '#page/p006'; api.render();
  function click(action) { return f.listeners.document.click({ target: { closest(selector) { return selector === '[data-action]' ? { dataset: { action }, focus() {} } : null; } } }); }
  assert.ok(f.node('#app').innerHTML.includes('Enregistrer'));
  await click('bookmark');
  assert.ok(f.node('#app').innerHTML.includes('Enregistrée · retirer'));
  await click('read-next');
  assert.equal(f.location.hash, '#page/p007');
  assert.ok(api.getState().read.includes('p006'));
  await click('undo-read');
  assert.equal(f.location.hash, '#page/p006');
  assert.ok(!api.getState().read.includes('p006'));
  await click('read');
  api.switchLanguage('en');
  assert.equal(f.location.hash, '#page/p006');
  assert.equal(api.getState().language, 'en');
  assert.ok(api.getState().read.includes('p006'));
  assert.ok(api.getState().bookmarks.includes('p006'));
  assert.ok(f.node('#app').innerHTML.includes('Saved · remove'));
  const stored = JSON.parse(f.storage.get('citoyen-study-v1'));
  assert.ok(stored.read.includes('p006'));
  await click('bookmark'); await click('read');
  assert.equal(api.getState().bookmarks.length, 0);
  assert.equal(api.getState().read.length, 0);
});

test('Skip to content focuses the lesson without changing its route or saved page', async () => {
  const f = fixture(), api = await script.runInContext(f.ctx);
  for (const id of ['p021', 'p053']) {
    f.location.hash = '#page/' + id; api.render();
    let prevented = false, focused = false, scrolled = false;
    f.node('#main').focus = () => { focused = true; };
    f.ctx.window.scrollTo = (x, y) => { scrolled = x === 0 && y === 0; };
    await f.listeners.document.click({ preventDefault() { prevented = true; }, target: { closest: selector => selector === '.skip' ? {} : null } });
    assert.ok(prevented && focused && scrolled);
    assert.equal(f.location.hash, '#page/' + id);
    assert.equal(api.getState().last, id);
  }
});

test('Page selector stays above the lesson and clear of previous and next navigation', async () => {
  const f = fixture(), api = await script.runInContext(f.ctx);
  for (const language of ['fr', 'en', 'both']) {
    f.location.hash = '#page/p021'; api.switchLanguage(language);
    const html = f.node('#app').innerHTML;
    assert.equal((html.match(/id="jump-page"/g) || []).length, 1);
    assert.ok(html.indexOf('id="jump-page"') < html.indexOf('reader-title'));
    const navigation = html.slice(html.indexOf('<nav class="page-navigation"'), html.indexOf('</nav>', html.indexOf('<nav class="page-navigation"')));
    assert.ok(navigation.includes('#page/p020') && navigation.includes('#page/p022'));
    assert.ok(!navigation.includes('<select'));
  }
  await f.listeners.document.change({ target: { id: 'jump-page', value: 'p053' } });
  assert.equal(f.location.hash, '#page/p053');
});

test('Explicit font size controls increment, decrement and reset without losing route', async () => {
  const f = fixture(), api = await script.runInContext(f.ctx);
  f.location.hash = '#page/p053'; api.render();
  function click(action) { return f.listeners.document.click({ target: { closest(selector) { return selector === '[data-action]' ? { dataset: { action }, focus() {} } : null; } } }); }
  assert.equal(api.getState().font, 18);
  await click('font-inc'); assert.equal(api.getState().font, 20);
  await click('font-inc'); assert.equal(api.getState().font, 22);
  await click('font-dec'); assert.equal(api.getState().font, 20);
  await click('font-reset'); assert.equal(api.getState().font, 18);
  assert.equal(f.location.hash, '#page/p053');
});

test('Search renders highlighted bilingual results, zero-result recovery and closes on Escape', async () => {
  const f = fixture(), api = await script.runInContext(f.ctx);
  api.openSearch();
  f.node('#search-input').events.input({ target: { value: 'laicite' } });
  assert.ok(f.node('#results').innerHTML.includes('#page/p010'));
  assert.ok(f.node('#results').innerHTML.includes('data-passage-target="p010-s3"'));
  assert.ok(f.node('#results').innerHTML.includes('<mark>'));
  f.node('#search-input').events.input({ target: { value: '<img onerror=bad>' } });
  assert.ok(!f.node('#results').innerHTML.includes('<img'));
  assert.ok(f.node('#results').innerHTML.includes('search-chip'));
  f.node('#search-input').events.keydown({ key: 'Escape', preventDefault() {} });
  assert.equal(f.node('#search-dialog').open, false);
  api.about();
  assert.ok(f.node('#about-body').innerHTML.includes('83'));
  assert.deepEqual(f.errors, []);
});

test('A search result on the current page navigates to its passage and exposes the matching language', async () => {
  const f = fixture(), api = await script.runInContext(f.ctx);
  f.location.hash = '#page/p010'; api.render();
  api.openSearch();
  let prevented = false;
  const target = f.node('.reading-body [data-passage="p010-s3"]');
  f.node('#results').events.click({
    preventDefault() { prevented = true; },
    target: { closest: s => s === 'a.search-result' ? {
      dataset: { passageTarget: 'p010-s3', query: 'secular', matchLanguage: 'en' },
      getAttribute: () => '#page/p010',
    } : null },
  });
  assert.ok(prevented);
  assert.equal(f.location.hash, '#page/p010');
  assert.equal(api.getState().language, 'en');
  assert.ok(target.classList.contains('passage-focus'));
});

test('Backup import previews and supports both Merge and Exact Replace with safety snapshot', async () => {
  const f = fixture(), api = await script.runInContext(f.ctx);
  f.location.hash = '#page/p010'; api.render();
  function click(action) { return f.listeners.document.click({ target: { closest(selector) { return selector === '[data-action]' ? { dataset: { action }, focus() {} } : null; } } }); }
  await click('read');
  api.about();
  const backup = {
    format: 'citoyen-study', version: 1, savedAt: '2026-12-16T00:00:00Z',
    state: { language: 'en', read: ['p005'], bookmarks: ['p005'], last: 'p005', font: 22, theme: 'dark', positions: { p005: { ratio: 0.4, passageId: 'p005-s1', passageOffset: 0.2 } } },
  };
  await f.listeners.document.change({ target: { id: 'import-file', files: [{ size: 500, text: async () => JSON.stringify(backup) }], value: 'backup.json' } });
  assert.ok(f.node('#about-body').innerHTML.includes('import-preview'));
  await click('apply-import-merge');
  assert.deepEqual([...api.getState().read].sort(), ['p005', 'p010']);
  assert.ok(f.storage.has('citoyen-study-v1-pre-import'));

  api.about();
  await f.listeners.document.change({ target: { id: 'import-file', files: [{ size: 500, text: async () => JSON.stringify(backup) }], value: 'backup.json' } });
  await click('apply-import-replace');
  assert.deepEqual([...api.getState().read], ['p005']);
  assert.equal(api.getState().theme, 'dark');
  assert.equal(api.getState().font, 22);
  assert.deepEqual({ ...api.getState().positions.p005 }, { ratio: 0.4, passageId: 'p005-s1', passageOffset: 0.2 });
  assert.equal(f.location.hash, '#page/p005');
  f.listeners.window.hashchange();
  assert.equal(api.getState().last, 'p005');
});

test('Service worker precaches all files and serves cached requests without the network', async () => {
  const handlers = {}, cache = new Map(); let networkCalls = 0;
  const storage = {
    open: async () => ({ addAll: async requests => requests.forEach(request => { assert.equal(request.cache, 'reload'); cache.set(request.url, { cached: true, url: request.url }); }) }),
    keys: async () => ['other-app', 'citoyen-old', 'citoyen-test'],
    delete: async key => { assert.ok(key.startsWith('citoyen-')); return true; },
    match: async req => cache.get(typeof req === 'object' ? req.url : req),
  };
  const self = { location: { origin: 'https://example.com' }, registration: { scope: 'https://example.com/citoyen/' }, clients: { claim: async () => {} }, addEventListener: (type, fn) => handlers[type] = fn, skipWaiting() {} };
  vm.runInNewContext(readFileSync(new URL('../dist/sw.js', import.meta.url), 'utf8'), { self, caches: storage, URL, Request, fetch: async () => { networkCalls++; throw Error('offline'); } });
  let pending; handlers.install({ waitUntil: p => pending = p }); await pending;
  assert.ok(cache.has('https://example.com/citoyen/content.json'));
  let response; handlers.fetch({ request: { url: 'https://example.com/citoyen/content.json', method: 'GET' }, respondWith: r => response = r });
  assert.equal((await response).cached, true); assert.equal(networkCalls, 0);
  handlers.activate({ waitUntil: p => pending = p }); await pending;
});

test('Light, Dark and AMOLED controls exist on every route and persist explicit selection', async () => {
  const f = fixture(), api = await script.runInContext(f.ctx);
  for (const hash of ['#home', '#chapter/values', '#page/p006', '#bookmarks', '#notes']) {
    f.location.hash = hash; api.render();
    const html = f.node('#app').innerHTML;
    assert.ok(html.includes('data-theme="light"'));
    assert.ok(html.includes('data-theme="dark"'));
    assert.ok(html.includes('data-theme="amoled"'));
    assert.ok(html.indexOf('data-theme="dark"') < html.indexOf('</header>'));
  }
  f.location.hash = '#page/p006'; api.render();
  for (const value of ['dark', 'amoled', 'light']) {
    await f.listeners.document.click({ target: { closest: selector => selector === '[data-theme]' ? { dataset: { theme: value } } : null } });
    assert.equal(api.getState().theme, value);
    assert.equal(api.getState().dark, value !== 'light');
    assert.equal(JSON.parse(f.storage.get('citoyen-study-v1')).theme, value);
    assert.equal(f.location.hash, '#page/p006');
  }
});

test('Map enlargement opens, steps zoom levels and closes without changing the lesson or translation', async () => {
  const f = fixture(), api = await script.runInContext(f.ctx);
  f.location.hash = '#page/p021'; api.switchLanguage('en');
  const html = f.node('#app').innerHTML;
  assert.ok(html.includes('Administrative map of France'));
  assert.ok(html.includes('visuals/carte-france.jpg'));
  assert.ok(html.includes(content.pages[20].en.html));
  await f.listeners.document.click({ target: { closest: s => s === '[data-figure]' ? { dataset: { figure: 'carte-france' }, focus() {} } : null } });
  assert.equal(f.node('#figure-dialog').open, true);
  assert.ok(f.node('#figure-image').src.endsWith('carte-france.jpg'));
  f.node('#figure-zoom').events.click(); assert.equal(f.node('#figure-image').style.width, '1800px');
  f.node('#figure-zoom-in').events.click(); assert.equal(f.node('#figure-image').style.width, '2430px');
  f.node('#figure-zoom-out').events.click(); assert.equal(f.node('#figure-image').style.width, '1800px');
  f.node('#figure-zoom').events.click(); assert.equal(f.node('#figure-image').style.width, '100%');
  f.node('#close-figure').events.click();
  assert.equal(f.node('#figure-dialog').open, false);
  assert.equal(f.location.hash, '#page/p021');
  assert.equal(api.getState().language, 'en');
});

test('Mobile drawer Escape resets aria-expanded and restores focus', async () => {
  const f = fixture(), api = await script.runInContext(f.ctx);
  let expanded = null, focused = false;
  const origQuery = f.ctx.document.querySelector;
  f.ctx.document.querySelector = s => {
    const n = origQuery(s);
    if (s === '[data-action="menu"]') {
      n.setAttribute = (k, v) => { if (k === 'aria-expanded') expanded = v; };
      n.focus = () => { focused = true; };
    }
    return n;
  };
  f.node('body').classList.add('menu-open');
  f.listeners.document.keydown({ key: 'Escape' });
  assert.equal(f.node('body').classList.contains('menu-open'), false);
  assert.equal(expanded, 'false');
  assert.equal(focused, true);
});

test('Homepage places learning paths before expandable Why guide and preserves purpose copy', async () => {
  const f = fixture(), api = await script.runInContext(f.ctx);
  for (const [l, heading] of [['fr', 'POURQUOI CE GUIDE ?'], ['en', 'WHY THIS GUIDE?']]) {
    api.switchLanguage(l);
    const html = f.node('#app').innerHTML;
    assert.ok(html.includes(heading));
    assert.ok(html.indexOf('chapters-grid') < html.indexOf('why-guide'));
  }
});

test('Compact phone appearance selector persists all three themes', async () => {
  const f = fixture(), api = await script.runInContext(f.ctx);
  for (const value of ['dark', 'amoled', 'light']) {
    await f.listeners.document.change({ target: { id: 'theme-select', value } });
    assert.equal(api.getState().theme, value);
    assert.ok(f.node('#app').innerHTML.includes('value="' + value + '" selected'));
  }
});
