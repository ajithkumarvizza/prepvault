import { html, round, fmtDate, fmtDuration, dayKey, addDays, startOfDay } from '../../js/utils.js';
import { icon, pageHead, emptyState, makeChart, chartColors, levelBadge } from '../../js/ui.js';
import { getProfile, EXAM_META } from '../../js/state.js';
import { resultsFor, weakAreaReport, studyStats, typeLabel } from '../../js/analytics-engine.js';

export async function render(view) {
  const profile = await getProfile();
  const examId = profile.activeExam;
  const results = await resultsFor(examId);
  const report = await weakAreaReport(examId);
  const study = await studyStats(examId);
  if (!results.length) {
    view.innerHTML = String(html`${pageHead({ title: 'Performance Analytics', subtitle: EXAM_META[examId].name })}
      <div class="card">${emptyState({ iconName: 'bar-chart-3', title: 'No analytics yet', text: 'Analytics are computed only from tests you have actually taken. Nothing is simulated. Take a test to begin.', action: '<a class="btn btn-primary" href="#/mocks">Take a test</a>' })}</div>`);
    return;
  }
  const rows = report.rows;
  const graded = rows.filter(r => r.status === 'correct' || r.status === 'incorrect');
  const totalCorrect = graded.filter(r => r.status === 'correct').length;
  const mocks = results.filter(r => ['full-mock', 'pyq', 'sectional'].includes(r.kind));
  const topics = report.levels.topic.filter(t => t.attempts > 0).sort((a, b) => (a.accuracy ?? 0) - (b.accuracy ?? 0));
  const strongWeak = { strong: report.levels.topic.filter(t => ['excellent', 'strong'].includes(t.classification)), weak: report.levels.topic.filter(t => ['critical', 'needs-improvement'].includes(t.classification)) };

  view.innerHTML = String(html`
    ${pageHead({ title: 'Performance Analytics', subtitle: `${EXAM_META[examId].name} · computed on this device from ${results.length} completed test${results.length > 1 ? 's' : ''} (${graded.length} graded answers).`,
      actions: String(html`<a class="btn" href="#/weak-areas">${icon('crosshair')} Weak areas</a><a class="btn" href="#/history?tab=compare">${icon('git-compare')} Compare attempts</a>`) })}
    <div class="kpi-grid">
      <div class="card kpi"><div class="stat"><span class="stat__label">Overall accuracy</span><span class="stat__value">${graded.length ? round(totalCorrect / graded.length * 100, 1) : '—'}<small>%</small></span><span class="stat__meta">${totalCorrect}/${graded.length} graded</span></div></div>
      <div class="card kpi"><div class="stat"><span class="stat__label">Average score</span><span class="stat__value">${round(results.reduce((s, r) => s + r.percentage, 0) / results.length, 1)}<small>%</small></span><span class="stat__meta">all ${results.length} tests</span></div></div>
      <div class="card kpi"><div class="stat"><span class="stat__label">Avg time / question</span><span class="stat__value">${graded.length ? Math.round(report.avgTimeMs / 1000) : '—'}<small>s</small></span><span class="stat__meta">on graded answers</span></div></div>
      <div class="card kpi"><div class="stat"><span class="stat__label">Study time</span><span class="stat__value">${round(study.totalMs / 3600000, 1)}<small>h</small></span><span class="stat__meta">reading, tests, revision</span></div></div>
    </div>
    <div class="dash-grid">
      <section class="card col-8"><div class="card-head"><h2>${icon('trending-up')} Score progression</h2></div><div class="chart-box"><canvas id="c-prog"></canvas></div></section>
      <section class="card col-4"><div class="card-head"><h2>${icon('pie-chart')} Correct vs incorrect</h2></div><div class="chart-box"><canvas id="c-ci"></canvas></div></section>
      <section class="card col-6"><div class="card-head"><h2>${icon('bar-chart-3')} Subject performance</h2></div><div class="chart-box"><canvas id="c-subj"></canvas></div></section>
      <section class="card col-6"><div class="card-head"><h2>${icon('timer')} Time management</h2><span class="xs muted">Average seconds per question, by subject</span></div><div class="chart-box"><canvas id="c-time"></canvas></div></section>
      <section class="card col-12"><div class="card-head"><h2>${icon('crosshair')} Topic accuracy</h2><span class="xs muted">${topics.length} topics with graded answers · lowest first</span></div>
        ${topics.length ? html`<div class="chart-box" style="height:${Math.max(220, topics.length * 26)}px"><canvas id="c-topic"></canvas></div>` : emptyState({ iconName: 'crosshair', title: 'No topic-mapped answers yet' })}</section>
      <section class="card col-6"><div class="card-head"><h2>${icon('activity')} Attempt and accuracy trend</h2></div><div class="chart-box sm"><canvas id="c-att"></canvas></div></section>
      <section class="card col-6"><div class="card-head"><h2>${icon('git-compare')} Mock examination comparison</h2></div>
        ${mocks.length ? html`<div class="chart-box sm"><canvas id="c-mock"></canvas></div>` : emptyState({ iconName: 'timer', title: 'No full-length, sectional or PYQ tests yet', text: 'Topic quizzes are excluded from mock comparison.' })}</section>
      <section class="card col-6"><div class="card-head"><h2>${icon('trending-up')} Strong topics</h2></div>${strongWeak.strong.length ? strongWeak.strong.map(t => html`<a class="subject-chip" href="#/topic/${t.id}" style="color:inherit"><span>${t.name}</span><span>${levelBadge(t.classification)} <span class="xs muted">${t.correct}/${t.attempts}</span></span></a>`) : html`<p class="small muted">None yet. A topic needs ≥5 graded answers and a high mastery score.</p>`}</section>
      <section class="card col-6"><div class="card-head"><h2>${icon('trending-down')} Weak topics</h2></div>${strongWeak.weak.length ? strongWeak.weak.map(t => html`<a class="subject-chip" href="#/topic/${t.id}" style="color:inherit"><span>${t.name}</span><span>${levelBadge(t.classification)} <span class="xs muted">${t.correct}/${t.attempts}</span></span></a>`) : html`<p class="small muted">None detected from current evidence.</p>`}</section>
      <section class="card col-12"><div class="card-head"><h2>${icon('shapes')} By question type</h2></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Type</th><th class="num">Graded</th><th class="num">Accuracy</th><th class="num">Avg time</th><th>Classification</th></tr></thead><tbody>
        ${report.levels.type.map(t => html`<tr><td>${typeLabel(t.id)}</td><td class="num">${t.attempts}</td><td class="num">${t.accuracy == null ? '—' : round(t.accuracy, 0) + '%'}</td><td class="num">${Math.round(t.avgTimeMs / 1000)}s</td><td>${levelBadge(t.classification)}</td></tr>`)}</tbody></table></div></section>
    </div>`);

  const c = chartColors();
  makeChart(view.querySelector('#c-prog'), { type: 'line', data: { labels: results.map(r => fmtDate(r.submittedAt, { day: 'numeric', month: 'short' })), datasets: [
    { label: 'Score %', data: results.map(r => round(r.percentage, 1)), borderColor: c.primary, backgroundColor: c.primary + '22', fill: true, tension: 0.3, pointRadius: 4 }] },
    options: { scales: { y: { min: 0, max: 100 } }, plugins: { tooltip: { callbacks: { title: items => results[items[0].dataIndex].title } } } } });
  const inc = graded.length - totalCorrect, un = rows.filter(r => r.status === 'unanswered').length;
  makeChart(view.querySelector('#c-ci'), { type: 'doughnut', data: { labels: ['Correct', 'Incorrect', 'Unanswered'], datasets: [{ data: [totalCorrect, inc, un], backgroundColor: [c.success, c.danger, c.grid], borderWidth: 0 }] }, options: { cutout: '60%', plugins: { legend: { position: 'bottom' } } } });
  const subj = report.levels.subject;
  makeChart(view.querySelector('#c-subj'), { type: 'bar', data: { labels: subj.map(s => s.name), datasets: [{ label: 'Accuracy %', data: subj.map(s => round(s.accuracy ?? 0, 1)), backgroundColor: c.primary, borderRadius: 6, maxBarThickness: 44 }, { label: 'Recency-weighted %', data: subj.map(s => round(s.weightedAccuracy ?? 0, 1)), backgroundColor: c.insight, borderRadius: 6, maxBarThickness: 44 }] }, options: { scales: { y: { min: 0, max: 100 } } } });
  makeChart(view.querySelector('#c-time'), { type: 'bar', data: { labels: subj.map(s => s.name), datasets: [{ label: 'Seconds / question', data: subj.map(s => Math.round(s.avgTimeMs / 1000)), backgroundColor: subj.map(s => s.slow ? c.warning : c.info), borderRadius: 6, maxBarThickness: 44 }] }, options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } } });
  if (topics.length) makeChart(view.querySelector('#c-topic'), { type: 'bar', data: { labels: topics.map(t => t.name.length > 48 ? t.name.slice(0, 46) + '…' : t.name), datasets: [{ label: 'Accuracy %', data: topics.map(t => round(t.accuracy ?? 0, 1)), backgroundColor: topics.map(t => (t.accuracy ?? 0) >= 70 ? c.success : (t.accuracy ?? 0) >= 50 ? c.warning : c.danger), borderRadius: 4 }] }, options: { indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { callbacks: { afterLabel: i => `${topics[i.dataIndex].correct}/${topics[i.dataIndex].attempts} correct` } } }, scales: { x: { min: 0, max: 100 } } } });
  makeChart(view.querySelector('#c-att'), { type: 'line', data: { labels: results.map((r, i) => '#' + (i + 1)), datasets: [{ label: 'Attempt rate %', data: results.map(r => round(r.attemptRate, 1)), borderColor: c.info, tension: 0.3 }, { label: 'Accuracy %', data: results.map(r => r.accuracy == null ? null : round(r.accuracy, 1)), borderColor: c.success, tension: 0.3 }] }, options: { scales: { y: { min: 0, max: 100 } } } });
  if (mocks.length) makeChart(view.querySelector('#c-mock'), { type: 'bar', data: { labels: mocks.map(m => fmtDate(m.submittedAt, { day: 'numeric', month: 'short' })), datasets: [{ label: 'Score %', data: mocks.map(m => round(m.percentage, 1)), backgroundColor: c.insight, borderRadius: 6, maxBarThickness: 40 }] }, options: { plugins: { tooltip: { callbacks: { title: i => mocks[i[0].dataIndex].title } } }, scales: { y: { min: 0, max: 100 } } } });
}
export { fmtDuration, dayKey, addDays, startOfDay };
