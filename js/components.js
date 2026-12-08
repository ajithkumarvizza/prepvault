// Shared page fragments used by several modules.
import { html, raw, fmtMarks, esc } from './utils.js';
import { icon, progressBar, verificationBadge, sourceBadge } from './ui.js';

export function subjectCard(s, prog = { total: 0, completed: 0 }, qCount = 0) {
  const pct = prog.total ? Math.round((prog.completed / prog.total) * 100) : 0;
  const tone = s.examId === 'rbi-grade-b' ? 'bg-purple' : s.id === 'ugc-p1' ? 'bg-teal' : 'bg-navy';
  return html`
    <a class="card card-link exam-tile" href="#/materials/${s.id}">
      <div class="row-between"><span class="exam-tile__icon ${tone}">${icon(s.examId === 'rbi-grade-b' ? 'landmark' : 'book-open')}</span>
        ${s.syllabusStatus === 'not-imported' ? html`<span class="badge badge-danger">Syllabus not imported</span>` : html`<span class="badge">${s.phase || s.paper || ''}${s.code ? ' · ' + s.code : ''}</span>`}</div>
      <div><h3 style="font-size:16px">${s.name}</h3>
      <p class="small muted" style="margin:4px 0 0">${s.unitCount || 0} units · ${prog.total} topics · ${qCount} practice questions</p></div>
      ${prog.total ? html`<div><div class="row-between xs muted"><span>Syllabus completed</span><span>${prog.completed}/${prog.total}</span></div>${progressBar(pct, 'success')}</div>` : ''}
    </a>`;
}

export function patternTable(p) {
  const total = p.sections.reduce((a, s) => ({ q: a.q + s.questions, m: a.m + s.questions * s.marksPerQuestion }), { q: 0, m: 0 });
  return html`
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Section</th><th class="num">Questions</th><th class="num">Marks / Q</th><th class="num">Negative / wrong</th><th class="num">Max marks</th><th class="num">Time</th></tr></thead>
      <tbody>${p.sections.map(s => html`<tr><td>${s.name}</td><td class="num">${s.questions}</td><td class="num">${fmtMarks(s.marksPerQuestion)}</td><td class="num">${s.negativeMarks ? '−' + fmtMarks(s.negativeMarks) : 'None'}</td><td class="num">${fmtMarks(s.questions * s.marksPerQuestion)}</td><td class="num">${s.timeMin ? s.timeMin + ' min' : '—'}</td></tr>`)}
        <tr><td><strong>Total</strong></td><td class="num"><strong>${total.q}</strong></td><td></td><td></td><td class="num"><strong>${fmtMarks(total.m)}</strong></td><td class="num"><strong>${p.durationMin} min</strong></td></tr>
      </tbody></table></div>
    <div class="source-line mt-2">${icon('file-check-2', 'xs')} ${p.notification} · effective ${p.effectiveFrom}${p.effectiveTo ? '–' + p.effectiveTo : ''} ${verificationBadge(p.verification)}</div>
    ${p.notes ? html`<p class="small muted mt-2">${p.notes}</p>` : ''}`;
}

/** Read-only question rendering with key and explanation (used in results, mistakes, question bank). */
export const KEY_TYPES = {
  'official-final': ['success', 'Official final answer key'],
  'official-provisional': ['info', 'Official provisional answer key'],
  'expert-reviewed': ['insight', 'Expert-reviewed answer'],
  'memory-based': ['warning', 'Memory-based answer'],
  practice: ['', 'Practice answer'],
  'not-officially-verified': ['warning', 'Answer not officially verified'],
};
export function keyTypeBadge(t) {
  const m = KEY_TYPES[t]; if (!m) return '';
  return html`<span class="badge ${m[0] ? 'badge-' + m[0] : ''}">${m[1]}</span>`;
}

