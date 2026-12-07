// Lightweight app state: the student profile (stored in IndexedDB appSettings) and
// UI preferences (small, non-personal, in localStorage).
import { getSetting, setSetting } from './database.js';

let profileCache = null;
const subs = new Set();

export async function getProfile() {
  if (!profileCache) profileCache = await getSetting('profile', null);
  return profileCache;
}
export async function saveProfile(patch) {
  const cur = (await getProfile()) || {};
  profileCache = { ...cur, ...patch, updatedAt: Date.now() };
  await setSetting('profile', profileCache);
  subs.forEach(fn => fn(profileCache));
  return profileCache;
}
export function clearProfileCache() { profileCache = null; }
export function onProfile(fn) { subs.add(fn); return () => subs.delete(fn); }

export async function activeExam() {
  const p = await getProfile();
  return p?.activeExam || 'ugc-net';
}

export const EXAM_META = {
  'ugc-net': { id: 'ugc-net', name: 'UGC NET', tone: 'teal', icon: 'graduation-cap', home: '#/ugc-net' },
  'rbi-grade-b': { id: 'rbi-grade-b', name: 'RBI Grade B', tone: 'purple', icon: 'landmark', home: '#/rbi' },
};

export function getUi() {
  try { return JSON.parse(localStorage.getItem('pv.ui') || '{}'); } catch { return {}; }
}
export function setUi(patch) {
  const next = { ...getUi(), ...patch };
  localStorage.setItem('pv.ui', JSON.stringify(next));
  applyUi(next);
  return next;
}
export function applyUi(p = getUi()) {
  const root = document.documentElement;
  let theme = p.theme || 'system';
  if (theme === 'system') theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  root.dataset.theme = theme;
  if (p.accent && p.accent !== 'teal') root.dataset.accent = p.accent; else delete root.dataset.accent;
  if (p.density === 'compact') root.dataset.density = 'compact'; else delete root.dataset.density;
  if (p.motion === 'reduced') root.dataset.motion = 'reduced'; else delete root.dataset.motion;
  root.style.setProperty('--reading-scale', p.readingScale || 1);
}
