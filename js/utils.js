// Pure helpers (no DOM access) — safe to unit test.

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Tagged template that escapes interpolations unless wrapped with raw(). */
export function html(strings, ...values) {
  let out = '';
  strings.forEach((s, i) => {
    out += s;
    if (i < values.length) out += renderValue(values[i]);
  });
  return new SafeHtml(out);
}
class SafeHtml { constructor(s) { this.s = s; } toString() { return this.s; } }
export function raw(s) { return new SafeHtml(String(s ?? '')); }
function renderValue(v) {
  if (v == null || v === false) return '';
  if (v instanceof SafeHtml) return v.s;
  if (Array.isArray(v)) return v.map(renderValue).join('');
  return esc(v);
}

export const round = (n, d = 1) => { const f = 10 ** d; return Math.round((Number(n) || 0) * f) / f; };
export const pct = (num, den, d = 1) => (den ? round((num / den) * 100, d) : 0);
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const sum = arr => arr.reduce((a, b) => a + (Number(b) || 0), 0);
export const avg = arr => (arr.length ? sum(arr) / arr.length : 0);

export function fmtNum(n, d = 0) {
  if (n == null || Number.isNaN(n)) return '—';
  return Number(n).toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: 0 });
}
export function fmtMarks(n) {
  if (n == null) return '—';
  const r = Math.round(n * 100) / 100;
  return Number.isInteger(r) ? String(r) : r.toFixed(2);
}
export function fmtDuration(ms) {
  if (!ms || ms < 0) return '0m';
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${sec ? sec + 's' : ''}`.trim();
  return `${sec}s`;
}
export function fmtClock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const p = n => String(n).padStart(2, '0');
  return h ? `${p(h)}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
}
export function fmtDate(ts, opts = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!ts) return '—';
  return new Date(ts).toLocaleDateString('en-IN', opts);
}
export function fmtDateTime(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
export function relTime(ts) {
  if (!ts) return '—';
  const diff = Date.now() - ts;
  const m = Math.round(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d > 1 ? 's' : ''} ago`;
  return fmtDate(ts);
}

/** Local calendar date key YYYY-MM-DD (not UTC, so streaks follow the student's day). */
export function dayKey(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function addDays(ts, n) { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); }
export function startOfDay(ts = Date.now()) { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); }
export function daysBetween(a, b) { return Math.round((startOfDay(b) - startOfDay(a)) / 86400000); }
export function monthKey(ts = Date.now()) { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }

export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export function groupBy(arr, fn) {
  const m = new Map();
  for (const x of arr) { const k = fn(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return m;
}
export function uniq(arr) { return [...new Set(arr)]; }

/** Normalise question text for duplicate detection. */
export function normalizeText(s) {
  return String(s || '').toLowerCase().replace(/<[^>]+>/g, ' ').replace(/[^a-z0-9ऀ-ॿ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
/** Stable 32-bit FNV-1a hash (hex) for dedupe keys. */
export function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
export function questionHash(q) {
  const opts = (q.options || []).map(o => normalizeText(o.text)).join('|');
  return hash32(normalizeText(q.passage || '') + '#' + normalizeText(q.text) + '#' + opts);
}
/** Jaccard similarity on word sets — used to flag near-duplicates during import. */
export function similarity(a, b) {
  const A = new Set(normalizeText(a).split(' ')), B = new Set(normalizeText(b).split(' '));
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

export function debounce(fn, ms = 250) {
  let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}
export function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCsv(rows, headers) {
  const lines = [headers.map(h => csvEscape(h.label)).join(',')];
  for (const r of rows) lines.push(headers.map(h => csvEscape(typeof h.value === 'function' ? h.value(r) : r[h.key])).join(','));
  return lines.join('\r\n');
}
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function bytes(n) {
  if (n == null) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v < 10 && i ? 1 : 0)} ${u[i]}`;
}
export const SOURCE_LABELS = {
  'official-original': 'Official original question',
  'official-key-verified': 'Official answer-key verified',
  'memory-based': 'Memory-based (reconstructed)',
  'practice': 'Independently authored practice',
  'ai-generated': 'AI-generated practice',
  'ai-authored': 'AI-authored notes',
  'user': 'Your own content',
};
export const SOURCE_TONE = {
  'official-original': 'success', 'official-key-verified': 'success', 'memory-based': 'warning', 'practice': 'info', 'ai-generated': 'insight', 'ai-authored': 'insight', 'user': 'info',
};
