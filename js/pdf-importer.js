// PDF → questions pipeline. Text extraction uses the bundled PDF.js (runs locally; the file
// never leaves the device). Parsing is heuristic: every result goes through human review.

const OPT_MAP = { 1: 'A', 2: 'B', 3: 'C', 4: 'D', 5: 'E', a: 'A', b: 'B', c: 'C', d: 'D', e: 'E', A: 'A', B: 'B', C: 'C', D: 'D', E: 'E' };

let pdfjs = null;
async function loadPdfJs() {
  if (!pdfjs) {
    pdfjs = await import('../assets/vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('../assets/vendor/pdf.worker.min.mjs', import.meta.url).href;
  }
  return pdfjs;
}

/** Extracts text lines per page. Returns { pages:[{n, lines:[], chars}], scannedPages:[n], meta }. */
export async function extractPdf(arrayBuffer, onProgress = () => {}) {
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: arrayBuffer, isEvalSupported: false, disableFontFace: true }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const tc = await page.getTextContent();
    // group items into lines by their y coordinate
    const rows = new Map();
    for (const it of tc.items) {
      if (!it.str) continue;
      const y = Math.round(it.transform[5] / 3) * 3;
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push({ x: it.transform[4], s: it.str });
    }
    const lines = [...rows.entries()].sort((a, b) => b[0] - a[0])
      .map(([, items]) => items.sort((a, b) => a.x - b.x).map(i => i.s).join(' ').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    pages.push({ n, lines, chars: lines.join('').length });
    onProgress(n, doc.numPages);
  }
  const meta = await doc.getMetadata().catch(() => ({}));
  return { pages, scannedPages: pages.filter(p => p.chars < 40).map(p => p.n), numPages: doc.numPages, info: meta?.info || {} };
}

/** Renders a page to a canvas (for the side-by-side review viewer). */
export async function renderPage(arrayBuffer, n, canvas, scale = 1.3) {
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: arrayBuffer.slice(0), isEvalSupported: false }).promise;
  const page = await doc.getPage(Math.min(n, doc.numPages));
  const vp = page.getViewport({ scale });
  canvas.width = vp.width; canvas.height = vp.height;
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
  return doc.numPages;
}

const Q_START = /^\s*(?:Q(?:uestion)?\s*\.?\s*(?:No\.?)?\s*)?(\d{1,3})\s*[.):]\s*(.*)$/i;
const OPT_LINE = /^\s*\(?\s*([1-5]|[A-Ea-e])\s*[).]\s+(.+)$/;
const INLINE_OPTS = /\(\s*([1-5A-Ea-e])\s*\)\s*/g;

/**
 * Parses plain text (one string, lines separated by \n) into candidate questions.
 * Returns { questions, issues } where each question has flags for review.
 */
export function parseQuestions(text, { expectedCount = null } = {}) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^page \d+( of \d+)?$/i.test(l));
  const questions = [];
  let cur = null; let lastNum = 0;
  const flush = () => { if (cur) questions.push(finalise(cur)); cur = null; };
  for (const line of lines) {
    const q = line.match(Q_START);
    // a new question must continue the numbering (prevents "2. " inside options being read as a question)
    if (q && Number(q[1]) === lastNum + 1 && !(cur && cur.options.length && cur.options.length < 2)) {
      flush(); lastNum = Number(q[1]);
      cur = { number: lastNum, textLines: [q[2]], options: [], raw: [line] };
      splitInline(cur, q[2], true);
      continue;
    }
    if (!cur) continue;
    cur.raw.push(line);
    const o = line.match(OPT_LINE);
    if (o && (cur.options.length || cur.textLines.join(' ').length > 3)) {
      const id = OPT_MAP[o[1]];
      if (id && !cur.options.some(x => x.id === id)) { cur.options.push({ id, text: o[2].trim() }); splitInline(cur, o[2], false); continue; }
    }
    if (countInline(line) >= 2) { splitInline(cur, line, cur.options.length === 0, true); continue; }
    if (cur.options.length) cur.options[cur.options.length - 1].text += ' ' + line;
    else cur.textLines.push(line);
  }
  flush();
  const issues = [];
  const nums = questions.map(q => q.number);
  for (let i = 1; i <= Math.max(0, ...nums); i++) if (!nums.includes(i)) issues.push(`Question ${i} was not detected.`);
  if (expectedCount && questions.length !== expectedCount) issues.push(`Detected ${questions.length} questions; the paper should have ${expectedCount}.`);
  return { questions, issues };
}

