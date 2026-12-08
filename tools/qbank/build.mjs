// Builds the shipped Commerce question bank from checked staging files:
//   node tools/qbank/build.mjs
// 1. runs the quality gate (tools/qbank/check.mjs) and stops on any error;
// 2. merges tools/qbank/staging/uNN/*.json into data/question-bank/commerce-uNN.json;
// 3. applies the official-PYQ → topic maps (tools/qbank/pyq-map/map-*.json) to the bundled
//    Commerce papers in data/pyq/ugc (topicId/chapterId only; official text and keys untouched);
// 4. bumps content versions so installed copies re-import, writes the coverage report
//    data/question-bank/coverage-ugc-p2-008.json and regenerates sw-precache.js.
// Safe to re-run: question ids are stable and imports upsert by id.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { generatePrecache } from '../gen-precache.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const J = p => JSON.parse(readFileSync(join(root, p), 'utf8'));
const hash = s => createHash('sha256').update(s).digest('hex').slice(0, 12);
const STAGING = process.env.QBANK_STAGING ? process.env.QBANK_STAGING : join(root, 'tools/qbank/staging');

// 1. gate
try { execFileSync(process.execPath, [join(root, 'tools/qbank/check.mjs'), '--quiet'], { stdio: 'inherit' }); }
catch { console.error('\nBuild stopped: fix the quality-gate errors first.'); process.exit(1); }

// 2. merge per unit
const subject = J('data/syllabus/ugc-p2.json').subjects.find(s => s.id === 'ugc-p2-008');
const topics = subject.units.flatMap(u => u.chapters.flatMap(c => c.topics.map(t => ({ ...t, unitId: u.id, unitNo: u.number }))));
const manifest = J('data/content-manifest.json');
const counts = {}; let files = 0, total = 0;
for (const u of subject.units) {
  const nn = String(u.number).padStart(2, '0');
  const dir = join(STAGING, 'u' + nn);
  const qs = [];
  if (existsSync(dir)) for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) { qs.push(...JSON.parse(readFileSync(join(dir, f), 'utf8')).questions); files++; }
  const order = { easy: 0, medium: 1, hard: 2 };
  qs.sort((a, b) => a.topicId.localeCompare(b.topicId) || order[a.difficulty] - order[b.difficulty] || a.id.localeCompare(b.id));
  for (const q of qs) { counts[q.topicId] ??= { easy: 0, medium: 0, hard: 0 }; counts[q.topicId][q.difficulty]++; }
  total += qs.length;
  const path = `data/question-bank/commerce-u${nn}.json`;
  if (!qs.length) continue;
  const body = JSON.stringify({ bank: `commerce-u${nn}`, description: `UGC NET Commerce (08) Unit ${u.number}: ${u.name}. Original practice questions written with AI from the official syllabus; automated checks passed; pending expert review.`, questions: qs }, null, 1);
  writeFileSync(join(root, path), body);
  const entry = manifest.files.find(f => f.path === path);
  if (entry) entry.version = hash(body); else manifest.files.push({ path, kind: 'questions', version: hash(body), optional: true });
  console.log(`${path}: ${qs.length} questions`);
}

// 3. official PYQ → topic
const mapDir = join(root, 'tools/qbank/pyq-map');
const map = {}, conflicts = [];
for (const f of readdirSync(mapDir).filter(f => f.startsWith('map-') && f.endsWith('.json')).sort()) {
  for (const [qid, tid] of Object.entries(J(`tools/qbank/pyq-map/${f}`))) {
    if (!topics.some(t => t.id === tid)) { conflicts.push(`${qid}: unknown topic ${tid} (${f})`); continue; }
    if (map[qid] && map[qid] !== tid) { conflicts.push(`${qid}: ${map[qid]} vs ${tid} (${f}); kept the first`); continue; }
    map[qid] = tid;
  }
}
const index = J('data/pyq/index.json'); let pyqTotal = 0, pyqMapped = 0;
for (const f of readdirSync(join(root, 'data/pyq/ugc')).filter(f => /p[23]-008\.json$/.test(f))) {
  const p = `data/pyq/ugc/${f}`; const d = J(p); let changed = false;
  for (const q of d.questions) {
    pyqTotal++;
    const tid = map[q.id]; if (!tid) { if (q.topicId) pyqMapped++; continue; }
    const t = topics.find(x => x.id === tid); const chapterId = tid.replace(/-t\d+$/, '');
    if (q.topicId !== tid || q.chapterId !== chapterId) { q.topicId = tid; q.chapterId = chapterId; q.unitId = t.unitId; q.topicAssignment = 'ai-review (topic tag only; official text and key unchanged)'; changed = true; }
    pyqMapped++;
  }
  if (changed) {
    const body = JSON.stringify(d, null, 1); writeFileSync(join(root, p), body);
    const e = index.papers.find(x => x.path === p); if (e) e.hash = hash(body);
  }
}
writeFileSync(join(root, 'data/pyq/index.json'), JSON.stringify(index, null, 1));
const idxEntry = manifest.files.find(f => f.path === 'data/pyq/index.json'); if (idxEntry) idxEntry.version = hash(JSON.stringify(index));

// 4. versions, coverage, precache
const sylEntry = manifest.files.find(f => f.path === 'data/syllabus/ugc-p2.json');
sylEntry.version = hash(readFileSync(join(root, 'data/syllabus/ugc-p2.json'), 'utf8'));
manifest.version = new Date().toISOString().slice(0, 10).replace(/-/g, '.') + '-' + hash(JSON.stringify(manifest.files)).slice(0, 4);
writeFileSync(join(root, 'data/content-manifest.json'), JSON.stringify(manifest, null, 2));

const MIN = 10;
const perTopic = topics.map(t => ({ id: t.id, name: t.name, unit: t.unitNo, supplementary: !!t.supplementary, ...(counts[t.id] || { easy: 0, medium: 0, hard: 0 }) }));
const coverage = {
  subjectId: 'ugc-p2-008', builtAt: new Date().toISOString(), files, total,
  topics: perTopic.length, populated: perTopic.filter(t => t.easy + t.medium + t.hard > 0).length,
  full: perTopic.filter(t => t.easy >= MIN && t.medium >= MIN && t.hard >= MIN).length,
  levels: { easy: perTopic.reduce((a, t) => a + t.easy, 0), medium: perTopic.reduce((a, t) => a + t.medium, 0), hard: perTopic.reduce((a, t) => a + t.hard, 0) },
  duplicates: { removed: 0, nearChecked: Object.values(counts).reduce((a, c) => { const n = c.easy + c.medium + c.hard; return a + (n * (n - 1)) / 2; }, 0), note: 'The quality gate rejects exact and near duplicates (Jaccard ≥ 0.8 within a topic, ≥ 0.75 against official Commerce PYQs); none remain.' },
  pyqTotal, pyqMapped, pyqConflicts: conflicts,
  shortTopics: perTopic.filter(t => t.easy < MIN || t.medium < MIN || t.hard < MIN).map(t => ({ id: t.id, name: t.name, easy: t.easy, medium: t.medium, hard: t.hard })),
  perTopic,
};
writeFileSync(join(root, 'data/question-bank/coverage-ugc-p2-008.json'), JSON.stringify(coverage, null, 1));
const pc = generatePrecache(root);
console.log(`\n${total} authored questions from ${files} topic files. ${coverage.full}/${coverage.topics} topics full (≥${MIN} per level). PYQs mapped to topics: ${pyqMapped}/${pyqTotal}${conflicts.length ? ` (${conflicts.length} conflicts)` : ''}.`);
console.log(`sw-precache: ${pc.count} files, version ${pc.version}`);
