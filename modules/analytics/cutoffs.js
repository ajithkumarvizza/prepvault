// Cut-off comparison. Cut-offs are never bundled: the student enters each official figure
// with its source, and mock scores (as a percentage) are compared against it.
import { db, uid } from '../../js/database.js';
import { html, fmtDate, round, fmtMarks } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, toast, modal, confirmDialog, makeChart, chartColors } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';

export const CATEGORIES = ['General (UR)', 'EWS', 'OBC-NCL', 'SC', 'ST', 'PwBD', 'Other'];
const TYPES = {
  'ugc-net': ['JRF', 'Assistant Professor', 'PhD admission only', 'Other'],
  'rbi-grade-b': ['Phase 1 overall', 'Phase 1 sectional', 'Phase 2 overall', 'Final (with interview)', 'Other'],
};

function form(c, examId) {
  return String(html`<form class="stack" id="co-form">
    <div class="form-grid">
      <div class="field"><label for="co-year">Year / cycle</label><input class="input" id="co-year" value="${c.cycle || ''}" placeholder="e.g. June 2024 or 2023" required autofocus></div>
      <div class="field"><label for="co-type">Cut-off type</label><select class="select" id="co-type">${TYPES[examId].map(t => html`<option ${t === c.cutoffType ? 'selected' : ''}>${t}</option>`)}</select></div>
      <div class="field"><label for="co-cat">Category</label><select class="select" id="co-cat">${CATEGORIES.map(t => html`<option ${t === c.category ? 'selected' : ''}>${t}</option>`)}</select></div>
    </div>
    <div class="form-grid">
      <div class="field"><label for="co-subj">Subject / section (optional)</label><input class="input" id="co-subj" value="${c.scope || ''}" placeholder="${examId === 'ugc-net' ? 'e.g. Economics (combined P1+P2)' : 'e.g. Overall, or General Awareness'}"></div>
      <div class="field"><label for="co-marks">Cut-off marks</label><input class="input" id="co-marks" type="number" step="0.01" value="${c.marks ?? ''}" required></div>
      <div class="field"><label for="co-max">Out of (maximum marks)</label><input class="input" id="co-max" type="number" step="0.01" value="${c.maxMarks ?? (examId === 'ugc-net' ? 300 : 200)}" required></div>
    </div>
    <div class="form-grid">
      <div class="field"><label for="co-src">Source (official document)</label><input class="input" id="co-src" value="${c.source?.name || ''}" placeholder="${examId === 'ugc-net' ? 'e.g. NTA UGC NET result notice' : 'e.g. RBI cut-off notice on opportunities.rbi.org.in'}" required></div>
      <div class="field"><label for="co-url">Source URL (optional)</label><input class="input" id="co-url" value="${c.source?.url || ''}"></div>
    </div>
    <div class="field"><label for="co-note">Note</label><input class="input" id="co-note" value="${c.note || ''}" placeholder="e.g. percentile converted, normalised marks"></div>
    <p class="xs" id="co-err" style="color:var(--danger)"></p></form>`);
}

