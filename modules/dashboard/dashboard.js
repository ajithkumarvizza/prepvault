import { db } from '../../js/database.js';
import { html, raw, fmtDuration, fmtMarks, fmtDate, relTime, dayKey, addDays, startOfDay, round } from '../../js/utils.js';
import { icon, makeChart, emptyState, progressBar, levelBadge, chartColors, on, toast } from '../../js/ui.js';
import { getProfile, EXAM_META } from '../../js/state.js';
import { examSubjects, syllabusProgress, nameMaps } from '../../js/syllabus-service.js';
import { resultsFor, studyStats, streak, recommendations, weakAreaReport } from '../../js/analytics-engine.js';
import { dueItems, upcomingItems } from '../../js/revision-engine.js';
import { setTaskStatus } from '../../js/study-planner.js';

export async function render(view) {
  const profile = await getProfile();
  const examId = profile.activeExam;
  const meta = EXAM_META[examId];
  const subjects = await examSubjects(examId);
  const subjIds = subjects.map(s => s.id);
  const [prog, results, study, st, recos, due, upcoming, report, names] = await Promise.all([
    syllabusProgress(subjIds), resultsFor(examId), studyStats(examId), streak(), recommendations(examId, 4),
    dueItems(examId), upcomingItems(examId, 7), weakAreaReport(examId), nameMaps(),
  ]);
  const today = await db.studyPlanner.where('date').equals(dayKey()).filter(t => !t.examId || t.examId === examId).toArray();
  const recentProgress = await db.readingProgress.orderBy('updatedAt').reverse().filter(p => subjIds.includes(p.subjectId)).limit(4).toArray();
  const activity = await db.activityLog.orderBy('seq').reverse().limit(8).toArray();
  const pyqs = await db.previousYearPapers.where('examId').equals(examId).toArray();
  const pyqDone = new Set(results.filter(r => r.paperId).map(r => r.paperId));
  const mocks = results.filter(r => r.kind === 'full-mock' || r.kind === 'pyq' || r.kind === 'sectional');
  const avgMock = mocks.length ? mocks.reduce((s, r) => s + r.percentage, 0) / mocks.length : null;
  const latest = results[results.length - 1];
  const subjStats = report.levels.subject;
  const strong = subjStats.filter(s => ['excellent', 'strong'].includes(s.classification));
  const weak = subjStats.filter(s => ['critical', 'needs-improvement'].includes(s.classification));
  const prepPct = prog.total ? round((prog.completed / prog.total) * 100, 0) : 0;
  const hasAnyData = results.length || study.totalMs || prog.completed || prog.reading;
  const daysLeft = profile.examDate ? Math.ceil((new Date(profile.examDate).getTime() - startOfDay()) / 86400000) : null;

  const kpi = (iconName, tone, label, value, metaText, href) => html`
    <a class="card card-link kpi tone-${tone}" href="${href}"><span class="stat-icon">${icon(iconName)}</span>
      <div class="stat"><span class="stat__label">${label}</span><span class="stat__value">${value}</span><span class="stat__meta">${metaText}</span></div></a>`;
  const none = raw('<span class="muted">—</span>');

  view.innerHTML = String(html`
    <div class="hero-grid">
      <div class="card card-hero hero-card">
        <div class="ring" style="--p:${prepPct};--c:var(--teal-500)" title="Share of syllabus topics you have marked completed"><div><strong>${prepPct}%</strong><span>syllabus done</span></div></div>
        <div class="grow">
          <span class="badge" style="background:rgba(255,255,255,.1);color:#d6def3;border-color:transparent">${icon(meta.icon)} ${meta.name}${examId === 'ugc-net' && subjects[1] ? ' · ' + subjects[1].shortName : ''}${examId === 'rbi-grade-b' ? ' · ' + (profile.rbiTrack || 'rbi-general').replace('rbi-', '').toUpperCase() : ''}</span>
          <h1 style="margin-top:10px">${greeting()}${profile.name ? ', ' + profile.name : ''}.</h1>
          <p>${hasAnyData ? html`${prog.completed} of ${prog.total} topics completed · ${results.length} test${results.length === 1 ? '' : 's'} taken · ${fmtDuration(study.totalMs)} studied` : 'Your dashboard fills with real figures as you study and take tests. Nothing here is sample data.'}</p>
          <div class="row">
            <a class="btn btn-primary" href="${recentProgress[0] ? '#/topic/' + recentProgress[0].topicId : '#/library'}">${icon('book-open')} ${recentProgress[0] ? 'Continue learning' : 'Start studying'}</a>
            <a class="btn" href="#/mocks">${icon('timer')} Take a test</a>
          </div>
        </div>
      </div>
      <div class="card">
        <div class="card-head"><h2>${icon('calendar-clock')} Upcoming examination</h2><a class="small" href="#/settings">Edit</a></div>
        ${daysLeft != null ? html`
          <div class="countdown"><strong>${Math.max(0, daysLeft)}</strong><span class="text-2">day${daysLeft === 1 ? '' : 's'} to go</span></div>
          <p class="muted small mt-2">${meta.name} target date: ${fmtDate(new Date(profile.examDate).getTime(), { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}</p>
          ${daysLeft < 0 ? html`<div class="notice warning mt-2">${icon('alert-triangle')}<p>This date has passed. Update it in Settings when the next notification is out.</p></div>` : ''}`
        : html`<p class="text-2">No target date set. Add the date from the official notification to get a countdown and a paced study plan.</p><a class="btn btn-sm" href="#/settings">${icon('calendar-plus')} Set exam date</a>`}
        <hr class="divider">
        <div class="row-between"><span class="small text-2">${icon('flame', 'xs')} Daily study streak</span><strong>${st.current} day${st.current === 1 ? '' : 's'}</strong></div>
        <div class="streak mt-2" aria-label="Last 14 days of study activity">${st.last14.map(d => html`<i class="${d.on ? 'on' : ''} ${d.today ? 'today' : ''}" title="${d.day}${d.on ? ' — studied' : ''}"></i>`)}</div>
      </div>
    </div>

    ${!hasAnyData ? html`<div class="notice insight" style="margin-bottom:18px">${icon('sparkles')}<div><p><strong>Getting started.</strong> Figures below show “—” until you have real activity. Suggested first steps: open a topic in the <a href="#/library">Subject Library</a>, take a 10-question <a href="#/mocks">topic quiz</a>, and <a href="#/planner">generate a study plan</a>.</p></div></div>` : ''}

    <div class="kpi-grid">
      ${kpi('clock', 'primary', 'Total study hours', study.totalMs ? round(study.totalMs / 3600000, 1) : none, 'Reading, tests and revision', '#/analytics')}
      ${kpi('pie-chart', 'success', 'Overall preparation', prog.total ? html`${prepPct}<small>%</small>` : none, 'Topics marked completed', '#/syllabus')}
      ${kpi('check-circle-2', 'success', 'Completed topics', prog.completed || (prog.total ? '0' : none), `${prog.reading} in progress`, '#/syllabus')}
      ${kpi('circle-dashed', 'warning', 'Pending topics', prog.total ? prog.total - prog.completed : none, `of ${prog.total} in your syllabus`, '#/syllabus')}
      ${kpi('timer', 'info', 'Total mock tests', mocks.length || (results.length ? '0' : none), `${results.length} tests of all kinds`, '#/history')}
      ${kpi('target', 'insight', 'Average mock score', avgMock != null ? html`${round(avgMock, 1)}<small>%</small>` : none, mocks.length ? `Across ${mocks.length} mock${mocks.length > 1 ? 's' : ''}` : 'No full or sectional mock yet', '#/analytics')}
      ${kpi('award', 'primary', 'Latest score', latest ? html`${fmtMarks(latest.score)}<small>/ ${fmtMarks(latest.maxMarks)}</small>` : none, latest ? `${latest.title} · ${relTime(latest.submittedAt)}` : 'No test taken yet', latest ? `#/results/${latest.id}` : '#/mocks')}
      ${kpi('repeat', 'warning', 'Revision pending', due.length || (results.length ? '0' : none), `${upcoming.length} more due this week`, '#/revision')}
      ${kpi('trending-up', 'success', 'Strong subjects', subjStats.length ? strong.length : none, strong.map(s => s.name).join(', ') || (subjStats.length ? 'None yet' : 'Needs graded answers'), '#/weak-areas')}
      ${kpi('crosshair', 'danger', 'Weak subjects', subjStats.length ? weak.length : none, weak.map(s => s.name).join(', ') || (subjStats.length ? 'None detected' : 'Needs graded answers'), '#/weak-areas')}
      ${kpi('flame', 'warning', 'Daily streak', st.current || (hasAnyData ? '0' : none), st.activeToday ? 'Studied today' : 'Study today to extend', '#/planner')}
      ${kpi('archive', 'insight', 'PYQ papers completed', pyqDone.size, `${pyqs.filter(p => p.importStatus === 'verified' || p.importStatus === 'imported').length} imported of ${pyqs.length} catalogued`, '#/pyq')}
    </div>

    <div class="dash-grid">
      <section class="card col-5">
        <div class="card-head"><h2>${icon('calendar-check')} Today's study plan</h2><a class="small" href="#/planner">Open planner</a></div>
        ${today.length ? html`<div>${today.sort((a, b) => (a.order || 0) - (b.order || 0)).map(t => html`
          <label class="task ${t.status === 'done' ? 'is-done' : ''}"><input type="checkbox" data-task="${t.id}" ${t.status === 'done' ? 'checked' : ''}>
            <span><span class="task__title">${t.title}</span><br><span class="task__meta">${t.minutes ? t.minutes + ' min · ' : ''}${t.reason || t.type}</span></span>
            ${t.href ? html`<a class="btn btn-sm btn-ghost" href="${t.href}" style="margin-left:auto">${icon('arrow-right')}</a>` : ''}</label>`)}</div>`
        : emptyState({ iconName: 'calendar-plus', title: 'No plan for today', text: 'Generate a plan from your syllabus, exam date, weak areas and due revisions.', action: '<a class="btn btn-primary btn-sm" href="#/planner?generate=1">Generate study plan</a>' })}
      </section>

      <section class="card card-insight col-7">
        <div class="card-head"><h2>${icon('sparkles')} Recommended next actions</h2><a class="small" href="#/weak-areas">Weak areas</a></div>
        ${recos.map(r => html`<a class="reco card-link" href="${r.href}"><span class="reco__icon">${icon(r.icon)}</span><span><strong class="small">${r.title}</strong><span class="reco__why" style="display:block">Why: ${r.why}</span></span></a>`)}
        <p class="xs muted mt-2">Rule-based recommendations computed on this device from your recorded answers. Not machine-learning predictions.</p>
      </section>

      <section class="card col-8">
        <div class="card-head"><h2>${icon('bar-chart-3')} Subject performance</h2><a class="small" href="#/analytics">Full analytics</a></div>
        ${subjStats.length ? html`<div class="chart-box"><canvas id="subj-chart" aria-label="Accuracy by subject"></canvas></div>`
          : emptyState({ iconName: 'bar-chart-3', title: 'No graded answers yet', text: 'Subject accuracy appears after your first test.' })}
      </section>

      <section class="card col-4">
        <div class="card-head"><h2>${icon('book-open')} Continue learning</h2><a class="small" href="#/library">Library</a></div>
        ${recentProgress.length ? html`<div class="list">${recentProgress.map(p => html`
          <a class="list-item" href="#/topic/${p.topicId}"><span class="list-item__icon">${icon(p.status === 'completed' ? 'check' : 'book-open')}</span>
            <span class="list-item__body"><span class="list-item__title">${names.get(p.topicId)?.name || p.topicId}</span><span class="list-item__meta">${names.get(p.subjectId)?.name || ''} · ${relTime(p.updatedAt)}</span>${progressBar(p.scrollPct || (p.status === 'completed' ? 100 : 0), 'success')}</span></a>`)}</div>`
          : emptyState({ iconName: 'book-open', title: 'Nothing opened yet', text: 'Topics you read appear here.' })}
      </section>

      <section class="card col-6">
        <div class="card-head"><h2>${icon('calendar-range')} Weekly study progress</h2><span class="small muted">Last 7 days</span></div>
        ${study.totalMs ? html`<div class="chart-box sm"><canvas id="week-chart" aria-label="Study minutes per day"></canvas></div>` : emptyState({ iconName: 'clock', title: 'No study time logged', text: 'Time spent reading topics, taking tests and revising is recorded automatically.' })}
      </section>

      <section class="card col-6">
        <div class="card-head"><h2>${icon('history')} Recent examination results</h2><a class="small" href="#/history">History</a></div>
        ${results.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Test</th><th class="num">Score</th><th class="num">Accuracy</th><th>Date</th></tr></thead><tbody>
          ${results.slice(-5).reverse().map(r => html`<tr><td><a href="#/results/${r.id}">${r.title}</a></td><td class="num">${fmtMarks(r.score)}/${fmtMarks(r.maxMarks)}</td><td class="num">${r.accuracy == null ? '—' : round(r.accuracy, 0) + '%'}</td><td class="nowrap">${fmtDate(r.submittedAt)}</td></tr>`)}
          </tbody></table></div>` : emptyState({ iconName: 'award', title: 'No results yet', text: 'Completed tests are kept here permanently.', action: '<a class="btn btn-sm btn-primary" href="#/mocks">Start a test</a>' })}
      </section>

      <section class="card col-4">
        <div class="card-head"><h2>${icon('crosshair')} Weak topics</h2><a class="small" href="#/weak-areas">Details</a></div>
        ${(() => {
          const wt = report.levels.topic.filter(t => ['critical', 'needs-improvement'].includes(t.classification)).sort((a, b) => a.mastery - b.mastery).slice(0, 5);
          if (wt.length) return html`${wt.map(t => html`<a class="subject-chip" href="#/topic/${t.id}" style="color:inherit"><span>${t.name}<br><span class="xs muted">${t.correct}/${t.attempts} correct</span></span>${levelBadge(t.classification)}</a>`)}`;
          return emptyState({ iconName: 'crosshair', title: report.totalGraded ? 'No weak topics detected' : 'Not assessed yet', text: report.totalGraded ? 'Topics need at least 5 graded answers before they can be labelled.' : 'Take tests to find weak topics.' });
        })()}
      </section>

      <section class="card col-4">
        <div class="card-head"><h2>${icon('repeat')} Upcoming revision</h2><a class="small" href="#/revision">Revision centre</a></div>
        ${due.length || upcoming.length ? html`<div class="list">${[...due.map(d => ({ ...d, isDue: true })), ...upcoming].slice(0, 5).map(r => html`
          <a class="list-item" href="#/revision"><span class="list-item__icon">${icon(r.refType === 'topic' ? 'book-open' : 'help-circle')}</span><span class="list-item__body"><span class="list-item__title">${r.title}</span><span class="list-item__meta">${r.isDue ? 'Due now' : 'Due ' + fmtDate(r.dueAt, { weekday: 'short', day: 'numeric', month: 'short' })} · stage ${(r.stage || 0) + 1}/5</span></span></a>`)}</div>`
          : emptyState({ iconName: 'repeat', title: 'Nothing scheduled', text: 'Wrong answers and completed topics are scheduled for revision automatically.' })}
      </section>

      <section class="card col-4">
        <div class="card-head"><h2>${icon('activity')} Latest activity</h2></div>
        ${activity.length ? html`<div class="list">${activity.map(a => html`<div class="list-item"><span class="list-item__icon">${icon(activityIcon(a.type))}</span><span class="list-item__body"><span class="list-item__title small">${activityText(a, names)}</span><span class="list-item__meta">${relTime(a.at)}</span></span></div>`)}</div>`
          : emptyState({ iconName: 'activity', title: 'No activity yet' })}
      </section>
    </div>`);

  on(view, 'change', '[data-task]', async (e, el) => {
    await setTaskStatus(el.dataset.task, el.checked ? 'done' : 'pending');
    el.closest('.task').classList.toggle('is-done', el.checked);
    toast(el.checked ? 'Task completed — nice work.' : 'Task reopened', el.checked ? 'success' : 'info', 2000);
  });

  const c = chartColors();
  if (subjStats.length) {
    makeChart(view.querySelector('#subj-chart'), {
      type: 'bar',
      data: { labels: subjStats.map(s => s.name), datasets: [
        { label: 'Accuracy %', data: subjStats.map(s => round(s.accuracy ?? 0, 1)), backgroundColor: c.primary, borderRadius: 6, maxBarThickness: 42 },
        { label: 'Graded answers', data: subjStats.map(s => s.attempts), backgroundColor: c.insight + '55', borderRadius: 6, maxBarThickness: 42, yAxisID: 'y2' },
      ] },
      options: { scales: { y: { min: 0, max: 100, title: { display: true, text: 'Accuracy %' } }, y2: { position: 'right', grid: { display: false }, title: { display: true, text: 'Answers' } } } },
    });
  }
  if (study.totalMs) {
    const days = [...Array(7)].map((_, i) => dayKey(addDays(startOfDay(), i - 6)));
    makeChart(view.querySelector('#week-chart'), {
      type: 'bar',
      data: { labels: days.map(d => new Date(d + 'T00:00').toLocaleDateString('en-IN', { weekday: 'short' })), datasets: [{ label: 'Minutes studied', data: days.map(d => Math.round((study.byDay.get(d) || 0) / 60000)), backgroundColor: c.success, borderRadius: 6, maxBarThickness: 36 }] },
      options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, title: { display: true, text: 'Minutes' } } } },
    });
  }
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
function activityIcon(t) {
  return { 'test-submit': 'award', 'test-start': 'play', 'topic-complete': 'check-circle-2', 'topic-open': 'book-open', 'note': 'notebook-pen', 'bookmark': 'bookmark', 'import': 'file-up', 'backup': 'hard-drive-download', 'restore': 'upload', onboarded: 'sparkles', revision: 'repeat', plan: 'calendar-check' }[t] || 'dot';
}
function activityText(a, names) {
  switch (a.type) {
    case 'test-submit': return `Submitted “${a.title}” — ${fmtMarks(a.score)}/${fmtMarks(a.maxMarks)}`;
    case 'test-start': return `Started “${a.title}”`;
    case 'topic-complete': return `Completed topic: ${names.get(a.topicId)?.name || a.topicId}`;
    case 'topic-open': return `Opened: ${names.get(a.topicId)?.name || a.topicId}`;
    case 'import': return `Imported ${a.what || 'content'}`;
    case 'backup': return 'Exported a backup';
    case 'restore': return 'Restored from backup';
    case 'onboarded': return 'Completed setup';
    case 'revision': return `Reviewed: ${a.title || 'revision item'}`;
    case 'plan': return 'Generated a study plan';
    case 'note': return 'Saved a personal note';
    case 'bookmark': return 'Added a bookmark';
    default: return a.type;
  }
}
