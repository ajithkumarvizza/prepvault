// User Guide content index: the 24 guide sections in reading order, grouped for navigation.
import { CORE_SECTIONS, FAQ_SECTION } from './sections-core.js';
import { REVISE_SECTIONS } from './sections-revise.js';

export const GROUPS = [
  { id: 'start', label: 'Start here' },
  { id: 'learn', label: 'Learn' },
  { id: 'practice', label: 'Practise & test' },
  { id: 'analyse', label: 'Analyse' },
  { id: 'revise', label: 'Revise & plan' },
  { id: 'data', label: 'Data & settings' },
  { id: 'help', label: 'Help' },
];

export const CHAPTERS = [...CORE_SECTIONS, ...REVISE_SECTIONS, FAQ_SECTION].sort((a, b) => a.n - b.n);

const byId = new Map(CHAPTERS.map(c => [c.id, c]));
export const chapterById = id => byId.get(id);

/** Short help for a guide section (used by the contextual help dialog): summary plus the first part. */
export function quickHelp(id) {
  const [cid, pid] = String(id).split('/');
  const c = byId.get(cid);
  if (!c) return null;
  const part = (pid && c.parts.find(p => p.id === pid)) || c.parts[0];
  return { chapter: c, part };
}
