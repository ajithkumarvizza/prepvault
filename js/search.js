// Local global search across pages, syllabus, materials, questions, notes and bookmarks.
import { db } from './database.js';
import { normalizeText } from './utils.js';
import { routes } from './router.js';

function scoreText(hay, terms) {
  const h = normalizeText(hay);
  let s = 0;
  for (const t of terms) { if (!h.includes(t)) return 0; s += h.startsWith(t) ? 3 : 1; }
  return s;
}

export async function globalSearch(query, limit = 8) {
  const terms = normalizeText(query).split(' ').filter(Boolean);
  if (!terms.length) return [];
  const pick = (arr, toItem, fields) => arr
    .map(x => ({ x, s: scoreText(fields(x), terms) }))
    .filter(r => r.s > 0).sort((a, b) => b.s - a.s).slice(0, limit).map(r => toItem(r.x));

  const pages = routes.filter(r => !r.path.includes(':') && !r.bare && r.path !== '/search');
  const [topics, chapters, subjects, materials, notes, questions, formulas, ca] = await Promise.all([
    db.topics.toArray(), db.chapters.toArray(), db.subjects.toArray(), db.studyMaterials.toArray(),
    db.personalNotes.toArray(), db.questionBank.toArray(), db.formulas.toArray(), db.currentAffairs.toArray(),
  ]);
  const guideHits = await import('../modules/guide/guide.js').then(m => m.searchGuide(query, limit)).catch(() => []);
  const subjName = Object.fromEntries(subjects.map(s => [s.id, s.shortName || s.name]));
  return [
    { label: 'Pages', items: pick(pages, r => ({ title: r.title, href: '#' + r.path, icon: 'file', meta: 'Page' }), r => r.title) },
    { label: 'Subjects', items: pick(subjects, s => ({ title: s.name, href: `#/syllabus/${s.id}`, icon: 'book', meta: `${s.examId === 'ugc-net' ? 'UGC NET' : 'RBI Grade B'}${s.code ? ' · code ' + s.code : ''}` }), s => `${s.name} ${s.code || ''}`) },
    { label: 'Topics', items: pick(topics, t => ({ title: t.name, href: `#/topic/${t.id}`, icon: 'bookmark-check', meta: subjName[t.subjectId] || '' }), t => `${t.name} ${(t.subtopics || []).join(' ')}`) },
    { label: 'Chapters', items: pick(chapters, c => ({ title: c.name, href: `#/chapter/${c.id}`, icon: 'book-open', meta: subjName[c.subjectId] || '' }), c => c.name) },
    { label: 'Study materials', items: pick(materials, m => ({ title: m.title, href: `#/topic/${m.topicId}`, icon: 'file-text', meta: subjName[m.subjectId] || '' }), m => `${m.title} ${m.summary} ${(m.keyPoints || []).join(' ')} ${(m.definitions || []).map(d => d.term).join(' ')}`) },
    { label: 'Formulas', items: pick(formulas, f => ({ title: f.title, href: `#/formulas?q=${encodeURIComponent(f.title)}`, icon: 'sigma', meta: f.category || '' }), f => `${f.title} ${f.category} ${f.expression}`) },
    { label: 'Questions', items: pick(questions, q => ({ title: q.text.slice(0, 90), href: `#/question-bank?q=${encodeURIComponent(q.id)}`, icon: 'help-circle', meta: subjName[q.subjectId] || '' }), q => q.text + ' ' + q.id) },
    { label: 'Your notes', items: pick(notes, n => ({ title: n.title || n.body.slice(0, 60), href: '#/notes?id=' + n.id, icon: 'notebook-pen', meta: 'Personal note' }), n => `${n.title} ${n.body}`) },
    { label: 'User guide', items: guideHits.map(h => ({ title: h.title, href: `#/guide/${h.chap.id}${h.part ? '?part=' + encodeURIComponent(h.part.id) : ''}`, icon: 'life-buoy', meta: `Guide · ${h.chap.n}. ${h.chap.title}` })) },
    { label: 'Current affairs', items: pick(ca, c => ({ title: c.title, href: '#/current-affairs?id=' + c.id, icon: 'newspaper', meta: c.month }), c => `${c.title} ${c.body}`) },
  ];
}
