// Learning mode: one question at a time; the answer, explanation and why-the-others-are-wrong
// appear straight after each answer. The session is a normal test attempt (responses saved as you
// go, submitted at the end), so results, the Mistake Notebook, revision and weak areas all update.
import { db } from '../../js/database.js';
import { html, raw, esc } from '../../js/utils.js';
import { icon, icons, pageHead, on, toast, emptyState, progressBar, confirmDialog } from '../../js/ui.js';
import { questionReview, typeName } from '../../js/components.js';
import { loadResponses, saveResponse, saveAttemptState, submitAttempt } from '../../js/examination-engine.js';
import { judge } from '../../js/evaluation-engine.js';
import { navigate } from '../../js/router.js';
import { LEVELS, FORMATS, formatOf } from '../../js/qbank.js';

export async function render(view, { params }) {
  const att = await db.examAttempts.get(params.attemptId);
  if (!att) { view.innerHTML = String(html`${pageHead({ title: 'Learning mode' })}<div class="card">${emptyState({ iconName: 'search-x', title: 'Session not found', action: '<a class="btn" href="#/qbank">Topic Question Bank</a>' })}</div>`); return; }
  if (att.status === 'submitted') { navigate(`/results/${att.resultId}`, { replace: true }); return; }
  if (att.status === 'abandoned') { view.innerHTML = String(html`${pageHead({ title: att.title })}<div class="card">${emptyState({ iconName: 'archive', title: 'This session was ended without submitting' })}</div>`); return; }

  const ids = att.sections.flatMap(s => s.questionIds);
  const responses = await loadResponses(att.id);
  let idx = Math.max(0, ids.findIndex(id => !responses[id]?.answered));
  if (idx < 0 || ids.every(id => responses[id]?.answered)) idx = ids.length - 1;
  let shownAt = Date.now();
  let elapsed = att.elapsedMs || 0;
  const tally = () => {
    let c = 0, w = 0;
    for (const id of ids) { const r = responses[id]; if (!r?.answered) continue; const s = judge(att.questions[id], r.answer); if (s === 'correct' || s === 'dropped') c++; else if (s === 'incorrect') w++; }
    return { c, w, done: ids.filter(id => responses[id]?.answered).length };
  };

  function draw() {
    const id = ids[idx]; const q = att.questions[id]; const r = responses[id]; const answered = !!r?.answered;
    const t = tally(); const lv = LEVELS.find(l => l.id === q.difficulty);
    const status = answered ? (judge(q, r.answer) === 'incorrect' ? 'incorrect' : r.answer == null ? 'unanswered' : 'correct') : null;
    view.innerHTML = String(html`
      ${pageHead({ title: att.title, crumbs: [{ label: 'Topic Question Bank', href: '#/qbank' }, { label: 'Learning mode' }],
        actions: String(html`<button class="btn btn-sm" data-act="finish">${icon('flag')} Finish & see results</button>`) })}
      <div class="ln-bar card">
        <span><b>Question ${idx + 1}</b> of ${ids.length}</span>
        <span class="text-success">${icon('check', 'xs')} ${t.c} correct</span><span class="text-danger">${icon('x', 'xs')} ${t.w} incorrect</span>
        <span class="ln-bar__prog">${progressBar((t.done / ids.length) * 100)}</span>
      </div>
      <article class="card ln-card">
        <div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:10px">${lv ? html`<span class="badge badge-${lv.tone}">${lv.short} – ${lv.label}</span>` : ''}<span class="badge">${FORMATS[formatOf(q)] || typeName(q.type)}</span>${q.subtopic ? html`<span class="badge">${q.subtopic}</span>` : ''}</div>
        ${answered ? html`
          <div class="notice ${status === 'correct' ? 'success' : status === 'incorrect' ? 'danger' : ''}" role="status">${icon(status === 'correct' ? 'check-circle-2' : status === 'incorrect' ? 'x-circle' : 'skip-forward')}<div><p><strong>${status === 'correct' ? 'Correct.' : status === 'incorrect' ? `Not quite. The answer is ${(q.answer || []).join(', ')}.` : 'Skipped.'}</strong> ${status === 'incorrect' ? 'It has been added to your Mistake Notebook and revision queue when you finish.' : ''}</p></div></div>
          ${questionReview(q, { selected: r.answer, status, actions: true })}`
        : html`
          ${q.passage ? html`<div class="passage">${q.passage}</div>` : ''}
          <div class="q-text ln-text">${q.text}</div>
          <div class="options ln-options" role="radiogroup" aria-label="Options">${(q.options || []).map((o, i) => html`<button class="option" data-opt="${o.id}" role="radio" aria-checked="false"><span class="option__key">${o.id}</span><span class="option__text">${o.text}</span></button>`)}</div>`}
      </article>
      <div class="ln-nav">
        <button class="btn" data-act="prev" ${idx ? '' : 'disabled'}>${icon('chevron-left')} Previous</button>
        ${answered ? '' : html`<button class="btn btn-ghost" data-act="skip">Skip</button>`}
        ${idx < ids.length - 1 ? html`<button class="btn btn-primary" data-act="next" ${answered ? 'autofocus' : ''}>Next question ${icon('chevron-right')}</button>`
          : html`<button class="btn btn-primary" data-act="finish">${icon('flag')} Finish & see results</button>`}
      </div>
      <p class="xs muted mt-2">Keys: A–D or 1–4 to answer, → for next, ← for previous.</p>`);
    icons(view);
    shownAt = Date.now();
    view.querySelector('[autofocus]')?.focus();
  }

  async function answer(optId, skip = false) {
    const id = ids[idx];
    if (responses[id]?.answered) return;
    const spent = Date.now() - shownAt; elapsed += spent;
    responses[id] = await saveResponse(att.id, id, { answer: skip ? null : [optId], answered: true, visited: true, timeMs: (responses[id]?.timeMs || 0) + spent });
    await saveAttemptState(att.id, { elapsedMs: elapsed, currentQuestionId: id });
    draw();
  }
  async function finish() {
    const t = tally();
    if (t.done < ids.length && !(await confirmDialog({ title: 'Finish this session?', message: `${ids.length - t.done} question(s) not answered yet. They will count as unanswered.`, confirmLabel: 'Finish' }))) return;
    await saveAttemptState(att.id, { elapsedMs: elapsed });
    try { const res = await submitAttempt(att.id); toast('Session saved to Exam History.', 'success'); navigate(`/results/${res.id}`); }
    catch (err) { toast('Could not submit: ' + err.message + ' Your answers are still saved.', 'error', 6000); }
  }

  on(view, 'click', '[data-opt]', (e, b) => answer(b.dataset.opt));
  on(view, 'click', '[data-act]', (e, b) => {
    const a = b.dataset.act;
    if (a === 'next' && idx < ids.length - 1) { idx++; draw(); window.scrollTo({ top: 0 }); }
    else if (a === 'prev' && idx > 0) { idx--; draw(); window.scrollTo({ top: 0 }); }
    else if (a === 'skip') answer(null, true);
    else if (a === 'finish') finish();
  });
  const onKey = e => {
    if (e.target.closest('input, textarea, select, .modal')) return;
    const k = e.key.toUpperCase();
    const map = { 1: 'A', 2: 'B', 3: 'C', 4: 'D' };
    const opt = map[k] || (/^[A-D]$/.test(k) ? k : null);
    if (opt && view.querySelector(`[data-opt="${opt}"]`)) { e.preventDefault(); answer(opt); }
    else if (e.key === 'ArrowRight' && responses[ids[idx]]?.answered && idx < ids.length - 1) { idx++; draw(); }
    else if (e.key === 'ArrowLeft' && idx > 0) { idx--; draw(); }
  };
  document.addEventListener('keydown', onKey);
  draw();
  return () => { document.removeEventListener('keydown', onKey); saveAttemptState(att.id, { elapsedMs: elapsed }).catch(() => {}); };
}
