// IndexedDB schema (via Dexie). Every schema change MUST be a new db.version(n)
// block that keeps all earlier tables; Dexie migrates in place and existing
// records are preserved. Never remove a table that holds student data.
import Dexie from '../assets/vendor/dexie.mjs';

export const DB_NAME = 'prepvault';
export const db = new Dexie(DB_NAME);

// Tables that hold the student's own records (included in backups; never touched by content updates).
export const USER_TABLES = [
  'examAttempts', 'questionResponses', 'examResults', 'performanceAnalytics', 'weakAreas',
  'bookmarks', 'personalNotes', 'highlights', 'mistakeNotebook', 'revisionSchedule', 'studyPlanner',
  'studySessions', 'readingProgress', 'activityLog', 'descriptiveAnswers', 'cutoffs', 'appSettings',
  'mockTests', 'importHistory', 'practiceTests', 'topicPerformance', 'difficultyPerformance',
  'questionReports', 'questionAudit',
];
// Tables filled from bundled or imported content. User-imported content (source.origin === 'user-import') is also backed up.
export const CONTENT_TABLES = [
  'examConfigurations', 'syllabus', 'subjects', 'units', 'chapters', 'topics', 'studyMaterials',
  'questionBank', 'previousYearPapers', 'answerKeys', 'currentAffairs', 'formulas', 'contentMeta',
];

db.version(1).stores({
  // configuration & content
  examConfigurations: 'id, examId, trackId, kind',
  syllabus: 'id, examId',
  subjects: 'id, examId, paper, phase, trackId',
  units: 'id, subjectId, number',
  chapters: 'id, unitId, subjectId',
  topics: 'id, chapterId, unitId, subjectId',
  studyMaterials: 'id, topicId, unitId, subjectId, examId',
  questionBank: 'id, examId, subjectId, unitId, chapterId, topicId, type, difficulty, verification, sourceType, bank, paperId, hash, year',
  previousYearPapers: 'id, examId, subjectId, year, importStatus, verificationStatus',
  answerKeys: 'id, paperId',
  currentAffairs: 'id, month, category, examId, publishedOn',
  formulas: 'id, examId, subjectId, category',
  contentMeta: 'key',
  // student data
  mockTests: 'id, examId, kind, createdAt',
  examAttempts: 'id, testId, examId, status, startedAt, submittedAt, kind',
  questionResponses: 'id, attemptId, questionId, [attemptId+questionId], subjectId, unitId, topicId, answeredAt',
  examResults: 'id, attemptId, testId, examId, kind, submittedAt',
  performanceAnalytics: 'id, scope, examId, updatedAt',
  weakAreas: 'id, examId, level, entityId, classification, updatedAt',
  bookmarks: 'id, type, refId, [type+refId], createdAt',
  personalNotes: 'id, refType, refId, updatedAt',
  highlights: 'id, topicId, createdAt',
  mistakeNotebook: 'id, questionId, examId, subjectId, topicId, status, nextReviewAt, category',
  revisionSchedule: 'id, refType, refId, dueAt, status',
  studyPlanner: 'id, date, type, status, planId, examId',
  studySessions: 'id, date, examId, topicId, kind',
  readingProgress: 'topicId, status, subjectId, updatedAt',
  activityLog: '++seq, at, type',
  descriptiveAnswers: 'id, promptId, createdAt',
  cutoffs: 'id, examId, year, category',
  appSettings: 'key',
  importHistory: 'id, kind, importedAt',
});

// v2 (Practice & Preparation Centre). Adds tables only;
// every v1 table and record is kept. How the requested store names map onto this schema:
//   paperVerification -> per-question `verification`, `review` and `keyConcern` on questionBank / previousYearPapers
//   previousYearPapers, answerKeys (with `versions` = key version history) : existing tables
//   importedQuestions, questionExplanations, questionSources -> questionBank (bank 'pyq';
//       each question carries its explanation, explanationSource and source{type,url,keyUrl,page})
//   testAttempts -> examAttempts, testResults -> examResults, importLogs -> importHistory
//   practiceTestQuestions -> practiceTests.questionIds (frozen when a test is first started)
//   mobileSettings -> appSettings (keys prefixed 'mobile.')
db.version(2).stores({
  practiceTests: 'id, examId, subjectId, scopeId, level, number, status, updatedAt',
  topicPerformance: 'id, examId, scopeId, level, updatedAt',
  difficultyPerformance: 'id, examId, level, updatedAt',
});

// v3 (topic question bank). Adds tables only; every earlier table and record is kept.
//   questionReports: a student's report that a question is wrong, ambiguous or outdated
//   questionAudit:   history of edits, verification changes and report resolutions per question
// The other requested commerce_* stores map onto existing tables (see js/qbank.js).
db.version(3).stores({
  questionReports: 'id, questionId, subjectId, status, createdAt',
  questionAudit: '++seq, questionId, at, action',
});

// Performance snapshots for results recorded before v2 are back-filled from examResults by
// practice-engine.js ensurePerformance() the first time the analytics need them.

let openPromise = null;
export function openDatabase() {
  if (!openPromise) {
    openPromise = db.open().then(() => db).catch(err => { openPromise = null; throw err; });
  }
  return openPromise;
}

db.on('versionchange', () => {
  // Another tab is upgrading the schema: close so the upgrade can proceed, then reload.
  db.close();
  setTimeout(() => location.reload(), 300);
});

// ---- small helpers -------------------------------------------------------
export function uid(prefix = 'id') {
  const rnd = crypto.getRandomValues(new Uint32Array(2));
  return `${prefix}-${Date.now().toString(36)}-${rnd[0].toString(36)}${rnd[1].toString(36).slice(0, 4)}`;
}

export async function getSetting(key, fallback = null) {
  const row = await db.appSettings.get(key);
  return row ? row.value : fallback;
}
export async function setSetting(key, value) {
  await db.appSettings.put({ key, value, updatedAt: Date.now() });
}

export async function logActivity(type, data = {}) {
  try { await db.activityLog.add({ at: Date.now(), type, ...data }); } catch { /* non-critical */ }
}

export async function tableCounts() {
  const out = {};
  for (const t of db.tables) out[t.name] = await t.count();
  return out;
}
