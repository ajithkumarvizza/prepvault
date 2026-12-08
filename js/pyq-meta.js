// Shared vocabulary for previous-year paper records: one place decides what a status means,
// so the library, the paper page and the import-management page never disagree.

/** Lifecycle status of a paper record, derived only from what the record says. */
export const STATUS = {
  'not-researched': { tone: '', label: 'Not researched', order: 7 },
  'research-completed': { tone: '', label: 'Research completed', order: 6 },
  'source-available': { tone: 'info', label: 'Official source available', order: 3 },
  'imported': { tone: 'warning', label: 'Imported', order: 2 },
  'verification-pending': { tone: 'warning', label: 'Imported · verification pending', order: 1 },
  'verified': { tone: 'success', label: 'Text verified against PDF', order: 0 },
  'partially-available': { tone: 'warning', label: 'Partially available', order: 4 },
  'import-incomplete': { tone: 'danger', label: 'Import incomplete', order: 5 },
  'failed': { tone: 'danger', label: 'Import failed', order: 5 },
  'not-publicly-available': { tone: '', label: 'Not publicly available', order: 8 },
};

export function statusOf(p) {
  const n = (p.questionIds || []).length;
  if (n) {
    if (p.verificationStatus === 'verified' || p.verificationStatus === 'verified-by-user') return 'verified';
    if (p.verificationStatus === 'verification-pending' || p.verificationStatus === 'unreviewed' || p.verificationStatus === 'not-verified') return 'verification-pending';
    return 'imported';
  }
  if (p.importStatus === 'parse-incomplete') return 'import-incomplete';
  if (p.importStatus === 'failed') return 'failed';
  if (p.importStatus === 'not-publicly-available' || p.availability === 'official-paper-not-available' || p.availability === 'not-permanently-public') return 'not-publicly-available';
  if (p.importStatus === 'source-available' || p.availability === 'official-paper-available') return 'source-available';
  if (p.availability === 'partially-available') return 'partially-available';
  if (p.availability === 'unknown' || !p.availability) return 'not-researched';
  return 'research-completed';
}

export const AVAILABILITY = {
  'official-paper-available': 'Official paper published',
  'official-link-broken': 'Official link broken',
  'not-permanently-public': 'Shown only in candidate login (not public)',
  'official-paper-not-available': 'Not published by the authority',
  'partially-available': 'Partially available',
  unknown: 'Not researched',
};

export const KEY_STATUS = {
  'official-final-revised': 'Official final (revised) key',
  'not-available-on-official-archive': 'No official key on the archive',
  'official-key-notices-only': 'Key notices only (no public paper)',
  'official-final-ids-only': 'Official final key (question IDs only; no public paper)',
  'official-key-not-found': 'Final key not found on the official site',
  'not-published-by-authority': 'Not published by the authority',
  'not-checked': 'Not checked',
};

export const MATERIAL = {
  'official-original': 'Official original paper',
  'official-handout': 'Official handout',
  'memory-based': 'Memory-based (not official)',
  'coaching': 'Coaching material (not official)',
  'independent-practice': 'Independent practice (not official)',
};

export function examName(id) { return id === 'rbi-grade-b' ? 'RBI Grade B' : id === 'ugc-net' ? 'UGC NET' : id; }

/** Marking of the original paper: UGC NET Bureau papers carry 2 marks each, no negative marking. */
export function originalMarking(p) {
  if (p.examId === 'ugc-net') return { marksPerQuestion: 2, negativeMarks: 0, patternName: `UGC NET ${p.cycle} (2 marks per question, no negative marking${p.attemptAny ? `, attempt any ${p.attemptAny}` : ''})` };
  return null;
}
