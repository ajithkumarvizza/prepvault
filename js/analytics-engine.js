// Aggregates completed results stored in IndexedDB into analytics. No sample data is ever
// substituted: when there is nothing recorded, callers receive empty structures.
import { db } from './database.js';
import { analyseLevel, isWeak, recommendedPracticeSize } from './weak-area-engine.js';
import { nameMaps, examSubjects } from './syllabus-service.js';
import { dayKey, addDays, startOfDay } from './utils.js';

export async function resultsFor(examId) {
  const list = examId ? await db.examResults.where('examId').equals(examId).toArray() : await db.examResults.toArray();
  return list.sort((a, b) => a.submittedAt - b.submittedAt);
}

/** Flattens every graded question row from completed tests. */
export async function gradedRows(examId) {
  const results = await resultsFor(examId);
  const rows = [];
  for (const r of results) for (const row of r.rows || []) rows.push({ ...row, at: r.submittedAt, attemptId: r.attemptId, resultId: r.id });
  return rows;
}

/** Full weak-area report across levels; also caches a snapshot in the weakAreas table. */
export async function weakAreaReport(examId) {
  const rows = await gradedRows(examId);
  const names = await nameMaps();
  const graded = rows.filter(r => r.status === 'correct' || r.status === 'incorrect');
  const avgTime = graded.length ? graded.reduce((s, r) => s + (r.timeMs || 0), 0) / graded.length : 0;
  const levels = {};
  for (const lv of ['subject', 'unit', 'chapter', 'topic', 'type']) {
    levels[lv] = analyseLevel(rows, lv, { overallAvgTimeMs: avgTime }).map(e => ({ ...e, name: lv === 'type' ? typeLabel(e.id) : names.get(e.id)?.name || e.id, meta: names.get(e.id) || {} }));
  }
  // add untested topics from the student's syllabus so they show as "Not assessed"
  const subjects = await examSubjects(examId);
  const topics = subjects.length ? await db.topics.where('subjectId').anyOf(subjects.map(s => s.id)).toArray() : [];
  const tested = new Set(levels.topic.map(t => t.id));
  const notAssessed = topics.filter(t => !tested.has(t.id)).map(t => ({ id: t.id, level: 'topic', name: t.name, classification: 'not-assessed', attempts: 0, meta: names.get(t.id) || {}, reasons: ['No graded answers yet.'] }));

  const snapshot = { id: `weak-${examId}`, examId, level: 'all', entityId: examId, classification: 'snapshot', updatedAt: Date.now(),
    weakTopics: levels.topic.filter(isWeak).map(t => t.id), totalGraded: graded.length };
  await db.weakAreas.put(snapshot);
  return { levels, notAssessed, totalGraded: graded.length, avgTimeMs: avgTime, rows };
}

export function typeLabel(t) {
  return { mcq: 'Single-choice MCQ', multi: 'Multiple-select', 'assertion-reason': 'Assertion & Reason', match: 'Match the following', sequence: 'Sequence / ordering', numerical: 'Numerical', comprehension: 'Comprehension', di: 'Data interpretation', descriptive: 'Descriptive', diagram: 'Diagram-based' }[t] || t;
}