function countInline(s) { return (s.match(INLINE_OPTS) || []).length; }
/** Handles "(1) foo (2) bar (3) baz (4) qux" on a single line. */
function splitInline(cur, s, isStem, force = false) {
  if (!force && countInline(s) < 2) return;
  const parts = s.split(INLINE_OPTS);
  // parts: [before, id1, text1, id2, text2, ...]
  if (isStem) cur.textLines[cur.textLines.length - 1] = parts[0].trim();
  else if (cur.options.length) cur.options[cur.options.length - 1].text = parts[0].trim() || cur.options[cur.options.length - 1].text;
  for (let i = 1; i < parts.length; i += 2) {
    const id = OPT_MAP[parts[i]];
    if (id && !cur.options.some(x => x.id === id)) cur.options.push({ id, text: (parts[i + 1] || '').trim() });
  }
}

function finalise(c) {
  const text = c.textLines.join('\n').trim();
  const flags = [];
  if (c.options.length < 4) flags.push(`Only ${c.options.length} option${c.options.length === 1 ? '' : 's'} detected`);
  if (!text) flags.push('Empty question text');
  if (/(table|figure|diagram|graph|chart|following data)/i.test(text)) flags.push('May reference a table or diagram — check the PDF page');
  if (/[∑∫√π≤≥≠±×÷^]|\b\d+\s*\/\s*\d+\b/.test(text + c.options.map(o => o.text).join(' '))) flags.push('Contains mathematical notation — verify symbols');
  if (/List\s*-?\s*I\b/i.test(text)) flags.push('Match-the-following — confirm both lists');
  if (/[�]/.test(text)) flags.push('Unreadable characters (font encoding) — retype');
  const type = /List\s*-?\s*I\b/i.test(text) ? 'match' : /Assertion\s*\(A\)/i.test(text) ? 'assertion-reason' : /correct sequence|correct order|arrange/i.test(text) ? 'sequence' : 'mcq';
  return { number: c.number, text, options: c.options, type, flags, raw: c.raw.join('\n'), answer: null };
}

/** Parses an answer key from text such as "1. (3)  2-B  Q3: c" or a two-column table. */
export function parseAnswerKey(text) {
  const key = new Map();
  const re = /(?:^|[\s,;|])Q?\.?\s*(\d{1,3})\s*(?:[-.:)=]|\s)\s*\(?\s*([1-5A-Ea-e])\s*\)?(?=$|[\s,;|])/gm;
  let m;
  while ((m = re.exec(text))) { const n = Number(m[1]); if (!key.has(n)) key.set(n, OPT_MAP[m[2]]); }
  // keys marked as dropped / bonus
  const dropped = new Set();
  const dre = /(\d{1,3})\s*[-.:)]?\s*(?:drop(?:ped)?|bonus|deleted|all)/gi;
  while ((m = dre.exec(text))) dropped.add(Number(m[1]));
  return { key, dropped };
}

export function applyKey(questions, { key, dropped }) {
  const problems = [];
  for (const q of questions) {
    if (dropped.has(q.number)) { q.keyStatus = 'dropped'; q.answer = []; continue; }
    const k = key.get(q.number);
    if (!k) { problems.push(`No answer key for question ${q.number}.`); continue; }
    if (!q.options.some(o => o.id === k)) problems.push(`Key for question ${q.number} is "${k}" but that option was not detected.`);
    q.answer = [k];
  }
  for (const n of key.keys()) if (!questions.some(q => q.number === n)) problems.push(`Answer key has question ${n}, which was not detected in the paper.`);
  return problems;
}

/** Suggests a topic by keyword overlap with topic names, subtopics and note key points. */
export function suggestTopic(text, topics, materialsByTopic = new Map()) {
  const words = new Set(String(text).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 3));
  let best = null; let bestScore = 0;
  for (const t of topics) {
    const m = materialsByTopic.get(t.id);
    const hay = `${t.name} ${(t.subtopics || []).join(' ')} ${m ? (m.keyPoints || []).join(' ') + ' ' + (m.definitions || []).map(d => d.term).join(' ') : ''}`.toLowerCase();
    let s = 0; for (const w of words) if (hay.includes(w)) s += hay.includes(' ' + w + ' ') ? 2 : 1;
    if (s > bestScore) { bestScore = s; best = t; }
  }
  return bestScore >= 2 ? { topic: best, score: bestScore } : null;
}
