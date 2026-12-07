// PYQ trend intelligence. Statistics are computed ONLY from questions that come from
// official papers (source type official-*) and that the student has marked verified.
// Estimates (projected weightage) are labelled separately with the method shown.
import { db } from '../../js/database.js';
import { html, round } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, makeChart, chartColors } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';
import { nameMaps, examSubjects } from '../../js/syllabus-service.js';
import { typeLabel } from '../../js/analytics-engine.js';

export function isTrendEligible(q) {
  // 'verified' = checked by the student in the importer; 'verified-against-pdf' = bundled official
  // papers whose text was checked against the official PDF (tools/pyq/apply_review.py).
  return String(q.sourceType || q.source?.type || '').startsWith('official') && (q.verification === 'verified' || q.verification === 'verified-against-pdf') && q.year;
}

/** Counts per (entity, year) plus each year's total. */
export function frequencyTable(qs, key) {
  const years = [...new Set(qs.map(q => q.year))].sort();
  const totals = Object.fromEntries(years.map(y => [y, qs.filter(q => q.year === y).length]));
  const map = new Map();
  for (const q of qs) {
    const k = q[key] || '(unmapped)';
    if (!map.has(k)) map.set(k, Object.fromEntries(years.map(y => [y, 0])));
    map.get(k)[q.year]++;
  }
  const rows = [...map.entries()].map(([id, byYear]) => {
    const n = Object.values(byYear).reduce((a, b) => a + b, 0);
    const yearsAsked = Object.values(byYear).filter(Boolean).length;
    // estimate: mean share across years, weighting recent years more (linear weights 1..k)
    let wsum = 0, wshare = 0;
    years.forEach((y, i) => { const w = i + 1; wsum += w; wshare += w * (totals[y] ? byYear[y] / totals[y] : 0); });
    return { id, byYear, n, yearsAsked, share: qs.length ? n / qs.length : 0, projectedShare: wsum ? wshare / wsum : 0 };
  }).sort((a, b) => b.n - a.n);
  return { years, totals, rows };
}

