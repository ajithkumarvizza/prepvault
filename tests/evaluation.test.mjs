// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, judge, paletteStatus } from '../js/evaluation-engine.js';

const q = (id, extra = {}) => ({ id, type: 'mcq', subjectId: 's1', unitId: 'u1', chapterId: 'c1', topicId: 't1', options: [{ id: 'A' }, { id: 'B' }, { id: 'C' }, { id: 'D' }], answer: ['B'], ...extra });

test('UGC NET scheme: +2 correct, 0 wrong, 0 unanswered', () => {
  const qs = { a: q('a'), b: q('b'), c: q('c') };
  const test = { sections: [{ id: 'p1', name: 'Paper 1', questionIds: ['a', 'b', 'c'], marksPerQuestion: 2, negativeMarks: 0 }] };
  const r = evaluate(test, qs, { a: { answer: ['B'] }, b: { answer: ['C'] } });
  assert.equal(r.score, 2); assert.equal(r.maxMarks, 6);
  assert.equal(r.correct, 1); assert.equal(r.incorrect, 1); assert.equal(r.unanswered, 1);
  assert.equal(r.accuracy, 50); assert.equal(r.negativeMarks, 0);
});

test('RBI scheme: +1 correct, -0.25 wrong', () => {
  const qs = { a: q('a'), b: q('b'), c: q('c'), d: q('d') };
  const test = { sections: [{ id: 'ga', name: 'GA', questionIds: ['a', 'b', 'c', 'd'], marksPerQuestion: 1, negativeMarks: 0.25 }] };
  const r = evaluate(test, qs, { a: { answer: ['B'] }, b: { answer: ['A'] }, c: { answer: ['D'] } });
  assert.equal(r.score, 0.5); assert.equal(r.negativeMarks, 0.5); assert.equal(r.unanswered, 1);
});

test('sections keep their own marking', () => {
  const qs = { a: q('a'), b: q('b') };
  const test = { sections: [
    { id: 's1', name: 'One', questionIds: ['a'], marksPerQuestion: 2, negativeMarks: 0 },
    { id: 's2', name: 'Two', questionIds: ['b'], marksPerQuestion: 1, negativeMarks: 0.25 },
  ] };
  const r = evaluate(test, qs, { a: { answer: ['A'] }, b: { answer: ['A'] } });
  assert.equal(r.score, -0.25);
  assert.deepEqual(r.bySection.map(s => s.marks), [0, -0.25]);
});

test('marked-for-review answers count by default and can be excluded', () => {
  const qs = { a: q('a') };
  const base = { sections: [{ id: 's', name: 'S', questionIds: ['a'], marksPerQuestion: 2, negativeMarks: 0 }] };
  assert.equal(evaluate(base, qs, { a: { answer: ['B'], marked: true } }).score, 2);
  assert.equal(evaluate({ ...base, evaluateMarkedAnswered: false }, qs, { a: { answer: ['B'], marked: true } }).score, 0);
});

test('multi-select needs the exact set; numerical uses tolerance', () => {
  assert.equal(judge(q('m', { type: 'multi', answer: ['A', 'C'] }), ['C', 'A']), 'correct');
  assert.equal(judge(q('m', { type: 'multi', answer: ['A', 'C'] }), ['A']), 'incorrect');
  assert.equal(judge({ type: 'numerical', answer: { value: 12.5, tolerance: 0.1 } }, { value: '12.58' }), 'correct');
  assert.equal(judge({ type: 'numerical', answer: { value: 12.5, tolerance: 0 } }, { value: '12' }), 'incorrect');
  assert.equal(judge({ type: 'numerical', answer: { value: 3 } }, { value: '' }), 'unanswered');
});

test('descriptive answers are not auto-scored; dropped questions award marks', () => {
  const qs = { d: { id: 'd', type: 'descriptive', subjectId: 's' }, x: q('x', { keyStatus: 'dropped' }) };
  const t = { sections: [{ id: 's', name: 'S', questionIds: ['d', 'x'], marksPerQuestion: 2, negativeMarks: 0.5 }] };
  const r = evaluate(t, qs, { d: { answer: 'My essay' }, x: { answer: ['A'] } });
  assert.equal(r.pendingReview, 1); assert.equal(r.score, 2);
});

