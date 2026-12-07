// Weak-area detection. Deterministic, transparent and rule-based — not machine learning.
// Inputs are graded answer rows from completed tests: { questionId, status, difficulty,
// timeMs, at, subjectId, unitId, chapterId, topicId, type }.

export const THRESHOLDS = {
  minSample: 5,          // fewer graded answers than this → "too few attempts", no label
  halfLifeDays: 21,      // recency weighting: an answer 21 days old counts half
  levels: [              // applied to the mastery score (0–100)
    { min: 85, level: 'excellent' },
    { min: 70, level: 'strong' },
    { min: 55, level: 'average' },
    { min: 40, level: 'needs-improvement' },
    { min: -Infinity, level: 'critical' },
  ],
  expected: { easy: 0.8, medium: 0.6, hard: 0.4, unrated: 0.6 },
  slowFactor: 1.5,
};

/** Wilson score lower bound — penalises accuracy measured on small samples. */
export function wilsonLower(correct, n, z = 1.64) {
  if (!n) return 0;
  const p = correct / n;
  const den = 1 + (z * z) / n;
  const centre = p + (z * z) / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n);
  return Math.max(0, (centre - margin) / den);
}

export function confidenceOf(n) {
  if (n >= 20) return 'high';
  if (n >= 10) return 'medium';
  if (n >= THRESHOLDS.minSample) return 'low';
  return 'insufficient';
}

/**
 * Builds statistics for every entity at one level ('subject' | 'unit' | 'chapter' | 'topic' | 'type').
 * `now` is injectable for tests.
 */
export function analyseLevel(rows, level, { now = Date.now(), overallAvgTimeMs = null } = {}) {
  const key = { subject: 'subjectId', unit: 'unitId', chapter: 'chapterId', topic: 'topicId', type: 'type' }[level];
  const groups = new Map();
  for (const r of rows) {
    const k = r[key];
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const graded = rows.filter(r => r.status === 'correct' || r.status === 'incorrect');
  const avgTime = overallAvgTimeMs ?? (graded.length ? graded.reduce((s, r) => s + (r.timeMs || 0), 0) / graded.length : 0);
  const out = [];
  for (const [id, list] of groups) out.push(analyseEntity(id, level, list, { now, avgTime }));
  return out;
}

export function analyseEntity(id, level, list, { now = Date.now(), avgTime = 0 } = {}) {
  const graded = list.filter(r => r.status === 'correct' || r.status === 'incorrect').sort((a, b) => a.at - b.at);
  const skipped = list.filter(r => r.status === 'unanswered').length;
  const n = graded.length;
  const correct = graded.filter(r => r.status === 'correct').length;
  const incorrect = n - correct;
  const accuracy = n ? (correct / n) * 100 : null;

  // recency-weighted accuracy
  let wSum = 0, wCorrect = 0, expSum = 0;
  for (const r of graded) {
    const ageDays = Math.max(0, (now - r.at) / 86400000);
    const w = Math.pow(0.5, ageDays / THRESHOLDS.halfLifeDays);
    wSum += w; if (r.status === 'correct') wCorrect += w;
    expSum += THRESHOLDS.expected[r.difficulty] ?? THRESHOLDS.expected.unrated;
  }
  const weightedAcc = wSum ? (wCorrect / wSum) * 100 : null;
  const expectedAcc = n ? (expSum / n) * 100 : null;
  const lower = wilsonLower(correct, n) * 100;

  // repeated mistakes: same question answered wrongly more than once
  const wrongByQ = new Map();
  for (const r of graded) if (r.status === 'incorrect') wrongByQ.set(r.questionId, (wrongByQ.get(r.questionId) || 0) + 1);
  const repeatedMistakes = [...wrongByQ.values()].filter(c => c > 1).length;

  // trend: earlier half vs later half
  let trend = null;
  if (n >= 8) {
    const half = Math.floor(n / 2);
    const a = graded.slice(0, half), b = graded.slice(half);
    const accA = a.filter(r => r.status === 'correct').length / a.length;
    const accB = b.filter(r => r.status === 'correct').length / b.length;
    const d = (accB - accA) * 100;
    trend = { delta: Math.round(d), direction: d > 8 ? 'improving' : d < -8 ? 'declining' : 'steady' };
  }

  const avgTimeMs = n ? graded.reduce((s, r) => s + (r.timeMs || 0), 0) / n : 0;
  const slow = avgTime > 0 && n >= THRESHOLDS.minSample && avgTimeMs > avgTime * THRESHOLDS.slowFactor;

  // mastery: blend of recency-weighted accuracy and the small-sample lower bound,
  // minus penalties for repeated mistakes
  let mastery = null;
  if (n) {
    mastery = 0.6 * weightedAcc + 0.4 * lower - Math.min(10, repeatedMistakes * 3);
    mastery = Math.max(0, Math.min(100, mastery));
  }
  const confidence = confidenceOf(n);
  let classification = 'not-assessed';
  if (n > 0 && confidence === 'insufficient') classification = 'insufficient';
  else if (n > 0) classification = THRESHOLDS.levels.find(l => mastery >= l.min).level;

  const reasons = [];
  if (n === 0) reasons.push('No graded answers yet — this area has not been assessed.');
  else {
    reasons.push(`${correct} of ${n} graded answers correct (${Math.round(accuracy)}% accuracy).`);
    if (confidence === 'insufficient') reasons.push(`Only ${n} graded answer${n > 1 ? 's' : ''}; at least ${THRESHOLDS.minSample} are needed before a strength or weakness is assigned.`);
    if (weightedAcc != null && Math.abs(weightedAcc - accuracy) >= 8) reasons.push(`Recent answers weigh more: recency-weighted accuracy is ${Math.round(weightedAcc)}%.`);
    if (expectedAcc != null && accuracy != null && accuracy < expectedAcc - 10) reasons.push(`Below the level expected for the difficulty mix of these questions (about ${Math.round(expectedAcc)}%).`);
    if (repeatedMistakes) reasons.push(`${repeatedMistakes} question${repeatedMistakes > 1 ? 's were' : ' was'} answered wrongly more than once.`);
    if (slow) reasons.push(`Slow: about ${Math.round(avgTimeMs / 1000)}s per question against your overall ${Math.round(avgTime / 1000)}s.`);
    if (skipped && skipped >= n / 2) reasons.push(`${skipped} question${skipped > 1 ? 's' : ''} left unanswered here — possible avoidance or time pressure.`);
    if (trend && trend.direction !== 'steady') reasons.push(`Trend ${trend.direction} (${trend.delta > 0 ? '+' : ''}${trend.delta} points between earlier and recent answers).`);
  }

  return {
    id, level, attempts: n, correct, incorrect, skipped, accuracy, weightedAccuracy: weightedAcc, expectedAccuracy: expectedAcc,
    lowerBound: lower, mastery, classification, confidence, repeatedMistakes, avgTimeMs, slow, trend, reasons,
    lastAt: graded.length ? graded[graded.length - 1].at : null,
  };
}

export function isWeak(e) { return e.classification === 'critical' || e.classification === 'needs-improvement'; }

/** Suggested practice size: more questions when weaker and when evidence is thin. */
export function recommendedPracticeSize(e) {
  if (!e.attempts) return 15;
  const base = e.classification === 'critical' ? 30 : e.classification === 'needs-improvement' ? 20 : 15;
  return e.confidence === 'low' ? base + 5 : base;
}
