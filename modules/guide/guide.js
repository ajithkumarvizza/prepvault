// User Guide & Help Centre: documentation home, 24 guide sections, guide search,
// section bookmarks, a single-page printable guide and the "Explore All Features" catalogue.
// Content lives in js/guide/content.js (plain data); the feature catalogue in js/guide/features.js.
import { html, raw, esc, debounce, normalizeText } from '../../js/utils.js';
import { icon, icons, on, toast } from '../../js/ui.js';
import { navigate } from '../../js/router.js';
import { CHAPTERS, GROUPS, chapterById } from '../../js/guide/content.js';
import { partHtml, blockText, block } from '../../js/guide/render.js';
import { featureCatalogue, CATEGORIES, STATUS } from '../../js/guide/features.js';

const STORE = 'pv.guide';
const loadPrefs = () => { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } };
const savePrefs = p => { try { localStorage.setItem(STORE, JSON.stringify(p)); } catch { /* storage full or blocked */ } };
const bookmarks = () => new Set(loadPrefs().bookmarks || []);
function toggleBookmark(key) {
  const p = loadPrefs(); const set = new Set(p.bookmarks || []);
  const on = !set.has(key);
  if (on) set.add(key); else set.delete(key);
  savePrefs({ ...p, bookmarks: [...set] });
  return on;
}
const href = (chap, part) => `#/guide/${chap}${part ? `?part=${encodeURIComponent(part)}` : ''}`;

