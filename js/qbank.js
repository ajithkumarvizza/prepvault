// Topic question bank: statistics, practice sessions, question reports and the edit audit trail.
// Everything is computed from real records in IndexedDB (questionBank, examResults, bookmarks,
// revisionSchedule). Nothing here is simulated.
//
// How the requested stores map onto the schema (no duplicate copies of the same data):
//   commerce_units / commerce_topics       -> units / chapters / topics (subjectId 'ugc-p2-008')
//   commerce_questions                     -> questionBank (bank 'commerce-uNN' for authored, 'pyq' for official)
//   commerce_question_sources / _verification -> questionBank.source, .verification (+ questionAudit history)
//   commerce_attempts                      -> examAttempts / questionResponses / examResults
//   commerce_bookmarks                     -> bookmarks (type 'question')
//   commerce_revision_queue                -> revisionSchedule (refType 'question')
//   commerce_question_reports              -> questionReports (schema v3)
import { db, uid, logActivity } from './database.js';
import { buildCustom, startAttempt } from './examination-engine.js';
import { scheduleItem } from './revision-engine.js';
import { hasKey } from './evaluation-engine.js';

export const LEVELS = [
  { id: 'easy', label: 'Beginner', short: 'LOW', tone: 'success', icon: 'sprout' },
  { id: 'medium', label: 'Intermediate', short: 'MEDIUM', tone: 'warning', icon: 'trending-up' },
  { id: 'hard', label: 'Advanced / JRF', short: 'HIGH', tone: 'danger', icon: 'mountain' },
];
export const FORMATS = {
  direct: 'Direct', statement: 'Statement-based', 'assertion-reason': 'Assertion–Reason', match: 'Match the following',
  sequence: 'Sequence / chronology', numerical: 'Numerical', case: 'Case-based', application: 'Application',
};
export const formatOf = q => q.format || (q.type === 'assertion-reason' ? 'assertion-reason' : q.type === 'match' ? 'match' : q.type === 'sequence' ? 'sequence' : q.type === 'numerical' ? 'numerical' : q.passage ? 'case' : 'direct');
export const SOURCE_GROUPS = {
  official: { label: 'Official PYQ (official key)', test: q => q.sourceType === 'official-key-verified' || q.sourceType === 'official-original' },
  authored: { label: 'Authored practice (AI, pending review)', test: q => q.sourceType === 'ai-generated' },
  other: { label: 'Other practice / your own', test: q => !['official-key-verified', 'official-original', 'ai-generated'].includes(q.sourceType) },
};
export const usable = q => q && q.verification !== 'rejected' && q.type !== 'descriptive' && hasKey(q);

/** All questions of a subject (excluding rejected ones unless asked). */
export async function subjectQuestions(subjectId, { includeRejected = false } = {}) {
  const qs = await db.questionBank.where('subjectId').equals(subjectId).toArray();
  return includeRejected ? qs : qs.filter(q => q.verification !== 'rejected');
}

/** Per-question outcome history from submitted results: Map(questionId -> stats). */
export async function questionStats(subjectId) {
  const stats = new Map();
  const results = await db.examResults.toArray();
  results.sort((a, b) => a.submittedAt - b.submittedAt);
  for (const r of results) {
    for (const row of r.rows || []) {
      if (row.subjectId !== subjectId) continue;
      if (!['correct', 'incorrect', 'unanswered', 'dropped'].includes(row.status)) continue;
      const s = stats.get(row.questionId) || { attempts: 0, correct: 0, incorrect: 0, unanswered: 0, timeMs: 0, answeredTimeMs: 0, answered: 0, last: null, lastAt: 0, history: [] };
      s.attempts++;
      if (row.status === 'correct' || row.status === 'dropped') s.correct++;
      else if (row.status === 'incorrect') s.incorrect++;
      else s.unanswered++;
      if (row.status !== 'unanswered') { s.answered++; s.answeredTimeMs += row.timeMs || 0; }
      s.timeMs += row.timeMs || 0;
      s.last = row.status === 'dropped' ? 'correct' : row.status; s.lastAt = r.submittedAt;
      s.history.push({ at: r.submittedAt, status: s.last, resultId: r.id, timeMs: row.timeMs || 0, difficulty: row.difficulty, unitId: row.unitId, topicId: row.topicId });
      stats.set(row.questionId, s);
    }
  }
  return stats;
}

