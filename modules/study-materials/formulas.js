import { db } from '../../js/database.js';
import { html, debounce } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, toast, verificationBadge } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';
import { nameMaps } from '../../js/syllabus-service.js';
import { toggleBookmark } from '../../js/user-data.js';

export async function render(view, { query }) {
  const profile = await getProfile();
  const names = await nameMaps();
  const all = await db.formulas.toArray();
  let exam = profile.activeExam, cat = '', q = query.q || '';
  const bms = new Set((await db.bookmarks.where('type').equals('formula').toArray()).map(b => b.refId));

  function draw() {
    const pool = all.filter(f => !exam || f.examId === exam);
    const cats = [...new Set(pool.map(f => f.category))].sort();
    const list = pool.filter(f => (!cat || f.category === cat) && (!q || `${f.title} ${f.expression} ${f.explanation} ${f.category}`.toLowerCase().includes(q.toLowerCase())));
    view.innerHTML = String(html`
      ${pageHead({ title: 'Formula & Shortcut Library', subtitle: `${all.length} formulas, rules and shortcuts with worked examples. AI-authored, pending expert review. Check the worked example before you rely on a formula.` })}
      <div class="card" style="margin-bottom:14px"><div class="row">
        <select class="select" id="f-exam" style="max-width:200px" aria-label="Examination"><option value="">Both exams</option><option value="ugc-net" ${exam === 'ugc-net' ? 'selected' : ''}>UGC NET</option><option value="rbi-grade-b" ${exam === 'rbi-grade-b' ? 'selected' : ''}>RBI Grade B</option></select>
        <input class="input grow" id="f-q" value="${q}" placeholder="Search formulas…" style="max-width:360px" aria-label="Search formulas">
      </div><div class="row mt-4"><button class="chip ${!cat ? 'is-active' : ''}" data-cat="">All (${pool.length})</button>${cats.map(c => html`<button class="chip ${cat === c ? 'is-active' : ''}" data-cat="${c}">${c} (${pool.filter(f => f.category === c).length})</button>`)}</div></div>
      ${list.length ? html`<div class="grid grid-2">${list.map(f => html`
        <article class="card"><div class="row-between"><span class="badge">${f.category}</span><button class="icon-btn ${bms.has(f.id) ? 'is-on' : ''}" data-bm="${f.id}" aria-label="Bookmark formula" aria-pressed="${bms.has(f.id)}">${icon(bms.has(f.id) ? 'bookmark-check' : 'bookmark')}</button></div>
          <h3 style="font-size:15.5px;margin:8px 0">${f.title}</h3>
          <div class="formula">${f.expression}</div>
          <p class="small text-2 mt-2">${f.explanation}</p>
          ${f.example ? html`<details><summary class="small" style="cursor:pointer;color:var(--primary)">Worked example</summary><p class="small mt-2" style="white-space:pre-wrap">${f.example}</p></details>` : ''}
          <div class="source-line mt-2">${names.get(f.subjectId)?.name || ''}${f.unitId ? ' · ' + (names.get(f.unitId)?.name || '') : ''} ${verificationBadge(f.source?.reviewStatus)}</div>
        </article>`)}</div>` : html`<div class="card">${emptyState({ iconName: 'sigma', title: all.length ? 'No formulas match' : 'Formula library not loaded' })}</div>`}`);
    view.querySelector('#f-q').addEventListener('input', debounce(e => { q = e.target.value; draw(); window.lucide?.createIcons(); const i = view.querySelector('#f-q'); i.focus(); i.setSelectionRange(q.length, q.length); }, 200));
    view.querySelector('#f-exam').addEventListener('change', e => { exam = e.target.value; cat = ''; draw(); window.lucide?.createIcons(); });
  }
  draw();
  on(view, 'click', '[data-cat]', (e, b) => { cat = b.dataset.cat; draw(); window.lucide?.createIcons(); });
  on(view, 'click', '[data-bm]', async (e, b) => {
    const f = all.find(x => x.id === b.dataset.bm);
    const onNow = await toggleBookmark({ type: 'formula', refId: f.id, title: f.title, href: `#/formulas?q=${encodeURIComponent(f.title)}`, examId: f.examId, meta: f.category });
    onNow ? bms.add(f.id) : bms.delete(f.id); toast(onNow ? 'Bookmarked' : 'Removed', 'success', 1200); draw(); window.lucide?.createIcons();
  });
}
