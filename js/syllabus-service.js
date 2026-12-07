// Read helpers for the syllabus hierarchy: Exam → Subject → Unit → Chapter → Topic → Subtopic.
import { db } from './database.js';
import { getProfile } from './state.js';

export async function examSubjects(examId, { all = false } = {}) {
  const subjects = await db.subjects.where('examId').equals(examId).toArray();
  subjects.sort((a, b) => (a.paper || a.phase || '').localeCompare(b.paper || b.phase || '') || String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));
  if (all) return subjects;
  const p = await getProfile();
  if (examId === 'ugc-net') {
    const p2 = p?.ugcSubject;
    return subjects.filter(s => s.id === 'ugc-p1' || s.id === p2);
  }
  if (examId === 'rbi-grade-b') {
    const track = p?.rbiTrack || 'rbi-general';
    const cfg = await db.examConfigurations.get('rbi-grade-b');
    const ids = cfg?.tracks?.find(t => t.id === track)?.subjects || [];
    return subjects.filter(s => ids.includes(s.id));
  }
  return subjects;
}

export async function subjectTree(subjectId) {
  const [subject, units, chapters, topics] = await Promise.all([
    db.subjects.get(subjectId),
    db.units.where('subjectId').equals(subjectId).sortBy('number'),
    db.chapters.where('subjectId').equals(subjectId).toArray(),
    db.topics.where('subjectId').equals(subjectId).toArray(),
  ]);
  if (!subject) return null;
  const chapterOrder = id => id; // ids are zero-padded, so lexical order = syllabus order
  return {
    ...subject,
    units: units.map(u => ({
      ...u,
      chapters: chapters.filter(c => c.unitId === u.id).sort((a, b) => chapterOrder(a.id).localeCompare(chapterOrder(b.id)))
        .map(c => ({ ...c, topics: topics.filter(t => t.chapterId === c.id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) })),
    })),
  };
}

let nameCache = null;
export async function nameMaps(force = false) {
  if (nameCache && !force) return nameCache;
  const [subjects, units, chapters, topics] = await Promise.all([db.subjects.toArray(), db.units.toArray(), db.chapters.toArray(), db.topics.toArray()]);
  const m = new Map();
  subjects.forEach(s => m.set(s.id, { name: s.shortName || s.name, full: s.name, level: 'subject', examId: s.examId }));
  units.forEach(u => m.set(u.id, { name: u.name, level: 'unit', subjectId: u.subjectId, number: u.number }));
  chapters.forEach(c => m.set(c.id, { name: c.name, level: 'chapter', subjectId: c.subjectId, unitId: c.unitId }));
  topics.forEach(t => m.set(t.id, { name: t.name, level: 'topic', subjectId: t.subjectId, unitId: t.unitId, chapterId: t.chapterId }));
  nameCache = m;
  return m;
}
export function invalidateNames() { nameCache = null; }
export function nameOf(maps, id) { return maps.get(id)?.name || id || '—'; }

/** Href for any hierarchy entity. */
export function entityHref(level, id, meta = {}) {
  if (level === 'topic') return `#/topic/${id}`;
  if (level === 'chapter') return `#/chapter/${id}`;
  if (level === 'unit') return `#/syllabus/${meta.subjectId}?unit=${id}`;
  if (level === 'subject') return `#/syllabus/${id}`;
  return '#/syllabus';
}

export async function syllabusProgress(subjectIds) {
  const topics = await db.topics.where('subjectId').anyOf(subjectIds).toArray();
  const progress = await db.readingProgress.where('subjectId').anyOf(subjectIds).toArray();
  const done = new Set(progress.filter(p => p.status === 'completed').map(p => p.topicId));
  const read = new Set(progress.filter(p => p.status === 'reading').map(p => p.topicId));
  return { total: topics.length, completed: topics.filter(t => done.has(t.id)).length, reading: topics.filter(t => read.has(t.id)).length, topics };
}
