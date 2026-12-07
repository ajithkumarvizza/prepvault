import { db, getSetting } from '../../js/database.js';
import { html, fmtDate, round } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, icons, confirmDialog, toast, makeChart, chartColors } from '../../js/ui.js';
import { tabs } from '../../js/components.js';
import { markingFor, abandonAttempt } from '../../js/examination-engine.js';
import { navigate } from '../../js/router.js';
import { LEVELS, TESTS_PER_LEVEL, scopeById, scopeState, materialize, levelRecommendations, pad2, levelLabel } from '../../js/practice-engine.js';

const STATUS = {
  'not-started': ['', 'Not started'], 'in-progress': ['warning', 'In progress'], completed: ['success', 'Completed'], unavailable: ['danger', 'Not enough questions'],
};

export async function render(view, { params, query }) {
  const scope = await scopeById(params.scopeId);
  if (!scope) { view.innerHTML = String(emptyState({ iconName: 'layers-3', title: 'Topic not found', action: '<a class="btn" href="#/practice">Practice Centre</a>' })); return; }
  const subject = await db.subjects.get(scope.subjectId);
  const length = Number(await getSetting('practice.length', 10)) || 10;
  let level = LEVELS.some(l => l.id === query.level) ? query.level : 'beginner';
  let state = await scopeState(scope, length);

  function testCard(t) {
    const [tone, label] = STATUS[t.status];
    const pct = r => r ? `${round(r.percentage, 1)}%` : '—';
    return html`<article class="paper-card ${t.status === 'unavailable' ? 'is-unavailable' : ''}" id="${t.id}">
      <div class="paper-card__head"><span class="paper-card__icon">${icon(t.status === 'completed' ? 'circle-check' : t.status === 'unavailable' ? 'circle-dashed' : 'play-circle')}</span>
        <div class="paper-card__title">${levelLabel(t.level)} Test ${pad2(t.number)}<span class="paper-card__sub">${t.questionIds ? `${t.questionIds.length} questions${t.frozen ? ' · question set fixed' : ''}` : `${t.shortBy} more ${t.shortBy === 1 ? 'question' : 'questions'} needed`}</span></div></div>
      <div class="paper-card__meta"><span class="badge ${tone ? 'badge-' + tone : ''}">${label}</span>${t.results.length ? html`<span class="badge">${t.results.length} attempt${t.results.length > 1 ? 's' : ''}</span>` : ''}</div>
      ${t.results.length ? html`<div class="paper-card__meta">First ${pct(t.first)} · latest ${pct(t.latest)}${t.results.length > 1 ? html` · ${t.latest.percentage >= t.first.percentage ? '+' : ''}${round(t.latest.percentage - t.first.percentage, 1)} pts` : ''} · accuracy ${t.latest.accuracy == null ? '—' : round(t.latest.accuracy, 0) + '%'}</div>` : ''}
      <div class="paper-card__actions">
        ${t.status === 'in-progress' ? html`<button class="btn btn-sm btn-primary" data-act="resume" data-t="${t.number}">${icon('play', 'xs')} Resume</button><button class="btn btn-sm" data-act="restart" data-t="${t.number}">${icon('rotate-ccw', 'xs')} Restart</button>` : ''}
        ${t.status === 'not-started' ? html`<button class="btn btn-sm btn-primary" data-act="start" data-t="${t.number}">${icon('play', 'xs')} Start</button>` : ''}
        ${t.status === 'completed' ? html`<a class="btn btn-sm" href="#/results/${t.latest.id}?tab=review">${icon('eye', 'xs')} Review</a><button class="btn btn-sm btn-primary" data-act="start" data-t="${t.number}">${icon('rotate-ccw', 'xs')} Retake</button>` : ''}
        ${t.status === 'unavailable' ? html`<a class="btn btn-sm btn-ghost" href="#/practice?subject=${scope.subjectId}#gaps">${icon('clipboard-list', 'xs')} Gap report</a>` : ''}
      </div></article>`;
  }

  function draw() {
    const lv = state.levels[level];
    const recs = levelRecommendations(state);
    const done = LEVELS.map(L => { const rs = state.levels[L.id].tests.filter(t => t.latest).map(t => t.latest); const acc = rs.map(r => r.accuracy).filter(a => a != null); return { L, n: rs.length, acc: acc.length ? acc.reduce((a, b) => a + b, 0) / acc.length : null }; });
    view.innerHTML = String(html`
      ${pageHead({ title: scope.name, subtitle: `${subject?.name || ''} · Unit ${scope.unit?.number ?? ''} ${scope.unit?.name || ''}${scope.chapter ? ' · ' + scope.chapter.name : ''}`,
        crumbs: [{ label: 'Practice Centre', href: `#/practice?exam=${subject?.examId || ''}&subject=${scope.subjectId}` }, { label: scope.name }],
        actions: String(html`${scope.kind === 'topic' ? html`<a class="btn" href="#/topic/${scope.id}">${icon('book-open')} Study topic</a>` : ''}`) })}
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:10px;margin-bottom:16px">
        ${done.map(d => { const l = state.levels[d.L.id]; return html`<button class="card card-link" data-level="${d.L.id}" style="text-align:left;padding:14px;${level === d.L.id ? 'outline:2px solid var(--primary);' : ''}">
          <span class="xs muted" style="text-transform:uppercase;font-weight:700;letter-spacing:.05em">${d.L.label}</span>
          <strong style="display:block;font-size:20px;font-family:var(--font-display)">${l.completed}/${TESTS_PER_LEVEL} completed</strong>
          <span class="xs muted">${l.available}/10 tests available · ${l.pool} ${d.L.difficulty} questions${d.acc != null ? ` · accuracy ${Math.round(d.acc)}%` : ''}</span></button>`; })}
      </div>
      ${recs.length ? html`<section class="card" style="margin-bottom:16px">${recs.map(r => html`<div class="reco"><span class="reco__icon">${icon('compass')}</span><div class="grow"><strong>${r.text}</strong><div class="reco__why">Why: ${r.why} This is a suggestion; every level stays open.</div></div><button class="btn btn-sm btn-primary" data-act="${r.test.status === 'in-progress' ? 'resume' : 'start'}" data-t="${r.test.number}" data-l="${r.test.level}">Start</button></div>`)}</section>` : ''}
      <div style="margin-bottom:12px">${tabs(LEVELS.map(L => [L.id, `${L.label} (${state.levels[L.id].available}/10)`]), level, 'data-level')}</div>
      <p class="small muted">${lv.label} tests use ${lv.difficulty}-difficulty questions with a verified answer: ${lv.sources.practice} practice${lv.sources.pyq ? `, ${lv.sources.pyq} previous-year (labelled with their paper)` : ''}${lv.sources.ai ? `, ${lv.sources.ai} AI-generated (labelled)` : ''}. ${length} questions per test (change it in the Practice Centre). No question appears in two ${lv.label} tests of this topic.</p>
      ${lv.available < TESTS_PER_LEVEL ? html`<div class="notice warning" style="margin-bottom:12px">${icon('alert-triangle')}<div><p>${lv.available ? `Only ${lv.available} of 10 ${lv.label} tests can be built.` : `No ${lv.label} test can be built yet.`} ${lv.shortfall} more ${lv.difficulty} questions are needed for all ten. They are not padded with repeats. <a href="#/practice?subject=${scope.subjectId}#gaps">Gap report and generation request</a>.</p></div></div>` : ''}
      <div class="paper-grid">${lv.tests.map(testCard)}</div>
      ${lv.tests.some(t => t.results.length) ? html`<section class="card mt-4"><div class="card-head"><h2>${icon('line-chart')} ${lv.label}: first vs latest attempt</h2></div><div class="chart-box" style="height:240px"><canvas id="sc-chart"></canvas></div></section>` : ''}`);
    icons(view);
    const cv = view.querySelector('#sc-chart');
    if (cv) {
      const ts = lv.tests.filter(t => t.results.length); const c = chartColors();
      makeChart(cv, { type: 'bar', data: { labels: ts.map(t => 'Test ' + pad2(t.number)), datasets: [
        { label: 'First attempt %', data: ts.map(t => round(t.first.percentage, 1)), backgroundColor: c.muted },
        { label: 'Latest attempt %', data: ts.map(t => round(t.latest.percentage, 1)), backgroundColor: c.primary },
      ] }, options: { maintainAspectRatio: false, scales: { y: { min: 0, max: 100 } } } });
    }
  }
  draw();

  async function open(n, lvl = level) {
    const t = state.levels[lvl].tests.find(x => x.number === n);
    if (!t?.questionIds) return;
    const marking = await markingFor(subject.examId, scope.subjectId);
    const mt = await materialize({ scope, level: lvl, number: n, questionIds: t.questionIds, length, examId: subject.examId, marking, subjectName: subject.name });
    navigate(`/test/${mt}`);
  }
  on(view, 'click', '[data-level]', (e, b) => { level = b.dataset.level; draw(); history.replaceState(null, '', `#/practice/${scope.id}?level=${level}`); });
  on(view, 'click', '[data-act]', async (e, b) => {
    const n = Number(b.dataset.t); const lvl = b.dataset.l || level;
    const t = state.levels[lvl].tests.find(x => x.number === n);
    if (b.dataset.act === 'start' || b.dataset.act === 'resume') return open(n, lvl);
    if (b.dataset.act === 'restart' && t?.inProgress) {
      if (!await confirmDialog({ title: `Restart ${levelLabel(lvl)} Test ${pad2(n)}?`, message: 'The unfinished attempt is closed and kept in your history as abandoned. A new attempt starts with the same questions.', confirmLabel: 'Restart' })) return;
      await abandonAttempt(t.inProgress.id); toast('Previous attempt closed', 'success', 1500);
      return open(n, lvl);
    }
  });
}
