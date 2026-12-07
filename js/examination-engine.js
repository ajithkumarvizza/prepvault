// Test assembly, attempt lifecycle, auto-save and the submission pipeline.
// A test copies its marking rules from the chosen exam pattern; an attempt freezes
// question snapshots so results stay intact even if the question bank changes later.
import { db, uid, logActivity, getSetting } from './database.js';
import { evaluate } from './evaluation-engine.js';
import { scheduleItem } from './revision-engine.js';
import { weakAreaReport, logStudy } from './analytics-engine.js';
import { shuffle, groupBy } from './utils.js';
import { getProfile } from './state.js';
import { recordPerformance } from './practice-engine.js';

export async function patternsFor(examId) {
  const rows = await db.examConfigurations.where('examId').equals(examId).filter(r => r.kind === 'pattern' && !r.archived).toArray();
  return rows.sort((a, b) => String(b.effectiveFrom).localeCompare(String(a.effectiveFrom)));
}

async function resolveSubjectRef(ref) {
  if (!ref?.endsWith('*')) return ref;
  const p = await getProfile();
  return p?.ugcSubject || null;
}

/**
 * Stratified pick: spreads the selection across units/topics instead of clumping.
 * `weights` (topicId → weight) biases towards weak topics for adaptive tests.
 */
export function stratifiedPick(pool, count, { weights = null, rng = Math.random } = {}) {
  if (pool.length <= count) return shuffle(pool, rng);
  // keep passage sets together
  const units = [];
  const passages = groupBy(pool.filter(q => q.passageId), q => q.passageId);
  const singles = pool.filter(q => !q.passageId).map(q => [q]);
  for (const g of passages.values()) units.push(g);
  units.push(...singles);
  const byTopic = groupBy(shuffle(units, rng), g => g[0].topicId || g[0].unitId || 'x');
  const buckets = [...byTopic.entries()].map(([k, v]) => ({ k, v, w: weights?.[k] ?? 1 }));
  const picked = [];
  let guard = 0;
  while (picked.length < count && buckets.some(b => b.v.length) && guard++ < 10000) {
    // weighted round-robin
    const live = buckets.filter(b => b.v.length);
    const total = live.reduce((s, b) => s + b.w, 0);
    let r = rng() * total;
    const b = live.find(x => (r -= x.w) <= 0) || live[live.length - 1];
    const grp = b.v.shift();
    if (picked.length + grp.length > count && picked.length > 0 && grp.length > 1) continue;
    picked.push(...grp);
  }
  return picked.slice(0, Math.max(count, picked.length));
}

/** Builds a test definition from an exam pattern using the question bank. */
export async function buildFromPattern(patternId, { title, kind = 'full-mock', adaptive = false, sourceTypes = null } = {}) {
  const pattern = await db.examConfigurations.get(patternId);
  if (!pattern) throw new Error('Exam pattern not found');
  const weights = adaptive ? await weakTopicWeights(pattern.examId) : null;
  const sections = [];
  const shortfalls = [];
  for (const sec of pattern.sections) {
    const subjectId = await resolveSubjectRef(sec.subjectRef);
    if (!subjectId) { shortfalls.push({ section: sec.name, wanted: sec.questions, got: 0, reason: 'Choose your Paper 2 subject in Settings.' }); continue; }
    let pool = await db.questionBank.where('subjectId').equals(subjectId).filter(q => q.type !== 'descriptive' && q.verification !== 'rejected').toArray();
    if (sourceTypes) pool = pool.filter(q => sourceTypes.includes(q.sourceType));
    const chosen = stratifiedPick(pool, sec.questions, { weights });
    if (chosen.length < sec.questions) shortfalls.push({ section: sec.name, wanted: sec.questions, got: chosen.length, reason: 'The local question bank has fewer questions than the official section size.' });
    if (!chosen.length) continue;
    sections.push({ id: sec.id, name: sec.name, subjectId, questionIds: orderPassages(chosen).map(q => q.id), marksPerQuestion: sec.marksPerQuestion, negativeMarks: sec.negativeMarks, timeMin: pattern.sectionalTiming ? scaleTime(sec.timeMin, chosen.length, sec.questions) : null });
  }
  if (!sections.length) throw new Error(shortfalls[0]?.reason || 'No questions are available for this pattern yet.');
  const fullSize = pattern.sections.reduce((s, x) => s + x.questions, 0);
  const actual = sections.reduce((s, x) => s + x.questionIds.length, 0);
  const durationMin = pattern.sectionalTiming ? sections.reduce((s, x) => s + x.timeMin, 0) : Math.max(5, Math.round(pattern.durationMin * actual / fullSize));
  return saveTest({
    title: title || pattern.name, kind, examId: pattern.examId, patternId: pattern.id, patternName: pattern.name,
    notification: pattern.notification, sections, durationMin, sectionalTiming: !!pattern.sectionalTiming,
    evaluateMarkedAnswered: pattern.evaluateMarkedAnswered !== false, shortfalls,
    scaled: actual < fullSize ? { fullSize, actual, officialDurationMin: pattern.durationMin } : null,
  });
}

