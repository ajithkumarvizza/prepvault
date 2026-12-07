// Shows the original official PDF bundled with the app (assets/pyq/...). Rendered locally
// with PDF.js; pages are drawn when they scroll into view.
import { db } from '../../js/database.js';
import { html } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, icons } from '../../js/ui.js';

let pdfjs = null;
async function lib() {
  if (!pdfjs) {
    pdfjs = await import('../../assets/vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('../../assets/vendor/pdf.worker.min.mjs', import.meta.url).href;
  }
  return pdfjs;
}

export async function render(view, { params, query }) {
  const p = await db.previousYearPapers.get(params.paperId);
  const isKey = query.doc === 'key';
  const path = p && (isKey ? p.keyPdfPath : p.pdfPath);
  const official = p && (isKey ? p.answerKeyUrl : p.sourceUrl);
  if (!p || !path) {
    view.innerHTML = String(html`${pageHead({ title: 'Original document', crumbs: [{ label: 'Previous-year papers', href: '#/pyq' }] })}
      <div class="card">${emptyState({ iconName: 'file-x', title: 'This document is not bundled', text: official ? 'Open it on the official website instead.' : 'No official document is available for this record.', action: official ? `<a class="btn" href="${official}" target="_blank" rel="noopener noreferrer">Open official source</a>` : '' })}</div>`);
    return;
  }
  let scale = Math.min(1.6, Math.max(0.8, (Math.min(window.innerWidth, 1100) - 60) / 600));
  view.innerHTML = String(html`
    ${pageHead({ title: `${p.name} — ${isKey ? 'answer key' : 'question paper'}`, subtitle: 'Original official document, shown exactly as published. English and Hindi are printed side by side.',
      crumbs: [{ label: 'Previous-year papers', href: '#/pyq' }, { label: p.cycle, href: `#/pyq/${p.id}` }, { label: isKey ? 'Answer key' : 'Question paper' }],
      actions: String(html`<button class="btn btn-icon" data-act="zoom-out" aria-label="Zoom out">${icon('zoom-out')}</button><button class="btn btn-icon" data-act="zoom-in" aria-label="Zoom in">${icon('zoom-in')}</button>${official ? html`<a class="btn" href="${official}" target="_blank" rel="noopener noreferrer">${icon('external-link')} Official source</a>` : ''}<a class="btn" href="${path}" download>${icon('download')} Download</a>`) })}
    <p class="xs muted" style="margin:-6px 0 12px">Source: ${p.authority || ''}. ${p.copyrightStatus || ''}</p>
    <div id="pdf-pages" class="stack" style="align-items:center"><div class="card">${icon('loader')} Loading…</div></div>`);
  icons(view);
  const host = view.querySelector('#pdf-pages');
  let doc, io, alive = true; const tasks = new Set();
  async function draw() {
    host.innerHTML = '';
    io?.disconnect();
    io = new IntersectionObserver(entries => entries.forEach(async en => {
      if (!en.isIntersecting || en.target.dataset.done) return;
      en.target.dataset.done = '1'; io.unobserve(en.target);
      try {
        const page = await doc.getPage(Number(en.target.dataset.n));
        const vp = page.getViewport({ scale: scale * (window.devicePixelRatio > 1 ? 1.5 : 1) });
        const c = en.target.querySelector('canvas'); c.width = vp.width; c.height = vp.height;
        const task = page.render({ canvasContext: c.getContext('2d'), viewport: vp }); tasks.add(task);
        await task.promise.finally(() => tasks.delete(task));
      } catch (err) { if (err?.name !== 'RenderingCancelledException' && alive) console.warn('page render failed', err); }
    }), { rootMargin: '600px' });
    const first = await doc.getPage(1); const vp1 = first.getViewport({ scale });
    for (let n = 1; n <= doc.numPages; n++) {
      const wrap = document.createElement('figure');
      wrap.dataset.n = n; wrap.id = 'page-' + n;
      wrap.style.cssText = `margin:0;max-width:100%;width:${vp1.width}px`;
      wrap.innerHTML = `<canvas style="width:100%;aspect-ratio:${vp1.width}/${vp1.height};background:#fff;border:1px solid var(--border);border-radius:6px;display:block" aria-label="Page ${n}"></canvas><figcaption class="xs muted" style="text-align:center;margin-top:4px">Page ${n} of ${doc.numPages}</figcaption>`;
      host.appendChild(wrap); io.observe(wrap);
    }
  }
  try {
    const res = await fetch(path);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = await res.arrayBuffer();
    if (!alive) return;
    doc = await (await lib()).getDocument({ data: buf, isEvalSupported: false }).promise;
    await draw();
    if (query.page) view.querySelector('#page-' + query.page)?.scrollIntoView({ block: 'start' });
  } catch (e) {
    host.innerHTML = String(html`<div class="card">${emptyState({ iconName: 'wifi-off', title: 'Could not open the document', text: 'Bundled papers are stored on this device the first time you open them. If you are offline and have not opened this paper before, connect once and try again.' })}</div>`);
    icons(host);
  }
  on(view, 'click', '[data-act]', async (e, b) => {
    if (!doc) return;
    scale = b.dataset.act === 'zoom-in' ? Math.min(3, scale * 1.2) : Math.max(0.5, scale / 1.2);
    await draw();
  });
  return () => { alive = false; io?.disconnect(); tasks.forEach(t => t.cancel()); doc?.destroy?.().catch?.(() => {}); };
}
