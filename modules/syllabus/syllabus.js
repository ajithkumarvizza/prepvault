import { db } from '../../js/database.js';
import { html, debounce } from '../../js/utils.js';
import { icon, pageHead, emptyState, verificationBadge, progressBar } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';
import { examSubjects, subjectTree } from '../../js/syllabus-service.js';

export async function render(view, { params, query }) {
  const profile = await getProfile();
  const mySubjects = await examSubjects(profile.activeExam);
  const subjectId = params.subjectId || query.subject || mySubjects[0]?.id;
  const tree = subjectId ? await subjectTree(subjectId) : null;
  if (!tree) { view.innerHTML = String(emptyState({ iconName: 'list-tree', title: 'Subject not found' })); return; }
  const progress = new Map((await db.readingProgress.where('subjectId').equals(subjectId).toArray()).map(p => [p.topicId, p]));
  const matCount = new Set((await db.studyMaterials.where('subjectId').equals(subjectId).toArray()).map(m => m.topicId));
  const qByTopic = {};
  (await db.questionBank.where('subjectId').equals(subjectId).toArray()).forEach(q => { const k = q.topicId || q.unitId; qByTopic[k] = (qByTopic[k] || 0) + 1; });
  const syl = await db.syllabus.get(subjectId);
  const allTopics = tree.units.flatMap(u => u.chapters.flatMap(c => c.topics));
  const done = allTopics.filter(t => progress.get(t.id)?.status === 'completed').length;
  const examSubs = await examSubjects(tree.examId, { all: true });
  const statusIcon = s => s === 'completed' ? html`<span class="status done">${icon('check')}</span>` : s === 'reading' ? html`<span class="status read"></span>` : html`<span class="status"></span>`;

  view.innerHTML = String(html`
    ${pageHead({ title: tree.name, subtitle: `${tree.examId === 'ugc-net' ? 'UGC NET' : 'RBI Grade B'} · ${tree.paper || tree.phase || ''}${tree.code ? ' · Subject code ' + tree.code : ''}`,
      crumbs: [{ label: 'Syllabus Explorer', href: '#/syllabus' }, { label: tree.shortName || tree.name }],
      actions: String(html`<a class="btn" href="#/materials/${tree.id}">${icon('library')} Study materials</a><a class="btn btn-primary" href="#/mocks?subject=${tree.id}&tab=topic">${icon('timer')} Practise</a>`) })}
    <div class="row" style="margin-bottom:16px">
      <label class="sr-only" for="subj-switch">Subject</label>
      <select class="select" id="subj-switch" style="max-width:360px">
        <optgroup label="Your subjects">${mySubjects.map(s => html`<option value="${s.id}" ${s.id === subjectId ? 'selected' : ''}>${s.name}</option>`)}</optgroup>
        <optgroup label="All ${tree.examId === 'ugc-net' ? 'UGC NET' : 'RBI Grade B'} subjects">${examSubs.filter(s => !mySubjects.some(m => m.id === s.id)).map(s => html`<option value="${s.id}" ${s.id === subjectId ? 'selected' : ''}>${s.code ? s.code + ' — ' : ''}${s.name}</option>`)}</optgroup>
      </select>
      <input class="input" id="tree-filter" placeholder="Filter topics…" style="max-width:260px">
      <button class="btn btn-sm btn-ghost" id="expand-all">${icon('chevrons-down-up')} Expand / collapse</button>
    </div>
    <div class="grid" style="grid-template-columns: minmax(0,1fr) 300px; align-items:start" id="syl-grid">
      <div id="tree">
        ${!tree.units.length ? html`<div class="card">${emptyState({ iconName: 'file-warning', title: 'Official syllabus not imported', text: 'No units are bundled for this subject, and none have been invented. Import the official syllabus (JSON or PDF) from Content Import.', action: '<a class="btn btn-primary" href="#/import?tab=syllabus">Import syllabus</a>' })}</div>` : ''}
        ${tree.units.map(u => html`
          <details class="tree-unit" ${query.unit === u.id || tree.units.length < 3 ? 'open' : ''} id="${u.id}">
            <summary><span class="unit-num">${u.number}</span><span class="grow"><strong>${u.name}</strong><br><span class="xs muted">${u.chapters.length} chapters · ${u.chapters.reduce((n, c) => n + c.topics.length, 0)} topics · ${qByTopic[u.id] || u.chapters.flatMap(c => c.topics).reduce((n, t) => n + (qByTopic[t.id] || 0), 0)} questions</span></span>${icon('chevron-right', 'tree-chev')}</summary>
            ${!u.chapters.length ? html`<p class="small muted" style="padding:12px 16px 14px 62px">Unit title from the official syllabus. Chapter/topic detail not imported. <a href="#/mocks?subject=${tree.id}&unit=${u.id}&tab=topic">Practise this unit</a></p>` : ''}
            ${u.chapters.map(c => html`
              <div class="tree-chapter"><h4><a href="#/chapter/${c.id}" style="color:inherit">${c.name}</a></h4>
                ${c.topics.map(t => html`<a class="tree-topic" href="#/topic/${t.id}" data-search="${(t.name + ' ' + (t.subtopics || []).join(' ')).toLowerCase()}">${statusIcon(progress.get(t.id)?.status)}<span class="grow">${t.name}${t.subtopics?.length ? html`<br><span class="xs muted">${t.subtopics.join(' · ')}</span>` : ''}</span>
                  ${matCount.has(t.id) ? html`<span class="badge badge-primary" title="Study notes available">${icon('file-text')} Notes</span>` : ''}${qByTopic[t.id] ? html`<span class="badge" title="Practice questions">${qByTopic[t.id]} Q</span>` : ''}</a>`)}
              </div>`)}
          </details>`)}
      </div>
      <aside class="stack">
        <div class="card"><div class="stat"><span class="stat__label">Syllabus completed</span><span class="stat__value">${done}<small>/ ${allTopics.length} topics</small></span>${progressBar(allTopics.length ? done / allTopics.length * 100 : 0, 'success')}</div>
          <div class="row mt-4 xs muted"><span class="row" style="gap:4px"><span class="status" style="width:12px;height:12px;border-radius:50%;border:2px solid var(--border-strong);display:inline-block"></span>Unread</span><span class="row" style="gap:4px"><span style="width:12px;height:12px;border-radius:50%;background:var(--warning-soft);border:2px solid var(--warning);display:inline-block"></span>Reading</span><span class="row" style="gap:4px"><span style="width:12px;height:12px;border-radius:50%;background:var(--success);display:inline-block"></span>Completed</span></div></div>
        <div class="card"><h3 style="font-size:14px;margin-bottom:8px">${icon('file-check-2', 'xs')} Source</h3>
          <p class="small text-2">${syl?.version || ''}</p>
          <p class="small muted">${syl?.source?.authority || ''}${syl?.source?.note ? ' — ' + syl.source.note : ''}</p>
          ${verificationBadge(syl?.verification)}
          ${syl?.source?.url ? html`<p class="mt-2"><a class="small" href="${syl.source.url}" target="_blank" rel="noopener noreferrer">${icon('external-link', 'xs')} Official website</a></p>` : ''}</div>
      </aside>
    </div>`);

  if (matchMedia('(max-width: 1200px)').matches) view.querySelector('#syl-grid').style.gridTemplateColumns = '1fr';
  view.querySelector('#subj-switch').addEventListener('change', e => { location.hash = '#/syllabus/' + e.target.value; });
  view.querySelector('#expand-all').addEventListener('click', () => {
    const d = [...view.querySelectorAll('details.tree-unit')]; const open = !d.every(x => x.open); d.forEach(x => { x.open = open; });
  });
  view.querySelector('#tree-filter').addEventListener('input', debounce(e => {
    const q = e.target.value.toLowerCase().trim();
    view.querySelectorAll('.tree-topic').forEach(a => { a.hidden = q && !a.dataset.search.includes(q); });
    view.querySelectorAll('.tree-chapter').forEach(c => { c.hidden = q && ![...c.querySelectorAll('.tree-topic')].some(a => !a.hidden); });
    view.querySelectorAll('details.tree-unit').forEach(d => { if (q) d.open = [...d.querySelectorAll('.tree-topic')].some(a => !a.hidden); });
  }, 120));
  if (query.unit) setTimeout(() => document.getElementById(query.unit)?.scrollIntoView({ block: 'start' }), 50);
}
