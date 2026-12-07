// Local study planner. Builds day-by-day tasks from the syllabus, the exam date, available
// hours, weak areas and due revisions. Completed tasks are never altered by regeneration.
import { db, uid, logActivity } from './database.js';
import { dayKey, addDays, startOfDay, daysBetween } from './utils.js';
import { getProfile } from './state.js';
import { examSubjects, subjectTree } from './syllabus-service.js';
import { weakAreaReport } from './analytics-engine.js';
import { dueItems } from './revision-engine.js';
import { isWeak } from './weak-area-engine.js';

export async function orderedTopics(examId) {
  const subjects = await examSubjects(examId);
  const trees = (await Promise.all(subjects.map(s => subjectTree(s.id)))).filter(Boolean);
  const progress = new Map((await db.readingProgress.toArray()).map(p => [p.topicId, p]));
  // interleave subjects so the plan does not finish one subject before touching another
  const lists = trees.map(t => t.units.flatMap(u => u.chapters.flatMap(c => c.topics.map(tp => ({ ...tp, subjectName: t.shortName || t.name, unitName: u.name })))));
  const out = [];
  for (let i = 0; lists.some(l => i < l.length); i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out.map(t => ({ ...t, status: progress.get(t.id)?.status || 'unread' }));
}

export async function planSummary(examId) {
  const p = await getProfile();
  const topics = await orderedTopics(examId);
  const remaining = topics.filter(t => t.status !== 'completed').length;
  const examDate = p?.examDate ? new Date(p.examDate).getTime() : null;
  const daysLeft = examDate ? daysBetween(Date.now(), examDate) : null;
  const revisionBuffer = daysLeft ? Math.min(30, Math.round(daysLeft * 0.2)) : 0; // last ~20% for revision & mocks
  const learningDays = daysLeft ? Math.max(1, daysLeft - revisionBuffer) : null;
  const topicsPerDay = learningDays ? Math.max(1, Math.ceil(remaining / learningDays)) : Math.max(1, Math.floor((p?.dailyHours || 3) / 1.25));
  const months = [];
  if (daysLeft && daysLeft > 0) {
    let cursor = 0; const perMonth = Math.ceil(remaining / Math.max(1, Math.ceil(learningDays / 30)));
    for (let m = 0; m < Math.ceil(learningDays / 30); m++) {
      const slice = topics.filter(t => t.status !== 'completed').slice(cursor, cursor + perMonth); cursor += perMonth;
      if (!slice.length) break;
      months.push({ label: new Date(addDays(Date.now(), m * 30)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }), topics: slice });
    }
  }
  return { total: topics.length, remaining, daysLeft, revisionBuffer, topicsPerDay, months, dailyHours: p?.dailyHours || 3 };
}

