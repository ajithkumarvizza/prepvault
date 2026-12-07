import { db } from '../../js/database.js';
import { html, fmtMarks, fmtDuration, fmtDateTime, round } from '../../js/utils.js';
import { icon, emptyState, pageHead, makeChart, chartColors, on, levelBadge } from '../../js/ui.js';
import { nameMaps } from '../../js/syllabus-service.js';
import { questionReview, tabs } from '../../js/components.js';
import { typeLabel, weakAreaReport, resultsFor } from '../../js/analytics-engine.js';
import { downloadBlob, toCsv } from '../../js/utils.js';

export async function render(view, { params, query }) {
  const res = await db.examResults.get(params.resultId);
  if (!res) { view.innerHTML = String(emptyState({ iconName: 'file-x', title: 'Result not found', action: '<a class="btn" href="#/history">Exam history</a>' })); return; }
  const att = await db.examAttempts.get(res.attemptId);
  const names = await nameMaps();
  const report = await weakAreaReport(res.examId);
  const topicClass = new Map(report.levels.topic.map(t => [t.id, t]));
  const prev = (await resultsFor(res.examId)).filter(r => r.testId === res.testId && r.submittedAt < res.submittedAt).pop();
  let tab = query.tab || 'overview';
  let filter = 'all';
  const n = id => names.get(id)?.name || (id ? id : 'Unmapped');

  const breakdown = (rows, label) => rows.length ? html`
    <div class="table-wrap"><table class="table"><thead><tr><th>${label}</th><th class="num">Qs</th><th class="num">Correct</th><th class="num">Wrong</th><th class="num">Skipped</th><th class="num">Marks</th><th class="num">Accuracy</th><th class="num">Avg time</th></tr></thead><tbody>
      ${rows.map(b => html`<tr><td>${b.name || n(b.id)}</td><td class="num">${b.total}</td><td class="num">${b.correct}</td><td class="num">${b.incorrect}</td><td class="num">${b.unanswered}</td><td class="num">${fmtMarks(b.marks)}/${fmtMarks(b.maxMarks)}</td><td class="num">${b.accuracy == null ? '—' : round(b.accuracy, 0) + '%'}</td><td class="num">${b.total ? Math.round(b.timeMs / b.total / 1000) + 's' : '—'}</td></tr>`)}
    </tbody></table></div>` : emptyState({ iconName: 'table', title: 'No data at this level' });

  function body() {
    if (tab === 'overview') return html`
      <div class="dash-grid">
        <section class="card col-6"><div class="card-head"><h2>${icon('pie-chart')} Answer distribution</h2></div><div class="chart-box sm"><canvas id="c-dist"></canvas></div></section>
        <section class="card col-6"><div class="card-head"><h2>${icon('bar-chart-3')} Section-wise score</h2></div><div class="chart-box sm"><canvas id="c-sec"></canvas></div></section>
        <section class="card col-12"><div class="card-head"><h2>${icon('crosshair')} Topic-wise accuracy in this test</h2><span class="xs muted">Label = overall classification from all your tests</span></div>
          ${res.byTopic.length ? html`${res.byTopic.slice().sort((a, b) => (a.accuracy ?? -1) - (b.accuracy ?? -1)).map(t => html`
            <div class="acc-bar"><a href="#/topic/${t.id}">${n(t.id)}</a><div class="progress ${t.accuracy == null ? '' : t.accuracy >= 70 ? 'success' : t.accuracy >= 50 ? 'warning' : 'danger'}"><i style="width:${t.accuracy ?? 0}%"></i></div><span class="small nowrap">${t.correct}/${t.total} ${topicClass.get(t.id) ? levelBadge(topicClass.get(t.id).classification) : ''}</span></div>`)}`
            : html`<p class="muted small">Questions in this test are mapped to units only.</p>`}
        </section>
        <section class="card col-12"><div class="card-head"><h2>${icon('timer')} Time per question</h2><span class="xs muted">Green correct · red incorrect · grey unanswered</span></div><div class="chart-box"><canvas id="c-time"></canvas></div></section>
      </div>`;
    if (tab === 'subjects') return html`<div class="stack">
      <section class="card"><h2 style="font-size:16px;margin-bottom:10px">Section-wise</h2>${breakdown(res.bySection, 'Section')}</section>
      <section class="card"><h2 style="font-size:16px;margin-bottom:10px">Subject-wise</h2>${breakdown(res.bySubject, 'Subject')}</section>
      <section class="card"><h2 style="font-size:16px;margin-bottom:10px">Unit-wise</h2>${breakdown(res.byUnit, 'Unit')}</section>
      <section class="card"><h2 style="font-size:16px;margin-bottom:10px">Chapter-wise</h2>${breakdown(res.byChapter, 'Chapter')}</section>
      <section class="card"><h2 style="font-size:16px;margin-bottom:10px">Topic-wise</h2>${breakdown(res.byTopic, 'Topic')}</section>
      <section class="card"><h2 style="font-size:16px;margin-bottom:10px">By question type</h2>${breakdown(res.byType.map(t => ({ ...t, name: typeLabel(t.id) })), 'Type')}</section>
      <section class="card"><h2 style="font-size:16px;margin-bottom:10px">By difficulty</h2>${breakdown(res.byDifficulty.map(t => ({ ...t, name: t.id })), 'Difficulty')}</section></div>`;
    if (tab === 'review') {
      const rows = res.rows.filter(r => filter === 'all' || r.status === filter || (filter === 'marked' && r.marked));
      return html`<div class="row" style="margin-bottom:14px">${[['all', 'All'], ['incorrect', 'Incorrect'], ['correct', 'Correct'], ['unanswered', 'Unanswered'], ...(res.ungraded ? [['ungraded', 'Not officially verified']] : []), ...(res.notEvaluated ? [['not-evaluated', 'Beyond limit']] : []), ['marked', 'Marked']].map(([k, l]) => html`<button class="chip ${filter === k ? 'is-active' : ''}" data-filter="${k}">${l} (${k === 'all' ? res.rows.length : k === 'marked' ? res.rows.filter(r => r.marked).length : res.rows.filter(r => r.status === k).length})</button>`)}</div>
        ${rows.map(r => { const q = att?.questions?.[r.questionId]; return q ? questionReview(q, { selected: r.answer, status: r.status, index: res.rows.indexOf(r) + 1, extra: String(html`<p class="xs muted mt-2">${n(r.topicId || r.unitId)} · ${Math.round(r.timeMs / 1000)}s spent · ${r.status === 'incorrect' ? '−' + fmtMarks(r.negative) : r.status === 'correct' ? '+' + fmtMarks(r.marks) : '0'} marks</p>`) }) : ''; })}
        ${!rows.length ? emptyState({ iconName: 'filter', title: 'No questions in this filter' }) : ''}`;
    }
    if (tab === 'next') {
      const weakHere = res.byTopic.filter(t => t.accuracy != null && t.accuracy < 50).sort((a, b) => a.accuracy - b.accuracy);
      const slow = res.rows.filter(r => r.timeMs > (res.avgTimePerQuestionMs || 0) * 2 && r.timeMs > 60000);
      return html`<div class="stack">
        <div class="notice insight">${icon('sparkles')}<div><p>These suggestions come from this test, combined with your full history where noted. Each lists its reason.</p></div></div>
        ${weakHere.map(t => { const overall = topicClass.get(t.id); return html`<div class="reco"><span class="reco__icon">${icon('book-open')}</span><div class="grow"><strong>Revise “${n(t.id)}”</strong><div class="reco__why">Why: ${t.correct}/${t.total} correct in this test.${overall ? ' Overall: ' + overall.correct + '/' + overall.attempts + ' (' + overall.confidence + ' confidence).' : ''}${overall?.confidence === 'insufficient' ? ' Too few answers overall for a firm conclusion.' : ''}</div></div><a class="btn btn-sm" href="#/topic/${t.id}">Study</a><a class="btn btn-sm btn-primary" href="#/topic/${t.id}?practice=1">Practise</a></div>`; })}
        ${res.incorrect ? html`<div class="reco"><span class="reco__icon">${icon('rotate-ccw')}</span><div class="grow"><strong>Retry the ${res.incorrect} question${res.incorrect > 1 ? 's' : ''} you got wrong</strong><div class="reco__why">Why: they are in your Mistake Notebook; the first revision is due tomorrow.</div></div><a class="btn btn-sm btn-primary" href="#/mistakes">Open</a></div>` : ''}
        ${slow.length ? html`<div class="reco"><span class="reco__icon">${icon('timer')}</span><div class="grow"><strong>Work on speed: ${slow.length} question${slow.length > 1 ? 's' : ''} took over twice your average</strong><div class="reco__why">Why: average was ${Math.round(res.avgTimePerQuestionMs / 1000)}s; these took over a minute each.</div></div></div>` : ''}
        ${res.unanswered > res.totalQuestions * 0.2 ? html`<div class="reco"><span class="reco__icon">${icon('alert-triangle')}</span><div class="grow"><strong>${res.unanswered} questions were left unanswered</strong><div class="reco__why">Why: ${round(100 - res.attemptRate, 0)}% skipped. ${res.bySection.some(s => s.negativeMarks) ? '' : 'There is no negative marking here, so an unanswered question can never score.'}</div></div></div>` : ''}
        ${!weakHere.length && !res.incorrect ? html`<div class="reco"><span class="reco__icon">${icon('trophy')}</span><div class="grow"><strong>Excellent — no topic below 50% in this test</strong><div class="reco__why">Why: try a harder or longer test, or an adaptive set targeting unassessed topics.</div></div><a class="btn btn-sm" href="#/mocks?tab=quick">Adaptive</a></div>` : ''}
      </div>`;
    }
    return '';
  }

  function draw() {
    view.innerHTML = String(html`
      ${pageHead({ title: res.title, subtitle: `Submitted ${fmtDateTime(res.submittedAt)} · ${res.patternName || ''}${res.autoSubmitted ? ' · auto-submitted at time-out' : ''}`, crumbs: [{ label: 'Exam history', href: '#/history' }, { label: 'Result' }],
        actions: String(html`<button class="btn" data-act="csv">${icon('file-spreadsheet')} CSV</button><button class="btn" data-act="print">${icon('printer')} Print / PDF</button><a class="btn btn-primary" href="#/test/${res.testId}">${icon('rotate-ccw')} Retake</a>`) })}
      <section class="card card-hero" style="padding:26px;margin-bottom:18px">
        <div class="score-hero">
          <div><div class="xs" style="color:#a9b6d8;text-transform:uppercase;letter-spacing:.08em;font-weight:700">Score</div><div class="score-big" style="color:#fff">${fmtMarks(res.score)}<small style="color:#a9b6d8"> / ${fmtMarks(res.maxMarks)}</small></div>
            <div style="color:#a9b6d8" class="mt-2">${round(res.percentage, 2)}%${prev ? html` · previous attempt ${fmtMarks(prev.score)} (${res.score >= prev.score ? '+' : ''}${fmtMarks(res.score - prev.score)})` : ''}</div></div>
          <div class="mini-stats">
            <div class="mini-stat"><span>Correct</span><strong>${res.correct}</strong></div>
            <div class="mini-stat"><span>Incorrect</span><strong>${res.incorrect}</strong></div>
            <div class="mini-stat"><span>Unanswered</span><strong>${res.unanswered}</strong></div>
            <div class="mini-stat"><span>Accuracy</span><strong>${res.accuracy == null ? '—' : round(res.accuracy, 1) + '%'}</strong></div>
            <div class="mini-stat"><span>Attempt rate</span><strong>${round(res.attemptRate, 0)}%</strong></div>
            <div class="mini-stat"><span>Time taken</span><strong>${fmtDuration(res.timeTakenMs)}</strong></div>
            <div class="mini-stat"><span>Avg / question</span><strong>${Math.round(res.avgTimePerQuestionMs / 1000)}s</strong></div>
            <div class="mini-stat"><span>Negative marks</span><strong>${res.negativeMarks ? '−' + fmtMarks(res.negativeMarks) : '0'}</strong></div>
            ${res.ungraded ? html`<div class="mini-stat"><span>Not graded (no verified key)</span><strong>${res.ungraded}</strong></div>` : ''}
          </div>
        </div>
      </section>
      ${res.ungraded ? html`<div class="notice warning" style="margin-bottom:16px">${icon('alert-triangle')}<div><p><strong>Answer not officially verified.</strong> ${res.ungraded} answered question${res.ungraded > 1 ? 's have' : ' has'} no official answer key, so ${res.ungraded > 1 ? 'they are' : 'it is'} excluded from the score and maximum marks. Where a suggested answer exists, the review shows it labelled as unofficial.</p></div></div>` : ''}
      <div style="margin-bottom:16px">${tabs([['overview', 'Overview'], ['subjects', 'Subject / unit / topic'], ['review', 'Question review'], ['next', 'What to do next']], tab)}</div>
      ${body()}`);
    charts();
  }

  function charts() {
    const c = chartColors();
    if (tab !== 'overview') return;
    makeChart(view.querySelector('#c-dist'), { type: 'doughnut', data: { labels: ['Correct', 'Incorrect', 'Unanswered'], datasets: [{ data: [res.correct, res.incorrect, res.unanswered], backgroundColor: [c.success, c.danger, c.grid], borderWidth: 0 }] }, options: { cutout: '62%', plugins: { legend: { position: 'right' } } } });
    makeChart(view.querySelector('#c-sec'), { type: 'bar', data: { labels: res.bySection.map(s => s.name), datasets: [{ label: 'Marks', data: res.bySection.map(s => round(s.marks, 2)), backgroundColor: c.primary, borderRadius: 6, maxBarThickness: 48 }, { label: 'Maximum', data: res.bySection.map(s => s.maxMarks), backgroundColor: c.grid, borderRadius: 6, maxBarThickness: 48 }] }, options: { scales: { y: { beginAtZero: true } } } });
    makeChart(view.querySelector('#c-time'), { type: 'bar', data: { labels: res.rows.map((_, i) => i + 1), datasets: [{ label: 'Seconds', data: res.rows.map(r => Math.round(r.timeMs / 1000)), backgroundColor: res.rows.map(r => r.status === 'correct' ? c.success : r.status === 'incorrect' ? c.danger : c.grid), borderRadius: 3 }] }, options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, title: { display: true, text: 'Seconds' } }, x: { title: { display: true, text: 'Question' } } } } });
  }

  draw();
  on(view, 'click', '[data-tab]', (e, b) => { tab = b.dataset.tab; draw(); window.lucide?.createIcons(); });
  on(view, 'click', '[data-filter]', (e, b) => { filter = b.dataset.filter; draw(); window.lucide?.createIcons(); });
  on(view, 'click', '[data-act]', (e, b) => {
    if (b.dataset.act === 'print') window.print();
    if (b.dataset.act === 'csv') {
      const csv = toCsv(res.rows.map((r, i) => ({ ...r, n: i + 1, q: att?.questions?.[r.questionId]?.text || '' })), [
        { label: 'No', key: 'n' }, { label: 'Question ID', key: 'questionId' }, { label: 'Question', key: 'q' }, { label: 'Section', key: 'sectionId' },
        { label: 'Topic', value: r => n(r.topicId || r.unitId) }, { label: 'Status', key: 'status' }, { label: 'Your answer', value: r => JSON.stringify(r.answer ?? '') },
        { label: 'Key', value: r => JSON.stringify(r.key) }, { label: 'Marks', key: 'marks' }, { label: 'Seconds', value: r => Math.round(r.timeMs / 1000) }]);
      downloadBlob(new Blob([csv], { type: 'text/csv' }), `result-${res.id}.csv`);
    }
  });
}
