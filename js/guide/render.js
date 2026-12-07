// Renders User Guide content blocks (js/guide/content.js) to HTML. Content is plain data:
// text is escaped; only **bold**, `code` and [label](#/route) links are formatted.
import { html, raw, esc } from '../utils.js';
import { icon } from '../ui.js';

/** Minimal inline formatting on escaped text. Links are allowed to app routes (#/...) and guide anchors only. */
export function fmt(text = '') {
  let s = esc(text);
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\[([^\]]+)\]\((#\/[^)\s]*)\)/g, (m, label, href) => `<a href="${href}">${label}</a>`);
  return raw(s);
}

/** Plain text of a block, for search. */
export function blockText(b) {
  const parts = [b.title, b.text, b.q, b.a, b.caption];
  for (const k of ['items', 'rows', 'head']) if (Array.isArray(b[k])) b[k].forEach(x => parts.push(typeof x === 'string' ? x : Array.isArray(x) ? x.join(' ') : [x.title, x.text, x.label, x.q, x.a, x.name].join(' ')));
  return parts.filter(Boolean).join(' ').replace(/\*\*|`|\[|\]\([^)]*\)/g, ' ');
}

const callout = (cls, ic, label, text) => html`<div class="g-callout g-callout--${cls}"><span class="g-callout__icon">${icon(ic)}</span><div><strong>${label}</strong> ${fmt(text)}</div></div>`;

export function block(b) {
  switch (b.t) {
    case 'lead': return html`<p class="g-lead">${fmt(b.text)}</p>`;
    case 'p': return html`<p>${fmt(b.text)}</p>`;
    case 'list': return html`<ul class="g-list">${b.items.map(i => html`<li>${fmt(i)}</li>`)}</ul>`;
    case 'steps': return html`<div class="g-steps">${b.title ? html`<h4>${b.title}</h4>` : ''}<ol>${b.items.map((i, n) => html`<li><span class="g-steps__n" aria-hidden="true">${n + 1}</span><div>${fmt(i)}</div></li>`)}</ol></div>`;
    case 'tip': return callout('tip', 'lightbulb', b.label || 'Tip:', b.text);
    case 'warn': return callout('warn', 'alert-triangle', b.label || 'Important:', b.text);
    case 'note': return callout('note', 'info', b.label || 'Note:', b.text);
    case 'cards': return html`<div class="g-cards">${b.items.map(c => html`<${raw(c.href ? 'a' : 'div')} class="g-card ${c.href ? 'is-link' : ''}" ${raw(c.href ? `href="${esc(c.href)}"` : '')}>
        <span class="g-card__icon">${icon(c.icon || 'circle')}</span><span class="g-card__title">${c.title}</span><span class="g-card__text">${fmt(c.text)}</span></${raw(c.href ? 'a' : 'div')}>`)}</div>`;
    case 'journey': return html`<ol class="g-journey" aria-label="${b.title || 'Steps'}">${b.items.map((s, n) => html`<li><span class="g-journey__dot">${icon(s.icon || 'circle')}</span><span class="g-journey__n">Step ${n + 1}</span><span class="g-journey__label">${s.label}</span>${s.href ? html`<a class="g-journey__go" href="${s.href}">Open</a>` : ''}</li>`)}</ol>`;
    case 'table': return html`<div class="table-wrap"><table class="table g-table"><thead><tr>${b.head.map(h => html`<th>${h}</th>`)}</tr></thead><tbody>${b.rows.map(r => html`<tr>${r.map(c => html`<td>${fmt(c)}</td>`)}</tr>`)}</tbody></table></div>`;
    case 'example': return html`<div class="g-example"><div class="g-example__head">${icon('flask-conical')} ${b.title || 'Example'}</div>${b.text ? html`<p>${fmt(b.text)}</p>` : ''}${b.items ? html`<ol>${b.items.map(i => html`<li>${fmt(i)}</li>`)}</ol>` : ''}</div>`;
    case 'legend': return html`<div class="g-legend">${b.items.map(i => html`<div class="g-legend__item"><span class="${i.cls}" aria-hidden="true">${i.sample || ''}</span><div><strong>${i.label}</strong><span>${fmt(i.text)}</span></div></div>`)}</div>`;
    case 'shot': return html`<figure class="g-shot"><img src="${b.src}" alt="${b.alt || b.caption}" loading="lazy" decoding="async" width="${b.w || 1200}" height="${b.h || 750}"><figcaption>${fmt(b.caption)}</figcaption></figure>`;
    case 'faq': return html`<div class="g-faq">${b.items.map(i => html`<details class="g-faq__item"${raw(i.id ? ` id="${esc(i.id)}"` : '')}><summary>${i.q}</summary><div>${fmt(i.a)}</div></details>`)}</div>`;
    case 'actions': return html`<div class="g-actions">${b.items.map(a => html`<a class="btn ${a.primary ? 'btn-primary' : ''}" href="${a.href}">${icon(a.icon || 'arrow-right')} ${a.label}</a>`)}</div>`;
    case 'levels': return html`<div class="g-levels">${b.items.map(l => html`<div class="g-level g-level--${l.id}"><div class="g-level__head">${icon(l.icon)}<strong>${l.title}</strong><span class="badge">${l.badge}</span></div><ul>${l.points.map(p => html`<li>${fmt(p)}</li>`)}</ul></div>`)}</div>`;
    default: return '';
  }
}

export function partHtml(part, { open = true } = {}) {
  return html`<details class="g-part" id="${part.id}" ${open ? 'open' : ''}>
    <summary><h3>${part.title}</h3>${icon('chevron-down', 'g-part__chev')}</summary>
    <div class="g-part__body">${part.blocks.map(block)}</div></details>`;
}
