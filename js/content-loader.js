// Seeds bundled content (exam configs, syllabus, materials, question banks, PYQ catalogue)
// into IndexedDB. Content is versioned per file in data/content-manifest.json; a file is
// re-applied only when its version changes. Content updates upsert content tables only —
// student tables are never modified here, and user-imported records are never overwritten.
import { db } from './database.js';
import { questionHash } from './utils.js';

async function fetchJson(path) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load ${path} (${res.status})`);
  return res.json();
}

export async function loadManifest() { return fetchJson('data/content-manifest.json'); }

export async function syncContent(onProgress = () => {}) {
  const manifest = await loadManifest();
  const applied = [];
  for (const [i, file] of manifest.files.entries()) {
    const metaKey = 'file:' + file.path;
    const meta = await db.contentMeta.get(metaKey);
    if (meta && meta.version === file.version) continue;
    onProgress({ step: i + 1, total: manifest.files.length, file: file.path });
    let data;
    try { data = await fetchJson(file.path); }
    catch (e) { if (file.optional) continue; throw e; }
    await applyContent(file.kind, data, file.path);
    await db.contentMeta.put({ key: metaKey, version: file.version, appliedAt: Date.now(), kind: file.kind });
    applied.push(file.path);
  }
  await db.contentMeta.put({ key: 'manifest', version: manifest.version, checkedAt: Date.now() });
  return { applied, manifestVersion: manifest.version };
}

async function putSafely(table, rows) {
  // never overwrite a record the student imported or edited
  const ids = rows.map(r => r.id);
  const existing = await table.bulkGet(ids);
  const keep = rows.filter((r, i) => !existing[i] || !(existing[i].origin === 'user-import' || existing[i].userEdited));
  if (keep.length) await table.bulkPut(keep);
  return keep.length;
}

export async function applyContent(kind, data, path = '') {
  switch (kind) {
    case 'exams': {
      const rows = [
        ...data.exams.map(e => ({ ...e, kind: 'exam' })),
        ...data.patterns.map(p => ({ ...p, kind: 'pattern', origin: 'bundled' })),
      ];
      return putSafely(db.examConfigurations, rows);
    }
    case 'syllabus': return importSyllabus(data, 'bundled');
    case 'materials': {
      const rows = (data.materials || []).map(m => ({ ...m, origin: 'bundled' }));
      return putSafely(db.studyMaterials, rows);
    }
    case 'questions': {
      const rows = (data.questions || []).map(q => normalizeQuestion(q, { bank: data.bank, origin: 'bundled' }));
      return putSafely(db.questionBank, rows);
    }
    case 'catalog': {
      if (data.defaults) data = { ...data, papers: data.papers.map(p => ({ ...data.defaults, ...p })) };
      const existing = await db.previousYearPapers.bulkGet(data.papers.map(p => p.id));
      // Keep import/verification progress the student made on a catalogue entry (their own import).
      // Records the app itself filled (bundled official papers) take the new bundled status.
      const rows = data.papers.map((p, i) => {
        const e = existing[i];
        if (!e) return { ...p, origin: p.origin || 'catalog' };
        if (e.origin === 'user-import' || e.userEdited) return { ...p, ...pickProgress(e) };
        return { ...p, origin: p.origin || 'catalog', ...(e.notes ? { notes: e.notes } : {}), ...(e.questionIds && e.origin === 'bundled-official' ? { questionIds: e.questionIds, origin: e.origin } : {}) };
      });
      await db.previousYearPapers.bulkPut(rows);
      return rows.length;
    }
    case 'pyq-index': return applyPyqIndex(data);
    case 'formulas': {
      const rows = (data.items || []).map(f => ({ ...f, origin: 'bundled' }));
      return putSafely(db.formulas, rows);
    }
    default: throw new Error('Unknown content kind ' + kind + ' in ' + path);
  }
}

/**
 * Bundled official previous-year papers (tools/pyq/*). Each paper file is applied only when
 * its hash changes. Questions go to questionBank (bank 'pyq'), the official key with its
 * version history to answerKeys, and the paper's import status to previousYearPapers.
 */
async function applyPyqIndex(index) {
  let n = 0;
  for (const entry of index.papers || []) {
    const metaKey = 'pyq:' + entry.id;
    const meta = await db.contentMeta.get(metaKey);
    if (meta && meta.version === entry.hash) continue;
    const d = await fetchJson(entry.path);
    const rows = d.questions.map(q => normalizeQuestion({ ...q, verification: q.verification || 'unreviewed' }, { bank: 'pyq', origin: 'bundled-official' }));
    await putSafely(db.questionBank, rows);
    if (d.answerKey) {
      const prev = await db.answerKeys.get(d.answerKey.id);
      const versions = [...(prev?.versions || [])];
      for (const v of d.answerKey.versions || []) {
        const same = versions.find(x => JSON.stringify(x.answers) === JSON.stringify(v.answers));
        if (!same) versions.push({ ...v, addedAt: Date.now(), origin: 'bundled-official' });
      }
      await db.answerKeys.put({ ...d.answerKey, versions, current: versions.length - 1, origin: 'bundled-official' });
    }
    const rec = await db.previousYearPapers.get(d.paperId);
    if (!rec || rec.origin !== 'user-import') {
      await db.previousYearPapers.put({
        ...(rec || d.catalog), origin: 'bundled-official', importStatus: 'imported', questionIds: rows.map(r => r.id),
        totalQuestions: rows.length, attemptAny: d.attemptAny || null, review: d.review || null, issues: d.issues || [],
        verifiedQuestions: rows.filter(r => r.verification === 'verified-against-pdf').length,
        verificationStatus: rows.every(r => r.verification === 'verified-against-pdf') ? 'verified' : 'verification-pending',
        importedAt: rec?.importedAt || Date.now(),
      });
    }
    await db.contentMeta.put({ key: metaKey, version: entry.hash, appliedAt: Date.now(), kind: 'pyq-paper' });
    n++;
  }
  return n;
}

function pickProgress(p) {
  const keys = ['importStatus', 'verificationStatus', 'availability', 'questionIds', 'importedAt', 'sourceDocument', 'answerKeyStatus', 'answerKeyRef', 'examDate', 'durationMin', 'notes', 'copyrightStatus', 'sourceUrl', 'totalQuestions', 'maxMarks', 'origin', 'patternId'];
  const o = {};
  for (const k of keys) if (p[k] !== undefined) o[k] = p[k];
  return o;
}

export function normalizeQuestion(q, { bank = null, origin = 'bundled' } = {}) {
  const out = {
    ...q,
    bank: q.bank || bank,
    origin: q.origin || origin,
    sourceType: q.source?.type || q.sourceType || 'practice',
    options: Array.isArray(q.options) ? q.options : [],
    answer: q.answer ?? [],
    year: q.year ?? null,
    paperId: q.paperId ?? null,
    chapterId: q.chapterId ?? null,
    topicId: q.topicId ?? null,
  };
  out.hash = questionHash(out);
  return out;
}

/** Accepts {subjects:[...]} or a single subject object (bundled or user-imported). */
export async function importSyllabus(data, origin = 'user-import') {
  const subjects = data.subjects || [data];
  let n = 0;
  await db.transaction('rw', db.subjects, db.units, db.chapters, db.topics, db.syllabus, async () => {
    for (const s of subjects) {
      const { units = [], ...meta } = s;
      const existing = await db.subjects.get(s.id);
      if (existing && existing.origin === 'user-import' && origin === 'bundled') continue;
      await db.subjects.put({ ...meta, origin, unitCount: units.length });
      await db.syllabus.put({ id: s.id, examId: s.examId, version: s.syllabusVersion, source: s.source, verification: s.verification, origin, updatedAt: Date.now() });
      for (const u of units) {
        const { chapters = [], ...um } = u;
        await db.units.put({ ...um, subjectId: s.id, origin });
        for (const c of chapters) {
          const { topics = [], ...cm } = c;
          await db.chapters.put({ ...cm, unitId: u.id, subjectId: s.id, origin });
          for (const [ti, t] of topics.entries()) {
            await db.topics.put({ ...t, order: ti, chapterId: c.id, unitId: u.id, subjectId: s.id, examId: s.examId, origin });
          }
        }
      }
      n++;
    }
  });
  return n;
}