// ---- search -----------------------------------------------------------------
let INDEX = null;
function searchIndex() {
  if (INDEX) return INDEX;
  INDEX = [];
  for (const c of CHAPTERS) {
    INDEX.push({ chap: c, part: null, title: c.title, text: `${c.title} ${c.summary} ${(c.keywords || []).join(' ')}` });
    for (const p of c.parts) INDEX.push({ chap: c, part: p, title: p.title, text: `${p.title} ${p.blocks.map(blockText).join(' ')}` });
  }
  return INDEX;
}
function snippet(text, terms) {
  const flat = text.replace(/\s+/g, ' ').trim();
  const low = flat.toLowerCase();
  let at = -1;
  for (const t of terms) { const i = low.indexOf(t); if (i >= 0 && (at < 0 || i < at)) at = i; }
  const start = Math.max(0, at - 70);
  let s = (start ? '…' : '') + flat.slice(start, start + 220) + (start + 220 < flat.length ? '…' : '');
  s = esc(s);
  for (const t of terms) if (t.length > 1) s = s.replace(new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'), '<mark>$1</mark>');
  return raw(s);
}
export function searchGuide(query, limit = 40) {
  const terms = normalizeText(query).split(' ').filter(Boolean);
  if (!terms.length) return [];
  // each term must start a word ("mark" finds "marked" but not "bookmark"); the whole phrase ranks highest
  const phrase = terms.join(' ');
  const starts = (hay, t) => hay.startsWith(t) || hay.includes(' ' + t);
  return searchIndex().map(e => {
    const hay = normalizeText(e.text), ttl = normalizeText(e.title);
    let s = 0;
    for (const t of terms) { if (!starts(hay, t)) return null; s += starts(ttl, t) ? 4 : 1; }
    if (terms.length > 1 && starts(hay, phrase)) s += 6 + (hay.split(phrase).length - 1);
    if (terms.length > 1 && starts(ttl, phrase)) s += 8;
    if (!e.part) s += 2;
    return { ...e, s };
  }).filter(Boolean).sort((a, b) => b.s - a.s).slice(0, limit).map(e => ({ ...e, snip: snippet(e.text, terms) }));
}

// ---- layout pieces ---------------------------------------------------------
function navHtml(activeId) {
  const bm = bookmarks();
  const link = (id, label, ic, extra = '') => html`<a href="#/guide${id ? '/' + id : ''}" data-gnav="${id || 'home'}" class="${activeId === (id || 'home') ? 'is-active' : ''}" ${raw(activeId === (id || 'home') ? 'aria-current="page"' : '')}>${icon(ic)}<span>${label}</span>${extra}</a>`;
  return html`
    <div class="g-nav__search">${icon('search')}<input class="input" type="search" id="g-search" placeholder="Search the guide…" aria-label="Search the user guide" autocomplete="off"></div>
    ${link('', 'Help Centre home', 'life-buoy')}
    ${link('features', 'Explore all features', 'layout-grid')}
    ${link('all', 'Complete guide (one page)', 'book-open-text')}
    ${GROUPS.map(g => html`<div class="g-nav__group">${g.label}</div>
      ${CHAPTERS.filter(c => c.group === g.id).map(c => link(c.id, `${c.n}. ${c.title}`, c.icon, bm.has(c.id) ? html`<span class="g-nav__bm" title="Bookmarked">${icon('bookmark')}</span>` : ''))}`)}`;
}

function shell(view, { active, crumbs, main, toc = '' }) {
  view.innerHTML = String(html`
    <div class="g-layout">
      <button class="btn g-menu-toggle g-noprint" id="g-menu" aria-expanded="false" aria-controls="g-nav">${icon('menu')} <span>Guide menu · ${crumbs[crumbs.length - 1].label}</span>${icon('chevron-down')}</button>
      <nav class="g-nav" id="g-nav" aria-label="User guide sections">${navHtml(active)}</nav>
      <div class="g-main" id="g-main">
        <nav class="crumbs g-crumbs" aria-label="Breadcrumb">${crumbs.map((c, i) => html`${i ? icon('chevron-right', 'xs') : ''}${c.href ? html`<a href="${c.href}">${c.label}</a>` : html`<span aria-current="page">${c.label}</span>`}`)}</nav>
        <div id="g-content">${raw(main)}</div>
      </div>
      ${toc ? html`<aside class="g-toc" aria-label="On this page">${raw(toc)}</aside>` : ''}
    </div>`);
}

function pager(idx) {
  const prev = CHAPTERS[idx - 1], next = CHAPTERS[idx + 1];
  return html`<nav class="g-pager" aria-label="Previous and next guide sections">
    ${prev ? html`<a href="${href(prev.id)}"><span>${icon('arrow-left', 'xs')} Previous</span><strong>${prev.n}. ${prev.title}</strong></a>` : ''}
    ${next ? html`<a class="is-next" href="${href(next.id)}"><span>Next ${icon('arrow-right', 'xs')}</span><strong>${next.n}. ${next.title}</strong></a>` : ''}
  </nav>`;
}

function chapterHead(c) {
  const bm = bookmarks().has(c.id);
  return html`<header class="g-hero">
    <span class="g-hero__icon">${icon(c.icon)}</span>
    <div style="min-width:0">
      <span class="badge badge-primary">Section ${c.n} of ${CHAPTERS.length}</span>
      <h1>${c.title}</h1>
      <p>${c.summary}</p>
      <div class="g-hero__actions">
        ${(c.open || []).map((o, i) => html`<a class="btn btn-sm ${i ? '' : 'btn-primary'}" href="${o.href}">${icon(o.icon || 'external-link')} ${o.label}</a>`)}
        <button class="btn btn-sm" data-bm="${c.id}" aria-pressed="${bm}">${icon(bm ? 'bookmark-check' : 'bookmark')} <span>${bm ? 'Bookmarked' : 'Bookmark'}</span></button>
        <button class="btn btn-sm btn-ghost" data-expand="1">${icon('chevrons-down-up')} Expand all</button>
        <button class="btn btn-sm btn-ghost" data-expand="0">${icon('chevrons-up-down')} Collapse all</button>
        <button class="btn btn-sm btn-ghost" data-print>${icon('printer')} Print</button>
      </div>
    </div>
  </header>`;
}

function partWithBookmark(c, p, bmSet) {
  const key = `${c.id}/${p.id}`;
  const marked = bmSet.has(key);
  return String(partHtml(p)).replace('<h3>', `<button class="g-part__bm" type="button" data-bm="${esc(key)}" aria-pressed="${marked}" aria-label="${marked ? 'Remove bookmark' : 'Bookmark this part'}: ${esc(p.title)}" title="${marked ? 'Bookmarked' : 'Bookmark this part'}"><i data-lucide="${marked ? 'bookmark-check' : 'bookmark'}"></i></button><h3>`);
}

// ---- pages -----------------------------------------------------------------
function homeMain() {
  const bm = [...bookmarks()];
  const quick = chapterById('welcome');
  const qs = quick.parts.find(p => p.id === 'quick-start');
  return html`
    <header class="g-hero g-hero--home">
      <span class="g-hero__icon">${icon('life-buoy')}</span>
      <div style="min-width:0">
        <span class="badge badge-insight">${icon('sparkles')} User Guide &amp; Help Centre</span>
        <h1>Learn PrepVault, one feature at a time</h1>
        <p>Everything PrepVault can do for your UGC NET and RBI Grade B preparation: what each feature is for, where to find it and how to use it, step by step. All of it works offline.</p>
        <div class="g-hero__actions">
          <a class="btn btn-primary" href="#/guide/getting-started">${icon('rocket')} Start the quick tour</a>
          <a class="btn" href="#/guide/features">${icon('layout-grid')} Explore all features</a>
          <a class="btn btn-ghost" href="#/guide/faq">${icon('help-circle')} FAQ</a>
        </div>
      </div>
    </header>

    <section class="g-new card">
      <div class="g-new__head">${icon('hand')}<div><h2>New to this application?</h2><p>Read these three short sections first. Together they take about ten minutes.</p></div></div>
      <div class="g-cards">
        ${['welcome', 'getting-started', 'offline'].map(id => { const c = chapterById(id); return html`<a class="g-card is-link" href="${href(id)}"><span class="g-card__icon">${icon(c.icon)}</span><span class="g-card__title">${c.n}. ${c.title}</span><span class="g-card__text">${c.summary}</span></a>`; })}
      </div>
    </section>

    <section class="g-section">
      <h2 class="g-h2">${icon('zap')} Quick Start</h2>
      ${qs.blocks.map(block)}
    </section>

    <section class="g-section">
      <h2 class="g-h2">${icon('target')} How to prepare effectively</h2>
      ${quick.parts.find(p => p.id === 'prepare-effectively').blocks.map(block)}
    </section>

    ${bm.length ? html`<section class="g-section"><h2 class="g-h2">${icon('bookmark')} Your bookmarked sections</h2>
      <div class="list card" style="padding:6px">${bm.map(k => { const [cid, pid] = k.split('/'); const c = chapterById(cid); if (!c) return ''; const p = pid && c.parts.find(x => x.id === pid);
        if (pid && !p) return '';
        return html`<a class="list-item" href="${href(cid, pid)}"><span class="list-item__icon">${icon(c.icon)}</span><span class="list-item__body"><span class="list-item__title">${p ? p.title : c.title}</span><span class="list-item__meta">Section ${c.n} · ${c.title}</span></span></a>`; })}</div></section>` : ''}

    <section class="g-section">
      <h2 class="g-h2">${icon('library-big')} All guide sections</h2>
      ${GROUPS.map(g => html`<h3 class="g-h3">${g.label}</h3><div class="g-cards">${CHAPTERS.filter(c => c.group === g.id).map(c => html`<a class="g-card is-link" href="${href(c.id)}"><span class="g-card__icon">${icon(c.icon)}</span><span class="g-card__title">${c.n}. ${c.title}</span><span class="g-card__text">${c.summary}</span></a>`)}</div>`)}
    </section>`;
}

function chapterMain(c, idx) {
  const bm = bookmarks();
  return html`${chapterHead(c)}
    ${raw(c.parts.map(p => partWithBookmark(c, p, bm)).join(''))}
    ${pager(idx)}`;
}
function tocHtml(c) {
  return html`<strong>On this page</strong>${c.parts.map(p => html`<a href="${href(c.id, p.id)}" data-toc="${p.id}">${p.title}</a>`)}`;
}

function allMain() {
  return html`<header class="g-hero">
      <span class="g-hero__icon">${icon('book-open-text')}</span>
      <div style="min-width:0"><span class="badge badge-primary">Complete guide</span><h1>The complete PrepVault user guide</h1>
      <p>All ${CHAPTERS.length} sections on one page, fully expanded. Use this view to read straight through or to print the whole manual.</p>
      <div class="g-hero__actions"><button class="btn btn-primary btn-sm" data-print>${icon('printer')} Print the complete guide</button></div></div>
    </header>
    <nav class="card g-contents" aria-label="Contents"><h2 class="g-h2" style="margin-top:0">${icon('list')} Contents</h2>
      <ol>${CHAPTERS.map(c => html`<li><a href="#/guide/all?part=chap-${c.id}">${c.title}</a></li>`)}</ol></nav>
    ${CHAPTERS.map(c => html`<section class="g-chapter" id="chap-${c.id}">
      <h2 class="g-chapter__title">${icon(c.icon)} ${c.n}. ${c.title}</h2><p class="g-chapter__sum">${c.summary}</p>
      ${c.parts.map(p => partHtml(p))}</section>`)}`;
}

function featuresMain(list) {
  const counts = Object.fromEntries(Object.keys(STATUS).map(s => [s, list.filter(f => f.status === s).length]));
  return html`<header class="g-hero">
      <span class="g-hero__icon">${icon('layout-grid')}</span>
      <div style="min-width:0"><span class="badge badge-primary">Feature discovery</span><h1>Explore all features</h1>
      <p>Every PrepVault feature as a card: what it does, why it helps and how to use it. The status of each card is checked against the pages that actually exist in this copy of the app.</p>
      <div class="g-statline">${Object.entries(STATUS).map(([k, s]) => html`<span class="badge badge-${s.tone}">${icon(s.icon)} ${counts[k]} ${s.label}</span>`)}</div></div>
    </header>
    <div class="filter-bar g-ffilter">
      <div class="g-nav__search" style="margin:0;flex:1;min-width:min(240px,100%)">${icon('search')}<input class="input" type="search" id="f-q" placeholder="Filter features…" aria-label="Filter features"></div>
      <select class="select" id="f-status" aria-label="Filter by status" style="width:auto">
        <option value="">All statuses</option>${Object.entries(STATUS).map(([k, s]) => html`<option value="${k}">${s.label}</option>`)}
      </select>
    </div>
    <div class="g-chips" role="group" aria-label="Filter by category">
      <button class="chip is-active" data-cat="" aria-pressed="true">All <b>${list.length}</b></button>
      ${CATEGORIES.map(c => html`<button class="chip" data-cat="${c.id}" aria-pressed="false">${icon(c.icon)} ${c.label} <b>${list.filter(f => f.category === c.id).length}</b></button>`)}
    </div>
    <p class="small muted" id="f-count" role="status" aria-live="polite"></p>
    <div class="f-grid" id="f-grid"></div>`;
}
function featureCard(f) {
  const s = STATUS[f.status];
  const cat = CATEGORIES.find(c => c.id === f.category);
  return html`<article class="f-card" data-status="${f.status}">
    <div class="f-card__head"><span class="f-card__icon">${icon(f.icon)}</span>
      <div style="flex:1;min-width:0"><h3>${f.name}</h3><span class="xs muted">${cat?.label || ''}${f.exams ? ' · ' + f.exams : ''}</span></div>
      <span class="badge badge-${s.tone}">${s.label}</span></div>
    <p>${f.description}</p>
    <dl><dt>Purpose</dt><dd>${f.purpose}</dd><dt>How to use it</dt><dd><ol class="f-steps">${f.howTo.map(h => html`<li>${h}</li>`)}</ol></dd>
      ${f.where ? html`<dt>Where to find it</dt><dd>${f.where}</dd>` : ''}
      ${f.statusNote ? html`<dt>Status note</dt><dd>${f.statusNote}</dd>` : ''}</dl>
    <div class="f-card__actions">
      ${f.status === 'available' && f.route ? html`<a class="btn btn-sm btn-primary" href="#${f.route}">${icon('external-link')} Open feature</a>` : html`<button class="btn btn-sm" disabled>${icon('clock')} Not available yet</button>`}
      ${f.guide ? html`<a class="btn btn-sm btn-ghost" href="${href(...f.guide.split('/'))}">${icon('book-open')} Read the guide</a>` : ''}
    </div>
  </article>`;
}

function searchMain(q) {
  const hits = searchGuide(q);
  const feats = featureCatalogue().filter(f => normalizeText(`${f.name} ${f.description} ${f.purpose}`).includes(normalizeText(q)));
  return html`<header class="g-hero"><span class="g-hero__icon">${icon('search')}</span><div style="min-width:0"><h1>Search results</h1>
      <p>${hits.length} guide result${hits.length === 1 ? '' : 's'}${feats.length ? ` and ${feats.length} feature${feats.length === 1 ? '' : 's'}` : ''} for “${q}”.</p></div></header>
    ${feats.length ? html`<h2 class="g-h2">${icon('layout-grid')} Features</h2><div class="g-cards">${feats.slice(0, 6).map(f => html`<a class="g-card is-link" href="${f.guide ? href(...f.guide.split('/')) : '#/guide/features'}"><span class="g-card__icon">${icon(f.icon)}</span><span class="g-card__title">${f.name}</span><span class="g-card__text">${f.description}</span></a>`)}</div>` : ''}
    ${hits.length ? html`<h2 class="g-h2">${icon('book-open')} Guide</h2><div class="list card g-results" style="padding:6px">${hits.map(h => html`<a class="list-item" href="${href(h.chap.id, h.part?.id)}"><span class="list-item__icon">${icon(h.chap.icon)}</span><span class="list-item__body"><span class="list-item__title">${h.title}</span><span class="list-item__meta">Section ${h.chap.n} · ${h.chap.title}</span><span class="small muted g-snip">${h.snip}</span></span></a>`)}</div>`
      : html`<div class="card empty"><div class="empty__icon">${icon('search-x')}</div><h3>No guide results</h3><p>Try a shorter word, such as “backup”, “timer”, “weak” or “answer key”, or browse the FAQ.</p><a class="btn" href="#/guide/faq">Open the FAQ</a></div>`}`;
}

// ---- behaviour ---------------------------------------------------------------
function wireCommon(view, cleanups) {
  const menu = view.querySelector('#g-menu');
  const nav = view.querySelector('#g-nav');
  menu?.addEventListener('click', () => { const open = !nav.classList.contains('is-open'); nav.classList.toggle('is-open', open); menu.setAttribute('aria-expanded', open); });

  // reading progress bar + back-to-top, attached to <body> so the view's entry animation cannot offset them
  const bar = document.createElement('div'); bar.className = 'g-progress g-noprint'; bar.setAttribute('aria-hidden', 'true');
  const top = document.createElement('button'); top.className = 'btn btn-primary g-totop g-noprint'; top.setAttribute('aria-label', 'Back to top'); top.innerHTML = '<i data-lucide="arrow-up"></i>';
  document.body.append(bar, top); icons(top);
  top.addEventListener('click', () => { window.scrollTo({ top: 0, behavior: 'smooth' }); document.getElementById('g-main')?.focus?.(); });
  const onScroll = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.width = (max > 0 ? Math.min(100, (scrollY / max) * 100) : 0) + '%';
    top.classList.toggle('is-visible', scrollY > 600);
  };
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  cleanups.push(() => { removeEventListener('scroll', onScroll); bar.remove(); top.remove(); });

  const input = view.querySelector('#g-search');
  const content = view.querySelector('#g-content');
  let before = null;
  const run = debounce(() => {
    const q = input.value.trim();
    if (q.length < 2) { if (before != null) { content.innerHTML = before; before = null; icons(content); } return; }
    if (before == null) before = content.innerHTML;
    content.innerHTML = String(searchMain(q));
    icons(content);
  }, 160);
  input.addEventListener('input', run);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); const q = input.value.trim(); if (q) navigate('/guide/search?q=' + encodeURIComponent(q)); }
    if (e.key === 'Escape') { input.value = ''; run(); }
  });

  on(view, 'click', '[data-bm]', (e, b) => {
    e.preventDefault(); e.stopPropagation();
    const now = toggleBookmark(b.dataset.bm);
    b.setAttribute('aria-pressed', now);
    const label = b.querySelector('span');
    if (label) label.textContent = now ? 'Bookmarked' : 'Bookmark';
    const i = document.createElement('i'); i.dataset.lucide = now ? 'bookmark-check' : 'bookmark';
    b.querySelector('svg, i')?.replaceWith(i); icons(b);
    if (!b.dataset.bm.includes('/')) { nav.innerHTML = String(navHtml(b.dataset.bm)); icons(nav); nav.querySelector('#g-search').replaceWith(input); }
    toast(now ? 'Saved to your guide bookmarks (Help Centre home).' : 'Bookmark removed.', 'success', 2200);
  });
  on(view, 'click', '[data-expand]', (e, b) => view.querySelectorAll('details.g-part, details.g-faq__item').forEach(d => { d.open = b.dataset.expand === '1'; }));
  on(view, 'click', '[data-print]', () => {
    const shut = [...view.querySelectorAll('details:not([open])')];
    shut.forEach(d => { d.open = true; });
    const restore = () => { shut.forEach(d => { d.open = false; }); removeEventListener('afterprint', restore); };
    addEventListener('afterprint', restore);
    window.print();
  });
}

