import { db } from '../../js/database.js';
import { html, dayKey, addDays, startOfDay } from '../../js/utils.js';
import { icon, pageHead, emptyState, on } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';
import { setTaskStatus, generatePlan } from '../../js/study-planner.js';
import { studyStats } from '../../js/analytics-engine.js';

const TYPE_TONE = { learn: 'primary', revision: 'warning', 'weak-practice': 'danger', assess: 'info', mock: 'insight', pyq: 'insight', 'mixed-revision': 'warning', maintain: 'success' };

export async function render(view, { query }) {
  const profile = await getProfile();
  const examId = profile.activeExam;
  let offset = Number(query.offset || 0);

  async function draw() {
    const start = addDays(startOfDay(), offset * 7);
    const days = [...Array(7)].map((_, i) => dayKey(addDays(start, i)));
    const tasks = await db.studyPlanner.where('date').between(days[0], days[6], true, true).filter(t => !t.examId || t.examId === examId).toArray();
    const study = await studyStats(examId);
    view.innerHTML = String(html`
      ${pageHead({ title: 'Weekly Study Planner', subtitle: 'Your timetable for the week. Tick tasks here or in the daily view.', crumbs: [{ label: 'Daily planner', href: '#/planner' }, { label: 'Week' }],
        actions: String(html`<button class="btn" data-week="-1" aria-label="Previous week">${icon('chevron-left')}</button><button class="btn" data-week="0">This week</button><button class="btn" data-week="1" aria-label="Next week">${icon('chevron-right')}</button><button class="btn btn-primary" data-act="gen">${icon('wand-2')} Generate 7 days</button>`) })}
      ${!tasks.length ? html`<div class="card">${emptyState({ iconName: 'calendar-range', title: 'No tasks planned for this week', text: 'Generate a plan, or move to a week that has one.' })}</div>` : ''}
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">
        ${days.map(d => {
          const list = tasks.filter(t => t.date === d).sort((a, b) => (a.order || 0) - (b.order || 0));
          const planned = list.reduce((s, t) => s + (t.minutes || 0), 0);
          const logged = Math.round((study.byDay.get(d) || 0) / 60000);
          const isToday = d === dayKey();
          return html`<section class="card" style="padding:14px;${isToday ? 'border-color:var(--primary);box-shadow:var(--focus)' : ''}">
            <div class="row-between"><strong class="small">${new Date(d + 'T00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</strong>${isToday ? html`<span class="badge badge-primary">Today</span>` : ''}</div>
            <p class="xs muted" style="margin:2px 0 8px">${planned} min planned · ${logged} min logged</p>
            ${list.map(t => html`<label class="task ${t.status === 'done' ? 'is-done' : ''}" style="padding:7px 0"><input type="checkbox" data-task="${t.id}" ${t.status === 'done' ? 'checked' : ''}><span><span class="task__title" style="font-size:12.5px">${t.title}</span><br><span class="badge badge-${TYPE_TONE[t.type] || 'info'}" style="font-size:10.5px">${t.type}</span> <span class="xs muted">${t.minutes}m</span></span></label>`)}
            ${!list.length ? html`<p class="xs muted">Free day</p>` : ''}
          </section>`;
        })}
      </div>`);
  }
  await draw();
  on(view, 'click', '[data-week]', async (e, b) => { offset = b.dataset.week === '0' ? 0 : offset + Number(b.dataset.week); await draw(); window.lucide?.createIcons(); });
  on(view, 'change', '[data-task]', async (e, el) => { await setTaskStatus(el.dataset.task, el.checked ? 'done' : 'pending'); el.closest('.task').classList.toggle('is-done', el.checked); });
  on(view, 'click', '[data-act="gen"]', async () => { await generatePlan(examId, 7); offset = 0; await draw(); window.lucide?.createIcons(); });
}
