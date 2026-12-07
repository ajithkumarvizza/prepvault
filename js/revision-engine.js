// Spaced repetition (1, 3, 7, 14, 30 days) with performance-based adjustment.
import { db, uid } from './database.js';
import { addDays, startOfDay } from './utils.js';

export const INTERVALS = [1, 3, 7, 14, 30];

/** Pure scheduling step. outcome: 'good' | 'hard' | 'again'. Returns the new item state. */
export function nextReview(item, outcome, now = Date.now()) {
  const stage = item.stage || 0;
  let nextStage = stage, status = 'pending';
  if (outcome === 'again') nextStage = 0;
  else if (outcome === 'good') nextStage = stage + 1;
  // 'hard' keeps the same stage (repeats the interval)
  if (nextStage >= INTERVALS.length) {
    return { ...item, stage: INTERVALS.length, status: 'mastered', dueAt: null, lastReviewedAt: now, reviews: (item.reviews || 0) + 1 };
  }
  const days = outcome === 'hard' ? Math.max(1, Math.round(INTERVALS[nextStage] * 0.6)) : INTERVALS[nextStage];
  return {
    ...item, stage: nextStage, status, dueAt: startOfDay(addDays(now, days)), lastReviewedAt: now,
    reviews: (item.reviews || 0) + 1, lapses: (item.lapses || 0) + (outcome === 'again' ? 1 : 0),
    history: [...(item.history || []), { at: now, outcome }].slice(-30),
  };
}

/** Creates or refreshes a revision item. A new wrong answer resets an existing item to stage 0. */
export async function scheduleItem({ refType, refId, title, examId, subjectId = null, topicId = null, reset = false }) {
  const id = `rev-${refType}-${refId}`;
  const existing = await db.revisionSchedule.get(id);
  const now = Date.now();
  if (existing && !reset && existing.status === 'pending') return existing;
  const item = {
    ...(existing || {}), id, refType, refId, title, examId, subjectId, topicId,
    stage: 0, status: 'pending', dueAt: startOfDay(addDays(now, INTERVALS[0])), createdAt: existing?.createdAt || now,
    lapses: (existing?.lapses || 0) + (existing ? 1 : 0),
  };
  await db.revisionSchedule.put(item);
  return item;
}

export async function recordReview(id, outcome) {
  const item = await db.revisionSchedule.get(id);
  if (!item) return null;
  const next = nextReview(item, outcome);
  await db.revisionSchedule.put(next);
  if (item.refType === 'question') {
    const mk = await db.mistakeNotebook.get('mk-' + item.refId);
    if (mk) await db.mistakeNotebook.put({ ...mk, status: next.status === 'mastered' ? 'resolved' : 'active', nextReviewAt: next.dueAt, revisionStage: next.stage });
  }
  return next;
}

export async function dueItems(examId = null, until = Date.now()) {
  const items = await db.revisionSchedule.where('dueAt').belowOrEqual(until).filter(r => r.status === 'pending').toArray();
  return items.filter(i => !examId || i.examId === examId).sort((a, b) => a.dueAt - b.dueAt);
}

export async function upcomingItems(examId = null, days = 7) {
  const now = Date.now();
  const items = await db.revisionSchedule.where('dueAt').between(now, addDays(now, days), true, true).filter(r => r.status === 'pending').toArray();
  return items.filter(i => !examId || i.examId === examId).sort((a, b) => a.dueAt - b.dueAt);
}

export { uid };
