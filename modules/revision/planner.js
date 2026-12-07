import { db } from '../../js/database.js';
import { html, dayKey, fmtDate, addDays, startOfDay, round } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, toast, progressBar, confirmDialog } from '../../js/ui.js';
import { getProfile, EXAM_META } from '../../js/state.js';
import { generatePlan, planSummary, setTaskStatus, missedTasks, moveToToday, skipTasks } from '../../js/study-planner.js';
import { streak, studyStats } from '../../js/analytics-engine.js';

export async function render(view, { query }) {
  const profile = await getProfile();
  const examId = profile.activeExam;
  if (query.generate === '1') { await generatePlan(examId, 7); toast('Study plan generated for the next 7 days', 'success'); history.replaceState(null, '', '#/planner'); }

  async function draw() {
    const today = dayKey();
    const tasks = (await db.studyPlanner.where('date').equals(today).filter(t => !t.examId || t.examId === examId).toArray()).sort((a, b) => (a.order || 0) - (b.order || 0));
    const missed = await missedTasks(examId);
    const summary = await planSummary(examId);
    const st = await streak();
    const study = await studyStats(examId);
    const plannedMin = tasks.reduce((s, t) => s + (t.minutes || 0), 0);
    const doneMin = tasks.filter(t => t.status === 'done').reduce((s, t) => s + (t.minutes || 0), 0);
    const studiedToday = Math.round((study.byDay.get(today) || 0) / 60000);
    const weekPlanned = await db.studyPlanner.where('date').between(dayKey(addDays(startOfDay(), -6)), today, true, true).filter(t => !t.examId || t.examId === examId).toArray();
    const wPlan = weekPlanned.reduce((s, t) => s + (t.minutes || 0), 0);
    let wStudy = 0; for (let i = 0; i < 7; i++) wStudy += study.byDay.get(dayKey(addDays(startOfDay(), -i))) || 0;

    view.innerHTML = String(html`
      ${pageHead({ title: 'Daily Study Planner', subtitle: `${EXAM_META[examId].name} · ${fmtDate(Date.now(), { weekday: 'long', day: 'numeric', month: 'long' })}. Plans are generated on this device from your syllabus, exam date, weak areas and due revisions.`,
        actions: String(html`<a class="btn" href="#/planner/week">${icon('calendar-range')} Weekly view</a><button class="btn btn-primary" data-act="gen">${icon('wand-2')} ${tasks.length ? 'Regenerate plan' : 'Generate plan'}</button>`) })}
      ${missed.length ? html`<div class="notice warning" style="margin-bottom:16px">${icon('alarm-clock')}<div><p><strong>${missed.length} missed task${missed.length > 1 ? 's' : ''}</strong> from earlier days. <button class="btn btn-sm" data-act="recover">Move to today</button> <button class="btn btn-sm btn-ghost" data-act="skip">Skip them</button></p></div></div>` : ''}
      <div class="grid grid-4" style="margin-bottom:16px">
        <div class="card"><div class="stat"><span class="stat__label">Today: planned vs done</span><span class="stat__value">${doneMin}<small>/ ${plannedMin} min</small></span>${progressBar(plannedMin ? doneMin / plannedMin * 100 : 0, 'success')}</div></div>
        <div class="card"><div class="stat"><span class="stat__label">Time logged today</span><span class="stat__value">${studiedToday}<small>min</small></span><span class="stat__meta">target ${Math.round((profile.dailyHours || 3) * 60)} min</span></div></div>
        <div class="card"><div class="stat"><span class="stat__label">Last 7 days</span><span class="stat__value">${round(wStudy / 3600000, 1)}<small>h logged / ${round(wPlan / 60, 1)}h planned</small></span></div></div>
        <div class="card"><div class="stat"><span class="stat__label">${icon('flame')} Study streak</span><span class="stat__value">${st.current}<small>day${st.current === 1 ? '' : 's'}</small></span></div></div>
      </div>
      <div class="dash-grid">
        <section class="card col-7"><div class="card-head"><h2>${icon('list-checks')} Today's checklist</h2><span class="small muted">${tasks.filter(t => t.status === 'done').length}/${tasks.length} done</span></div>
          ${tasks.length ? tasks.map(t => html`<div class="task ${t.status === 'done' ? 'is-done' : ''}"><input type="checkbox" data-task="${t.id}" ${t.status === 'done' ? 'checked' : ''} aria-label="Mark ${t.title} done">
            <span class="grow"><span class="task__title">${t.title}</span>${t.recovered ? html` <span class="badge badge-warning">recovered</span>` : ''}<br><span class="task__meta">${t.minutes} min · ${t.reason || ''}</span></span>
            ${t.href ? html`<a class="btn btn-sm" href="${t.href}">${icon('arrow-right')} Go</a>` : ''}</div>`)
            : emptyState({ iconName: 'calendar-plus', title: 'No tasks today', text: 'Generate a plan to fill your days with learning, practice and revision tasks.' })}
        </section>
        <section class="card col-5"><div class="card-head"><h2>${icon('target')} Targets</h2></div>
          <div class="stack small">
            <div class="row-between"><span class="text-2">Topics remaining</span><strong>${summary.remaining} / ${summary.total}</strong></div>
            <div class="row-between"><span class="text-2">Days to exam</span><strong>${summary.daysLeft ?? 'date not set'}</strong></div>
            <div class="row-between"><span class="text-2">Final revision window</span><strong>${summary.revisionBuffer ? summary.revisionBuffer + ' days' : '—'}</strong></div>
            <div class="row-between"><span class="text-2">Pace needed</span><strong>${summary.topicsPerDay} topic${summary.topicsPerDay > 1 ? 's' : ''}/day</strong></div>
          </div>
          ${!profile.examDate ? html`<div class="notice mt-4">${icon('info')}<p>Set your exam date in <a href="#/settings">Settings</a> for pacing and a final revision window.</p></div>` : ''}
          ${summary.months.length ? html`<hr class="divider"><h3 style="font-size:14px;margin-bottom:8px">Monthly syllabus targets</h3>${summary.months.slice(0, 6).map(m => html`<details style="margin-bottom:6px"><summary class="small" style="cursor:pointer"><strong>${m.label}</strong> — ${m.topics.length} topics</summary><ul class="xs text-2 mt-2">${m.topics.map(t => html`<li><a href="#/topic/${t.id}">${t.name}</a> <span class="muted">(${t.subjectName})</span></li>`)}</ul></details>`)}` : ''}
          <hr class="divider"><p class="xs muted">How plans are built: due revisions first; a weekly full-length mock or verified PYQ paper; daily practice on your weakest topics (or quick quizzes where evidence is thin); then new topics in syllabus order, interleaving subjects; and a maintenance quiz on strong areas every third day. In the final ~20% of days before the exam, new learning stops and mixed revision takes over.</p>
        </section>
      </div>`);
  }
  await draw();
  on(view, 'change', '[data-task]', async (e, el) => { await setTaskStatus(el.dataset.task, el.checked ? 'done' : 'pending'); await draw(); window.lucide?.createIcons(); });
  on(view, 'click', '[data-act]', async (e, b) => {
    const a = b.dataset.act;
    if (a === 'gen') {
      const existing = await db.studyPlanner.where('date').aboveOrEqual(dayKey()).filter(t => t.status !== 'done' && (!t.examId || t.examId === examId)).count();
      if (existing && !(await confirmDialog({ title: 'Regenerate plan?', message: `${existing} pending task(s) from today onwards will be replaced. Completed tasks are kept.`, confirmLabel: 'Regenerate' }))) return;
      await generatePlan(examId, 7); toast('Plan generated for the next 7 days', 'success');
    }
    if (a === 'recover') { const m = await missedTasks(examId); await moveToToday(m.map(t => t.id)); toast(`${m.length} task(s) moved to today`, 'success'); }
    if (a === 'skip') { const m = await missedTasks(examId); await skipTasks(m.map(t => t.id)); toast('Missed tasks skipped', 'info'); }
    await draw(); window.lucide?.createIcons();
  });
}