export function questionReview(q, { selected = null, status = null, showKey = true, index = null, extra = '', actions = false } = {}) {
  const sel = new Set((Array.isArray(selected) ? selected : selected ? [selected] : []).map(String));
  const key = new Set((Array.isArray(q.answer) ? q.answer : []).map(String));
  const isPyq = q.bank === 'pyq' || !!q.paperId;
  const unverified = q.keyStatus === 'unverified' || (q.type !== 'numerical' && !key.size && q.keyStatus !== 'dropped' && (q.options || []).length);
  const suggested = new Set((q.suggestedAnswer || []).map(String));
  const officialWord = isPyq && q.answerKeyType?.startsWith('official') ? 'Official answer' : 'Correct';
  return html`
    <article class="q-review ${status || ''}">
      <div class="row-between" style="margin-bottom:8px">
        <div class="row">${index != null ? html`<strong>Q${index}</strong>` : ''}${status ? statusBadge(status) : ''}<span class="badge">${typeName(q.type)}</span>${q.difficulty ? html`<span class="badge">${q.difficulty}</span>` : ''}${isPyq ? keyTypeBadge(q.answerKeyType) : ''}</div>
        ${sourceBadge(q.source)}
      </div>
      ${q.passage ? html`<details class="mt-2"><summary class="small muted" style="cursor:pointer">${q.type === 'di' ? 'Show data' : 'Show passage'}</summary><div class="passage mt-2 ${q.type === 'di' ? 'mono' : ''}">${q.passage}</div></details>` : ''}
      <div class="q-text">${q.text}</div>
      ${q.figureNote ? html`<p class="xs muted">${icon('image', 'xs')} ${q.figureNote}</p>` : ''}
      ${q.type === 'numerical' ? html`
        <div class="opt ${status === 'incorrect' ? 'wrong' : ''}">Your answer: ${selected?.value ?? selected ?? '—'}</div>
        ${showKey ? html`<div class="opt key">Correct answer: ${q.answer?.value}${q.answer?.tolerance ? ' (± ' + q.answer.tolerance + ')' : ''}</div>` : ''}`
      : html`${(q.options || []).map(o => {
          const isKey = showKey && key.has(String(o.id)); const isSel = sel.has(String(o.id));
          const isSug = showKey && unverified && suggested.has(String(o.id));
          return html`<div class="opt ${isKey ? 'key' : isSel && !unverified ? 'wrong' : ''}"><strong>${o.label && o.label !== o.id ? o.label : o.id + '.'}</strong> ${o.text}${isSel ? html` <span class="badge" style="margin-left:6px">${isKey ? 'Your answer ✓' : 'Your answer'}</span>` : ''}${isKey && !isSel ? html` <span class="badge badge-success" style="margin-left:6px">${officialWord}</span>` : ''}${isSug ? html` <span class="badge badge-warning" style="margin-left:6px">Suggested (unofficial)</span>` : ''}</div>`;
        })}`}
      ${showKey && q.keyStatus === 'dropped' ? html`<p class="small mt-2"><span class="badge badge-info">Dropped in the official key</span> Marks are awarded to everyone who answered it.</p>` : ''}
      ${showKey && unverified ? html`<div class="notice warning mt-2">${icon('alert-triangle')}<div><p><strong>Answer not officially verified.</strong> ${suggested.size ? html`No official answer key is available for this paper. The suggested answer (${[...suggested].join(', ')}) was worked out independently and is not official; it is not used for grading.` : 'No official answer key is available for this question, so it is not graded.'}</p></div></div>` : ''}
      ${showKey && q.acceptAny && key.size > 1 ? html`<p class="small muted mt-2">The official key accepts any of: ${[...key].join(', ')}.</p>` : ''}
      ${showKey && q.explanation ? html`<div class="notice mt-4" style="background:var(--bg-sunken);border-color:var(--border)">${icon('lightbulb')}<div><p><strong>Explanation.</strong> ${q.explanation}</p>${q.explanationSource ? html`<p class="xs muted mt-2">${EXPLANATION_SOURCES[q.explanationSource] || q.explanationSource}</p>` : ''}</div></div>` : ''}
      ${showKey ? studyNotes(q) : ''}
      ${actions ? questionActions(q) : ''}
      ${isPyq ? html`<p class="xs muted mt-2">${[q.cycle && 'UGC NET ' + q.cycle, q.source?.label, q.source?.page && 'page ' + q.source.page].filter(Boolean).join(' · ')}${q.source?.url ? html` · <a href="${q.source.url}" target="_blank" rel="noopener noreferrer">official PDF</a>` : ''}${q.source?.keyUrl ? html` · <a href="${q.source.keyUrl}" target="_blank" rel="noopener noreferrer">official key</a>` : ''}</p>` : ''}
      ${raw(extra)}
    </article>`;
}

