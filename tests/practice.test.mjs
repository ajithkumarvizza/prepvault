import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allocate, stableOrder, practiceTestId, levelOf, eligible, levelRecommendations, TESTS_PER_LEVEL } from '../js/practice-engine.js';

const ids = n => Array.from({ length: n }, (_, i) => 'q' + i);

test('ten tests, no question in two tests, deterministic', () => {
  const a = allocate(ids(120), new Map(), 10);
  assert.equal(a.length, TESTS_PER_LEVEL);
  const all = a.flatMap(t => t.questionIds);
  assert.equal(all.length, 100); assert.equal(new Set(all).size, 100);
  assert.deepEqual(allocate([...ids(120)].reverse(), new Map(), 10), a); // input order does not matter
});

test('insufficient bank: gaps are reported, never padded', () => {
  const a = allocate(ids(25), new Map(), 10);
  assert.equal(a.filter(t => t.questionIds).length, 2);
  assert.equal(a[2].questionIds, null); assert.equal(a[2].shortBy, 5);
  assert.equal(a[3].shortBy, 10);
  assert.equal(new Set(a.flatMap(t => t.questionIds || [])).size, 20);
});

test('frozen tests keep their questions and others never reuse them', () => {
  const frozen = new Map([[3, ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8', 'q9', 'q10']]]);
  const a = allocate(ids(40), frozen, 10);
  assert.deepEqual(a[2].questionIds, frozen.get(3));
  const used = a.flatMap(t => t.questionIds || []);
  assert.equal(new Set(used).size, used.length);
  assert.equal(a.filter(t => t.questionIds).length, 4);
});

test('ids, levels and eligibility', () => {
  assert.equal(practiceTestId('ugc-p1-u01-c01-t01', 'beginner', 6), 'pt-ugc-p1-u01-c01-t01-beginner-06');
  assert.equal(levelOf('easy'), 'beginner'); assert.equal(levelOf('hard'), 'high'); assert.equal(levelOf(null), null);
  assert.equal(eligible({ type: 'mcq', difficulty: 'easy', answer: ['A'] }), true);
  assert.equal(eligible({ type: 'mcq', difficulty: 'easy', answer: [], keyStatus: 'unverified' }), false);
  assert.equal(eligible({ type: 'mcq', difficulty: 'easy', answer: ['A'], verification: 'rejected' }), false);
  assert.deepEqual(stableOrder(['b', 'a']), stableOrder(['a', 'b']));
});

test('recommendations suggest an order from results, never lock', () => {
  const t = (n, acc, status = acc == null ? 'not-started' : 'completed') => ({ number: n, status, latest: acc == null ? null : { accuracy: acc } });
  const lv = (accs) => ({ tests: Array.from({ length: 10 }, (_, i) => t(i + 1, accs[i] ?? null)) });
  const recs = levelRecommendations({ scope: { id: 's' }, levels: { beginner: lv([40, 50, 45, 55, 50]), moderate: lv([]), high: lv([]) } });
  assert.match(recs[0].text, /Complete Beginner Test 06 before Moderate Test 01/);
  const up = levelRecommendations({ scope: { id: 's' }, levels: { beginner: lv([80, 90]), moderate: lv([]), high: lv([]) } });
  assert.match(up[0].text, /Moderate Test 01/);
});
