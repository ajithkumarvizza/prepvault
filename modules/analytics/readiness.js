// Exam readiness. Built from four measured components; each shows its evidence. When a
// component has no data it is reported as "not measured" and left out of the overall
// score rather than assumed to be zero or one hundred.
import { db } from '../../js/database.js';
import { html, round, fmtDate, daysBetween, startOfDay } from '../../js/utils.js';
import { icon, pageHead, emptyState, progressBar } from '../../js/ui.js';
import { getProfile, EXAM_META } from '../../js/state.js';
import { examSubjects, syllabusProgress } from '../../js/syllabus-service.js';
import { weakAreaReport, resultsFor } from '../../js/analytics-engine.js';
import { isWeak } from '../../js/weak-area-engine.js';

export const WEIGHTS = { coverage: 0.25, performance: 0.4, mastery: 0.2, revision: 0.15 };

export function combine(components) {
  const measured = components.filter(c => c.value != null);
  const w = measured.reduce((s, c) => s + c.weight, 0);
  if (!measured.length || w < 0.5) return null; // too little measured to give an overall figure
  return measured.reduce((s, c) => s + c.value * c.weight, 0) / w;
}

export async function render(view, { query }) {
  const profile = await getProfile();
  const examId = query.exam || profile.activeExam;
  const subjects = await examSubjects(examId);
  const prog = await syllabusProgress(subjects.map(s => s.id));
  const results = await resultsFor(examId);
  const mocks = results.filter(r => r.kind === 'full-mock' || r.kind === 'pyq');
  const recent = mocks.slice(-3);
  const report = await weakAreaReport(examId);
  const assessed = report.levels.topic.filter(t => t.classification !== 'insufficient' && t.classification !== 'not-assessed');
  const strongish = assessed.filter(t => ['excellent', 'strong', 'average'].includes(t.classification));
  const weak = report.levels.topic.filter(isWeak);
  const reviews = (await db.revisionSchedule.toArray()).filter(r => r.examId === examId);
  const now = Date.now();
  const overdue = reviews.filter(r => r.status === 'pending' && r.dueAt < startOfDay(now));
  const cameDue = reviews.filter(r => r.reviews || (r.status === 'pending' && r.dueAt < startOfDay(now)));
  const cutoffs = (await db.cutoffs.where('examId').equals(examId).toArray()).filter(c => c.category === (profile.category || 'General (UR)'));

  const components = [
    { key: 'coverage', label: 'Syllabus coverage', icon: 'book-check', weight: WEIGHTS.coverage,
      value: prog.total ? prog.completed / prog.total * 100 : null,
      evidence: prog.total ? `${prog.completed} of ${prog.total} topics marked completed.` : 'No syllabus topics for your selected subjects yet (Paper 2 syllabus may need importing).' },
    { key: 'performance', label: 'Full-mock performance', icon: 'gauge', weight: WEIGHTS.performance,
      value: recent.length ? recent.reduce((s, r) => s + r.percentage, 0) / recent.length : null,
      evidence: recent.length ? `Average ${round(recent.reduce((s, r) => s + r.percentage, 0) / recent.length, 1)}% across your last ${recent.length} full mock / paper attempt${recent.length > 1 ? 's' : ''}.` : 'No full mock or previous-paper attempt yet. Topic quizzes are not counted here.' },
    { key: 'mastery', label: 'Topic mastery', icon: 'crosshair', weight: WEIGHTS.mastery,
      value: assessed.length >= 3 ? strongish.length / assessed.length * 100 : null,
      evidence: assessed.length >= 3 ? `${strongish.length} of ${assessed.length} assessed topics are average or better; ${weak.length} weak.` : `Only ${assessed.length} topic${assessed.length === 1 ? ' has' : 's have'} enough answers (5+) to judge. At least 3 are needed.` },
    { key: 'revision', label: 'Revision discipline', icon: 'repeat', weight: WEIGHTS.revision,
      value: cameDue.length >= 3 ? Math.max(0, 100 - overdue.length / cameDue.length * 100) : null,
      evidence: cameDue.length >= 3 ? `${cameDue.length - overdue.length} of ${cameDue.length} items that came due were reviewed on time; ${overdue.length} overdue.` : `${reviews.length} item${reviews.length === 1 ? '' : 's'} scheduled, but fewer than 3 have come due yet, so discipline can't be judged.` },
  ];
  const overall = combine(components);
  const daysLeft = profile.examDate ? daysBetween(now, new Date(profile.examDate).getTime()) : null;
  const best = cutoffs.sort((a, b) => (b.year || 0) - (a.year || 0))[0];
  const cutPct = best ? best.marks / best.maxMarks * 100 : null;
  const perf = components[1].value;
  const band = v => v == null ? ['', 'Not measured'] : v >= 75 ? ['success', 'On track'] : v >= 55 ? ['warning', 'Building'] : ['danger', 'Early stage'];

  // what to do next, each tied to the weakest measured component or a missing measurement
  const actions = [];
  for (const c of [...components].sort((a, b) => (a.value ?? -1) - (b.value ?? -1))) {
    if (c.key === 'performance' && c.value == null) actions.push(['Take a full-length mock under exam conditions', '#/mocks', 'timer']);
    else if (c.key === 'coverage' && (c.value ?? 0) < 80) actions.push([`Complete more topics (${prog.total - prog.completed} remaining)`, '#/planner', 'calendar-check']);
    else if (c.key === 'mastery' && weak.length) actions.push([`Work on ${weak.length} weak topic${weak.length > 1 ? 's' : ''}`, '#/weak-areas', 'crosshair']);
    else if (c.key === 'mastery' && c.value == null) actions.push(['Take topic quizzes to gather evidence', '#/mocks', 'list-checks']);
    else if (c.key === 'revision' && overdue.length) actions.push([`Clear ${overdue.length} overdue revision item${overdue.length > 1 ? 's' : ''}`, '#/revision', 'repeat']);
  }

  view.innerHTML = String(html`
    ${pageHead({ title: 'Exam Readiness', subtitle: `${EXAM_META[examId].name}: how prepared your recorded activity says you are. Every figure comes from your own data on this device.` })}
    ${!results.length && !prog.completed ? html`<div class="card" style="margin-bottom:16px">${emptyState({ iconName: 'gauge', title: 'Readiness can’t be measured yet', text: 'Complete a few topics and take a test. Readiness is computed only from what you have actually done, never from defaults.', action: '<a class="btn btn-primary" href="#/mocks">Take a test</a>' })}</div>` : ''}
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr));margin-bottom:16px">
      <div class="card card-hero"><div class="stat"><span class="stat__label">${icon('gauge')} Overall readiness</span>
        <span class="stat__value" style="font-size:40px">${overall == null ? '—' : Math.round(overall)}${overall == null ? '' : html`<small style="font-size:18px">/100</small>`}</span>
        <span class="stat__meta">${overall == null ? 'Not enough measured components (needs at least half the weight)' : band(overall)[1] + ' · weighted from measured components only'}</span></div></div>
      <div class="card"><div class="stat"><span class="stat__label">${icon('calendar')} Exam date</span><span class="stat__value">${daysLeft == null ? '—' : daysLeft < 0 ? 'Past' : daysLeft + ' days'}</span><span class="stat__meta">${profile.examDate ? fmtDate(new Date(profile.examDate).getTime()) : html`<a href="#/settings">Set your exam date</a>`}</span></div></div>
      <div class="card"><div class="stat"><span class="stat__label">${icon('target')} Against latest cut-off</span>
        <span class="stat__value">${cutPct == null || perf == null ? '—' : (perf - cutPct >= 0 ? '+' : '') + round(perf - cutPct, 1) + ' pts'}</span>
        <span class="stat__meta">${best ? `${best.cutoffType} ${best.cycle} (${best.category}): ${round(cutPct, 1)}%` : html`<a href="#/cutoffs">Record an official cut-off</a>`}</span></div></div>
    </div>
    <section class="card"><div class="card-head"><h2>${icon('layers')} Components</h2><span class="xs muted">Weights: coverage 25%, mocks 40%, mastery 20%, revision 15%</span></div>
      <div class="stack">${components.map(c => { const [tone, lab] = band(c.value); return html`<div>
        <div class="row-between"><strong class="small row" style="gap:6px;flex-wrap:nowrap">${icon(c.icon, 'xs')} ${c.label}</strong><span class="row" style="gap:6px"><span class="badge ${tone ? 'badge-' + tone : ''}">${lab}</span><strong>${c.value == null ? '—' : Math.round(c.value)}</strong></span></div>
        <div class="mt-2">${progressBar(c.value ?? 0, tone)}</div><p class="xs muted mt-2">${c.evidence}</p></div>`; })}</div></section>
    ${actions.length ? html`<section class="card mt-4"><div class="card-head"><h2>${icon('list-todo')} Next steps</h2></div><div class="list">${actions.slice(0, 4).map(([t, h, ic]) => html`<a class="list-item" href="${h}"><span class="list-item__icon">${icon(ic)}</span><span class="list-item__body"><span class="list-item__title">${t}</span></span>${icon('chevron-right')}</a>`)}</div></section>` : ''}
    <p class="xs muted mt-4">Readiness is a study aid, not a prediction of your result. Actual scores depend on the paper, normalisation and the cut-off of that cycle.</p>`);
}
