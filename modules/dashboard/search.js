import { html } from '../../js/utils.js';
import { icon, pageHead, emptyState } from '../../js/ui.js';
import { globalSearch } from '../../js/search.js';

export async function render(view, { query }) {
  const q = query.q || '';
  const groups = q ? await globalSearch(q, 50) : [];
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  view.innerHTML = String(html`
    ${pageHead({ title: q ? `Search: “${q}”` : 'Search', subtitle: q ? `${total} result${total === 1 ? '' : 's'} across pages, syllabus, study materials, questions and your notes.` : 'Type in the search box at the top (press / to focus).' })}
    <form class="card" style="margin-bottom:16px" id="sf"><div class="row"><input class="input grow" name="q" value="${q}" placeholder="Search…" aria-label="Search" autofocus><button class="btn btn-primary">${icon('search')} Search</button></div></form>
    ${groups.filter(g => g.items.length).map(g => html`<section class="card" style="margin-bottom:14px"><div class="card-head"><h2>${g.label} <span class="muted small">(${g.items.length})</span></h2></div>
      <div class="list">${g.items.map(it => html`<a class="list-item" href="${it.href}"><span class="list-item__icon">${icon(it.icon)}</span><span class="list-item__body"><span class="list-item__title">${it.title}</span><span class="list-item__meta">${it.meta || ''}</span></span></a>`)}</div></section>`)}
    ${q && !total ? html`<div class="card">${emptyState({ iconName: 'search-x', title: 'No results', text: 'Try fewer or different words.' })}</div>` : ''}`);
  view.querySelector('#sf').addEventListener('submit', e => { e.preventDefault(); location.hash = '#/search?q=' + encodeURIComponent(new FormData(e.target).get('q')); });
}
