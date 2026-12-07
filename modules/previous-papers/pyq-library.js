import { db } from '../../js/database.js';
import { html, debounce } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, icons } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';
import { STATUS, statusOf, AVAILABILITY, KEY_STATUS, MATERIAL, examName } from '../../js/pyq-meta.js';

/** Kept for older imports: [tone, label] for a paper record. */
export function paperStatus(p) {
  const s = STATUS[statusOf(p)];
  const n = (p.questionIds || []).length;
  return [s.tone, n ? `${s.label} · ${n} Q` : s.label];
}

const PAGE = 48;
const FILTERS = [
  ['year', 'Year'], ['cycle', 'Cycle'], ['subject', 'Subject'], ['paper', 'Paper'], ['phase', 'Phase'],
  ['cadre', 'Cadre / track'], ['language', 'Language'], ['availability', 'Availability'], ['status', 'Import / verification'],
];

function fieldOf(p, k, subjects) {
  switch (k) {
    case 'year': return p.year != null ? String(p.year) : null;
    case 'cycle': return p.cycle || null;
    case 'subject': return p.subjectId ? (subjects.get(p.subjectId)?.name || p.subjectName || p.subjectId) : (p.subjectName || null);
    case 'paper': return p.paper || null;
    case 'phase': return p.phase || null;
    case 'cadre': return p.trackId || null;
    case 'language': return p.language || null;
    case 'availability': return p.availability || 'unknown';
    case 'status': return statusOf(p);
    default: return null;
  }
}
function labelOf(k, v) {
  if (k === 'availability') return AVAILABILITY[v] || v;
  if (k === 'status') return STATUS[v]?.label || v;
  if (k === 'cadre') return { 'rbi-general': 'Grade B (DR) General', 'rbi-depr': 'DEPR', 'rbi-dsim': 'DSIM' }[v] || v;
  return v;
}

