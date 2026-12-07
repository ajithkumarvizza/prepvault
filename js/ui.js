// DOM helpers shared by every page: icons, toasts, dialogs, charts, common blocks.
import { html, raw, esc, SOURCE_LABELS, SOURCE_TONE } from './utils.js';

export function icons(root = document) {
  if (window.lucide) window.lucide.createIcons({ attrs: { 'aria-hidden': 'true' }, root });
}
export const icon = (name, cls = '') => raw(`<i data-lucide="${esc(name)}" class="${esc(cls)}"></i>`);

// ---- toasts --------------------------------------------------------------
export function toast(message, type = 'info', ms = 3600) {
  const host = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const ic = { success: 'check-circle-2', error: 'alert-octagon', warning: 'alert-triangle', info: 'info' }[type] || 'info';
  el.innerHTML = `<i data-lucide="${ic}"></i><div>${esc(message)}</div>`;
  host.appendChild(el);
  icons(el);
  setTimeout(() => { el.classList.add('is-leaving'); setTimeout(() => el.remove(), 220); }, ms);
}

// ---- modal ---------------------------------------------------------------
/**
 * Opens a modal. `body` is HTML string/SafeHtml. `actions` = [{label, value, kind}].
 * Resolves with the chosen action value (or null on dismiss). `onMount(el)` lets callers wire inputs;
 * an action may provide `validate(el)` returning false to keep the dialog open.
 */
