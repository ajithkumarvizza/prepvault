import { db } from '../../js/database.js';
import { html } from '../../js/utils.js';
import { icon, pageHead, emptyState } from '../../js/ui.js';
import { nameMaps } from '../../js/syllabus-service.js';

export async function render(view, { params }) {
  const chapter = await db.chapters.get(params.chapterId);
  if (!chapter) { view.innerHTML = String(emptyState({ iconName: 'book-x', title: 'Chapter not found' })); return; }
  const names = await nameMaps();
  const topics = (await db.topics.where('chapterId').equals(chapter.id).toArray()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const mats = new Map((await db.studyMaterials.where('topicId').anyOf(topics.map(t => t.id)).toArray()).map(m => [m.topicId, m]));
  const progress = new Map((await db.readingProgress.bulkGet(topics.map(t => t.id))).filter(Boolean).map(p => [p.topicId, p]));
  const qs = await db.questionBank.where('chapterId').equals(chapter.id).toArray();
  const siblings = (await db.chapters.where('unitId').equals(chapter.unitId).toArray()).sort((a, b) => a.id.localeCompare(b.id));
  const idx = siblings.findIndex(c => c.id === chapter.id);

  view.innerHTML = String(html`
    ${pageHead({ title: chapter.name, subtitle: `${names.get(chapter.unitId)?.name} · ${names.get(chapter.subjectId)?.full || names.get(chapter.subjectId)?.name}`,
      crumbs: [{ label: names.get(chapter.subjectId)?.name, href: `#/materials/${chapter.subjectId}` }, { label: names.get(chapter.unitId)?.name, href: `#/syllabus/${chapter.subjectId}?unit=${chapter.unitId}` }, { label: chapter.name }],
      actions: qs.length ? String(html`<a class="btn btn-primary" href="#/mocks?tab=topic&subject=${chapter.subjectId}&chapter=${chapter.id}">${icon('timer')} Chapter test (${qs.length} Q)</a>`) : '' })}
    <div class="stack">
      ${topics.map((t, i) => {
        const m = mats.get(t.id); const p = progress.get(t.id);
        return html`<a class="card card-link" href="#/topic/${t.id}">
          <div class="row-between"><h3 style="font-size:16px">${i + 1}. ${t.name}</h3>${p?.status === 'completed' ? html`<span class="badge badge-success">${icon('check')} Completed</span>` : p?.status === 'reading' ? html`<span class="badge badge-warning">Reading</span>` : html`<span class="badge">Unread</span>`}</div>
          ${t.subtopics?.length ? html`<p class="small muted" style="margin:6px 0">${t.subtopics.join(' · ')}</p>` : ''}
          <p class="small text-2" style="margin:0">${m ? m.summary : 'Study notes not yet available for this topic.'}</p>
          <p class="xs muted mt-2" style="margin-bottom:0">${qs.filter(q => q.topicId === t.id).length} practice questions</p></a>`;
      })}
    </div>
    <div class="row-between mt-6">
      ${idx > 0 ? html`<a class="btn" href="#/chapter/${siblings[idx - 1].id}">${icon('arrow-left')} ${siblings[idx - 1].name}</a>` : html`<span></span>`}
      ${idx < siblings.length - 1 ? html`<a class="btn" href="#/chapter/${siblings[idx + 1].id}">${siblings[idx + 1].name} ${icon('arrow-right')}</a>` : ''}
    </div>`);
}