/** Aggregates for a list of questions: available, by level, attempted, correct, incorrect, completion, accuracy. */
export function summarize(qs, stats) {
  const out = { total: qs.length, easy: 0, medium: 0, hard: 0, official: 0, authored: 0, attempted: 0, correct: 0, incorrect: 0, answered: 0, timeMs: 0 };
  for (const q of qs) {
    if (out[q.difficulty] != null) out[q.difficulty]++;
    if (SOURCE_GROUPS.official.test(q)) out.official++; else if (q.sourceType === 'ai-generated') out.authored++;
    const s = stats.get(q.id);
    if (!s || !s.answered) continue;
    out.attempted++;
    if (s.last === 'correct') out.correct++; else if (s.last === 'incorrect') out.incorrect++;
    out.answered += s.answered; out.timeMs += s.answeredTimeMs;
  }
  out.completion = out.total ? Math.round((out.attempted / out.total) * 100) : 0;
  out.accuracy = out.correct + out.incorrect ? Math.round((out.correct / (out.correct + out.incorrect)) * 100) : null;
  out.avgSec = out.answered ? Math.round(out.timeMs / out.answered / 1000) : null;
  return out;
}

const shuffle = a => { const x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [x[i], x[j]] = [x[j], x[i]]; } return x; };

/** The pool of questions for a selection. */
export async function selectPool(subjectId, { unitIds = [], topicIds = [], levels = [], formats = [], sources = [], pool = 'all', search = '' } = {}) {
  const [qs, stats] = await Promise.all([subjectQuestions(subjectId), questionStats(subjectId)]);
  let list = qs.filter(usable);
  if (unitIds.length) list = list.filter(q => unitIds.includes(q.unitId));
  if (topicIds.length) list = list.filter(q => topicIds.includes(q.topicId));
  if (levels.length) list = list.filter(q => levels.includes(q.difficulty));
  if (formats.length) list = list.filter(q => formats.includes(formatOf(q)));
  if (sources.length) list = list.filter(q => sources.some(s => SOURCE_GROUPS[s]?.test(q)));
  if (search) { const s = search.toLowerCase(); list = list.filter(q => `${q.text} ${q.passage || ''} ${(q.tags || []).join(' ')} ${q.subtopic || ''}`.toLowerCase().includes(s)); }
  if (pool === 'unanswered') list = list.filter(q => !stats.get(q.id)?.answered);
  if (pool === 'incorrect') list = list.filter(q => stats.get(q.id)?.last === 'incorrect');
  if (pool === 'bookmarked' || pool === 'revision') {
    const bm = new Set((await db.bookmarks.where('type').equals('question').toArray()).map(b => b.refId));
    if (pool === 'bookmarked') list = list.filter(q => bm.has(q.id));
    else {
      // Revision mode: previously incorrect, bookmarked, or in the revision queue and due
      const due = new Set((await db.revisionSchedule.where('refType').equals('question').filter(r => r.status === 'pending' && r.dueAt <= Date.now() + 86400000).toArray()).map(r => r.refId));
      list = list.filter(q => stats.get(q.id)?.last === 'incorrect' || bm.has(q.id) || due.has(q.id));
    }
  }
  return list;
}