function scaleTime(timeMin, got, wanted) { return Math.max(3, Math.round((timeMin || 0) * got / wanted)); }
function orderPassages(list) {
  const out = []; const seen = new Set();
  for (const q of list) {
    if (q.passageId) { if (seen.has(q.passageId)) continue; seen.add(q.passageId); out.push(...list.filter(x => x.passageId === q.passageId)); }
    else out.push(q);
  }
  return out;
}

/** Topic / unit / custom test. Marking taken from the exam's current pattern section for that subject. */
export async function buildCustom({ examId, title, kind = 'topic', filter = {}, count = 20, durationMin = null, adaptive = false, questionIds = null }) {
  let pool;
  if (questionIds) pool = (await db.questionBank.bulkGet(questionIds)).filter(Boolean);
  else {
    pool = await db.questionBank.where('examId').equals(examId).filter(q => q.type !== 'descriptive' && q.verification !== 'rejected').toArray();
    for (const [k, v] of Object.entries(filter)) {
      if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
      pool = pool.filter(q => Array.isArray(v) ? v.includes(q[k]) : q[k] === v);
    }
  }
  if (!pool.length) throw new Error('No questions match this selection.');
  const weights = adaptive ? await weakTopicWeights(examId) : null;
  const chosen = questionIds ? pool : stratifiedPick(pool, count, { weights });
  const marking = await markingFor(examId, chosen[0].subjectId);
  const bySubject = groupBy(orderPassages(chosen), q => q.subjectId);
  const sections = [];
  for (const [subjectId, qs] of bySubject) {
    const m = await markingFor(examId, subjectId);
    sections.push({ id: subjectId, name: (await db.subjects.get(subjectId))?.shortName || subjectId, subjectId, questionIds: qs.map(q => q.id), marksPerQuestion: m.marksPerQuestion, negativeMarks: m.negativeMarks, timeMin: null });
  }
  const perQ = marking.secondsPerQuestion;
  return saveTest({
    title, kind, examId, patternId: marking.patternId, patternName: marking.patternName, sections, sectionalTiming: false,
    durationMin: durationMin || Math.max(5, Math.ceil(chosen.length * perQ / 60)), evaluateMarkedAnswered: true, adaptive,
  });
}

/** Marking rule for a subject, read from the newest pattern containing it. */
export async function markingFor(examId, subjectId) {
  const pats = await patternsFor(examId);
  const p = await getProfile();
  for (const pat of pats) {
    for (const s of pat.sections) {
      const ref = s.subjectRef.endsWith('*') ? (subjectId.startsWith(s.subjectRef.slice(0, -1)) ? subjectId : null) : s.subjectRef;
      if (ref === subjectId) {
        const secs = pat.sectionalTiming ? (s.timeMin * 60) / s.questions : (pat.durationMin * 60) / pat.sections.reduce((a, b) => a + b.questions, 0);
        return { marksPerQuestion: s.marksPerQuestion, negativeMarks: s.negativeMarks, patternId: pat.id, patternName: pat.name, secondsPerQuestion: secs };
      }
    }
  }
  // Subjects without an official objective section (e.g. RBI English writing) — practice defaults, clearly labelled.
  return examId === 'rbi-grade-b'
    ? { marksPerQuestion: 1, negativeMarks: 0.25, patternId: null, patternName: 'Practice marking (+1 / −0.25)', secondsPerQuestion: 45 }
    : { marksPerQuestion: 2, negativeMarks: 0, patternId: null, patternName: 'Practice marking (+2 / 0)', secondsPerQuestion: 72, ugcP2: !!p };
}

async function weakTopicWeights(examId) {
  const report = await weakAreaReport(examId);
  const w = {};
  for (const t of report.levels.topic) {
    w[t.id] = { critical: 4, 'needs-improvement': 3, insufficient: 2, average: 1.5, strong: 1, excellent: 0.6 }[t.classification] || 1;
  }
  for (const t of report.notAssessed) w[t.id] = 2;
  return w;
}

export async function saveTest(def) {
  const test = { id: uid('test'), createdAt: Date.now(), ...def };
  await db.mockTests.put(test);
  return test;
}

// ---- attempts ---------------------------------------------------------------
export async function startAttempt(testId) {
  const test = await db.mockTests.get(testId);
  if (!test) throw new Error('Test not found');
  const existing = await db.examAttempts.where('testId').equals(testId).filter(a => a.status === 'in-progress').first();
  if (existing) return existing;
  const ids = test.sections.flatMap(s => s.questionIds);
  const qs = (await db.questionBank.bulkGet(ids)).filter(Boolean);
  const snapshots = Object.fromEntries(qs.map(q => [q.id, q]));
  const timerMode = await getSetting('timerMode', 'pause');
  const attempt = {
    id: uid('att'), testId, title: test.title, examId: test.examId, kind: test.kind, status: 'in-progress',
    startedAt: Date.now(), lastActiveAt: Date.now(), timerMode,
    sections: test.sections, sectionalTiming: test.sectionalTiming, evaluateMarkedAnswered: test.evaluateMarkedAnswered,
    durationMs: test.durationMin * 60000, elapsedMs: 0, sectionIndex: 0, sectionElapsedMs: test.sections.map(() => 0),
    currentQuestionId: ids[0], questions: snapshots, patternName: test.patternName, paperId: test.paperId || null,
    practice: test.practice || null, // { practiceTestId, scopeId, level, number } for Practice Centre tests
  };
  await db.examAttempts.put(attempt);
  await logActivity('test-start', { attemptId: attempt.id, examId: test.examId, title: test.title });
  return attempt;
}

