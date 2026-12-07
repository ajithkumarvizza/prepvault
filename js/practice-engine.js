// Practice & Preparation Centre: Beginner / Moderate / High levels with ten tests each per
// topic (or per unit where the syllabus has units only).
//
// Rules
//  * A test uses only real questions from the local bank whose difficulty matches its level
//    (easy → Beginner, medium → Moderate, hard → High) and that can be graded (verified key).
//  * No question appears in two tests of the same topic and level: allocation is deterministic,
//    and a test's question set is frozen the first time it is started, so later content
//    updates never move questions between tests.
//  * When the bank cannot fill a test, the test is reported as a gap. It is never padded with
//    repeated or filler questions. The gap can be exported as a labelled generation request.
//  * Levels are never locked; recommendations only suggest an order.
import { db } from './database.js';
import { hash32 } from './utils.js';
import { hasKey } from './evaluation-engine.js';

export const LEVELS = [
  { id: 'beginner', label: 'Beginner', difficulty: 'easy' },
  { id: 'moderate', label: 'Moderate', difficulty: 'medium' },
  { id: 'high', label: 'High', difficulty: 'hard' },
];
export const TESTS_PER_LEVEL = 10;
export const LENGTHS = [10, 20, 30];
export const levelOf = difficulty => LEVELS.find(l => l.difficulty === difficulty)?.id || null;
export const levelLabel = id => LEVELS.find(l => l.id === id)?.label || id;
export const pad2 = n => String(n).padStart(2, '0');
export const practiceTestId = (scopeId, level, n) => `pt-${scopeId}-${level}-${pad2(n)}`;
export const mockTestIdFor = ptId => 'mt-' + ptId;

/** Can this question be used in a level test? */
export function eligible(q) {
  if (!q || q.verification === 'rejected') return false;
  if (q.type === 'descriptive' || q.type === 'essay') return false;
  if (!levelOf(q.difficulty)) return false;
  return hasKey(q);
}