/** Generates (or regenerates) the plan for the next `days` days. */
export async function generatePlan(examId, days = 7) {
  const p = await getProfile();
  const dailyMin = Math.round((p?.dailyHours || 3) * 60);
  const summary = await planSummary(examId);
  const topics = (await orderedTopics(examId)).filter(t => t.status !== 'completed');
  const report = await weakAreaReport(examId);
  const weak = report.levels.topic.filter(isWeak).sort((a, b) => a.mastery - b.mastery);
  const insufficient = report.levels.topic.filter(t => t.classification === 'insufficient');
  const due = await dueItems(examId, addDays(Date.now(), days));
  const imported = await db.previousYearPapers.where('examId').equals(examId).filter(x => (x.questionIds || []).length > 0).toArray();
  const planId = uid('plan');
  const today = startOfDay();

  // remove only future, not-yet-done tasks from earlier plans
  const old = await db.studyPlanner.where('date').aboveOrEqual(dayKey(today)).filter(t => t.status !== 'done' && (!t.examId || t.examId === examId)).primaryKeys();
  await db.studyPlanner.bulkDelete(old);

  const tasks = [];
  let ti = 0, wi = 0;
  const inRevisionWindow = d => summary.daysLeft != null && summary.daysLeft - d <= summary.revisionBuffer;
  for (let d = 0; d < days; d++) {
    const date = dayKey(addDays(today, d));
    let budget = dailyMin; let order = 0;
    const push = t => { tasks.push({ id: uid('task'), planId, examId, date, status: 'pending', order: order++, createdAt: Date.now(), ...t }); budget -= t.minutes || 0; };

    const dueToday = due.filter(r => dayKey(r.dueAt) <= date && !r._planned);
    if (dueToday.length) {
      dueToday.forEach(r => { r._planned = true; });
      push({ type: 'revision', title: `Revise ${dueToday.length} due item${dueToday.length > 1 ? 's' : ''}`, minutes: Math.min(45, 5 + dueToday.length * 3), href: '#/revision', reason: 'Spaced-repetition reviews due' });
    }
    const weekly = (d + new Date(today).getDay()) % 7 === 0; // Sundays
    if (weekly && (summary.remaining < summary.total * 0.6 || p?.level !== 'beginner')) {
      const paper = imported[d % Math.max(1, imported.length)];
      push(paper
        ? { type: 'pyq', title: `Attempt previous-year paper: ${paper.name}`, minutes: Math.min(budget, paper.durationMin || 120), href: `#/pyq/${paper.id}`, reason: 'Weekly full-length practice on a verified paper' }
        : { type: 'mock', title: 'Full-length mock test', minutes: Math.min(budget, examId === 'ugc-net' ? 180 : 120), href: '#/mocks?tab=full', reason: 'Weekly full-length practice' });
    }
    if (budget > 20 && weak[wi % Math.max(1, weak.length)] && weak.length) {
      const w = weak[wi++ % weak.length];
      push({ type: 'weak-practice', refId: w.id, title: `Strengthen: ${w.name}`, minutes: 30, href: `#/topic/${w.id}?practice=1`, reason: `${w.classification === 'critical' ? 'Critical weakness' : 'Needs improvement'} — ${Math.round(w.accuracy)}% over ${w.attempts} answers` });
    } else if (budget > 20 && insufficient[d]) {
      push({ type: 'assess', refId: insufficient[d].id, title: `Quick quiz: ${insufficient[d].name}`, minutes: 15, href: `#/topic/${insufficient[d].id}?practice=1`, reason: 'Too few answers to judge this topic yet' });
    }
    if (inRevisionWindow(d)) {
      if (budget > 30) push({ type: 'mixed-revision', title: 'Mixed revision quiz across completed topics', minutes: Math.min(60, budget), href: '#/mocks?tab=quick', reason: 'Final revision window before the exam' });
    } else {
      while (budget >= 30 && topics[ti]) {
        const t = topics[ti++];
        push({ type: 'learn', refId: t.id, title: `Study: ${t.name}`, minutes: Math.min(budget, 50), href: `#/topic/${t.id}`, reason: `${t.subjectName} · ${t.unitName}` });
      }
    }
    if (d % 3 === 2 && budget >= 15) push({ type: 'maintain', title: 'Maintenance quiz on strong areas', minutes: 15, href: '#/mocks?tab=quick', reason: 'Keeps strong areas from slipping while you focus on weak ones' });
  }
  await db.studyPlanner.bulkPut(tasks);
  await logActivity('plan', { examId, tasks: tasks.length });
  return { planId, tasks, summary };
}

export async function setTaskStatus(id, status) {
  await db.studyPlanner.update(id, { status, completedAt: status === 'done' ? Date.now() : null });
  if (status === 'done') await logActivity('task-done', { taskId: id });
}

/** Past tasks not completed — offered for recovery. */
export async function missedTasks(examId) {
  const todayKey = dayKey();
  return db.studyPlanner.where('date').below(todayKey).filter(t => t.status === 'pending' && (!t.examId || t.examId === examId)).toArray();
}
export async function moveToToday(ids) {
  const date = dayKey();
  await Promise.all(ids.map(id => db.studyPlanner.update(id, { date, recovered: true })));
}
export async function skipTasks(ids) {
  await Promise.all(ids.map(id => db.studyPlanner.update(id, { status: 'skipped' })));
}
