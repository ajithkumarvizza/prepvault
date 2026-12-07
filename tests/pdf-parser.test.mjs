import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuestions, parseAnswerKey, applyKey, suggestTopic } from '../js/pdf-importer.js';

const sample = `Page 1 of 3
1. Which of the following is a teaching aid?
(1) Blackboard
(2) Syllabus
(3) Timetable
(4) Attendance register
2. The full form of MOOC is (1) Massive Open Online Course (2) Mass Online Open Course (3) Massive Online Open Classes (4) Main Open Online Course
3. Match List I with List II
List I List II
A. Pratyaksha I. Perception
B. Anumana II. Inference
(A) A-I, B-II
(B) A-II, B-I
(C) A-I, B-I
(D) A-II, B-II
5. A question after a gap
(a) one
(b) two
(c) three
(d) four`;

test('detects numbered questions, line and inline options', () => {
  const { questions, issues } = parseQuestions(sample);
  assert.equal(questions.length, 3, 'Q5 must not be accepted after a gap (Q4 missing)');
  assert.equal(questions[0].options.length, 4);
  assert.equal(questions[0].options[0].text, 'Blackboard');
  assert.equal(questions[1].options.length, 4);
  assert.match(questions[1].text, /full form of MOOC/);
  assert.equal(questions[1].options[0].text, 'Massive Open Online Course');
  assert.equal(questions[2].type, 'match');
  assert.ok(questions[2].flags.some(f => /Match/.test(f)));
  assert.deepEqual(issues, []);
});

test('answer keys in several formats, including dropped questions', () => {
  const k = parseAnswerKey('1. (1)  2-A\nQ3: a\n4 dropped');
  assert.equal(k.key.get(1), 'A'); assert.equal(k.key.get(2), 'A'); assert.equal(k.key.get(3), 'A');
  assert.ok(k.dropped.has(4));
  const { questions } = parseQuestions(sample);
  const problems = applyKey(questions, k);
  assert.deepEqual(questions.map(q => q.answer), [['A'], ['A'], ['A']]);
  assert.deepEqual(problems, []);
});

test('expected count mismatch is reported', () => {
  const { issues } = parseQuestions(sample, { expectedCount: 50 });
  assert.ok(issues.some(i => /should have 50/.test(i)));
});

test('topic suggestion by keyword overlap', () => {
  const topics = [{ id: 't1', name: 'Pramanas (means of knowledge)', subtopics: ['Pratyaksha', 'Anumana'] }, { id: 't2', name: 'Number series', subtopics: [] }];
  assert.equal(suggestTopic('Which pramana is Pratyaksha?', topics).topic.id, 't1');
  assert.equal(suggestTopic('Unrelated words here', topics), null);
});