export async function render(view, { query }) {
  const profile = await getProfile();
  let examId = query.exam || profile.activeExam;
  let category = query.cat || profile.category || 'General (UR)';

  async function editCutoff(existing) {
    let out = null;
    const v = await modal({ title: existing ? 'Edit cut-off' : 'Add an official cut-off', wide: true, iconName: 'target', body: form(existing || { category }, examId),
      actions: [{ label: 'Cancel', value: null }, { label: 'Save', kind: 'primary', value: 'ok', validate: el => {
        const g = s => el.querySelector(s).value.trim();
        const marks = Number(g('#co-marks')), max = Number(g('#co-max'));
        let err = '';
        if (!g('#co-year')) err = 'Enter the year or cycle.';
        else if (!g('#co-marks') || !(marks >= 0)) err = 'Enter the cut-off marks.';
        else if (!(max > 0) || marks > max) err = 'Maximum marks must be positive and at least the cut-off.';
        else if (!g('#co-src')) err = 'A source is required so the figure can be checked later.';
        el.querySelector('#co-err').textContent = err;
        if (err) return false;
        const yr = (g('#co-year').match(/\d{4}/) || [])[0];
        out = { id: existing?.id || uid('co'), examId, cycle: g('#co-year'), year: yr ? Number(yr) : null, cutoffType: g('#co-type'), category: g('#co-cat'), scope: g('#co-subj'), marks, maxMarks: max,
          source: { name: g('#co-src'), url: g('#co-url') }, note: g('#co-note'), createdAt: existing?.createdAt || Date.now(), updatedAt: Date.now() };
        return true;
      } }] });
    if (v === 'ok' && out) { await db.cutoffs.put(out); return out; }
    return null;
  }

  async function draw() {
    const cutoffs = (await db.cutoffs.where('examId').equals(examId).toArray()).sort((a, b) => (b.year || 0) - (a.year || 0));
    const shown = cutoffs.filter(c => c.category === category);
    const results = (await db.examResults.where('examId').equals(examId).toArray()).filter(r => r.kind === 'full-mock' || r.kind === 'pyq').sort((a, b) => a.submittedAt - b.submittedAt);
    const recent = results.slice(-3);
    const recentPct = recent.length ? recent.reduce((s, r) => s + r.percentage, 0) / recent.length : null;

    view.innerHTML = String(html`
      ${pageHead({ title: 'Cut-off Comparison', subtitle: 'Compare your full-mock and previous-paper scores with official cut-offs that you record from the published notices. No cut-off figures are pre-filled, because unverified numbers would mislead you.',
        actions: String(html`<button class="btn btn-primary" data-act="add">${icon('plus')} Add official cut-off</button>`) })}
      <div class="row" style="margin-bottom:14px">
        <div class="tabs">${[['ugc-net', 'UGC NET'], ['rbi-grade-b', 'RBI Grade B']].map(([k, l]) => html`<button class="tab ${examId === k ? 'is-active' : ''}" data-exam="${k}">${l}</button>`)}</div>
        <label class="small text-2" for="co-catf">Your category</label><select class="select" id="co-catf" style="max-width:200px">${CATEGORIES.map(c => html`<option ${c === category ? 'selected' : ''}>${c}</option>`)}</select>
      </div>
      ${!cutoffs.length ? html`<div class="card">${emptyState({ iconName: 'target', title: 'No cut-offs recorded', text: examId === 'ugc-net' ? 'NTA publishes subject- and category-wise cut-offs with each UGC NET result. Enter the figures for your subject from that official notice.' : 'RBI publishes cut-off marks for each phase on its recruitment website after results. Enter them here with the source.', action: '<button class="btn btn-primary" data-act="add">Add the first cut-off</button>' })}</div>` : html`
        <div class="grid grid-auto" style="margin-bottom:16px">
          <div class="card"><div class="stat"><span class="stat__label">${icon('gauge')} Your recent level</span><span class="stat__value">${recentPct == null ? '—' : round(recentPct, 1) + '%'}</span><span class="stat__meta">${recent.length ? `Average of your last ${recent.length} full mock / paper attempt${recent.length > 1 ? 's' : ''}` : 'Take a full mock to compare'}</span></div></div>
          ${shown.slice(0, 3).map(c => { const cp = c.marks / c.maxMarks * 100; const gap = recentPct == null ? null : recentPct - cp; return html`
            <div class="card"><div class="stat"><span class="stat__label">${icon('target')} ${c.cutoffType} · ${c.cycle}</span><span class="stat__value">${round(cp, 1)}%</span>
              <span class="stat__meta">${fmtMarks(c.marks)}/${fmtMarks(c.maxMarks)}${c.scope ? ' · ' + c.scope : ''}</span>
              ${gap == null ? '' : html`<span class="badge ${gap >= 0 ? 'badge-success' : 'badge-danger'}">${gap >= 0 ? 'Above by ' : 'Below by '}${round(Math.abs(gap), 1)} percentage points</span>`}</div></div>`; })}
        </div>
        ${!shown.length ? html`<div class="notice" style="margin-bottom:14px">${icon('info')}<div><p>No cut-offs recorded for the ${category} category yet.</p></div></div>` : ''}
        ${results.length && shown.length ? html`<section class="card" style="margin-bottom:16px"><div class="card-head"><h2>${icon('line-chart')} Your scores against cut-offs</h2><span class="xs muted">Scores as % of maximum marks, so tests of different length compare fairly</span></div><div class="chart-box"><canvas id="c-co"></canvas></div></section>` : ''}
        <section class="card"><div class="card-head"><h2>${icon('table')} Recorded cut-offs</h2></div><div class="table-wrap"><table class="table">
          <thead><tr><th>Cycle</th><th>Type</th><th>Category</th><th>Scope</th><th class="num">Marks</th><th class="num">%</th><th>Source</th><th></th></tr></thead><tbody>
          ${cutoffs.map(c => html`<tr><td>${c.cycle}</td><td>${c.cutoffType}</td><td>${c.category}</td><td>${c.scope || '—'}</td><td class="num">${fmtMarks(c.marks)}/${fmtMarks(c.maxMarks)}</td><td class="num">${round(c.marks / c.maxMarks * 100, 1)}</td>
            <td class="small">${c.source.url ? html`<a href="${c.source.url}" target="_blank" rel="noopener noreferrer">${c.source.name}</a>` : c.source.name}${c.note ? html`<br><span class="muted">${c.note}</span>` : ''}</td>
            <td class="nowrap"><button class="icon-btn" data-edit="${c.id}" aria-label="Edit">${icon('pencil')}</button><button class="icon-btn" data-del="${c.id}" aria-label="Delete">${icon('trash-2')}</button></td></tr>`)}
          </tbody></table></div><p class="xs muted mt-2">Recorded by you. Double-check every figure against the official notice; NTA cut-offs may be stated after normalisation.</p></section>`}`);

    if (results.length && shown.length) {
      const c = chartColors();
      const lineColors = [c.danger, c.warning, c.insight, c.info];
      makeChart(view.querySelector('#c-co'), { type: 'line', data: { labels: results.map(r => fmtDate(r.submittedAt, { day: 'numeric', month: 'short' })),
        datasets: [{ label: 'Your score %', data: results.map(r => round(r.percentage, 1)), borderColor: c.primary, backgroundColor: c.primary, tension: .25 },
          ...shown.slice(0, 4).map((co, i) => ({ label: `${co.cutoffType} ${co.cycle}`, data: results.map(() => round(co.marks / co.maxMarks * 100, 1)), borderColor: lineColors[i], borderDash: [6, 4], pointRadius: 0, fill: false }))] },
        options: { scales: { y: { beginAtZero: true, max: 100, title: { display: true, text: '% of maximum marks' } } } } });
    }
  }
  const redraw = async () => { await draw(); window.lucide?.createIcons(); };
  await draw();
  on(view, 'click', '[data-exam]', async (e, b) => { examId = b.dataset.exam; await redraw(); });
  on(view, 'click', '[data-act="add"]', async () => { if (await editCutoff(null)) { toast('Cut-off saved', 'success', 1400); await redraw(); } });
  on(view, 'click', '[data-edit]', async (e, b) => { if (await editCutoff(await db.cutoffs.get(b.dataset.edit))) await redraw(); });
  on(view, 'click', '[data-del]', async (e, b) => { if (await confirmDialog({ title: 'Delete this cut-off?', confirmLabel: 'Delete', danger: true })) { await db.cutoffs.delete(b.dataset.del); await redraw(); } });
  view.addEventListener('change', async e => { if (e.target.id === 'co-catf') { category = e.target.value; await redraw(); } });
}
