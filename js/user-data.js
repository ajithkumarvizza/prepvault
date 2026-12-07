// Bookmarks, notes, highlights and reading progress (student-owned records).
import { db, uid, logActivity } from './database.js';
import { scheduleItem } from './revision-engine.js';

export async function isBookmarked(type, refId) {
  return !!(await db.bookmarks.where('[type+refId]').equals([type, refId]).first());
}
export async function toggleBookmark({ type, refId, title, href, examId = null, meta = '' }) {
  const existing = await db.bookmarks.where('[type+refId]').equals([type, refId]).first();
  if (existing) { await db.bookmarks.delete(existing.id); return false; }
  await db.bookmarks.add({ id: uid('bm'), type, refId, title, href, examId, meta, createdAt: Date.now() });
  await logActivity('bookmark', { refId });
  return true;
}

export async function notesFor(refType, refId) {
  return (await db.personalNotes.where('refId').equals(refId).filter(n => n.refType === refType).toArray()).sort((a, b) => b.updatedAt - a.updatedAt);
}
export async function saveNote({ id = null, refType = 'general', refId = null, title = '', body, examId = null, tags = [], href = null }) {
  const now = Date.now();
  const existing = id ? await db.personalNotes.get(id) : null;
  const note = { ...(existing || { id: uid('note'), createdAt: now }), refType, refId, title, body, examId, tags, href, updatedAt: now };
  await db.personalNotes.put(note);
  await logActivity('note', { noteId: note.id });
  return note;
}
export async function deleteNote(id) { await db.personalNotes.delete(id); }

export async function getProgress(topicId) { return db.readingProgress.get(topicId); }
export async function setProgress(topic, patch) {
  const cur = (await db.readingProgress.get(topic.id)) || { topicId: topic.id, subjectId: topic.subjectId, status: 'unread', scrollPct: 0, opens: 0 };
  const next = { ...cur, ...patch, updatedAt: Date.now() };
  if (patch.status === 'completed' && cur.status !== 'completed') {
    next.completedAt = Date.now();
    await logActivity('topic-complete', { topicId: topic.id });
    await scheduleItem({ refType: 'topic', refId: topic.id, title: topic.name, examId: topic.examId, subjectId: topic.subjectId, topicId: topic.id });
  }
  await db.readingProgress.put(next);
  return next;
}

export async function highlightsFor(topicId) { return db.highlights.where('topicId').equals(topicId).toArray(); }
export async function addHighlight(topicId, text) {
  const h = { id: uid('hl'), topicId, text: text.slice(0, 500), createdAt: Date.now() };
  await db.highlights.add(h);
  return h;
}
export async function removeHighlight(id) { await db.highlights.delete(id); }
