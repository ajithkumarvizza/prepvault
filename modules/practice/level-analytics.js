// Level analytics: computed only from results stored on this device. A figure is shown only
// when there is data behind it; small samples are labelled.
import { db } from '../../js/database.js';
import { html, round, dayKey, addDays, startOfDay } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, icons, makeChart, chartColors } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';
import { LEVELS, ensurePerformance, scopeById, scopeState, levelRecommendations, levelLabel, pad2 } from '../../js/practice-engine.js';
import { getSetting } from '../../js/database.js';

const MIN_GRADED = 5;

export async function render(view, { query }) {
  await ensurePerformance();
  const profile = await getProfile();
  const exams = profile.exams?.length ? profile.exams : ['ugc-net', 'rbi-grade-b'];
  let exam = query.exam && exams.includes(query.exam) ? query.exam : (profile.activeExam || exams[0]);
  const length = Number(await getSetting('practice.length', 10)) || 10;

  async function draw() {
    const [diff, topics, results, practiceRows] = await Promise.all([
      db.difficultyPerformance.where('examId').equals(exam).toArray(),
      db.topicPerformance.where('examId').equals(exam).toArray(),
      db.examResults.where('examId').equals(exam).toArray(),
      db.practiceTests.where('examId').equals(exam).toArray(),
    ]);
    const names = new Map();
    const ids = [...new Set(topics.map(t => t.scopeId))];
    for (const t of (await db.topics.bulkGet(ids)).filter(Boolean)) names.set(t.id, t.name);
    for (const u of (await db.units.bulkGet(ids)).filter(Boolean)) names.set(u.id, u.name);
    const subjNames = new Map((await db.subjects.where('examId').equals(exam).toArray()).map(s => [s.id, s.name]));
    const practice = results.filter(r => r.practice).sort((a, b) => a.submittedAt - b.submittedAt);

    // first vs latest per practice test
    const byTest = new Map(); practice.forEach(r => { const k = r.practice.practiceTestId; if (!byTest.has(k)) byTest.set(k, []); byTest.get(k).push(r); });
    const retaken = [...byTest.values()].filter(rs => rs.length > 1);
    const fl = LEVELS.map(L => { const rs = retaken.filter(x => x[0].practice.level === L.id); return { L, n: rs.length, first: rs.length ? rs.reduce((s, x) => s + x[0].percentage, 0) / rs.length : null, latest: rs.length ? rs.reduce((s, x) => s + x.at(-1).percentage, 0) / rs.length : null }; });

    // topic improvement: first vs latest level-test accuracy per topic & level (>= 2 tests)
    const improve = topics.filter(t => (t.history || []).length >= 2).map(t => ({ t, first: t.history[0], last: t.history.at(-1) })).filter(x => x.first.accuracy != null && x.last.accuracy != null).map(x => ({ ...x, delta: x.last.accuracy - x.first.accuracy })).sort((a, b) => b.delta - a.delta);

    // subject improvement: first vs latest result per subject (accuracy from bySubject)
    const subj = new Map();
    for (const r of results.sort((a, b) => a.submittedAt - b.submittedAt)) for (const s of r.bySubject || []) {
      if (s.accuracy == null || (s.correct + s.incorrect) < MIN_GRADED) continue;
      if (!subj.has(s.id)) subj.set(s.id, []); subj.get(s.id).push({ at: r.submittedAt, acc: s.accuracy });
    }
    const subjImp = [...subj.entries()].filter(([, l]) => l.length >= 2).map(([id, l]) => ({ id, first: l[0].acc, last: l.at(-1).acc, n: l.length }));

    // weakness by level
    const weak = LEVELS.map(L => ({ L, list: topics.filter(t => t.level === L.id && t.graded >= MIN_GRADED && t.accuracy < 60).sort((a, b) => a.accuracy - b.accuracy).slice(0, 6) }));

    // heatmap: topics x level accuracy
    const heatTopics = [...new Set(topics.filter(t => t.graded).map(t => t.scopeId))].slice(0, 40);
    const cell = (sid, L) => topics.find(t => t.scopeId === sid && t.level === L);

    // preparation calendar: tests submitted per day, last 16 weeks
    const days = 16 * 7; const start = startOfDay(addDays(Date.now(), -days + 1));
    const perDay = new Map(); results.forEach(r => { if (r.submittedAt >= start) { const k = dayKey(r.submittedAt); perDay.set(k, (perDay.get(k) || 0) + 1); } });
    const maxDay = Math.max(1, ...perDay.values());

    // recommendations from topics with practice activity
    const scopeIds = [...new Set(practiceRows.map(p => p.scopeId))].slice(0, 25);
    const recs = [];
    for (const sid of scopeIds) { const sc = await scopeById(sid); if (sc) recs.push(...levelRecommendations(await scopeState(sc, length))); }

    const shade = acc => acc == null ? 'var(--bg-sunken)' : `color-mix(in srgb, ${acc >= 75 ? 'var(--success)' : acc >= 50 ? 'var(--warning)' : 'var(--danger)'} ${Math.round(25 + Math.min(1, Math.abs(acc - 50) / 50) * 50)}%, transparent)`;
    const hasData = results.length > 0;
    view.innerHTML = String(html`
      ${pageHead({ title: 'Level Analytics', subtitle: 'Beginner, Moderate and High compared, from your own answers on this device. Practice-Centre tests and every other test contribute by question difficulty.', actions: String(html`<a class="btn btn-primary" href="#/practice">${icon('layers-3')} Practice Centre</a>`) })}
      <div class="tabs" style="margin-bottom:14px">${exams.map(e => html`<button class="tab ${exam === e ? 'is-active' : ''}" data-exam="${e}">${e === 'ugc-net' ? 'UGC NET' : 'RBI Grade B'}</button>`)}</div>
      ${!hasData ? html`<div class="card">${emptyState({ iconName: 'signal', title: 'No results yet', text: 'Take a level test in the Practice Centre. Comparisons appear once you have answered questions of each difficulty.', action: '<a class="btn btn-primary" href="#/practice">Open Practice Centre</a>' })}</div>` : html`
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:16px;margin-bottom:16px">
        <section class="card"><div class="card-head"><h2>${icon('bar-chart-3')} Beginner vs Moderate vs High</h2></div>
          <div class="table-wrap"><table class="table"><thead><tr><th>Level</th><th class="num">Answered</th><th class="num">Correct</th><th class="num">Accuracy</th><th class="num">Avg time</th></tr></thead><tbody>
            ${LEVELS.map(L => { const d = diff.find(x => x.level === L.id); return html`<tr><td>${L.label}</td><td class="num">${d?.attempts || 0}</td><td class="num">${d ? d.correct + '/' + d.graded : '—'}</td><td class="num">${d?.accuracy == null ? '—' : d.accuracy + '%'}${d && d.graded < MIN_GRADED && d.graded ? html` <span class="xs muted">(small sample)</span>` : ''}</td><td class="num">${d?.attempts ? Math.round(d.timeMs / d.attempts / 1000) + 's' : '—'}</td></tr>`; })}
          </tbody></table></div><div class="chart-box" style="height:200px"><canvas id="la-levels"></canvas></div></section>
        <section class="card"><div class="card-head"><h2>${icon('git-compare')} First vs latest attempt</h2><span class="xs muted">Level tests taken more than once</span></div>
          ${retaken.length ? html`<div class="chart-box" style="height:240px"><canvas id="la-fl"></canvas></div><p class="xs muted">${retaken.length} retaken test${retaken.length > 1 ? 's' : ''}; average percentage of the first and the latest attempt.</p>` : html`<p class="small muted">Retake a level test to compare your first and latest attempts.</p>`}</section>
      </div>
      ${recs.length ? html`<section class="card" style="margin-bottom:16px"><div class="card-head"><h2>${icon('compass')} Recommended order</h2><span class="xs muted">Suggestions only; no level is ever locked.</span></div>
        ${recs.slice(0, 8).map(r => html`<div class="reco"><span class="reco__icon">${icon('arrow-right')}</span><div class="grow"><strong>${r.scope.name}: ${r.text}</strong><div class="reco__why">Why: ${r.why}</div></div><a class="btn btn-sm btn-primary" href="#/practice/${r.scope.id}?level=${r.test.level}#pt-${r.scope.id}-${r.test.level}-${pad2(r.test.number)}">Open</a></div>`)}</section>` : ''}
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:16px;margin-bottom:16px">
        <section class="card"><div class="card-head"><h2>${icon('trending-up')} Topic improvement</h2><span class="xs muted">First vs latest level test, same level</span></div>
          ${improve.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Topic</th><th>Level</th><th class="num">First</th><th class="num">Latest</th><th class="num">Change</th></tr></thead><tbody>${improve.slice(0, 12).map(x => html`<tr><td>${names.get(x.t.scopeId) || x.t.scopeId}</td><td>${levelLabel(x.t.level)}</td><td class="num">${round(x.first.accuracy, 0)}%</td><td class="num">${round(x.last.accuracy, 0)}%</td><td class="num ${x.delta >= 0 ? 'text-success' : 'text-danger'}">${x.delta >= 0 ? '+' : ''}${round(x.delta, 0)}</td></tr>`)}</tbody></table></div>` : html`<p class="small muted">Take at least two level tests of a topic at the same level to see a trend.</p>`}</section>
        <section class="card"><div class="card-head"><h2>${icon('book-open')} Subject improvement</h2><span class="xs muted">First vs latest test with ≥ ${MIN_GRADED} graded answers</span></div>
          ${subjImp.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Subject</th><th class="num">Tests</th><th class="num">First</th><th class="num">Latest</th></tr></thead><tbody>${subjImp.map(s => html`<tr><td>${subjNames.get(s.id) || s.id}</td><td class="num">${s.n}</td><td class="num">${round(s.first, 0)}%</td><td class="num">${round(s.last, 0)}%</td></tr>`)}</tbody></table></div>` : html`<p class="small muted">Not enough tests per subject yet.</p>`}</section>
      </div>
      <section class="card" style="margin-bottom:16px"><div class="card-head"><h2>${icon('crosshair')} Weakness by level</h2><span class="xs muted">Accuracy below 60% with at least ${MIN_GRADED} graded answers</span></div>
        <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:12px">${weak.map(w => html`<div><h3 style="font-size:14px;margin-bottom:6px">${w.L.label}</h3>${w.list.length ? html`<ul class="small" style="margin:0;padding-left:18px">${w.list.map(t => html`<li><a href="#/practice/${t.scopeId}?level=${w.L.id}">${names.get(t.scopeId) || t.scopeId}</a>: ${t.accuracy}% (${t.correct}/${t.graded})</li>`)}</ul>` : html`<p class="xs muted">None identified.</p>`}</div>`)}</div></section>
      <section class="card" style="margin-bottom:16px"><div class="card-head"><h2>${icon('grid-3x3')} Topic × level heatmap</h2><span class="xs muted">Accuracy; grey = no graded answers</span></div>
        ${heatTopics.length ? html`<div class="table-wrap"><table class="table" style="min-width:420px"><thead><tr><th>Topic</th>${LEVELS.map(L => html`<th class="num">${L.label}</th>`)}</tr></thead><tbody>
          ${heatTopics.map(sid => html`<tr><td class="small">${names.get(sid) || sid}</td>${LEVELS.map(L => { const c = cell(sid, L.id); return html`<td class="num" style="background:${shade(c?.graded ? c.accuracy : null)}" title="${c ? c.correct + '/' + c.graded + ' correct' : 'no data'}">${c?.graded ? c.accuracy + '%' : '—'}${c?.graded && c.graded < MIN_GRADED ? '*' : ''}</td>`; })}</tr>`)}
        </tbody></table></div><p class="xs muted">* fewer than ${MIN_GRADED} graded answers.</p>` : html`<p class="small muted">No graded answers with a topic and difficulty yet.</p>`}</section>
      <section class="card"><div class="card-head"><h2>${icon('calendar-days')} Preparation heatmap</h2><span class="xs muted">Tests submitted per day, last 16 weeks</span></div>
        <div style="display:grid;grid-template-rows:repeat(7,14px);grid-auto-flow:column;grid-auto-columns:14px;gap:3px;overflow-x:auto;padding-bottom:4px" role="img" aria-label="Tests submitted per day">
          ${Array.from({ length: days }, (_, i) => { const d = addDays(start, i); const n = perDay.get(dayKey(d)) || 0; return html`<span title="${new Date(d).toDateString()}: ${n} test${n === 1 ? '' : 's'}" style="border-radius:3px;background:${n ? `color-mix(in srgb, var(--primary) ${Math.round(30 + (n / maxDay) * 70)}%, transparent)` : 'var(--bg-sunken)'}"></span>`; })}
        </div></section>`}`);
    icons(view);
    const c = chartColors();
    const lv = view.querySelector('#la-levels');
    if (lv) makeChart(lv, { type: 'bar', data: { labels: LEVELS.map(L => L.label), datasets: [{ label: 'Accuracy %', data: LEVELS.map(L => diff.find(x => x.level === L.id)?.accuracy ?? null), backgroundColor: [c.success, c.warning, c.danger] }] }, options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { min: 0, max: 100 } } } });
    const f = view.querySelector('#la-fl');
    if (f) makeChart(f, { type: 'bar', data: { labels: fl.map(x => `${x.L.label} (${x.n})`), datasets: [{ label: 'First attempt %', data: fl.map(x => x.first == null ? null : round(x.first, 1)), backgroundColor: c.muted }, { label: 'Latest attempt %', data: fl.map(x => x.latest == null ? null : round(x.latest, 1)), backgroundColor: c.primary }] }, options: { maintainAspectRatio: false, scales: { y: { min: 0, max: 100 } } } });
  }
  await draw();
  on(view, 'click', '[data-exam]', async (e, b) => { exam = b.dataset.exam; await draw(); });
}