export async function loadResponses(attemptId) {
  const rows = await db.questionResponses.where('attemptId').equals(attemptId).toArray();
  return Object.fromEntries(rows.map(r => [r.questionId, r]));
}

export async function saveResponse(attemptId, questionId, patch) {
  const id = `${attemptId}:${questionId}`;
  const cur = (await db.questionResponses.get(id)) || { id, attemptId, questionId, visited: false, marked: false, answer: null, timeMs: 0, changes: 0 };
  const next = { ...cur, ...patch, updatedAt: Date.now() };
  if ('answer' in patch && JSON.stringify(patch.answer) !== JSON.stringify(cur.answer)) { next.changes = (cur.changes || 0) + 1; next.answeredAt = Date.now(); }
  await db.questionResponses.put(next);
  return next;
}

export async function saveAttemptState(attemptId, patch) {
  await db.examAttempts.update(attemptId, { ...patch, lastActiveAt: Date.now() });
}

/**
 * Submission pipeline: evaluate → save result (never overwrites) → mistakes → revision → weak areas.
 */
export async function submitAttempt(attemptId, { auto = false } = {}) {
  const attempt = await db.examAttempts.get(attemptId);
  if (!attempt) throw new Error('Attempt not found');
  if (attempt.status === 'submitted') return db.examResults.where('attemptId').equals(attemptId).first();
  const responses = await loadResponses(attemptId);
  const res = evaluate(attempt, attempt.questions, responses);
  const now = Date.now();
  const result = {
    id: uid('res'), attemptId, testId: attempt.testId, examId: attempt.examId, kind: attempt.kind, title: attempt.title,
    patternName: attempt.patternName, paperId: attempt.paperId, practice: attempt.practice || null, submittedAt: now, startedAt: attempt.startedAt,
    timeTakenMs: attempt.elapsedMs, durationMs: attempt.durationMs, autoSubmitted: auto, ...res,
  };
  await db.transaction('rw', db.examResults, db.examAttempts, async () => {
    await db.examResults.add(result); // add (not put): a result can never overwrite an earlier one
    await db.examAttempts.update(attemptId, { status: 'submitted', submittedAt: now, resultId: result.id });
  });
  await updateMistakes(attempt, res.rows, result);
  await logStudy({ examId: attempt.examId, kind: 'test', durationMs: attempt.elapsedMs });
  await logActivity('test-submit', { attemptId, resultId: result.id, examId: attempt.examId, title: attempt.title, score: result.score, maxMarks: result.maxMarks });
  if (attempt.paperId) await db.previousYearPapers.update(attempt.paperId, { lastAttemptAt: now });
  await weakAreaReport(attempt.examId);
  try { await recordPerformance(result); } catch (e) { console.warn('performance snapshot failed', e); }
  return result;
}

async function updateMistakes(attempt, rows, result) {
  for (const r of rows) {
    const q = attempt.questions[r.questionId];
    if (!q) continue;
    const id = 'mk-' + r.questionId;
    const existing = await db.mistakeNotebook.get(id);
    const entry = { attemptId: attempt.id, resultId: result.id, at: result.submittedAt, selected: r.answer, status: r.status };
    if (r.status === 'incorrect') {
      const mk = {
        ...(existing || { id, questionId: r.questionId, createdAt: result.submittedAt, category: null, notes: '' }),
        examId: attempt.examId, subjectId: q.subjectId, unitId: q.unitId, chapterId: q.chapterId, topicId: q.topicId,
        question: q, lastSelected: r.answer, wrongCount: (existing?.wrongCount || 0) + 1, status: 'active',
        history: [...(existing?.history || []), entry], updatedAt: result.submittedAt,
      };
      const rev = await scheduleItem({ refType: 'question', refId: r.questionId, title: q.text.slice(0, 120), examId: attempt.examId, subjectId: q.subjectId, topicId: q.topicId, reset: true });
      mk.nextReviewAt = rev.dueAt; mk.revisionStage = rev.stage;
      await db.mistakeNotebook.put(mk);
    } else if (existing && (r.status === 'correct' || r.status === 'unanswered')) {
      await db.mistakeNotebook.put({ ...existing, history: [...(existing.history || []), entry], lastCorrectAt: r.status === 'correct' ? result.submittedAt : existing.lastCorrectAt, updatedAt: result.submittedAt });
    }
  }
}

export async function abandonAttempt(attemptId) {
  // Abandoned attempts are kept (status changed), never deleted, so the record of the sitting survives.
  await db.examAttempts.update(attemptId, { status: 'abandoned', abandonedAt: Date.now() });
}