export const MODES = {
  learning: { label: 'Learning mode', icon: 'graduation-cap', text: 'Answer and explanation after every question.', runner: 'learn' },
  practice: { label: 'Practice mode', icon: 'clipboard-check', text: 'Answer all, then see the score and explanations.', runner: 'test', secPerQ: 120 },
  exam: { label: 'Exam simulation', icon: 'timer', text: 'Timed CBT with palette and mark for review; answers hidden until you submit.', runner: 'test' },
  revision: { label: 'Revision mode', icon: 'repeat', text: 'Your incorrect, bookmarked and due-for-revision questions.', runner: 'learn', pool: 'revision' },
  random: { label: 'Random practice', icon: 'shuffle', text: 'A random set from your selection and level.', runner: 'learn' },
  topic: { label: 'Topic-wise practice', icon: 'list-tree', text: 'One topic at a time.', runner: 'learn' },
  mixed: { label: 'Mixed unit practice', icon: 'layers', text: 'Questions spread across the units you choose.', runner: 'test' },
  challenge: { label: 'Advanced challenge', icon: 'mountain', text: 'Only Advanced / JRF-level questions, timed.', runner: 'test', levels: ['hard'] },
};

/** Spread picks across topics (round-robin) so a session is not dominated by one topic. */
function spread(list, n) {
  const byTopic = new Map();
  for (const q of shuffle(list)) { const k = q.topicId || q.unitId; if (!byTopic.has(k)) byTopic.set(k, []); byTopic.get(k).push(q); }
  const lanes = shuffle([...byTopic.values()]); const out = [];
  while (out.length < n && lanes.some(l => l.length)) for (const l of lanes) { if (l.length && out.length < n) out.push(l.shift()); }
  return out;
}

/**
 * Creates a session as a normal test, so results, mistakes, revision, weak areas and analytics all
 * update exactly as for any other test. Returns the hash route to open.
 */
export async function startSession({ subjectId, examId = 'ugc-net', mode, selection, count, title }) {
  const m = MODES[mode];
  const sel = { ...selection, ...(m.pool ? { pool: m.pool } : {}), ...(m.levels ? { levels: m.levels } : {}) };
  const pool = await selectPool(subjectId, sel);
  if (!pool.length) throw new Error('No questions match this selection.');
  const chosen = count === 'all' ? shuffle(pool) : spread(pool, Math.min(Number(count) || 10, pool.length));
  const test = await buildCustom({
    examId, title: title || `${m.label}: ${chosen.length} questions`, kind: 'qbank', questionIds: chosen.map(q => q.id),
    durationMin: m.secPerQ ? Math.max(5, Math.ceil(chosen.length * m.secPerQ / 60)) : null,
  });
  await db.mockTests.update(test.id, { qbank: { mode, subjectId, selection: sel } });
  if (m.runner === 'learn') { const att = await startAttempt(test.id); return `/learn/${att.id}`; }
  return `/test/${test.id}`;
}

// ---- reports and audit -----------------------------------------------------------------------
export const REPORT_REASONS = {
  'wrong-key': 'The marked answer is wrong',
  ambiguous: 'More than one option could be correct',
  'outdated-law': 'Outdated law, tax rate or figure',
  calculation: 'Calculation error',
  typo: 'Typo or unclear wording',
  other: 'Something else',
};
export async function reportQuestion(q, { reason, details = '' }) {
  const rec = { id: uid('rep'), questionId: q.id, subjectId: q.subjectId, topicId: q.topicId, reason, details, status: 'open', createdAt: Date.now(), snapshot: { text: q.text, options: q.options, answer: q.answer } };
  await db.questionReports.put(rec);
  await logActivity('question-report', { questionId: q.id, reason });
  return rec;
}
export async function resolveReport(id, { status = 'resolved', note = '' } = {}) {
  const r = await db.questionReports.get(id);
  if (!r) return;
  await db.questionReports.update(id, { status, resolution: note, resolvedAt: Date.now() });
  await auditQuestion(r.questionId, status === 'resolved' ? 'report-resolved' : 'report-dismissed', { reportId: id, note });
}

