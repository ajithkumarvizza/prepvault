import { db } from '../../js/database.js';
import { html, fmtDate, relTime } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, toast } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';
import { nameMaps } from '../../js/syllabus-service.js';
import { questionReview } from '../../js/components.js';
import { buildCustom } from '../../js/examination-engine.js';
import { navigate } from '../../js/router.js';

export const MISTAKE_CATEGORIES = [
  ['conceptual', 'Conceptual mistake — concept not understood'],
  ['memory', 'Memory mistake — forgot the fact'],
  ['calculation', 'Calculation mistake'],
  ['misreading', 'Misread the question'],
  ['time-pressure', 'Time pressure'],
  ['confusion', 'Confused between options'],
  ['guess', 'Guessed'],
];

export async function render(view, { query }) {
  const profile = await getProfile();
  const examId = profile.activeExam;
  const names = await nameMaps();
  let all = (await db.mistakeNotebook.where('examId').equals(examId).toArray()).sort((a, b) => b.updatedAt - a.updatedAt);
  const f = { status: query.filter === 'repeated' ? 'active' : 'active', subject: '', category: '', repeated: query.filter === 'repeated', q: '' };

  const list = () => all.filter(m => (f.status === 'all' || m.status === f.status) && (!f.subject || m.subjectId === f.subject)
    && (!f.category || (f.category === 'none' ? !m.category : m.category === f.category)) && (!f.repeated || (m.wrongCount || 0) > 1)
    && (!f.q || m.question.text.toLowerCase().includes(f.q.toLowerCase())));

  function draw() {
    const items = list();
    const catCounts = Object.fromEntries(MISTAKE_CATEGORIES.map(([k]) => [k, all.filter(m => m.category === k && m.status === 'active').length]));
    const subjects = [...new Set(all.map(m => m.subjectId))];
    view.innerHTML = String(html`
      ${pageHead({ title: 'Mistake Notebook', subtitle: 'Every incorrectly answered question is saved automatically with your answer, the key, the explanation and its history. Tag why you got it wrong so revision targets the cause.',
        actions: String(html`<button class="btn btn-primary" data-act="retry" ${items.length ? '' : 'disabled'}>${icon('rotate-ccw')} Retry ${Math.min(items.length, 30)} as a test</button><a class="btn" href="#/revision">${icon('repeat')} Revision centre</a>`) })}
      <div class="grid grid-4" style="margin-bottom:16px">
        <div class="card"><div class="stat"><span class="stat__label">Active mistakes</span><span class="stat__value">${all.filter(m => m.status === 'active').length}</span></div></div>
        <div class="card"><div class="stat"><span class="stat__label">Repeated (wrong 2+ times)</span><span class="stat__value">${all.filter(m => (m.wrongCount || 0) > 1).length}</span></div></div>
        <div class="card"><div class="stat"><span class="stat__label">Resolved</span><span class="stat__value">${all.filter(m => m.status === 'resolved').length}</span><span class="stat__meta">mastered through revision</span></div></div>
        <div class="card"><div class="stat"><span class="stat__label">Untagged</span><span class="stat__value">${all.filter(m => !m.category && m.status === 'active').length}</span><span class="stat__meta">tag the cause below</span></div></div>
      </div>
      ${all.length ? html`<div class="card" style="margin-bottom:14px"><div class="row">${MISTAKE_CATEGORIES.map(([k, l]) => html`<button class="chip ${f.category === k ? 'is-active' : ''}" data-cat="${k}">${l.split(' —')[0]} · ${catCounts[k]}</button>`)}</div>
        <div class="form-grid mt-4">
          <div class="field"><label for="m-status">Status</label><select class="select" id="m-status" data-f="status">${[['active', 'Active'], ['resolved', 'Resolved'], ['all', 'All']].map(([v, l]) => html`<option value="${v}" ${f.status === v ? 'selected' : ''}>${l}</option>`)}</select></div>
          <div class="field"><label for="m-subj">Subject</label><select class="select" id="m-subj" data-f="subject"><option value="">All</option>${subjects.map(s => html`<option value="${s}" ${f.subject === s ? 'selected' : ''}>${names.get(s)?.name || s}</option>`)}</select></div>
          <div class="field"><label for="m-q">Search</label><input class="input" id="m-q" data-f="q" value="${f.q}" placeholder="Words in the question"></div>
          <label class="check" style="align-self:end;padding-bottom:10px"><input type="checkbox" data-f="repeated" ${f.repeated ? 'checked' : ''}> Repeated only</label>
        </div></div>` : ''}
      ${items.length ? items.map(m => questionReview(m.question, { selected: m.lastSelected, status: m.status === 'resolved' ? 'correct' : 'incorrect', extra: String(html`
        <hr class="divider">
        <div class="row-between">
          <div class="small text-2">${names.get(m.topicId || m.unitId)?.name || ''} · wrong ${m.wrongCount}× · ${m.history.length} attempt${m.history.length > 1 ? 's' : ''} · last ${relTime(m.updatedAt)}${m.status === 'active' && m.nextReviewAt ? ' · next review ' + fmtDate(m.nextReviewAt, { day: 'numeric', month: 'short' }) : ''}</div>
          <div class="row"><label class="sr-only" for="cat-${m.id}">Mistake category</label><select class="select" id="cat-${m.id}" data-setcat="${m.id}" style="min-height:32px;height:32px;padding:0 30px 0 10px;font-size:13px;max-width:260px"><option value="">Why was it wrong?</option>${MISTAKE_CATEGORIES.map(([k, l]) => html`<option value="${k}" ${m.category === k ? 'selected' : ''}>${l}</option>`)}</select>
          <button class="btn btn-sm" data-toggle="${m.id}">${m.status === 'active' ? html`${icon('check')} Mark resolved` : html`${icon('rotate-ccw')} Reopen`}</button></div>
        </div>
        <details class="mt-2"><summary class="xs muted" style="cursor:pointer">Attempt history</summary><ul class="small text-2 mt-2">${m.history.map(h => html`<li>${fmtDate(h.at)} — ${h.status}${h.selected ? ' (answered ' + JSON.stringify(h.selected).replace(/[[\]"]/g, '') + ')' : ''} <a href="#/results/${h.resultId}">result</a></li>`)}</ul></details>`) }))
        : html`<div class="card">${emptyState({ iconName: 'book-x', title: all.length ? 'No mistakes match these filters' : 'No mistakes recorded yet', text: all.length ? '' : 'When you answer a question incorrectly in any test, it lands here automatically.' })}</div>`}`);
  }
  draw();
  view.addEventListener('change', async e => {
    const el = e.target;
    if (el.dataset.setcat) {
      const m = all.find(x => x.id === el.dataset.setcat); m.category = el.value || null;
      await db.mistakeNotebook.update(m.id, { category: m.category }); toast('Category saved', 'success', 1400); return;
    }
    if (el.dataset.f) { f[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; draw(); window.lucide?.createIcons(); }
  });
  view.addEventListener('input', e => { if (e.target.dataset.f === 'q') { f.q = e.target.value; const pos = e.target.selectionStart; draw(); window.lucide?.createIcons(); const i = view.querySelector('#m-q'); i.focus(); i.setSelectionRange(pos, pos); } });
  on(view, 'click', '[data-cat]', (e, b) => { f.category = f.category === b.dataset.cat ? '' : b.dataset.cat; draw(); window.lucide?.createIcons(); });
  on(view, 'click', '[data-toggle]', async (e, b) => {
    const m = all.find(x => x.id === b.dataset.toggle);
    m.status = m.status === 'active' ? 'resolved' : 'active';
    await db.mistakeNotebook.update(m.id, { status: m.status });
    await db.revisionSchedule.update('rev-question-' + m.questionId, { status: m.status === 'resolved' ? 'mastered' : 'pending' });
    draw(); window.lucide?.createIcons();
  });
  on(view, 'click', '[data-act="retry"]', async () => {
    try { const t = await buildCustom({ examId, kind: 'mistakes', title: 'Mistake retry', questionIds: list().slice(0, 30).map(m => m.questionId) }); navigate(`/test/${t.id}`); }
    catch (err) { toast(err.message, 'error'); }
  });
}