/** Recommendations with explicit reasons. Every item is derived from recorded data. */
export async function recommendations(examId, limit = 6) {
  const out = [];
  const report = await weakAreaReport(examId);
  const weakTopics = report.levels.topic.filter(isWeak).sort((a, b) => a.mastery - b.mastery);
  for (const t of weakTopics.slice(0, 3)) {
    const n = recommendedPracticeSize(t);
    out.push({
      kind: 'weak-topic', icon: 'crosshair', priority: t.classification === 'critical' ? 1 : 2,
      title: `Revise “${t.name}” and take a ${n}-question practice test`,
      why: t.reasons.slice(0, 2).join(' '), href: `#/topic/${t.id}`, action: { label: 'Open topic', href: `#/topic/${t.id}` },
      practice: { topicId: t.id, count: n },
    });
  }
  const due = await db.revisionSchedule.where('dueAt').belowOrEqual(Date.now()).filter(r => r.status === 'pending' && (!examId || r.examId === examId)).count();
  if (due) out.push({ kind: 'revision', icon: 'repeat', priority: 1, title: `Clear ${due} due revision item${due > 1 ? 's' : ''}`, why: 'Items are due under your spaced-repetition schedule; reviewing on time keeps them in long-term memory.', href: '#/revision' });
  const mistakes = await db.mistakeNotebook.where('examId').equals(examId).filter(m => m.status === 'active' && (m.wrongCount || 0) > 1).count();
  if (mistakes) out.push({ kind: 'retry', icon: 'rotate-ccw', priority: 2, title: `Retry ${mistakes} repeatedly-missed question${mistakes > 1 ? 's' : ''}`, why: 'These were answered wrongly in more than one test.', href: '#/mistakes?filter=repeated' });
  const insufficient = report.levels.topic.filter(t => t.classification === 'insufficient').length;
  if (report.notAssessed.length) {
    const t = report.notAssessed[0];
    out.push({ kind: 'coverage', icon: 'compass', priority: 3, title: `${report.notAssessed.length} topic${report.notAssessed.length > 1 ? 's have' : ' has'} not been assessed yet`, why: `No graded answers exist for these topics, so strengths or weaknesses there are unknown. Start with “${t.name}”.`, href: `#/topic/${t.id}` });
  }
  if (insufficient) out.push({ kind: 'evidence', icon: 'scale', priority: 3, title: `Gather more evidence on ${insufficient} topic${insufficient > 1 ? 's' : ''}`, why: 'Fewer than 5 graded answers each — too few to judge reliably.', href: '#/weak-areas?tab=insufficient' });
  const results = await resultsFor(examId);
  const last = results[results.length - 1];
  if (last && weakTopics.length && last.kind === 'full-mock') out.push({ kind: 'sectional', icon: 'split', priority: 2, title: 'Take a sectional test before your next full mock', why: `Your latest full mock left ${weakTopics.length} weak topic${weakTopics.length > 1 ? 's' : ''}; targeted practice first gives the next mock more value.`, href: '#/mocks?tab=sectional' });
  if (!results.length) out.push({ kind: 'start', icon: 'play-circle', priority: 1, title: 'Take your first test to unlock analysis', why: 'Weak-area detection needs graded answers. A short topic quiz is enough to begin.', href: '#/mocks' });
  return out.sort((a, b) => a.priority - b.priority).slice(0, limit);
}

export async function studyStats(examId = null) {
  const sessions = examId ? await db.studySessions.where('examId').equals(examId).toArray() : await db.studySessions.toArray();
  const totalMs = sessions.reduce((s, x) => s + (x.durationMs || 0), 0);
  const byDay = new Map();
  for (const s of sessions) byDay.set(s.date, (byDay.get(s.date) || 0) + (s.durationMs || 0));
  return { totalMs, byDay, sessions };
}

const STUDY_ACTIVITY = new Set(['test-submit', 'topic-complete', 'topic-open', 'revision', 'task-done', 'note', 'descriptive']);

/** Consecutive-day streak of any recorded study activity (reading, tests, revision). */
export async function streak() {
  const days = new Set();
  (await db.studySessions.toArray()).forEach(s => days.add(s.date));
  (await db.examResults.toArray()).forEach(r => days.add(dayKey(r.submittedAt)));
  (await db.activityLog.where('at').above(addDays(Date.now(), -400)).toArray()).forEach(a => { if (STUDY_ACTIVITY.has(a.type)) days.add(dayKey(a.at)); });
  let n = 0; let cursor = startOfDay();
  if (!days.has(dayKey(cursor))) cursor = addDays(cursor, -1); // today not yet studied: streak still alive from yesterday
  while (days.has(dayKey(cursor))) { n++; cursor = addDays(cursor, -1); }
  const last14 = [];
  for (let i = 13; i >= 0; i--) { const k = dayKey(addDays(startOfDay(), -i)); last14.push({ day: k, on: days.has(k), today: i === 0 }); }
  return { current: n, last14, activeToday: days.has(dayKey()) };
}

/** Records time spent studying (reading, practising, revising). */
export async function logStudy({ examId, topicId = null, subjectId = null, kind, durationMs }) {
  if (!durationMs || durationMs < 15000) return; // ignore glances under 15 s
  const capped = Math.min(durationMs, 3 * 3600000);
  const { uid } = await import('./database.js');
  await db.studySessions.add({ id: uid('ss'), date: dayKey(), at: Date.now(), examId, topicId, subjectId, kind, durationMs: capped });
}