export function modal({ title, body = '', actions = [{ label: 'Close', value: null }], wide = false, onMount, dismissable = true, iconName }) {
  return new Promise(resolve => {
    const root = document.getElementById('modal-root');
    const prevFocus = document.activeElement;
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `
      <div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="modal__head">${iconName ? `<i data-lucide="${esc(iconName)}"></i>` : ''}<h2 id="modal-title">${esc(title)}</h2>
          ${dismissable ? '<button class="icon-btn" data-close aria-label="Close dialog"><i data-lucide="x"></i></button>' : ''}</div>
        <div class="modal__body">${body}</div>
        <div class="modal__foot">${actions.map((a, i) => `<button class="btn ${a.kind ? 'btn-' + a.kind : ''}" data-action="${i}">${esc(a.label)}</button>`).join('')}</div>
      </div>`;
    root.appendChild(wrap);
    icons(wrap);
    const close = v => { wrap.remove(); document.removeEventListener('keydown', onKey, true); prevFocus?.focus?.(); resolve(v); };
    const onKey = e => {
      if (e.key === 'Escape' && dismissable) { e.stopPropagation(); close(null); }
      if (e.key === 'Tab') { // focus trap
        const f = [...wrap.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    wrap.addEventListener('click', async e => {
      if (e.target === wrap && dismissable) return close(null);
      if (e.target.closest('[data-close]')) return close(null);
      const rv = e.target.closest('[data-resolve]');
      if (rv) return close(rv.dataset.resolve);
      const btn = e.target.closest('[data-action]');
      if (btn) {
        const a = actions[Number(btn.dataset.action)];
        if (a.validate && (await a.validate(wrap)) === false) return;
        close(a.collect ? a.collect(wrap) : a.value);
      }
    });
    onMount?.(wrap);
    (wrap.querySelector('[autofocus]') || wrap.querySelector('.modal__foot .btn-primary, .modal__foot .btn-danger, .modal__foot .btn'))?.focus();
  });
}

export async function confirmDialog({ title = 'Are you sure?', message = '', confirmLabel = 'Confirm', danger = false, cancelLabel = 'Cancel' }) {
  const v = await modal({
    title, body: `<p>${esc(message)}</p>`, iconName: danger ? 'alert-triangle' : 'help-circle',
    actions: [{ label: cancelLabel, value: false }, { label: confirmLabel, value: true, kind: danger ? 'danger' : 'primary' }],
  });
  return v === true;
}

/** Text-prompt dialog. Resolves with string or null. */
export async function promptDialog({ title, label, value = '', placeholder = '', multiline = false, confirmLabel = 'Save', type = 'text' }) {
  const id = 'prompt-input';
  const input = multiline
    ? `<textarea class="textarea" id="${id}" placeholder="${esc(placeholder)}" autofocus>${esc(value)}</textarea>`
    : `<input class="input" id="${id}" type="${esc(type)}" value="${esc(value)}" placeholder="${esc(placeholder)}" autofocus>`;
  return modal({
    title,
    body: `<div class="field"><label for="${id}">${esc(label)}</label>${input}</div>`,
    actions: [{ label: 'Cancel', value: null }, { label: confirmLabel, kind: 'primary', collect: el => el.querySelector('#' + id).value }],
    onMount: el => {
      const inp = el.querySelector('#' + id);
      if (!multiline) inp.addEventListener('keydown', e => { if (e.key === 'Enter') el.querySelector('.modal__foot .btn-primary').click(); });
    },
  });
}

// ---- common blocks ------------------------------------------------------
export function pageHead({ title, subtitle = '', crumbs = [], actions = '' }) {
  return html`
    <div class="page-head">
      <div class="page-head__text">
        ${crumbs.length ? html`<nav class="crumbs" aria-label="Breadcrumb">${crumbs.map((c, i) => html`${i ? icon('chevron-right', 'xs') : ''}${c.href ? html`<a href="${c.href}">${c.label}</a>` : html`<span>${c.label}</span>`}`)}</nav>` : ''}
        <h1>${title}</h1>
        ${subtitle ? html`<p>${subtitle}</p>` : ''}
      </div>
      ${actions ? html`<div class="page-head__actions">${raw(actions)}</div>` : ''}
    </div>`;
}

export function emptyState({ iconName = 'inbox', title, text = '', action = '' }) {
  return html`<div class="empty"><div class="empty__icon">${icon(iconName)}</div><h3>${title}</h3>${text ? html`<p>${text}</p>` : ''}${raw(action)}</div>`;
}

export function sourceBadge(source) {
  const t = source?.type || 'practice';
  return html`<span class="badge badge-${SOURCE_TONE[t] || 'info'}" title="${source?.note || ''}">${icon(t.startsWith('official') ? 'badge-check' : t === 'ai-generated' ? 'sparkles' : t === 'memory-based' ? 'brain' : 'pen-line')}${SOURCE_LABELS[t] || t}</span>`;
}

export function verificationBadge(status) {
  const s = String(status || 'unknown');
  let tone = 'warning', label = s.replace(/-/g, ' ');
  if (s.startsWith('official') || s === 'verified') tone = 'success';
  if (s === 'unreviewed' || s.includes('needs') || s.includes('pending')) tone = 'warning';
  if (s === 'syllabus-not-imported' || s === 'not-verified') tone = 'danger';
  return html`<span class="badge badge-${tone}">${label}</span>`;
}

export function progressBar(value, tone = '') {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  return html`<div class="progress ${tone}" role="progressbar" aria-valuenow="${Math.round(v)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${v}%"></i></div>`;
}

export function levelBadge(level) {
  const labels = { excellent: 'Excellent', strong: 'Strong', average: 'Average', 'needs-improvement': 'Needs improvement', critical: 'Critical weakness', 'not-assessed': 'Not assessed', insufficient: 'Too few attempts' };
  return html`<span class="level level-${level}">${labels[level] || level}</span>`;
}

// ---- charts --------------------------------------------------------------
const liveCharts = new Set();
export function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
export function chartColors() {
  return {
    primary: cssVar('--primary'), insight: cssVar('--insight'), success: cssVar('--success'), warning: cssVar('--warning'),
    danger: cssVar('--danger'), info: cssVar('--info'), text: cssVar('--text-2'), grid: cssVar('--border'), muted: cssVar('--text-3'),
  };
}
export function makeChart(canvas, config) {
  if (!window.Chart || !canvas) return null;
  const c = chartColors();
  const Chart = window.Chart;
  Chart.defaults.font.family = cssVar('--font-body') || 'Inter';
  Chart.defaults.color = c.text;
  Chart.defaults.borderColor = c.grid;
  const opts = config.options || (config.options = {});
  opts.responsive = true; opts.maintainAspectRatio = false;
  opts.plugins = { legend: { labels: { usePointStyle: true, boxWidth: 8 } }, ...(opts.plugins || {}) };
  if (document.documentElement.dataset.motion === 'reduced') opts.animation = false;
  const chart = new Chart(canvas, config);
  liveCharts.add(chart);
  return chart;
}
export function destroyCharts() { for (const c of liveCharts) c.destroy(); liveCharts.clear(); }

export function setTitle(t) {
  document.title = t ? `${t} · PrepVault` : 'PrepVault';
  const el = document.querySelector('.topbar__title');
  if (el) el.textContent = t || '';
}

/** Delegated click handling scoped to the current view; returns nothing, view replacement drops listeners. */
export function on(root, event, selector, handler) {
  root.addEventListener(event, e => {
    const t = e.target.closest(selector);
    if (t && root.contains(t)) handler(e, t);
  });
}
