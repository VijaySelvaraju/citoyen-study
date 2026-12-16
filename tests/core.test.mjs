import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { validState, parseRoute, searchPages, searchMatches, readingMinutes, escapeHTML, positionRatio } from '../site/core.js';

const data = JSON.parse(readFileSync(new URL('../dist/content.json', import.meta.url)));

test('Every page 1–83 has French and English content in the original order', () => {
  assert.deepEqual(data.pages.map(p => p.number), Array.from({ length: 83 }, (_, i) => i + 1));
  for (const lang of ['fr', 'en']) {
    const source = readFileSync(new URL(`../content/${lang}.md`, import.meta.url), 'utf8').split(/^# (?:Notes éditoriales|Editorial notes)/m)[0];
    const starts = [...source.matchAll(/^## Page (\d+) — (.+)$/gm)];
    data.pages.forEach((p, i) => {
      const expected = source.slice(starts[i].index + starts[i][0].length, starts[i + 1]?.index ?? source.length).trim();
      assert.equal(p[lang].markdown, expected, `${lang} page ${i + 1}`);
      assert.ok(p[lang].html.length > 0);
      assert.ok(p[lang].html.includes('data-passage='));
    });
  }
});

test('Semantic passage pairs align all 83 pages without losing source content', () => {
  for (const p of data.pages) {
    assert.ok(Array.isArray(p.pairs) && p.pairs.length >= 1, p.id);
    for (const pair of p.pairs) {
      assert.ok(pair.id.startsWith(p.id + '-s'));
      assert.ok(pair.frHtml.length > 0 && pair.enHtml.length > 0);
    }
  }
  const p53 = data.pages[52];
  const heritagePair = p53.pairs.find(x => x.frText.includes('Journées du patrimoine'));
  assert.ok(heritagePair, 'p053 has Heritage Days pair');
  assert.ok(heritagePair.enText.includes('Heritage Days'), 'p053 Heritage Days sidebar aligns FR and EN');
});

test('Blockquotes render cleanly as conversion notes without raw > markers', () => {
  for (const n of [18, 21, 72]) {
    const p = data.pages[n - 1];
    assert.ok(p.fr.html.includes('<blockquote class="conversion-note">'), `p${n} blockquote`);
    assert.ok(!p.fr.html.includes('&gt; Note de conversion'), `p${n} no raw >`);
  }
});

test('Editorial notes remain separate and attach to all relevant pages', () => {
  assert.equal(data.notes.length, 14);
  assert.deepEqual(data.notes.find(n => n.id === 'E2').pages, [22, 23]);
  assert.ok(data.notes.find(n => n.id === 'E11').pages.includes(76));
  for (const n of data.notes) {
    assert.ok(n.fr);
    assert.ok(n.en);
    assert.ok(n.pages.every(p => p >= 1 && p <= 83));
  }
  assert.ok(!data.pages[82].fr.markdown.includes('Notes éditoriales'));
});

test('Search ignores accents and case, highlights matches, identifies language and locates passage', () => {
  assert.ok(searchPages(data.pages, 'LAICITE').some(p => p.number === 10));
  assert.ok(searchPages(data.pages, 'secular').some(p => p.number === 10));
  assert.equal(searchPages(data.pages, 'zzzz-nonexistent-qqqq').length, 0);
  assert.deepEqual(searchPages(data.pages, '  '), []);

  const unaccented = searchMatches(data.pages, 'laicite', 'fr');
  const p10Match = unaccented.find(m => m.page.number === 10);
  assert.ok(p10Match);
  assert.ok(p10Match.langs.includes('fr'));
  assert.equal(p10Match.passageId, 'p010-s3');
  assert.ok(p10Match.snippetHtml.includes('<mark>laïcité</mark>') || p10Match.snippetHtml.includes('<mark>Laïcité</mark>') || p10Match.snippetHtml.includes('<mark>laïque</mark>'));

  const enMatchInFrMode = searchMatches(data.pages, 'citizenship', 'fr');
  assert.ok(enMatchInFrMode.length > 0);
  assert.ok(enMatchInFrMode.every(m => m.langs.includes('en')));
  assert.equal(enMatchInFrMode[0].displayLang, 'en');
  assert.ok(enMatchInFrMode[0].snippetHtml.toLowerCase().includes('<mark>citizenship</mark>'));
});

test('Empty divider and notes pages do not count as reading minutes', () => {
  assert.equal(readingMinutes(data.pages[1].fr.markdown, 2), 0);
  assert.equal(readingMinutes(data.pages[81].fr.markdown, 82), 0);
  assert.ok(readingMinutes(data.pages[9].fr.markdown, 10) >= 1);
});

test('Stored state survives malformed or stale input and preserves passage anchors', () => {
  assert.equal(validState(null).language, 'fr');
  const s = validState({
    language: 'xx',
    read: ['p006', 'p006', 'p084', 'p000', 'bad'],
    bookmarks: 'bad',
    font: 999,
    last: 'p999',
    positions: {
      p006: 0.4,
      p007: Infinity,
      p008: -1,
      p053: { ratio: 0.35, passageId: 'p053-s3', passageOffset: 0.25 },
      p054: { ratio: 0.5, passageId: 'bad-id', passageOffset: 2 },
    },
  });
  assert.deepEqual(s.read, ['p006']);
  assert.deepEqual(s.bookmarks, []);
  assert.equal(s.last, null);
  assert.equal(s.font, 18);
  assert.equal(s.positions.p006, 0.4);
  assert.deepEqual(s.positions.p053, { ratio: 0.35, passageId: 'p053-s3', passageOffset: 0.25 });
  assert.deepEqual(s.positions.p054, { ratio: 0.5 });
  assert.equal(positionRatio(s.positions.p053), 0.35);
});

test('Deep links are stable across locales and hosting subpaths', () => {
  assert.deepEqual(parseRoute('#page/p078'), { kind: 'page', id: 'p078' });
  assert.deepEqual(parseRoute('#chapter/history'), { kind: 'chapter', id: 'history' });
  assert.deepEqual(parseRoute('#bad'), { kind: 'home' });
  assert.equal(new URL('./content.json', 'https://example.github.io/citoyen/').pathname, '/citoyen/content.json');
});

test('Untrusted display text is escaped', () => assert.equal(escapeHTML('<img onerror="x">'), '&lt;img onerror=&quot;x&quot;&gt;'));

test('Manifest and precache work at a GitHub Pages repository path', () => {
  const m = JSON.parse(readFileSync(new URL('../dist/manifest.webmanifest', import.meta.url)));
  assert.equal(m.start_url, './');
  assert.equal(m.scope, './');
  for (const icon of m.icons) assert.ok(existsSync(new URL('../dist/' + icon.src, import.meta.url)));
  const sw = readFileSync(new URL('../dist/sw.js', import.meta.url), 'utf8');
  for (const f of ['content.json', 'app.js', 'core.js', 'styles.css', 'index.html']) assert.ok(sw.includes('./' + f));
  assert.ok(!sw.includes('__VERSION__'));
  const publicContent = JSON.stringify(data);
  assert.ok(!publicContent.includes('libfile_'));
  assert.ok(!publicContent.includes('chatgpt.com/library'));
});

test('Every source visual is bilingual, attached to a lesson and included in offline assets', () => {
  const manifest = JSON.parse(readFileSync(new URL('../content/visuals.json', import.meta.url)));
  assert.equal(manifest.sourcePageCount, 83);
  assert.equal(data.visuals.length, 31);
  const sw = readFileSync(new URL('../dist/sw.js', import.meta.url), 'utf8');
  for (const f of data.visuals) {
    assert.ok(data.pages.some(p => p.number === f.page));
    assert.ok(existsSync(new URL('../dist/' + f.src, import.meta.url)));
    assert.ok(sw.includes('./' + f.src));
    assert.ok(f.width > 0 && f.height > 0);
    for (const l of ['fr', 'en']) {
      assert.ok(f.title[l]);
      assert.ok(f.alt[l]);
    }
  }
  assert.equal(data.visuals.find(f => f.id === 'carte-france').page, 21);
  assert.equal(data.visuals.find(f => f.id === 'carte-europe').page, 22);
  assert.equal(data.visuals.find(f => f.id === 'garonne').page, 51);
});

test('Existing AMOLED preferences migrate without losing bookmarks or changing appearance', () => {
  const s = validState({ dark: true, bookmarks: ['p021'] });
  assert.equal(s.theme, 'amoled');
  assert.deepEqual(s.bookmarks, ['p021']);
  assert.equal(validState({ theme: 'dark' }).theme, 'dark');
  assert.equal(validState({ theme: 'light', dark: true }).dark, false);
  assert.equal(validState({ theme: 'invalid' }).theme, 'light');
});
