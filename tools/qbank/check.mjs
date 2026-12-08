// Quality gate for authored Commerce questions (staging files).
//   node tools/qbank/check.mjs [dir-or-file ...]      default: tools/qbank/staging
// Every check here is a hard error unless marked "warning". Exit code 1 on any error.
//
// Staging file format: tools/qbank/staging/uNN/<topicId>.json = { "topicId": "...", "questions": [ ... ] }
// Question fields: see tools/qbank/AUTHORING.md
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { questionHash, normalizeText, similarity } from '../../js/utils.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const QUIET = process.argv.includes('--quiet');
const targets = args.length ? args.map(a => resolve(a)) : [resolve(process.env.QBANK_STAGING || join(root, 'tools/qbank/staging'))];

// ---- syllabus ---------------------------------------------------------------------------------
const syl = JSON.parse(readFileSync(join(root, 'data/syllabus/ugc-p2.json'), 'utf8')).subjects.find(s => s.id === 'ugc-p2-008');
const TOPICS = new Map();
for (const u of syl.units) for (const c of u.chapters) for (const t of c.topics) TOPICS.set(t.id, { ...t, unitId: u.id, chapterId: c.id, unitNo: u.number });

const TYPES = new Set(['mcq', 'assertion-reason', 'match', 'sequence']);
const FORMATS = new Set(['direct', 'statement', 'assertion-reason', 'match', 'sequence', 'numerical', 'case', 'application']);
const LEVELS = { easy: 'e', medium: 'm', hard: 'h' };
const AUTHORING = new Set(['concept-based', 'trend-based']);

// ---- collect files -----------------------------------------------------------------------------
const files = [];
const walk = p => { if (!existsSync(p)) return; const s = statSync(p); if (s.isDirectory()) readdirSync(p).sort().forEach(f => walk(join(p, f))); else if (p.endsWith('.json')) files.push(p); };
targets.forEach(walk);

const errors = [], warnings = [];
const E = (where, msg) => errors.push(`${where}: ${msg}`);
const W = (where, msg) => warnings.push(`${where}: ${msg}`);

// ---- numeric helpers ---------------------------------------------------------------------------
function evalExpr(expr) {
  if (typeof expr !== 'string' || !expr.trim()) throw new Error('empty expression');
  const cleaned = expr.replace(/Math\.(sqrt|pow|log|log10|exp|abs|round|floor|ceil|min|max|PI|E)/g, '');
  if (/[^0-9+\-*/().,\s%eE]/.test(cleaned)) throw new Error('only numbers, + - * / ( ) and Math.sqrt/pow/log/log10/exp/abs/round/floor/ceil/min/max are allowed');
  // eslint-disable-next-line no-new-func
  const v = Function(`"use strict"; return (${expr});`)();
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('did not evaluate to a finite number');
  return v;
}
function numbersIn(text) {
  const t = String(text).replace(/[\u2212\u2013\u2012]\s*(?=[₹\d.]|Rs)/g, '-').replace(/(-\s*)?(₹|Rs\.?|INR)\s*/gi, (m, neg) => (neg ? '-' : '')).replace(/(\d),(?=\d)/g, '$1');
  return [...t.matchAll(/-?\d+(?:\.(\d+))?/g)].map(m => ({ n: Number(m[0]), d: m[1] ? m[1].length : 0 }));
}
// An option value matches when it equals the computed value at the precision it is printed with
// (half a unit of its last decimal place), or within 0.01% for large rounded figures.
function close({ n, d }, v) { const tol = Math.max(0.5 * 10 ** -d + 1e-9, Math.abs(v) * 0.0001); return Math.abs(n - v) <= tol; }
// ×100 / ÷100 only when the option is a percentage ("12.5%" vs 0.125), never for plain figures.
// Signs matter (skewness −0.6 ≠ 0.6). A negative result may be printed as a positive figure only
// when the option says so in words ("Loss of ₹1,80,000", "adverse variance of ₹500").
const NEG_WORDS = /loss|deficit|negative|decrease|unfavourable|unfavorable|adverse|outflow|fall|decline/i;
const matchesValue = (optText, v) => {
  const pctOpt = /%|per\s?cent/i.test(optText);
  const vals = v < 0 && NEG_WORDS.test(optText) ? [v, -v] : [v];
  return numbersIn(optText).some(x => vals.some(w => close(x, w) || (pctOpt && (close(x, w * 100) || close(x, w / 100)))));
};
// Options that are essentially a single figure ("₹1,20,000", "12.5%", "3.4 years"): used for the
// "a second option also matches" test, so ratios like "1.5 : 1" vs "1 : 1.5" or "e > 1" are not misread.
const UNIT_WORDS = /\b(rs|inr|rupees?|years?|months?|days?|times|units?|crores?|lakhs?|per|cent|percent|approx(imately)?|nearly|about|p\.?a\.?|loss|profit|gain|of|kg|hours?)\b/gi;
const isFigure = t => numbersIn(t).length === 1 && String(t).replace(/₹|%|[\d.,\-\s]/g, '').replace(UNIT_WORDS, '').replace(/[^a-z]/gi, '').length <= 3;