/** Deterministic order that does not depend on insertion order. */
export function stableOrder(ids) {
  return [...ids].sort((a, b) => (hash32(a) - hash32(b)) || (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Pure allocation of a level's ten tests.
 * @param {string[]} poolIds  eligible question ids for this scope + level
 * @param {Map<number,string[]>} frozen  tests already started: number -> their question ids
 * @param {number} length  questions per test for tests not yet frozen
 * @returns {{number:number, questionIds:string[]|null, frozen:boolean, shortBy:number}[]}
 */
export function allocate(poolIds, frozen, length) {
  const claimed = new Set([...frozen.values()].flat());
  const remaining = stableOrder(poolIds.filter(id => !claimed.has(id)));
  let cursor = 0, gapSeen = false;
  const tests = [];
  for (let n = 1; n <= TESTS_PER_LEVEL; n++) {
    if (frozen.has(n)) { tests.push({ number: n, questionIds: frozen.get(n), frozen: true, shortBy: 0 }); continue; }
    const left = remaining.length - cursor;
    if (!gapSeen && left >= length) { tests.push({ number: n, questionIds: remaining.slice(cursor, cursor + length), frozen: false, shortBy: 0 }); cursor += length; continue; }
    // not enough questions: the first unfilled test lacks (length - left); every later one a full test
    tests.push({ number: n, questionIds: null, frozen: false, shortBy: gapSeen ? length : length - left });
    gapSeen = true;
  }
  return tests;
}

// ---- syllabus scopes ----------------------------------------------------------
/** Topics of a subject, or its units when the syllabus has units only (UGC NET Paper 2). */
export async function scopesFor(subjectId) {
  const [units, chapters, topics] = await Promise.all([
    db.units.where('subjectId').equals(subjectId).sortBy('number'),
    db.chapters.where('subjectId').equals(subjectId).toArray(),
    db.topics.where('subjectId').equals(subjectId).toArray(),
  ]);
  const out = [];
  for (const u of units) {
    const ts = topics.filter(t => t.unitId === u.id);
    if (!ts.length) { out.push({ id: u.id, kind: 'unit', name: u.name, unit: u, chapter: null, subjectId }); continue; }
    for (const c of chapters.filter(c => c.unitId === u.id)) {
      for (const t of ts.filter(t => t.chapterId === c.id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) out.push({ id: t.id, kind: 'topic', name: t.name, unit: u, chapter: c, subjectId });
    }
  }
  return out;
}

export async function scopeById(scopeId) {
  const t = await db.topics.get(scopeId);
  if (t) return { id: t.id, kind: 'topic', name: t.name, unit: await db.units.get(t.unitId), chapter: await db.chapters.get(t.chapterId), subjectId: t.subjectId };
  const u = await db.units.get(scopeId);
  if (u) return { id: u.id, kind: 'unit', name: u.name, unit: u, chapter: null, subjectId: u.subjectId };
  return null;
}

async function scopeQuestions(scope) {
  const rows = await db.questionBank.where(scope.kind === 'topic' ? 'topicId' : 'unitId').equals(scope.id).toArray();
  return rows;
}

/** Everything the centre needs for one topic/unit: per level the ten tests and their status. */
export async function scopeState(scope, length) {
  const qs = await scopeQuestions(scope);
  const frozenRows = await db.practiceTests.where('scopeId').equals(scope.id).toArray();
  const results = (await db.examResults.where('kind').equals('practice-level').toArray()).filter(r => r.practice?.scopeId === scope.id);
  const inProgress = await db.examAttempts.where('kind').equals('practice-level').filter(a => a.status === 'in-progress' && a.practice?.scopeId === scope.id).toArray();
  const levels = {};
  for (const L of LEVELS) {
    const pool = qs.filter(q => q.difficulty === L.difficulty && eligible(q));
    const frozen = new Map(frozenRows.filter(r => r.level === L.id).map(r => [r.number, r.questionIds]));
    const tests = allocate(pool.map(q => q.id), frozen, length).map(t => {
      const id = practiceTestId(scope.id, L.id, t.number);
      const rs = results.filter(r => r.practice.practiceTestId === id).sort((a, b) => a.submittedAt - b.submittedAt);
      const att = inProgress.find(a => a.practice.practiceTestId === id);
      return { ...t, id, level: L.id, results: rs, first: rs[0] || null, latest: rs.at(-1) || null, inProgress: att || null,
        status: att ? 'in-progress' : rs.length ? 'completed' : t.questionIds ? 'not-started' : 'unavailable' };
    });
    const sources = { pyq: pool.filter(q => q.bank === 'pyq').length, ai: pool.filter(q => q.sourceType === 'ai-generated').length };
    sources.practice = pool.length - sources.pyq - sources.ai;
    levels[L.id] = { ...L, pool: pool.length, sources, tests, available: tests.filter(t => t.questionIds).length,
      completed: tests.filter(t => t.status === 'completed').length, needed: TESTS_PER_LEVEL * length,
      shortfall: Math.max(0, TESTS_PER_LEVEL * length - pool.length) };
  }
  const unrated = qs.filter(q => !levelOf(q.difficulty) && q.type !== 'descriptive').length;
  const ungradeable = qs.filter(q => levelOf(q.difficulty) && !hasKey(q)).length;
  return { scope, levels, unrated, ungradeable, total: qs.length };
}

/** Freezes a test's questions (first start) and returns the mock-test id to run. */
export async function materialize({ scope, level, number, questionIds, length, examId, marking, subjectName }) {
  const id = practiceTestId(scope.id, level, number);
  let row = await db.practiceTests.get(id);
  if (!row) {
    row = { id, examId, subjectId: scope.subjectId, scopeId: scope.id, scopeKind: scope.kind, level, number, length, questionIds, createdAt: Date.now(), updatedAt: Date.now(), status: 'not-started', attempts: 0 };
    await db.practiceTests.put(row);
  }
  const mtId = mockTestIdFor(id);
  if (!await db.mockTests.get(mtId)) {
    const n = row.questionIds.length;
    await db.mockTests.put({
      id: mtId, createdAt: Date.now(), kind: 'practice-level', examId, title: `${scope.name} · ${levelLabel(level)} Test ${pad2(number)}`,
      patternName: marking.patternName ? `${marking.patternName} marking` : 'Practice marking', patternId: marking.patternId || null,
      sections: [{ id: scope.id, name: `${levelLabel(level)} Test ${pad2(number)}`, subjectId: scope.subjectId, questionIds: row.questionIds, marksPerQuestion: marking.marksPerQuestion, negativeMarks: marking.negativeMarks, timeMin: null }],
      durationMin: Math.max(5, Math.ceil(n * (marking.secondsPerQuestion || 72) / 60)), sectionalTiming: false, evaluateMarkedAnswered: true,
      practice: { practiceTestId: id, scopeId: scope.id, level, number, subjectName },
      instructions: `${levelLabel(level)} Test ${pad2(number)} of 10 for “${scope.name}”: ${n} questions, none repeated in the other ${levelLabel(level)} tests of this topic.`,
    });
  }
  return mtId;
}

// ---- performance snapshots (topicPerformance / difficultyPerformance) ----------
function blank(extra) { return { attempts: 0, graded: 0, correct: 0, incorrect: 0, unanswered: 0, timeMs: 0, tests: 0, ...extra }; }

/** Recomputes both performance tables from every result on the device (idempotent). */
export async function rebuildPerformance() {
  const results = await db.examResults.toArray();
  const topic = new Map(), diff = new Map();
  for (const r of results.sort((a, b) => a.submittedAt - b.submittedAt)) {
    for (const row of r.rows || []) {
      const level = levelOf(row.difficulty);
      if (!level) continue;
      const scopeId = row.topicId || row.unitId;
      const keys = [[diff, `${r.examId}|${level}`, { examId: r.examId, level }]];
      if (scopeId) keys.push([topic, `${r.examId}|${scopeId}|${level}`, { examId: r.examId, scopeId, subjectId: row.subjectId, level }]);
      for (const [m, id, meta] of keys) {
        if (!m.has(id)) m.set(id, blank({ id, ...meta, history: [] }));
        const b = m.get(id);
        b.attempts++; b.timeMs += row.timeMs || 0;
        if (row.status === 'correct' || row.status === 'dropped') { b.correct++; b.graded++; }
        else if (row.status === 'incorrect') { b.incorrect++; b.graded++; }
        else if (row.status === 'unanswered') b.unanswered++;
        b.updatedAt = r.submittedAt;
      }
    }
    // per-test history: accuracy of each level test, in order (first vs latest comparisons)
    if (r.practice) {
      const id = `${r.examId}|${r.practice.scopeId}|${r.practice.level}`;
      if (!topic.has(id)) topic.set(id, blank({ id, examId: r.examId, scopeId: r.practice.scopeId, level: r.practice.level, history: [] }));
      const t = topic.get(id); t.tests++;
      t.history.push({ practiceTestId: r.practice.practiceTestId, number: r.practice.number, resultId: r.id, at: r.submittedAt, accuracy: r.accuracy, percentage: r.percentage });
    }
  }
  const fin = b => ({ ...b, accuracy: b.graded ? Math.round((b.correct / b.graded) * 1000) / 10 : null });
  await db.transaction('rw', db.topicPerformance, db.difficultyPerformance, async () => {
    await db.topicPerformance.clear(); await db.difficultyPerformance.clear();
    await db.topicPerformance.bulkPut([...topic.values()].map(fin));
    await db.difficultyPerformance.bulkPut([...diff.values()].map(fin));
  });
}

/** Called after every submission. */
export async function recordPerformance(result) {
  if (result.practice) {
    const row = await db.practiceTests.get(result.practice.practiceTestId);
    if (row) {
      await db.practiceTests.update(row.id, {
        status: 'completed', attempts: (row.attempts || 0) + 1, updatedAt: result.submittedAt, lastResultId: result.id,
        firstPercentage: row.firstPercentage ?? result.percentage, lastPercentage: result.percentage,
        bestPercentage: Math.max(row.bestPercentage ?? -Infinity, result.percentage),
      });
    }
  }
  await rebuildPerformance();
}

/** Back-fills the snapshots for results recorded before the v2 schema. */
export async function ensurePerformance() {
  const [n, r] = await Promise.all([db.difficultyPerformance.count(), db.examResults.count()]);
  if (r && !n) await rebuildPerformance();
}

// ---- recommendations ----------------------------------------------------------
/**
 * Suggestions about the order of level tests, from the student's own results only.
 * Thresholds: a level is "secure" at >= 75% accuracy over at least 2 completed tests,
 * "struggling" below 60% after at least 1 test. Never a lock: each item says why.
 */
export function levelRecommendations(state) {
  const out = [];
  const { levels, scope } = state;
  const avg = L => { const done = L.tests.filter(t => t.latest); const acc = done.map(t => t.latest.accuracy).filter(a => a != null); return { done: done.length, acc: acc.length ? acc.reduce((s, a) => s + a, 0) / acc.length : null }; };
  const next = L => L.tests.find(t => t.status === 'not-started' || t.status === 'in-progress');
  const b = avg(levels.beginner), m = avg(levels.moderate), h = avg(levels.high);
  const nb = next(levels.beginner), nm = next(levels.moderate), nh = next(levels.high);
  if (b.done && b.acc != null && b.acc < 60 && nb) out.push({ text: `Complete Beginner Test ${pad2(nb.number)} before Moderate Test ${pad2(nm?.number || 1)}`, why: `Beginner accuracy so far is ${Math.round(b.acc)}% over ${b.done} test${b.done > 1 ? 's' : ''} (below 60%).`, test: nb });
  else if (!b.done && nb && (m.done || h.done)) out.push({ text: `Try Beginner Test ${pad2(nb.number)} to check the basics`, why: 'You have taken harder levels of this topic without any Beginner test.', test: nb });
  if (b.done >= 2 && b.acc >= 75 && nm && !m.done) out.push({ text: `Move on to Moderate Test ${pad2(nm.number)}`, why: `Beginner accuracy is ${Math.round(b.acc)}% over ${b.done} tests.`, test: nm });
  if (m.done && m.acc != null && m.acc < 60 && nm) out.push({ text: `Take Moderate Test ${pad2(nm.number)} before High Test ${pad2(nh?.number || 1)}`, why: `Moderate accuracy is ${Math.round(m.acc)}% over ${m.done} test${m.done > 1 ? 's' : ''}.`, test: nm });
  if (m.done >= 2 && m.acc >= 75 && nh && !h.done) out.push({ text: `Ready for High Test ${pad2(nh.number)}`, why: `Moderate accuracy is ${Math.round(m.acc)}% over ${m.done} tests.`, test: nh });
  if (h.done && h.acc != null && h.acc < 50 && nm) out.push({ text: `Consolidate with Moderate Test ${pad2(nm.number)}`, why: `High-level accuracy is ${Math.round(h.acc)}%; more Moderate practice usually helps first.`, test: nm });
  return out.map(o => ({ ...o, scope }));
}

// ---- generation request (for gaps) ----------------------------------------------
/** A request describing missing questions. Contains syllabus ids and counts only — no personal data. */
export function generationRequest({ examId, subject, states, length }) {
  const items = [];
  for (const st of states) for (const L of LEVELS) {
    const lv = st.levels[L.id];
    if (!lv.shortfall) continue;
    items.push({ scopeId: st.scope.id, scopeKind: st.scope.kind, subjectId: st.scope.subjectId, unitId: st.scope.unit?.id || null, chapterId: st.scope.chapter?.id || null,
      topicId: st.scope.kind === 'topic' ? st.scope.id : null, topicOrUnitName: st.scope.name, unitName: st.scope.unit?.name || null,
      level: L.id, difficulty: L.difficulty, questionsAvailable: lv.pool, questionsNeeded: lv.shortfall });
  }
  return {
    format: 'prepvault-generation-request', formatVersion: 1, requestId: 'genreq-' + Date.now().toString(36), createdOn: new Date().toISOString().slice(0, 10),
    examId, subjectId: subject.id, subjectName: subject.name, testLength: length, testsPerLevel: TESTS_PER_LEVEL,
    rules: [
      'Every question created for this request must carry source.type "ai-generated" (or "practice" if written by a teacher), never an official or previous-year source type.',
      'Questions must be new and distinct: do not paraphrase existing questions or previous-year questions.',
      'Each question needs four options, one verified answer, an explanation, difficulty matching the requested level, and the syllabus ids given here.',
      'Set verification to "unreviewed". Import the file under Content Import → Question file; the app labels these questions as AI-generated everywhere.',
    ],
    questionSchema: 'See data/content/SCHEMA.md (Question bank file).',
    items,
  };
}
