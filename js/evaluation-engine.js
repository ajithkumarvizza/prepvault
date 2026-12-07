// Pure evaluation: no DOM, no database. Marking rules come only from the test's own
// section configuration (copied from the selected exam pattern), so one exam's
// scheme can never leak into another's.

const AUTO_TYPES = new Set(['mcq', 'multi', 'assertion-reason', 'match', 'sequence', 'comprehension', 'di', 'numerical', 'diagram']);

export function isAnswered(answer) {
  if (answer == null) return false;
  if (Array.isArray(answer)) return answer.length > 0;
  if (typeof answer === 'object' && 'value' in answer) return answer.value !== '' && answer.value != null && !Number.isNaN(Number(answer.value));
  if (typeof answer === 'string') return answer.trim().length > 0;
  return false;
}

/** True when the question carries an answer that can be used for grading. */
export function hasKey(question) {
  if (question.keyStatus === 'unverified') return false;
  if (question.keyStatus === 'dropped') return true;
  const a = question.answer;
  if (a == null || a === '') return false;
  if (Array.isArray(a)) return a.length > 0;
  if (typeof a === 'object') return a.value != null && a.value !== '';
  return true;
}

/** Returns 'correct' | 'incorrect' | 'unanswered' | 'dropped' | 'ungraded' (no verified key) | 'pending-review' (descriptive). */
export function judge(question, answer) {
  if (question.type === 'descriptive' || question.type === 'essay') return isAnswered(answer) ? 'pending-review' : 'unanswered';
  if (!AUTO_TYPES.has(question.type) && !question.options?.length) return isAnswered(answer) ? 'pending-review' : 'unanswered';
  if (!isAnswered(answer)) return 'unanswered';
  if (question.keyStatus === 'dropped') return 'dropped';
  // Never grade against an answer that is not officially verified.
  if (!hasKey(question)) return 'ungraded';
  if (question.type === 'numerical') {
    const key = question.answer || {};
    const given = Number(Array.isArray(answer) ? answer[0] : answer.value ?? answer);
    const tol = Number(key.tolerance || 0);
    return Math.abs(given - Number(key.value)) <= tol + 1e-9 ? 'correct' : 'incorrect';
  }
  const key = new Set((Array.isArray(question.answer) ? question.answer : [question.answer]).map(String));
  const given = new Set((Array.isArray(answer) ? answer : [answer]).map(String));
  // Some official keys accept more than one option for a single-choice question ("A or C").
  if (question.type !== 'multi' && question.acceptAny) return [...given].every(g => key.has(g)) && given.size === 1 ? 'correct' : 'incorrect';
  if (key.size !== given.size) return 'incorrect';
  for (const g of given) if (!key.has(g)) return 'incorrect';
  return 'correct';
}

function bucket() { return { total: 0, attempted: 0, correct: 0, incorrect: 0, unanswered: 0, pending: 0, ungraded: 0, notEvaluated: 0, marks: 0, maxMarks: 0, timeMs: 0 }; }
function add(map, key, meta, row) {
  if (key == null) return;
  if (!map[key]) map[key] = { ...bucket(), ...meta };
  const b = map[key];
  b.total++; b.maxMarks += row.maxMarks; b.marks += row.marks; b.timeMs += row.timeMs;
  if (row.status === 'correct' || row.status === 'dropped') { b.correct++; b.attempted++; }
  else if (row.status === 'incorrect') { b.incorrect++; b.attempted++; }
  else if (row.status === 'pending-review') { b.pending++; b.attempted++; }
  else if (row.status === 'ungraded') { b.ungraded++; b.attempted++; }
  else if (row.status === 'not-evaluated') { b.notEvaluated++; b.attempted++; }
  else b.unanswered++;
}
function finish(b) {
  const graded = b.correct + b.incorrect;
  b.accuracy = graded ? (b.correct / graded) * 100 : null;
  b.percentage = b.maxMarks ? (b.marks / b.maxMarks) * 100 : 0;
  b.marks = Math.round(b.marks * 10000) / 10000;
  return b;
}

/**
 * @param {object} test   { sections:[{id,name,questionIds,marksPerQuestion,negativeMarks,attemptLimit}], evaluateMarkedAnswered }
 *   attemptLimit: "attempt any N" papers (e.g. UGC NET Paper I before 2016: any 50 of 60).
 *   Only the first N answered questions, in paper order, are evaluated; later answers are
 *   'not-evaluated' and the section's maximum is N questions' marks.
 * @param {object} questions  map id -> question snapshot
 * @param {object} responses  map id -> { answer, marked, visited, timeMs }
 */