test('breakdowns by topic', () => {
  const qs = { a: q('a', { topicId: 't1' }), b: q('b', { topicId: 't2' }) };
  const t = { sections: [{ id: 's', name: 'S', questionIds: ['a', 'b'], marksPerQuestion: 2, negativeMarks: 0 }] };
  const r = evaluate(t, qs, { a: { answer: ['B'], timeMs: 30000 }, b: { answer: ['A'], timeMs: 10000 } });
  const t1 = r.byTopic.find(x => x.id === 't1');
  assert.equal(t1.accuracy, 100); assert.equal(r.byTopic.find(x => x.id === 't2').accuracy, 0);
  assert.equal(r.avgTimePerQuestionMs, 20000);
});

test('palette statuses', () => {
  assert.equal(paletteStatus(undefined), 'not-visited');
  assert.equal(paletteStatus({ visited: true }), 'not-answered');
  assert.equal(paletteStatus({ visited: true, answer: ['A'] }), 'answered');
  assert.equal(paletteStatus({ visited: true, marked: true }), 'marked');
  assert.equal(paletteStatus({ visited: true, marked: true, answer: ['A'] }), 'answered-marked');
});

test('questions without a verified key are ungraded, never marked wrong', () => {
  const qs = { a: q('a'), b: q('b', { answer: [], keyStatus: 'unverified' }), c: q('c', { answer: [] }) };
  const t = { sections: [{ id: 'p1', name: 'P1', questionIds: ['a', 'b', 'c'], marksPerQuestion: 2, negativeMarks: 0.5 }] };
  const r = evaluate(t, qs, { a: { answer: ['B'] }, b: { answer: ['A'] }, c: { answer: ['C'] } });
  assert.equal(judge(qs.b, ['A']), 'ungraded');
  assert.equal(r.ungraded, 2); assert.equal(r.incorrect, 0); assert.equal(r.correct, 1);
  assert.equal(r.score, 2); assert.equal(r.maxMarks, 2); assert.equal(r.percentage, 100);
  assert.equal(r.accuracy, 100);
});

test('attempt any N: only the first N answers count and max marks are capped', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const qs = Object.fromEntries(ids.map(i => [i, q(i)]));
  const t = { sections: [{ id: 'p1', name: 'P1', questionIds: ids, marksPerQuestion: 2, negativeMarks: 0, attemptLimit: 2 }] };
  // answers a (wrong), c (right), d (right) -> d is beyond the limit
  const r = evaluate(t, qs, { a: { answer: ['A'] }, c: { answer: ['B'] }, d: { answer: ['B'] } });
  assert.equal(r.rows.find(x => x.questionId === 'd').status, 'not-evaluated');
  assert.equal(r.score, 2); assert.equal(r.maxMarks, 4);
  assert.equal(r.correct, 1); assert.equal(r.incorrect, 1); assert.equal(r.notEvaluated, 1);
  // nothing answered: maximum is still the limit
  const r2 = evaluate(t, qs, {});
  assert.equal(r2.maxMarks, 4); assert.equal(r2.unanswered, 4);
});

test('attempt limit with a dropped question awards its marks within the limit', () => {
  const ids = ['a', 'b', 'c'];
  const qs = { a: q('a', { keyStatus: 'dropped', answer: [] }), b: q('b'), c: q('c') };
  const t = { sections: [{ id: 'p1', name: 'P1', questionIds: ids, marksPerQuestion: 2, negativeMarks: 0, attemptLimit: 2 }] };
  const r = evaluate(t, qs, { a: { answer: ['C'] }, b: { answer: ['B'] }, c: { answer: ['B'] } });
  assert.equal(r.score, 4); assert.equal(r.maxMarks, 4); assert.equal(r.notEvaluated, 1);
});