export async function render(view, { query }) {
  const profile = await getProfile();
  let examId = query.exam || profile.activeExam;
  let level = query.level || 'unitId';
  let subjectId = query.subject || '';

  async function draw() {
    const subjects = await examSubjects(examId, { all: true });
    const all = await db.questionBank.where('examId').equals(examId).toArray();
    const officialAll = all.filter(q => String(q.sourceType).startsWith('official'));
    let qs = all.filter(isTrendEligible);
    const usedSubjects = [...new Set(qs.map(q => q.subjectId))];
    if (subjectId && !usedSubjects.includes(subjectId)) subjectId = '';
    if (subjectId) qs = qs.filter(q => q.subjectId === subjectId);
    const names = await nameMaps();
    const nm = id => id === '(unmapped)' ? 'Not mapped to the syllabus' : level === 'type' ? typeLabel(id) : level === 'difficulty' ? id : names.get(id)?.name || id;
    const ft = frequencyTable(qs, level);
    const papers = new Set(qs.map(q => q.paperId).filter(Boolean));

    view.innerHTML = String(html`
      ${pageHead({ title: 'PYQ Trend Intelligence', subtitle: 'Topic frequency and weightage from verified official previous-year questions only. Practice, memory-based and AI-generated questions are excluded.' })}
      ${qs.some(q => q.verification === 'verified-against-pdf') ? html`<div class="notice" style="margin-bottom:14px">${icon('info')}<div><p>Includes the bundled UGC NET Bureau papers (June 2009 – July 2018). Their text was checked against the official PDFs, but the <strong>topic classification was assigned by an AI review</strong> and is pending expert review, so treat topic-level shares as indicative.</p></div></div>` : ''}
      <div class="row" style="margin-bottom:14px">
        <div class="tabs">${[['ugc-net', 'UGC NET'], ['rbi-grade-b', 'RBI Grade B']].map(([k, l]) => html`<button class="tab ${examId === k ? 'is-active' : ''}" data-exam="${k}">${l}</button>`)}</div>
        <select class="select" id="tr-subj" style="max-width:280px" aria-label="Subject"><option value="">All subjects</option>${subjects.filter(s => usedSubjects.includes(s.id)).map(s => html`<option value="${s.id}" ${s.id === subjectId ? 'selected' : ''}>${s.code ? s.code + ' — ' : ''}${s.name}</option>`)}</select>
        <div class="tabs">${[['subjectId', 'Subject'], ['unitId', 'Unit'], ['chapterId', 'Chapter'], ['topicId', 'Topic'], ['type', 'Question type'], ['difficulty', 'Difficulty']].map(([k, l]) => html`<button class="tab ${level === k ? 'is-active' : ''}" data-level="${k}">${l}</button>`)}</div>
      </div>
      <div class="mini-stats" style="margin-bottom:16px">
        <div class="mini-stat"><span>Verified official questions used</span><strong>${qs.length}</strong></div>
        <div class="mini-stat"><span>Official questions awaiting your verification</span><strong>${officialAll.length - all.filter(isTrendEligible).length}</strong></div>
        <div class="mini-stat"><span>Papers</span><strong>${papers.size}</strong></div>
        <div class="mini-stat"><span>Years</span><strong>${ft.years.length ? ft.years.join(', ') : '—'}</strong></div>
      </div>
      ${!qs.length ? html`<div class="card">${emptyState({ iconName: 'trending-up', title: 'No verified official questions yet', text: examId === 'rbi-grade-b' ? 'RBI does not publish Grade B papers, so trend analysis needs official material you obtain and import yourself. Memory-based papers are deliberately excluded from trend statistics.' : 'Import official NTA question papers with their final answer keys, then mark the questions verified in the import review. Trends appear once at least one verified paper exists.', action: '<a class="btn btn-primary" href="#/import?tab=pdf">Import an official paper</a>' })}</div>` : html`
        ${ft.years.length < 3 ? html`<div class="notice warning" style="margin-bottom:14px">${icon('alert-triangle')}<div><p>Only ${ft.years.length} year${ft.years.length === 1 ? '' : 's'} of data. Trends across fewer than three years are weak evidence; treat the projections as rough.</p></div></div>` : ''}
        <section class="card"><div class="card-head"><h2>${icon('bar-chart-3')} Actual statistics · questions per ${level.replace('Id', '')} per year</h2></div>
          <div class="chart-box lg"><canvas id="c-tr"></canvas></div></section>
        <section class="card mt-4"><div class="card-head"><h2>${icon('table')} Frequency table</h2><span class="xs muted">“Actual” columns are counts. The last column is an estimate.</span></div>
          <div class="table-wrap"><table class="table"><thead><tr><th>${level.replace('Id', '')}</th>${ft.years.map(y => html`<th class="num">${y}</th>`)}<th class="num">Total</th><th class="num">Share</th><th class="num">Years asked</th><th class="num" style="background:var(--warning-soft)">Estimated share next exam</th></tr></thead><tbody>
            ${ft.rows.map(r => html`<tr><td>${nm(r.id)}</td>${ft.years.map(y => html`<td class="num">${r.byYear[y] || ''}</td>`)}<td class="num"><strong>${r.n}</strong></td><td class="num">${round(r.share * 100, 1)}%</td><td class="num">${r.yearsAsked}/${ft.years.length}</td><td class="num">${round(r.projectedShare * 100, 1)}%</td></tr>`)}
          </tbody></table></div>
          <p class="xs muted mt-2"><strong>Estimate method:</strong> each year's share of questions, averaged with linearly increasing weights for more recent years. It assumes the paper setter keeps the recent pattern. It is not a prediction of specific questions.</p></section>
        <section class="card mt-4"><div class="card-head"><h2>${icon('repeat')} Repeated concepts</h2><span class="xs muted">Near-identical question texts across different papers</span></div>
          ${(() => { const rep = repeated(qs); return rep.length ? html`<div class="list">${rep.slice(0, 20).map(g => html`<div class="list-item"><span class="list-item__body"><span class="list-item__title">${g[0].text.slice(0, 160)}</span><span class="list-item__meta">Asked in ${g.map(q => q.year).join(', ')}</span></span></div>`)}</div>` : html`<p class="small muted">No repeated questions detected in the verified set.</p>`; })()}
        </section>`}`);

    if (qs.length) {
      const c = chartColors();
      const palette = [c.primary, c.insight, c.warning, c.success, c.danger, c.info, c.muted].filter(Boolean);
      const top = ft.rows.slice(0, 8);
      makeChart(view.querySelector('#c-tr'), { type: 'bar', data: { labels: ft.years.map(String), datasets: top.map((r, i) => ({ label: nm(r.id).slice(0, 40), data: ft.years.map(y => r.byYear[y]), backgroundColor: palette[i % palette.length] })) },
        options: { scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, title: { display: true, text: 'Questions (actual)' } } } } });
    }
  }
  function repeated(qs) {
    const groups = new Map();
    for (const q of qs) { const k = String(q.text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 90); if (!k) continue; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(q); }
    return [...groups.values()].filter(g => new Set(g.map(q => q.paperId)).size > 1);
  }
  const redraw = async () => { await draw(); window.lucide?.createIcons(); };
  await draw();
  on(view, 'click', '[data-exam]', async (e, b) => { examId = b.dataset.exam; subjectId = ''; await redraw(); });
  on(view, 'click', '[data-level]', async (e, b) => { level = b.dataset.level; await redraw(); });
  view.addEventListener('change', async e => { if (e.target.id === 'tr-subj') { subjectId = e.target.value; await redraw(); } });
}