export function evaluate(test, questions, responses) {
  const rows = [];
  const bySection = {}, bySubject = {}, byUnit = {}, byChapter = {}, byTopic = {}, byType = {}, byDifficulty = {};
  const evalMarked = test.evaluateMarkedAnswered !== false; // NTA & IBPS-style CBTs evaluate "answered & marked"

  for (const sec of test.sections) {
    const plus = Number(sec.marksPerQuestion) || 0;
    const minus = Number(sec.negativeMarks) || 0;
    const limit = Number(sec.attemptLimit) || 0;
    let answeredSoFar = 0;
    const secRows = [];
    for (const qid of sec.questionIds) {
      const q = questions[qid];
      if (!q) continue;
      const r = responses[qid] || {};
      let answer = r.answer;
      if (r.marked && !evalMarked) answer = null;
      let status = judge(q, answer);
      if (limit && status !== 'unanswered') {
        answeredSoFar++;
        if (answeredSoFar > limit) status = 'not-evaluated';
      }
      const qPlus = q.marks != null ? Number(q.marks) : plus;
      const qMinus = q.negativeMarks != null ? Number(q.negativeMarks) : minus;
      let marks = 0;
      if (status === 'correct' || status === 'dropped') marks = qPlus;
      else if (status === 'incorrect') marks = -qMinus;
      const row = {
        questionId: qid, sectionId: sec.id, status, marks, maxMarks: hasKey(q) && status !== 'not-evaluated' ? qPlus : 0, negative: qMinus,
        answer: answer ?? null, key: q.answer, timeMs: Number(r.timeMs) || 0, marked: !!r.marked, visited: !!r.visited,
        subjectId: q.subjectId, unitId: q.unitId, chapterId: q.chapterId, topicId: q.topicId, type: q.type, difficulty: q.difficulty,
      };
      rows.push(row); secRows.push(row);
      add(bySection, sec.id, { id: sec.id, name: sec.name }, row);
      add(bySubject, q.subjectId, { id: q.subjectId }, row);
      add(byUnit, q.unitId, { id: q.unitId, subjectId: q.subjectId }, row);
      add(byChapter, q.chapterId, { id: q.chapterId, unitId: q.unitId, subjectId: q.subjectId }, row);
      add(byTopic, q.topicId, { id: q.topicId, chapterId: q.chapterId, unitId: q.unitId, subjectId: q.subjectId }, row);
      add(byType, q.type || 'mcq', { id: q.type || 'mcq' }, row);
      add(byDifficulty, q.difficulty || 'unrated', { id: q.difficulty || 'unrated' }, row);
    }
    if (limit) {
      // Cap the section maximum at N questions: remove the excess from unanswered rows last-first.
      const cap = limit * plus;
      let over = secRows.reduce((s, r) => s + r.maxMarks, 0) - cap;
      for (let i = secRows.length - 1; i >= 0 && over > 0; i--) {
        const r = secRows[i];
        if (r.status !== 'unanswered' || !r.maxMarks) continue;
        const cut = Math.min(r.maxMarks, over);
        r.maxMarks -= cut; over -= cut;
        for (const [m, k] of [[bySection, r.sectionId], [bySubject, r.subjectId], [byUnit, r.unitId], [byChapter, r.chapterId], [byTopic, r.topicId], [byType, r.type || 'mcq'], [byDifficulty, r.difficulty || 'unrated']]) if (k != null && m[k]) m[k].maxMarks -= cut;
      }
    }
  }
  const totalMap = {};
  for (const r of rows) add(totalMap, 'all', {}, r);
  const total = finish(totalMap.all || bucket());
  const timeOnQuestions = rows.reduce((s, r) => s + r.timeMs, 0);
  const visitedCount = rows.filter(r => r.timeMs > 0).length;
  const fin = m => Object.values(m).map(finish);
  return {
    score: Math.round(total.marks * 100) / 100,
    maxMarks: total.maxMarks,
    percentage: total.maxMarks ? Math.round((total.marks / total.maxMarks) * 10000) / 100 : 0,
    totalQuestions: total.total,
    attempted: total.attempted,
    correct: total.correct,
    incorrect: total.incorrect,
    unanswered: total.unanswered,
    pendingReview: total.pending,
    ungraded: total.ungraded,
    notEvaluated: total.notEvaluated,
    accuracy: total.accuracy == null ? null : Math.round(total.accuracy * 100) / 100,
    attemptRate: total.total ? Math.round((total.attempted / total.total) * 10000) / 100 : 0,
    negativeMarks: Math.round(rows.filter(r => r.status === 'incorrect').reduce((s, r) => s + r.negative, 0) * 100) / 100,
    timeOnQuestionsMs: timeOnQuestions,
    avgTimePerQuestionMs: visitedCount ? Math.round(timeOnQuestions / visitedCount) : 0,
    rows,
    bySection: fin(bySection), bySubject: fin(bySubject), byUnit: fin(byUnit), byChapter: fin(byChapter),
    byTopic: fin(byTopic), byType: fin(byType), byDifficulty: fin(byDifficulty),
  };
}

/** Status shown on the CBT palette. */
export function paletteStatus(r) {
  if (!r || !r.visited) return 'not-visited';
  const ans = isAnswered(r.answer);
  if (r.marked && ans) return 'answered-marked';
  if (r.marked) return 'marked';
  if (ans) return 'answered';
  return 'not-answered';
}