// ---- existing questions for duplicate checks ----------------------------------------------------
const existing = new Map(); // hash -> id
const pyqTexts = [];
for (const f of readdirSync(join(root, 'data/question-bank')).filter(f => f.endsWith('.json'))) {
  const d = JSON.parse(readFileSync(join(root, 'data/question-bank', f), 'utf8'));
  for (const q of d.questions || []) if (!String(q.id).startsWith('c08-')) existing.set(questionHash(q), q.id);
}
for (const f of readdirSync(join(root, 'data/pyq/ugc')).filter(f => /p[23]-008\.json$/.test(f))) {
  for (const q of JSON.parse(readFileSync(join(root, 'data/pyq/ugc', f), 'utf8')).questions || []) { existing.set(questionHash(q), q.id); pyqTexts.push(q); }
}

// ---- validate -----------------------------------------------------------------------------------
const seenIds = new Map(), seenHash = new Map();
const byTopic = new Map();
let total = 0;
for (const file of files) {
  const rel = relative(root, file);
  let d;
  try { d = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { E(rel, 'invalid JSON: ' + e.message); continue; }
  const qs = Array.isArray(d) ? d : d.questions;
  if (!Array.isArray(qs)) { E(rel, 'expected { "topicId": "...", "questions": [ ... ] }'); continue; }
  for (const [i, q] of qs.entries()) {
    total++;
    const where = `${rel}#${i + 1} ${q?.id || '(no id)'}`;
    if (!q || typeof q !== 'object') { E(where, 'not an object'); continue; }
    const t = TOPICS.get(q.topicId);
    if (!t) { E(where, `unknown topicId ${q.topicId}`); continue; }
    if (d.topicId && d.topicId !== q.topicId) E(where, `topicId differs from the file's topicId ${d.topicId}`);
    if (q.examId !== 'ugc-net' || q.subjectId !== 'ugc-p2-008') E(where, 'examId must be "ugc-net" and subjectId "ugc-p2-008"');
    if (q.unitId !== t.unitId || q.chapterId !== t.chapterId) E(where, `unitId/chapterId must be ${t.unitId} / ${t.chapterId}`);
    const lv = LEVELS[q.difficulty];
    if (!lv) E(where, 'difficulty must be easy, medium or hard');
    const idRe = new RegExp(`^c08-${q.topicId.replace('ugc-p2-008-', '')}-${lv || '[emh]'}\\d{2,3}$`);
    if (!idRe.test(q.id)) E(where, `id must look like c08-${q.topicId.replace('ugc-p2-008-', '')}-${lv || 'e'}01`);
    if (seenIds.has(q.id)) E(where, `duplicate id (also ${seenIds.get(q.id)})`); else seenIds.set(q.id, rel);
    if (!TYPES.has(q.type)) E(where, `type must be one of ${[...TYPES].join(', ')}`);
    if (!FORMATS.has(q.format)) E(where, `format must be one of ${[...FORMATS].join(', ')}`);
    if (q.type === 'assertion-reason' && (q.format !== 'assertion-reason' || !/assertion/i.test(q.text) || !/reason/i.test(q.text))) E(where, 'assertion-reason questions need format "assertion-reason" and Assertion (A) / Reason (R) in the text');
    if (q.type === 'match' && (q.format !== 'match' || !/list\s*-?\s*i/i.test(q.text))) E(where, 'match questions need format "match" and List I / List II in the text');
    if (q.type === 'sequence' && q.format !== 'sequence') E(where, 'sequence questions need format "sequence"');
    if (typeof q.text !== 'string' || q.text.trim().length < 15) E(where, 'question text missing or too short');
    if (q.format === 'case' && (!q.passage || q.passage.length < 80)) E(where, 'case questions need a passage (the case) of at least 80 characters');
    if (!q.subtopic || typeof q.subtopic !== 'string') E(where, 'subtopic missing');
    // options and answer
    const opts = q.options || [];
    if (opts.length !== 4 || opts.map(o => o.id).join('') !== 'ABCD') E(where, 'exactly four options with ids A, B, C, D');
    const texts = opts.map(o => String(o.text ?? '').trim().toLowerCase().replace(/\s+/g, ' '));
    if (texts.some(x => !x)) E(where, 'empty option text');
    if (new Set(texts).size !== texts.length) E(where, 'two options have the same text');
    if (!Array.isArray(q.answer) || q.answer.length !== 1 || !'ABCD'.includes(q.answer[0])) { E(where, 'answer must be exactly one of ["A"], ["B"], ["C"], ["D"]'); continue; }
    const key = q.answer[0];
    // explanations
    if (typeof q.explanation !== 'string' || q.explanation.length < 60) E(where, 'explanation missing or shorter than 60 characters');
    const ww = q.whyWrong || {};
    for (const o of 'ABCD'.split('').filter(x => x !== key)) if (!ww[o] || String(ww[o]).length < 8) E(where, `whyWrong.${o} missing (explain why each wrong option is wrong)`);
    if (ww[key]) E(where, `whyWrong must not contain the correct option ${key}`);
    if (!q.concept || String(q.concept).length < 5) E(where, 'concept missing');
    if (!q.takeaway || String(q.takeaway).length < 15) E(where, 'takeaway missing');
    // source honesty
    const src = q.source || {};
    if (src.type !== 'ai-generated' || !AUTHORING.has(src.authoring)) E(where, 'source must be { "type": "ai-generated", "authoring": "concept-based" | "trend-based", ... }');
    if (/official|pyq|previous[- ]year|nta|ugc net (june|dec)/i.test(JSON.stringify(src)) || /\b(official|asked in) (paper|pyq)/i.test(q.text)) E(where, 'authored questions must never claim an official or previous-year source');
    if (q.verification !== 'unreviewed') E(where, 'verification must be "unreviewed" (pending expert review)');
    // numerical verification
    if (q.format === 'numerical') {
      if (!q.check?.expr) E(where, 'numerical questions need check.expr: an arithmetic expression that computes the correct answer');
      else {
        try {
          const v = evalExpr(q.check.expr);
          const keyText = opts.find(o => o.id === key)?.text || '';
          if (!matchesValue(keyText, v)) E(where, `check.expr = ${+v.toFixed(4)} but the correct option ${key} is "${keyText}"`);
          const also = opts.filter(o => o.id !== key && isFigure(o.text) && matchesValue(o.text, v)).map(o => o.id);
          if (also.length) E(where, `check.expr value ${+v.toFixed(4)} also matches option(s) ${also.join(', ')}: exactly one option may be correct`);
        } catch (e) { E(where, `check.expr failed: ${e.message}`); }
      }
    }
    // tax and law currency
    if (t.unitNo === 10 && q.format === 'numerical' && !/FY\s?20\d\d-\d\d|AY\s?20\d\d-\d\d|financial year 20\d\d|assessment year 20\d\d/i.test(q.text + ' ' + (q.passage || ''))) E(where, 'Unit 10 numerical questions must state the financial/assessment year in the question');
    if ((t.unitNo === 10 || t.unitNo === 9) && !q.lawAsOf) W(where, 'lawAsOf (date the legal position was checked) recommended for law and tax questions');
    // duplicates
    const h = questionHash(q);
    if (existing.has(h)) E(where, `duplicate of existing question ${existing.get(h)}`);
    if (seenHash.has(h)) E(where, `duplicate of ${seenHash.get(h)}`); else seenHash.set(h, q.id);
    if (!byTopic.has(q.topicId)) byTopic.set(q.topicId, []);
    byTopic.get(q.topicId).push(q);
  }
}

// near duplicates within each topic, and against official Commerce PYQs
for (const [tid, qs] of byTopic) {
  for (let i = 0; i < qs.length; i++) {
    const a = (qs[i].passage || '') + ' ' + qs[i].text;
    for (let j = i + 1; j < qs.length; j++) {
      const s = similarity(a, (qs[j].passage || '') + ' ' + qs[j].text);
      if (s >= 0.8) E(qs[j].id, `near-duplicate of ${qs[i].id} (similarity ${s.toFixed(2)}): rewrite it to test something different`);
    }
    for (const p of pyqTexts) { const s = similarity(qs[i].text, p.text); if (s >= 0.75) E(qs[i].id, `too close to official question ${p.id} (similarity ${s.toFixed(2)}); do not reproduce official questions as authored ones`); }
  }
  // balance warnings
  const keys = qs.map(q => q.answer?.[0]); const most = Math.max(...'ABCD'.split('').map(k => keys.filter(x => x === k).length));
  if (qs.length >= 12 && most / qs.length > 0.4) W(tid, `answer keys unbalanced (${most}/${qs.length} share one letter)`);
  const longest = qs.filter(q => { const L = (q.options || []).map(o => String(o.text).length); const k = 'ABCD'.indexOf(q.answer?.[0]); return L[k] === Math.max(...L) && L.filter(x => x === L[k]).length === 1; }).length;
  if (qs.length >= 12 && longest / qs.length > 0.5) W(tid, `the correct option is the longest in ${longest}/${qs.length} questions (a give-away)`);
}

// ---- report -------------------------------------------------------------------------------------
const lvCount = qs => ({ e: qs.filter(q => q.difficulty === 'easy').length, m: qs.filter(q => q.difficulty === 'medium').length, h: qs.filter(q => q.difficulty === 'hard').length });
if (!QUIET) {
  const units = new Map();
  for (const [tid, qs] of byTopic) { const u = TOPICS.get(tid).unitNo; if (!units.has(u)) units.set(u, []); units.get(u).push([tid, qs]); }
  for (const [u, list] of [...units].sort((a, b) => a[0] - b[0])) {
    const all = list.flatMap(x => x[1]); const c = lvCount(all);
    console.log(`Unit ${u}: ${all.length} questions (easy ${c.e} / medium ${c.m} / hard ${c.h}) across ${list.length} topics`);
    for (const [tid, qs] of list.sort()) { const k = lvCount(qs); const fm = {}; qs.forEach(q => { fm[q.format] = (fm[q.format] || 0) + 1; }); console.log(`  ${tid.replace('ugc-p2-008-', '')} ${String(qs.length).padStart(3)}  e${k.e} m${k.m} h${k.h}  ${Object.entries(fm).map(([f, n]) => f + ':' + n).join(' ')}`); }
  }
}
console.log(`\nChecked ${total} questions in ${files.length} files: ${errors.length} errors, ${warnings.length} warnings.`);
if (warnings.length && !QUIET) console.log('Warnings:\n- ' + warnings.slice(0, 40).join('\n- ') + (warnings.length > 40 ? `\n- … ${warnings.length - 40} more` : ''));
if (errors.length) { console.log('ERRORS:\n- ' + errors.slice(0, 80).join('\n- ') + (errors.length > 80 ? `\n- … ${errors.length - 80} more` : '')); process.exit(1); }