/** Extra teaching fields of authored questions: why each distractor is wrong, concept, formula, takeaway. */
function studyNotes(q) {
  const ww = q.whyWrong && Object.entries(q.whyWrong).filter(([, v]) => v);
  if (!ww?.length && !q.concept && !q.formula && !q.takeaway) return '';
  return html`<div class="q-notes mt-2">
    ${ww?.length ? html`<details class="q-notes__why"><summary>Why the other options are wrong</summary><ul>${ww.sort().map(([k, v]) => html`<li><strong>${k}.</strong> ${v}</li>`)}</ul></details>` : ''}
    <dl class="q-notes__dl">
      ${q.concept ? html`<div><dt>Concept</dt><dd>${q.concept}${q.subtopic ? html` <span class="muted">· ${q.subtopic}</span>` : ''}</dd></div>` : ''}
      ${q.formula ? html`<div><dt>Formula</dt><dd class="mono">${q.formula}</dd></div>` : ''}
      ${q.takeaway ? html`<div><dt>Exam takeaway</dt><dd>${q.takeaway}</dd></div>` : ''}
      ${q.lawAsOf ? html`<div><dt>Legal position checked</dt><dd>${q.lawAsOf}. Laws and tax rates change; verify against the current Act before relying on a figure.</dd></div>` : ''}
    </dl></div>`;
}

/** Bookmark / add to revision / report buttons; handled by a delegated listener in js/app.js. */
export function questionActions(q) {
  return html`<div class="q-actions" data-qid="${q.id}">
    <button class="btn btn-sm btn-ghost" type="button" data-qact="bookmark">${icon('bookmark')} Bookmark</button>
    <button class="btn btn-sm btn-ghost" type="button" data-qact="revise">${icon('repeat')} Add to revision</button>
    <button class="btn btn-sm btn-ghost" type="button" data-qact="report">${icon('flag')} Report a problem</button>
  </div>`;
}

export const EXPLANATION_SOURCES = {
  'ai-drafted-official-key': 'Explanation drafted with AI to explain the official key answer; pending expert review.',
  'ai-drafted-unofficial': 'Explanation and suggested answer drafted with AI; there is no official key. Pending expert review.',
  'user': 'Your own explanation.',
};

export function statusBadge(s) {
  const m = { correct: ['success', 'Correct'], incorrect: ['danger', 'Incorrect'], unanswered: ['', 'Unanswered'], 'pending-review': ['warning', 'Needs self-review'], dropped: ['info', 'Dropped — marks awarded'], ungraded: ['warning', 'Answer not officially verified — not graded'], 'not-evaluated': ['', 'Beyond the attempt limit — not evaluated'] }[s] || ['', s];
  return html`<span class="badge ${m[0] ? 'badge-' + m[0] : ''}">${m[1]}</span>`;
}

export function typeName(t) {
  return { mcq: 'MCQ', multi: 'Multiple select', 'assertion-reason': 'Assertion–Reason', match: 'Match', sequence: 'Sequence', numerical: 'Numerical', comprehension: 'Comprehension', di: 'Data interpretation', descriptive: 'Descriptive', diagram: 'Diagram' }[t] || t || 'MCQ';
}

export function tabs(items, active, attr = 'data-tab') {
  return html`<div class="tabs" role="tablist">${items.map(([id, label]) => html`<button class="tab ${id === active ? 'is-active' : ''}" role="tab" aria-selected="${id === active}" ${raw(attr)}="${id}">${label}</button>`)}</div>`;
}
export { esc };
