import { db } from '../../js/database.js';
import { html, relTime, fmtDateTime, debounce, downloadBlob } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, toast, confirmDialog } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';
import { saveNote, deleteNote } from '../../js/user-data.js';

export async function render(view, { query }) {
  const profile = await getProfile();
  let selected = query.id || null;
  let q = '';
  async function draw() {
    const all = (await db.personalNotes.toArray()).sort((a, b) => b.updatedAt - a.updatedAt);
    const list = all.filter(n => !q || (n.title + ' ' + n.body).toLowerCase().includes(q.toLowerCase()));
    const cur = selected === 'new' ? { id: null, title: '', body: '', tags: [] } : all.find(n => n.id === selected);
    view.innerHTML = String(html`
      ${pageHead({ title: 'Personal Notes', subtitle: 'Your own notes. Write general notes here, or add topic notes from any study page. Stored only on this device.',
        actions: String(html`<button class="btn" data-act="export" ${all.length ? '' : 'disabled'}>${icon('download')} Export as text</button><button class="btn btn-primary" data-act="new">${icon('plus')} New note</button>`) })}
      <div class="grid" style="grid-template-columns:minmax(260px,340px) 1fr;align-items:start" id="notes-grid">
        <div class="card" style="padding:12px">
          <input class="input" id="n-search" placeholder="Search notes" value="${q}" aria-label="Search notes">
          <div class="list mt-2">${list.map(n => html`<a class="list-item" href="#/notes?id=${n.id}" data-open="${n.id}" style="${n.id === selected ? 'background:var(--bg-hover);border-radius:10px' : ''}"><span class="list-item__icon">${icon(n.refType === 'topic' ? 'book-open' : 'sticky-note')}</span><span class="list-item__body"><span class="list-item__title">${n.title || n.body.slice(0, 40) || 'Untitled'}</span><span class="list-item__meta">${relTime(n.updatedAt)}</span></span></a>`)}</div>
          ${!list.length ? html`<p class="small muted" style="padding:10px">${all.length ? 'No notes match.' : 'No notes yet.'}</p>` : ''}
        </div>
        <div class="card">${cur ? html`
          <div class="field"><label for="n-title">Title</label><input class="input" id="n-title" value="${cur.title}" placeholder="Note title"></div>
          <div class="field mt-4"><label for="n-body">Note</label><textarea class="textarea" id="n-body" style="min-height:320px" placeholder="Write…">${cur.body}</textarea></div>
          ${cur.href ? html`<p class="small mt-2"><a href="${cur.href}">${icon('link', 'xs')} Open linked topic</a></p>` : ''}
          <div class="row mt-4"><button class="btn btn-primary" data-act="save">${icon('save')} Save</button>${cur.id ? html`<button class="btn btn-danger" data-act="delete">${icon('trash-2')} Delete</button><span class="xs muted">Last saved ${fmtDateTime(cur.updatedAt)}</span>` : ''}</div>`
          : emptyState({ iconName: 'notebook-pen', title: 'Select or create a note' })}</div>
      </div>`);
    if (matchMedia('(max-width: 900px)').matches) view.querySelector('#notes-grid').style.gridTemplateColumns = '1fr';
    view.querySelector('#n-search').addEventListener('input', debounce(async e => { q = e.target.value; await draw(); window.lucide?.createIcons(); const s = view.querySelector('#n-search'); s.focus(); s.setSelectionRange(q.length, q.length); }, 200));
  }
  await draw();
  on(view, 'click', '[data-open]', async (e, a) => { e.preventDefault(); selected = a.dataset.open; await draw(); window.lucide?.createIcons(); });
  on(view, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act;
    if (act === 'new') selected = 'new';
    if (act === 'save') {
      const title = view.querySelector('#n-title').value.trim(); const body = view.querySelector('#n-body').value;
      if (!title && !body.trim()) { toast('The note is empty', 'warning'); return; }
      const prev = selected !== 'new' ? await db.personalNotes.get(selected) : null;
      const n = await saveNote({ id: prev?.id, refType: prev?.refType || 'general', refId: prev?.refId || null, href: prev?.href || null, title, body, examId: prev?.examId || profile.activeExam });
      selected = n.id; toast('Note saved', 'success', 1500);
    }
    if (act === 'delete' && await confirmDialog({ title: 'Delete note?', message: 'This cannot be undone (unless you have a backup).', confirmLabel: 'Delete', danger: true })) { await deleteNote(selected); selected = null; }
    if (act === 'export') {
      const all = await db.personalNotes.toArray();
      const txt = all.map(n => `# ${n.title || 'Untitled'}\n${new Date(n.updatedAt).toLocaleString()}\n\n${n.body}\n`).join('\n---\n\n');
      downloadBlob(new Blob([txt], { type: 'text/plain' }), 'prepvault-notes.txt');
      return;
    }
    await draw(); window.lucide?.createIcons();
  });
}
