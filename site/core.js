export const STORAGE_KEY = 'citoyen-study-v1';
export const PRE_IMPORT_KEY = 'citoyen-study-v1-pre-import';
export const FONT_SIZES = [15, 16, 17, 18, 20, 22, 24];

export function normalize(text) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function escapeHTML(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

function validPageId(s) {
  return typeof s === 'string' && /^p\d{3}$/.test(s) && +s.slice(1) >= 1 && +s.slice(1) <= 83;
}

function validPosition(v) {
  if (Number.isFinite(v) && v >= 0 && v <= 1) return v;
  if (v && typeof v === 'object' && Number.isFinite(v.ratio) && v.ratio >= 0 && v.ratio <= 1) {
    const out = { ratio: v.ratio };
    if (typeof v.passageId === 'string' && /^p\d{3}-s\d+$/.test(v.passageId)) {
      out.passageId = v.passageId;
    }
    if (Number.isFinite(v.passageOffset) && v.passageOffset >= 0 && v.passageOffset <= 1) {
      out.passageOffset = v.passageOffset;
    }
    return out;
  }
  return null;
}

export function positionRatio(v) {
  if (Number.isFinite(v)) return v;
  if (v && typeof v === 'object' && Number.isFinite(v.ratio)) return v.ratio;
  return 0;
}

export function validState(raw) {
  const x = raw && typeof raw === 'object' ? raw : {};
  const ids = a => (Array.isArray(a) ? [...new Set(a.filter(validPageId))] : []);
  const theme = ['light', 'dark', 'amoled'].includes(x.theme)
    ? x.theme
    : (x.dark ? 'amoled' : 'light');
  const positions = {};
  if (x.positions && typeof x.positions === 'object') {
    for (const [k, v] of Object.entries(x.positions)) {
      if (!validPageId(k)) continue;
      const vp = validPosition(v);
      if (vp !== null) positions[k] = vp;
    }
  }
  return {
    language: ['fr', 'en', 'both'].includes(x.language) ? x.language : 'fr',
    read: ids(x.read),
    bookmarks: ids(x.bookmarks),
    last: validPageId(x.last) ? x.last : null,
    font: FONT_SIZES.includes(x.font) ? x.font : 18,
    theme,
    dark: theme !== 'light',
    positions,
    compareAll: Boolean(x.compareAll),
    guideDismissed: Boolean(x.guideDismissed),
  };
}

export function parseRoute(hash) {
  const [kind, id] = hash.replace(/^#/, '').split('/');
  return ['page', 'chapter'].includes(kind) && id
    ? { kind, id }
    : ['bookmarks', 'notes'].includes(kind)
      ? { kind }
      : { kind: 'home' };
}

export function normalizeWithMap(text) {
  let norm = '';
  const origStarts = [];
  const origEnds = [];
  let i = 0;
  while (i < text.length) {
    const cp = text.codePointAt(i);
    const charLen = cp > 0xffff ? 2 : 1;
    const ch = text.slice(i, i + charLen);
    const decomposed = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (let j = 0; j < decomposed.length; j++) {
      norm += decomposed[j];
      origStarts.push(i);
      origEnds.push(i + charLen);
    }
    i += charLen;
  }
  return { norm, origStarts, origEnds };
}

export function findMatchRanges(text, words) {
  if (!text || !words.length) return [];
  const { norm, origStarts, origEnds } = normalizeWithMap(text);
  const raw = [];
  for (const w of words) {
    if (!w) continue;
    let from = 0;
    while (from < norm.length) {
      const idx = norm.indexOf(w, from);
      if (idx < 0) break;
      const start = origStarts[idx];
      const end = origEnds[idx + w.length - 1];
      raw.push([start, end]);
      from = idx + w.length;
    }
  }
  if (!raw.length) return [];
  raw.sort((a, b) => a[0] - b[0]);
  const merged = [raw[0]];
  for (let i = 1; i < raw.length; i++) {
    const prev = merged[merged.length - 1];
    if (raw[i][0] <= prev[1]) prev[1] = Math.max(prev[1], raw[i][1]);
    else merged.push(raw[i]);
  }
  return merged;
}

export function buildSnippetHTML(text, words) {
  const clean = text.replace(/[#*|>`]/g, '').replace(/\s+/g, ' ').trim();
  const ranges = findMatchRanges(clean, words);
  if (!ranges.length) {
    const end = Math.min(clean.length, 180);
    return escapeHTML(clean.slice(0, end)) + (clean.length > end ? '…' : '');
  }
  const first = ranges[0];
  let start = Math.max(0, first[0] - 55);
  if (start > 0) {
    const space = clean.indexOf(' ', start);
    if (space > 0 && space < first[0]) start = space + 1;
  }
  let end = Math.min(clean.length, start + 190);
  if (end < clean.length) {
    const lastSpace = clean.lastIndexOf(' ', end);
    if (lastSpace > first[1]) end = lastSpace;
  }
  let out = start > 0 ? '…' : '';
  let cursor = start;
  for (const [rs, re] of ranges) {
    if (re <= start || rs >= end) continue;
    const s = Math.max(start, rs);
    const e = Math.min(end, re);
    if (s > cursor) out += escapeHTML(clean.slice(cursor, s));
    out += '<mark>' + escapeHTML(clean.slice(s, e)) + '</mark>';
    cursor = e;
  }
  if (cursor < end) out += escapeHTML(clean.slice(cursor, end));
  if (end < clean.length) out += '…';
  return out;
}

export function searchPages(pages, query) {
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return pages.filter(p =>
    words.every(w => normalize(p.fr.title + ' ' + p.fr.markdown + ' ' + p.en.title + ' ' + p.en.markdown).includes(w))
  );
}

export function searchMatches(pages, query, preferredLang = 'fr') {
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const results = [];
  for (const p of pages) {
    const frNorm = normalize(p.fr.title + ' ' + p.fr.markdown);
    const enNorm = normalize(p.en.title + ' ' + p.en.markdown);
    const frMatches = words.every(w => frNorm.includes(w));
    const enMatches = words.every(w => enNorm.includes(w));
    const crossMatches = !frMatches && !enMatches && words.every(w => (frNorm + ' ' + enNorm).includes(w));
    if (!frMatches && !enMatches && !crossMatches) continue;

    const langs = [];
    if (frMatches) langs.push('fr');
    if (enMatches) langs.push('en');
    if (!langs.length) langs.push('fr', 'en');

    const displayLang = langs.includes(preferredLang) ? preferredLang : langs[0];
    let passageId = p.pairs?.[0]?.id || null;
    let snippetSource = p[displayLang].markdown;

    if (p.pairs?.length) {
      const textKey = displayLang === 'en' ? 'enText' : 'frText';
      const exactPair = p.pairs.find(pair => words.every(w => normalize(pair[textKey] || '').includes(w)));
      const anyPair = exactPair || p.pairs.find(pair => words.some(w => normalize((pair[textKey] || '') + ' ' + (pair.frText || '') + ' ' + (pair.enText || '')).includes(w)));
      if (anyPair) {
        passageId = anyPair.id;
        if (exactPair) snippetSource = anyPair[textKey];
      }
    }
    if (!findMatchRanges(snippetSource, words).length && findMatchRanges(p[displayLang].title, words).length) {
      snippetSource = p[displayLang].title + ' — ' + snippetSource;
    }
    results.push({
      page: p,
      langs,
      displayLang,
      passageId,
      snippetHtml: buildSnippetHTML(snippetSource, words),
    });
  }
  return results;
}

export function readingMinutes(text, pageNumber = null) {
  if (pageNumber === 2 || pageNumber === 82) return 0;
  return Math.max(1, Math.ceil(text.split(/\s+/).length / 200));
}
