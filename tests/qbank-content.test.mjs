// The shipped Commerce question bank must pass the same quality gate as the authoring stage:
// structure, exactly one correct option, explanations for every option, recomputed numerical
// answers, honest source labels, no official-source claims and no duplicates.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = readdirSync(join(root, 'data/question-bank')).filter(f => /^commerce-u\d\d\.json$/.test(f)).map(f => join(root, 'data/question-bank', f));

test('shipped Commerce question files pass the quality gate', () => {
  if (!files.length) return;
  const out = execFileSync(process.execPath, [join(root, 'tools/qbank/check.mjs'), '--quiet', ...files], { encoding: 'utf8' });
  assert.match(out, / 0 errors/);
});

test('authored questions are never labelled official and stay pending review', () => {
  for (const f of files) for (const q of JSON.parse(readFileSync(f, 'utf8')).questions) {
    assert.equal(q.source.type, 'ai-generated', q.id);
    assert.equal(q.verification, 'unreviewed', q.id);
  }
});

test('coverage report matches the shipped files', () => {
  if (!files.length) return;
  const cov = JSON.parse(readFileSync(join(root, 'data/question-bank/coverage-ugc-p2-008.json'), 'utf8'));
  const total = files.reduce((n, f) => n + JSON.parse(readFileSync(f, 'utf8')).questions.length, 0);
  assert.equal(cov.total, total);
  assert.ok(cov.full <= cov.topics);
});