export async function render(view, { query }) {
  const profile = await getProfile();
  let exam = query.exam || profile.activeExam || 'ugc-net';
  const subjects = new Map((await db.subjects.toArray()).map(s => [s.id, s]));
  const results = await db.examResults.toArray();
  const attempted = new Map(); results.filter(r => r.paperId).forEach(r => { const e = attempted.get(r.paperId); if (!e || e.submittedAt < r.submittedAt) attempted.set(r.paperId, r); });
  const keyIds = new Set((await db.answerKeys.toArray()).map(k => k.paperId));
  let all = [];
  let f = {}; let q = ''; let limit = PAGE; let drawerOpen = false;

  async function load() {
    all = await db.previousYearPapers.where('examId').equals(exam).toArray();
    const hasReady = all.some(p => (p.questionIds || []).length);
    f = {}; FILTERS.forEach(([k]) => { if (query[k] && exam === (query.exam || exam)) f[k] = query[k]; });
    if (!Object.keys(f).length && hasReady && !query.all) f.status = '@ready';
    limit = PAGE;
  }

  function matches(p, skip) {
    for (const [k, v] of Object.entries(f)) {
      if (!v || k === skip) continue;
      if (k === 'status' && v === '@ready') { if (!(p.questionIds || []).length) return false; continue; }
      if (fieldOf(p, k, subjects) !== v) return false;
    }
    if (q) {
      const hay = `${p.name} ${p.cycle} ${p.subjectName || ''} ${p.subjectCode || ''} ${p.paper}`.toLowerCase();
      if (!q.toLowerCase().split(/\s+/).every(w => hay.includes(w))) return false;
    }
    return true;
  }

  function options(k) {
    // facet values available under the other filters, with counts
    const counts = new Map();
    for (const p of all) { if (!matches(p, k)) continue; const v = fieldOf(p, k, subjects); if (v != null) counts.set(v, (counts.get(v) || 0) + 1); }
    let vals = [...counts.keys()];
    if (k === 'year') vals.sort((a, b) => b - a);
    else if (k === 'status') vals.sort((a, b) => STATUS[a].order - STATUS[b].order);
    else vals.sort((a, b) => String(a).localeCompare(String(b)));
    return vals.map(v => [v, labelOf(k, v), counts.get(v)]);
  }

  function card(p) {
    const st = statusOf(p); const S = STATUS[st];
    const n = (p.questionIds || []).length;
    const r = attempted.get(p.id);
    const hasKey = keyIds.has(p.id) || p.answerKeyUrl;
    const sub = p.subjectId === 'ugc-p1' ? 'General Paper on Teaching & Research Aptitude' : (subjects.get(p.subjectId)?.name || p.subjectName || '');
    const unavailable = st === 'not-publicly-available' || st === 'failed';
    const viewHref = p.pdfPath ? `#/pyq/${p.id}/view` : (p.sourceUrl && p.availability === 'official-paper-available' ? p.sourceUrl : null);
    const keyHref = n && hasKey ? `#/pyq/${p.id}?tab=key` : (p.answerKeyUrl || null);
    return html`<article class="paper-card ${unavailable ? 'is-unavailable' : ''}">
      <div class="paper-card__head"><span class="paper-card__icon">${icon(n ? 'file-check-2' : unavailable ? 'file-x' : 'file-text')}</span>
        <a class="paper-card__title" href="#/pyq/${p.id}">${p.cycle} · ${p.paper}${p.subjectCode && p.subjectCode !== '00' ? ' · ' + p.subjectCode : ''}<span class="paper-card__sub">${sub}${p.phase ? ' · ' + p.phase : ''}</span></a></div>
      <div class="paper-card__meta">
        <span class="badge ${S.tone ? 'badge-' + S.tone : ''}">${S.label}</span>
        ${p.materialType ? html`<span class="badge">${MATERIAL[p.materialType] || p.materialType}</span>` : ''}
        ${p.answerKeyStatus ? html`<span class="badge ${p.answerKeyStatus.startsWith('official-final') ? 'badge-success' : ''}">${KEY_STATUS[p.answerKeyStatus] || p.answerKeyStatus}</span>` : ''}
        ${r ? html`<span class="badge badge-insight">${icon('award', 'xs')} Attempted</span>` : ''}
      </div>
      <div class="paper-card__meta">${[p.year, n ? `${n} questions${p.attemptAny ? ` (attempt any ${p.attemptAny})` : ''}` : (p.totalQuestions ? p.totalQuestions + ' questions' : null), p.maxMarks ? p.maxMarks + ' marks' : null, p.durationMin ? p.durationMin + ' min' : null].filter(Boolean).join(' · ')}</div>
      <div class="paper-card__meta xs">${icon('landmark', 'xs')} ${p.authority ? p.authority.split(' (')[0] : examName(p.examId)}${p.verifiedQuestions != null && n ? html` · ${p.verifiedQuestions}/${n} checked against the PDF` : ''}</div>
      ${p.importNote || (unavailable && p.researchNote) ? html`<p class="xs muted" style="margin:0">${p.importNote || p.researchNote}</p>` : ''}
      <div class="paper-card__actions">
        ${n ? html`<a class="btn btn-sm btn-primary" href="#/pyq/${p.id}?start=1">${icon('play', 'xs')} Start examination</a>` : ''}
        ${viewHref ? html`<a class="btn btn-sm" href="${viewHref}" ${viewHref.startsWith('http') ? 'target="_blank" rel="noopener noreferrer"' : ''}>${icon('file-text', 'xs')} View question paper</a>` : ''}
        ${keyHref ? html`<a class="btn btn-sm" href="${keyHref}" ${keyHref.startsWith('http') ? 'target="_blank" rel="noopener noreferrer"' : ''}>${icon('key-round', 'xs')} View answer key</a>` : ''}
        ${!n && !unavailable && st !== 'not-researched' ? html`<a class="btn btn-sm btn-ghost" href="#/import?tab=pdf&paper=${p.id}">${icon('file-up', 'xs')} Import</a>` : ''}
      </div>
    </article>`;
  }

  function draw() {
    const list = all.filter(p => matches(p)).sort((a, b) => (STATUS[statusOf(a)].order - STATUS[statusOf(b)].order) || (b.year - a.year) || ((b.month || 0) - (a.month || 0)) || String(a.paper).localeCompare(String(b.paper)) || String(a.subjectCode || '').localeCompare(String(b.subjectCode || '')));
    const shown = list.slice(0, limit);
    const active = Object.values(f).filter(Boolean).length + (q ? 1 : 0);
    const relevant = FILTERS.filter(([k]) => options(k).length > 1 || f[k]);
    const ready = all.filter(p => (p.questionIds || []).length).length;
    view.innerHTML = String(html`
      ${pageHead({ title: 'Previous-Year Paper Library', subtitle: 'Each paper is a separate record with its official source, answer-key status and verification. Questions come only from official documents; nothing here is generated.',
        actions: String(html`<a class="btn" href="#/paper-imports">${icon('layout-grid')} Import management</a><a class="btn btn-primary" href="#/import?tab=pdf">${icon('file-up')} Import a paper</a>`) })}
      <div class="row" style="margin-bottom:12px">
        <div class="tabs">${[['ugc-net', 'UGC NET'], ['rbi-grade-b', 'RBI Grade B']].map(([k, l]) => html`<button class="tab ${exam === k ? 'is-active' : ''}" data-exam="${k}">${l}</button>`)}</div>
        <div class="tabs">${[['@ready', `Ready to attempt (${ready})`], ['', `All records (${all.length})`]].map(([k, l]) => html`<button class="tab ${(f.status || '') === k || (k === '' && f.status && f.status !== '@ready') ? 'is-active' : ''}" data-quick="${k}">${l}</button>`)}</div>
      </div>
      ${exam === 'ugc-net' ? html`<div class="notice" style="margin-bottom:14px">${icon('info')}<div><p><strong>June 2009 – July 2018:</strong> official papers published on the UGC NET Bureau archive. Official revised answer keys exist only for June 2012 – June 2014; other papers show “Answer not officially verified” and are not graded. <strong>December 2018 onwards (NTA, computer-based):</strong> the paper was shown only inside each candidate's login, so it is not publicly available.</p></div></div>`
      : html`<div class="notice warning" style="margin-bottom:14px">${icon('alert-triangle')}<div><p>RBI does not publish Grade B question papers or answer keys. These records state that. Material from elsewhere is memory-based or coaching material and must be imported with that label; it is never shown as an official paper.</p></div></div>`}
      <div class="row" style="margin-bottom:12px;align-items:flex-end">
        <div class="field filter-bar__search grow" style="margin:0"><label class="label" for="pyq-q">Search</label><input class="input" id="pyq-q" type="search" placeholder="Cycle, subject, code…" value="${q}"></div>
        <button class="btn filter-toggle" data-act="filters">${icon('sliders-horizontal')} Filters${active ? html` <span class="badge badge-info filter-count">${active}</span>` : ''}</button>
      </div>
      <div class="filter-drawer ${drawerOpen ? 'is-open' : ''}" id="pyq-drawer">
        <div class="filter-drawer__backdrop" data-act="close-filters"></div>
        <div class="filter-drawer__panel" role="dialog" aria-label="Filters">
          <div class="filter-drawer__head"><strong>Filters</strong><button class="btn btn-icon btn-ghost" data-act="close-filters" aria-label="Close">${icon('x')}</button></div>
          <div class="filter-drawer__body"><div class="filter-bar" style="margin-bottom:14px">
            ${relevant.map(([k, l]) => html`<div class="field" style="margin:0"><label class="label" for="pf-${k}">${l}</label><select class="select" id="pf-${k}" data-f="${k}"><option value="">All</option>${options(k).map(([v, lab, c]) => html`<option value="${v}" ${f[k] === v ? 'selected' : ''}>${lab} (${c})</option>`)}</select></div>`)}
            ${active ? html`<button class="btn btn-ghost" data-act="clear">${icon('x', 'xs')} Clear</button>` : ''}
          </div></div>
          <div class="filter-drawer__foot"><button class="btn" data-act="clear">Clear</button><button class="btn btn-primary" data-act="close-filters">Show ${list.length} papers</button></div>
        </div>
      </div>
      <p class="small muted" style="margin:0 0 12px">${list.length} of ${all.length} records${f.status === '@ready' ? ' · ready to attempt' : ''}</p>
      ${shown.length ? html`<div class="paper-grid">${shown.map(card)}</div>` : html`<div class="card">${emptyState({ iconName: 'archive', title: 'No papers match these filters', action: '<button class="btn" data-act="clear">Clear filters</button>' })}</div>`}
      ${list.length > shown.length ? html`<div class="row mt-4" style="justify-content:center"><button class="btn" data-act="more">Show more (${list.length - shown.length} left)</button></div>` : ''}`);
    icons(view);
  }

  await load(); draw();
  const redraw = () => { limit = PAGE; draw(); };
  on(view, 'click', '[data-exam]', async (e, b) => { exam = b.dataset.exam; q = ''; await load(); draw(); });
  on(view, 'click', '[data-quick]', (e, b) => { f = b.dataset.quick ? { status: '@ready' } : {}; redraw(); });
  on(view, 'change', '[data-f]', (e, s) => { f[s.dataset.f] = s.value; if (f.status === '@ready' && s.dataset.f !== 'status') { /* keep */ } redraw(); });
  on(view, 'click', '[data-act]', (e, b) => {
    const a = b.dataset.act;
    if (a === 'more') { limit += PAGE; draw(); }
    if (a === 'clear') { f = {}; q = ''; redraw(); }
    if (a === 'filters') { drawerOpen = true; view.querySelector('#pyq-drawer').classList.add('is-open'); }
    if (a === 'close-filters') { drawerOpen = false; view.querySelector('#pyq-drawer').classList.remove('is-open'); }
  });
  const onSearch = debounce(() => { const el = view.querySelector('#pyq-q'); q = el.value.trim(); redraw(); const n = view.querySelector('#pyq-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250);
  on(view, 'input', '#pyq-q', onSearch);
  const onKey = e => { if (e.key === 'Escape' && drawerOpen) { drawerOpen = false; view.querySelector('#pyq-drawer')?.classList.remove('is-open'); } };
  document.addEventListener('keydown', onKey);
  return () => document.removeEventListener('keydown', onKey);
}
