import { db } from '../../js/database.js';
import { html, relTime } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, toast } from '../../js/ui.js';

const TYPE_ICON = { topic: 'book-open', question: 'help-circle', formula: 'sigma', 'current-affairs': 'newspaper', paper: 'archive', interview: 'messages-square' };

export async function render(view) {
  let type = '';
  async function draw() {
    const all = (await db.bookmarks.toArray()).sort((a, b) => b.createdAt - a.createdAt);
    const types = [...new Set(all.map(b => b.type))];
    const list = all.filter(b => !type || b.type === type);
    view.innerHTML = String(html`
      ${pageHead({ title: 'Bookmarks', subtitle: 'Topics, questions, formulas and articles you saved. Bookmarked topics can be added to your revision schedule from the Revision Centre.' })}
      ${all.length ? html`<div class="row" style="margin-bottom:14px"><button class="chip ${!type ? 'is-active' : ''}" data-type="">All (${all.length})</button>${types.map(t => html`<button class="chip ${type === t ? 'is-active' : ''}" data-type="${t}">${t} (${all.filter(b => b.type === t).length})</button>`)}</div>` : ''}
      <div class="card">${list.length ? html`<div class="list">${list.map(b => html`
        <div class="list-item"><span class="list-item__icon">${icon(TYPE_ICON[b.type] || 'bookmark')}</span>
          <a class="list-item__body" href="${b.href || '#'}" style="color:inherit"><span class="list-item__title">${b.title}</span><span class="list-item__meta">${b.type}${b.meta ? ' · ' + b.meta : ''} · saved ${relTime(b.createdAt)}</span></a>
          <button class="icon-btn" data-del="${b.id}" aria-label="Remove bookmark">${icon('trash-2')}</button></div>`)}</div>`
        : emptyState({ iconName: 'bookmark', title: 'No bookmarks yet', text: 'Use the Bookmark button on any topic, question or formula.' })}</div>`);
  }
  await draw();
  on(view, 'click', '[data-type]', async (e, b) => { type = b.dataset.type; await draw(); window.lucide?.createIcons(); });
  on(view, 'click', '[data-del]', async (e, b) => { await db.bookmarks.delete(b.dataset.del); toast('Bookmark removed', 'info', 1500); await draw(); window.lucide?.createIcons(); });
}
