import { db } from '../../js/database.js';
import { html, relTime, debounce, normalizeText } from '../../js/utils.js';
import { icon, pageHead, emptyState, progressBar } from '../../js/ui.js';
import { getProfile, EXAM_META } from '../../js/state.js';
import { examSubjects, syllabusProgress, nameMaps } from '../../js/syllabus-service.js';
import { subjectCard } from '../../js/components.js';

export async function render(view) {
  const profile = await getProfile();
  const subjects = await examSubjects(profile.activeExam);
  const progs = {}, qc = {};
  for (const s of subjects) { progs[s.id] = await syllabusProgress([s.id]); qc[s.id] = await db.questionBank.where('subjectId').equals(s.id).count(); }
  const names = await nameMaps();
  const recent = await db.readingProgress.orderBy('updatedAt').reverse().filter(p => subjects.some(s => s.id === p.subjectId)).limit(6).toArray();
  const inProgress = recent.filter(p => p.status === 'reading');
  const materials = await db.studyMaterials.where('subjectId').anyOf(subjects.map(s => s.id)).toArray();

  view.innerHTML = String(html`
    ${pageHead({ title: 'Subject Library', subtitle: `Study materials for ${EXAM_META[profile.activeExam].name}, organised by the official syllabus. Every note shows its source and review status.`,
      actions: String(html`<a class="btn" href="#/bookmarks">${icon('bookmark')} Bookmarks</a><a class="btn" href="#/notes">${icon('notebook-pen')} My notes</a>`) })}
    <div class="card" style="margin-bottom:18px">
      <div class="row"><div class="grow" style="position:relative"><input class="input" id="mat-search" placeholder="Search inside ${materials.length} study notes (terms, definitions, key points)…" aria-label="Search study materials"></div></div>
      <div id="mat-results" class="list mt-2"></div>
    </div>
    ${inProgress.length ? html`<section class="card" style="margin-bottom:18px"><div class="card-head"><h2>${icon('book-open')} Continue learning</h2></div>
      <div class="grid grid-3">${inProgress.slice(0, 3).map(p => html`<a class="card card-link" href="#/topic/${p.topicId}" style="padding:14px"><strong class="small">${names.get(p.topicId)?.name}</strong><p class="xs muted" style="margin:2px 0 8px">${names.get(p.subjectId)?.name} · ${relTime(p.updatedAt)}</p>${progressBar(p.scrollPct || 0)}</a>`)}</div></section>` : ''}
    <div class="grid grid-auto">${subjects.map(s => subjectCard(s, progs[s.id], qc[s.id]))}</div>
    ${!subjects.length ? emptyState({ iconName: 'library', title: 'No subjects selected', text: 'Choose your subject or track in Settings.', action: '<a class="btn btn-primary" href="#/settings">Settings</a>' }) : ''}
    ${recent.length ? html`<section class="card mt-6"><div class="card-head"><h2>${icon('history')} Recently viewed</h2></div><div class="list">${recent.map(p => html`<a class="list-item" href="#/topic/${p.topicId}"><span class="list-item__icon">${icon(p.status === 'completed' ? 'check-circle-2' : 'book-open')}</span><span class="list-item__body"><span class="list-item__title">${names.get(p.topicId)?.name || p.topicId}</span><span class="list-item__meta">${names.get(p.subjectId)?.name || ''} · ${p.status} · ${relTime(p.updatedAt)}</span></span></a>`)}</div></section>` : ''}`);

  const res = view.querySelector('#mat-results');
  view.querySelector('#mat-search').addEventListener('input', debounce(e => {
    const terms = normalizeText(e.target.value).split(' ').filter(Boolean);
    if (!terms.length) { res.innerHTML = ''; return; }
    const hits = materials.map(m => {
      const hay = normalizeText([m.title, m.summary, ...(m.keyPoints || []), ...(m.definitions || []).map(d => d.term + ' ' + d.meaning), ...(m.sections || []).flatMap(s => [s.heading, ...(s.paragraphs || [])])].join(' '));
      return { m, ok: terms.every(t => hay.includes(t)), title: terms.every(t => normalizeText(m.title).includes(t)) };
    }).filter(x => x.ok).sort((a, b) => b.title - a.title).slice(0, 12);
    res.innerHTML = hits.length ? String(html`${hits.map(({ m }) => html`<a class="list-item" href="#/topic/${m.topicId}"><span class="list-item__icon">${icon('file-text')}</span><span class="list-item__body"><span class="list-item__title">${m.title}</span><span class="list-item__meta">${names.get(m.unitId)?.name || ''}</span></span></a>`)}`) : '<p class="small muted" style="padding:8px">No study notes match.</p>';
    window.lucide?.createIcons({ root: res });
  }, 150));
}