function scrollToPart(view, id) {
  if (!id) return;
  const el = view.querySelector('#' + CSS.escape(id));
  if (!el) return;
  if (el.tagName === 'DETAILS') el.open = true;
  setTimeout(() => {
    el.scrollIntoView({ block: 'start' });
    el.classList.add('is-flash');
    setTimeout(() => el.classList.remove('is-flash'), 1600);
  }, 30);
}

function wireToc(view, cleanups) {
  const links = [...view.querySelectorAll('[data-toc]')];
  if (!links.length || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(entries => {
    const vis = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (vis) links.forEach(a => a.classList.toggle('is-active', a.dataset.toc === vis.target.id));
  }, { rootMargin: '-90px 0px -60% 0px' });
  links.forEach(a => { const t = view.querySelector('#' + CSS.escape(a.dataset.toc)); if (t) io.observe(t); });
  // TOC and in-page part links scroll in place instead of re-rendering the page
  on(view, 'click', '.g-toc a, .g-contents a', (e, a) => {
    e.preventDefault();
    const id = new URLSearchParams(a.getAttribute('href').split('?')[1]).get('part');
    history.replaceState(null, '', a.getAttribute('href'));
    scrollToPart(view, id);
  });
  cleanups.push(() => io.disconnect());
}

function wireFeatures(view, list) {
  const grid = view.querySelector('#f-grid');
  const state = { cat: '', status: '', q: '' };
  const draw = () => {
    const q = normalizeText(state.q);
    const rows = list.filter(f => (!state.cat || f.category === state.cat) && (!state.status || f.status === state.status)
      && (!q || normalizeText(`${f.name} ${f.description} ${f.purpose} ${f.howTo.join(' ')}`).includes(q)));
    grid.innerHTML = rows.length ? rows.map(f => String(featureCard(f))).join('')
      : String(html`<div class="card empty" style="grid-column:1/-1"><div class="empty__icon">${icon('filter-x')}</div><h3>No features match these filters</h3><p>Clear the search or choose another category.</p></div>`);
    view.querySelector('#f-count').textContent = `Showing ${rows.length} of ${list.length} features`;
    icons(grid);
  };
  on(view, 'click', '[data-cat]', (e, b) => {
    state.cat = b.dataset.cat;
    view.querySelectorAll('[data-cat]').forEach(x => { const a = x === b; x.classList.toggle('is-active', a); x.setAttribute('aria-pressed', a); });
    draw();
  });
  view.querySelector('#f-status').addEventListener('change', e => { state.status = e.target.value; draw(); });
  view.querySelector('#f-q').addEventListener('input', debounce(e => { state.q = e.target.value; draw(); }, 120));
  draw();
}

export async function render(view, { params, query }) {
  const id = params.sectionId || 'home';
  const cleanups = [];
  const home = { label: 'Help Centre', href: '#/guide' };

  if (id === 'home') {
    shell(view, { active: 'home', crumbs: [{ label: 'Help Centre' }], main: String(homeMain()) });
  } else if (id === 'features') {
    const list = featureCatalogue();
    shell(view, { active: 'features', crumbs: [home, { label: 'Explore all features' }], main: String(featuresMain(list)) });
    wireFeatures(view, list);
    if (query.cat) view.querySelector(`[data-cat="${CSS.escape(query.cat)}"]`)?.click();
  } else if (id === 'all') {
    shell(view, { active: 'all', crumbs: [home, { label: 'Complete guide' }], main: String(allMain()) });
  } else if (id === 'search') {
    shell(view, { active: '', crumbs: [home, { label: 'Search' }], main: String(searchMain(query.q || '')) });
    view.querySelector('#g-search').value = query.q || '';
  } else {
    const idx = CHAPTERS.findIndex(c => c.id === id);
    if (idx < 0) {
      shell(view, { active: '', crumbs: [home, { label: 'Not found' }], main: String(html`<div class="card empty"><div class="empty__icon">${icon('compass')}</div><h3>This guide section does not exist</h3><p>It may have been renamed. Search the guide or return to the Help Centre.</p><a class="btn btn-primary" href="#/guide">Help Centre home</a></div>`) });
    } else {
      const c = CHAPTERS[idx];
      shell(view, { active: c.id, crumbs: [home, { label: GROUPS.find(g => g.id === c.group).label }, { label: c.title }], main: String(chapterMain(c, idx)), toc: String(tocHtml(c)) });
    }
  }
  icons(view);
  wireCommon(view, cleanups);
  wireToc(view, cleanups);
  scrollToPart(view, query.part);
  return () => cleanups.forEach(fn => fn());
}
