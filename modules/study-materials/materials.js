import { db } from '../../js/database.js';
import { html } from '../../js/utils.js';
import { icon, pageHead, emptyState, progressBar, verificationBadge } from '../../js/ui.js';
import { subjectTree } from '../../js/syllabus-service.js';

export async function render(view, { params }) {
  const tree = await subjectTree(params.subjectId);
  if (!tree) { view.innerHTML = String(emptyState({ iconName: 'book-x', title: 'Subject not found' })); return; }
  const mats = new Map((await db.studyMaterials.where('subjectId').equals(tree.id).toArray()).map(m => [m.topicId, m]));
  const progress = new Map((await db.readingProgress.where('subjectId').equals(tree.id).toArray()).map(p => [p.topicId, p]));
  const qCount = await db.questionBank.where('subjectId').equals(tree.id).count();
  const topics = tree.units.flatMap(u => u.chapters.flatMap(c => c.topics));
  const withNotes = topics.filter(t => mats.has(t.id)).length;
  const done = topics.filter(t => progress.get(t.id)?.status === 'completed').length;

  view.innerHTML = String(html`
    ${pageHead({ title: `${tree.shortName || tree.name}: study materials`, subtitle: tree.name,
      crumbs: [{ label: 'Subject Library', href: '#/library' }, { label: tree.shortName || tree.name }],
      actions: String(html`<a class="btn" href="#/syllabus/${tree.id}">${icon('list-tree')} Syllabus view</a><a class="btn btn-primary" href="#/mocks?subject=${tree.id}&tab=topic">${icon('timer')} Practise ${qCount} questions</a>`) })}
    <div class="grid grid-3" style="margin-bottom:18px">
      <div class="card"><div class="stat"><span class="stat__label">${icon('file-text')} Topics with study notes</span><span class="stat__value">${withNotes}<small>/ ${topics.length}</small></span></div></div>
      <div class="card"><div class="stat"><span class="stat__label">${icon('check-circle-2')} Completed</span><span class="stat__value">${done}<small>/ ${topics.length}</small></span>${progressBar(topics.length ? done / topics.length * 100 : 0, 'success')}</div></div>
      <div class="card"><div class="stat"><span class="stat__label">${icon('shield-alert')} Content status</span><span class="stat__meta">Bundled notes are AI-authored and <strong>pending expert review</strong>. Cross-check facts with the references listed on each topic.</span></div></div>
    </div>
    ${!tree.units.length || !topics.length ? html`<div class="card">${emptyState({ iconName: 'file-warning', title: 'No topic-level syllabus yet', text: tree.units.length ? 'This subject has official unit titles only. Study notes attach to topics; import the full official syllabus to add them. Unit-wise practice questions are available.' : 'Import the official syllabus first.', action: `<a class="btn btn-primary" href="#/import?tab=syllabus">Import syllabus</a> <a class="btn" href="#/mocks?subject=${tree.id}&tab=topic">Unit practice</a>` })}</div>` : ''}
    ${tree.units.filter(u => u.chapters.length).map(u => html`
      <section class="card" style="margin-bottom:14px">
        <div class="card-head"><h2><span class="unit-num" style="width:28px;height:28px;font-size:13px">${u.number}</span> ${u.name}</h2><a class="small" href="#/syllabus/${tree.id}?unit=${u.id}">Syllabus</a></div>
        <div class="grid grid-auto">${u.chapters.flatMap(c => c.topics.map(t => {
          const m = mats.get(t.id); const p = progress.get(t.id);
          return html`<a class="card card-link" href="#/topic/${t.id}" style="padding:14px">
            <div class="row-between"><span class="xs muted">${c.name}</span>${p?.status === 'completed' ? html`<span class="badge badge-success">${icon('check')} Done</span>` : p?.status === 'reading' ? html`<span class="badge badge-warning">Reading</span>` : ''}</div>
            <strong style="display:block;margin:6px 0 4px;font-size:14px">${t.name}</strong>
            <p class="xs muted" style="margin:0 0 8px">${m ? m.summary.slice(0, 120) + (m.summary.length > 120 ? '…' : '') : 'Study notes not yet available. Syllabus outline and practice questions only.'}</p>
            ${m ? verificationBadge(m.source?.reviewStatus) : html`<span class="badge">Outline only</span>`}
          </a>`;
        }))}</div>
      </section>`)}`);
}