const AUDIT_FIELDS = ['text', 'passage', 'options', 'answer', 'explanation', 'difficulty', 'verification', 'unitId', 'chapterId', 'topicId', 'type', 'source', 'year'];
/** Records who/what changed on a question (the student/owner of this device is the only editor). */
export async function auditQuestion(questionId, action, detail = {}) {
  await db.questionAudit.add({ questionId, action, at: Date.now(), ...detail });
}
export function diffQuestion(before = {}, after = {}) {
  const changes = {};
  for (const k of AUDIT_FIELDS) {
    const a = JSON.stringify(before?.[k] ?? null), b = JSON.stringify(after?.[k] ?? null);
    if (a !== b) changes[k] = { from: before?.[k] ?? null, to: after?.[k] ?? null };
  }
  return changes;
}
/** Save an edited question and keep its audit trail. */
export async function saveQuestionWithAudit(before, after) {
  const changes = diffQuestion(before, after);
  await db.questionBank.put(after);
  const action = !before ? 'created' : changes.verification && Object.keys(changes).length === 1 ? `verification:${changes.verification.to}` : 'edited';
  if (!before || Object.keys(changes).length) await auditQuestion(after.id, action, { changes });
}

export async function addToRevision(q) {
  return scheduleItem({ refType: 'question', refId: q.id, title: q.text.slice(0, 120), examId: q.examId, subjectId: q.subjectId, topicId: q.topicId });
}

// ---- recommendations ----------------------------------------------------------------------------
/**
 * Rule-based recommendations from actual attempts. A topic needs at least 5 answered questions
 * before it is judged (the same evidence rule as Weak Area Analysis).
 */
export function recommendations({ topics, questions, stats }) {
  const recs = [];
  const byTopic = new Map();
  for (const q of questions) { if (!byTopic.has(q.topicId)) byTopic.set(q.topicId, []); byTopic.get(q.topicId).push(q); }
  for (const t of topics) {
    const qs = byTopic.get(t.id) || [];
    const lv = Object.fromEntries(LEVELS.map(l => [l.id, summarize(qs.filter(q => q.difficulty === l.id), stats)]));
    const all = summarize(qs, stats);
    const judged = all.correct + all.incorrect;
    if (judged < 5) continue;
    if (all.accuracy < 50) recs.push({ topic: t, priority: 3, text: `Accuracy in ${t.name} is ${all.accuracy}%. Revise the topic (study notes and formulas), then redo Beginner questions before attempting the Advanced set.`, level: 'easy' });
    else if (lv.easy.accuracy != null && lv.easy.accuracy >= 75 && (lv.easy.correct + lv.easy.incorrect) >= 5 && !lv.medium.attempted) recs.push({ topic: t, priority: 1, text: `${lv.easy.accuracy}% at Beginner level in ${t.name}. You are ready for Intermediate questions.`, level: 'medium' });
    else if (lv.medium.accuracy != null && lv.medium.accuracy >= 70 && (lv.medium.correct + lv.medium.incorrect) >= 5 && !lv.hard.attempted) recs.push({ topic: t, priority: 1, text: `${lv.medium.accuracy}% at Intermediate level in ${t.name}. Try the Advanced / JRF set.`, level: 'hard' });
    else if (lv.hard.accuracy != null && lv.hard.accuracy < 40 && (lv.hard.correct + lv.hard.incorrect) >= 5) recs.push({ topic: t, priority: 2, text: `Advanced accuracy in ${t.name} is ${lv.hard.accuracy}%. Consolidate with Intermediate questions and review the explanations of your mistakes.`, level: 'medium' });
    if (all.avgSec != null && all.avgSec > 90 && (all.correct + all.incorrect) >= 5) recs.push({ topic: t, priority: 1, text: `You average ${all.avgSec}s per question in ${t.name} (UGC NET allows about 72s). Practise timed sets in this topic.`, level: null });
  }
  return recs.sort((a, b) => b.priority - a.priority);
}
