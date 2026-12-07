// Paper Import Management: every number on this page is counted from the records in this
// browser (catalogue + imported questions + answer keys). Nothing is estimated, and a
// percentage reaches 100 only when the records do.
import { db } from '../../js/database.js';
import { html, fmtDate, fmtNum } from '../../js/utils.js';
import { icon, pageHead, makeChart, chartColors, on, toast, icons } from '../../js/ui.js';
import { tabs } from '../../js/components.js';
import { STATUS, statusOf, examName } from '../../js/pyq-meta.js';

const pctStr = (a, b) => (b ? `${Math.floor((a / b) * 1000) / 10}%` : '—'); // floor: never rounds up to 100

export async function render(view, { query }) {
  let exam = query.exam || 'ugc-net';
  let groupBy = query.by || 'year';
  const [papers, questions, keys, logs] = await Promise.all([
    db.previousYearPapers.toArray(),
    db.questionBank.where('bank').equals('pyq').toArray(),
    db.answerKeys.toArray(),
    db.importHistory.toArray(),
  ]);
  const meta = await db.contentMeta.get('file:data/catalog/ugc-official-catalog.json');

  function stats(ps) {
    const ids = new Set(ps.map(p => p.id));
    const qs = questions.filter(q => ids.has(q.paperId));
    const byStatus = {}; for (const p of ps) { const s = statusOf(p); byStatus[s] = (byStatus[s] || 0) + 1; }
    const hashCount = new Map(); qs.forEach(q => q.hash && hashCount.set(q.hash, (hashCount.get(q.hash) || 0) + 1));
    const imported = ps.filter(p => (p.questionIds || []).length);
    return {
      total: ps.length,
      researched: ps.filter(p => statusOf(p) !== 'not-researched').length,
      available: ps.filter(p => p.availability === 'official-paper-available').length,
      imported: imported.length,
      papersVerified: byStatus.verified || 0,
      questions: qs.length,
      verifiedQ: qs.filter(q => q.verification === 'verified-against-pdf' || q.verification === 'verified').length,
      keyedQ: qs.filter(q => q.keyStatus === 'official' || q.keyStatus === 'dropped').length,
      keysImported: keys.filter(k => ids.has(k.paperId)).length,
      missingKeyPapers: imported.filter(p => !keys.some(k => k.paperId === p.id)).length,
      missingKeyQ: qs.filter(q => !(q.keyStatus === 'official' || q.keyStatus === 'dropped')).length,
      pending: byStatus['verification-pending'] || 0,
      failed: (byStatus.failed || 0) + (byStatus['import-incomplete'] || 0),
      duplicates: [...hashCount.values()].filter(n => n > 1).reduce((s, n) => s + n - 1, 0),
      byStatus,
    };
  }

  function groups(ps) {
    const key = p => groupBy === 'year' ? String(p.year) : (p.subjectName || p.subjectId || '—') + (groupBy === 'subject' && p.paper ? '' : '');
    const m = new Map();
    for (const p of ps) { const k = key(p); if (!m.has(k)) m.set(k, []); m.get(k).push(p); }
    const rows = [...m.entries()].map(([k, list]) => ({ k, list, s: stats(list) }));
    rows.sort((a, b) => groupBy === 'year' ? Number(b.k) - Number(a.k) : (b.s.imported - a.s.imported) || a.k.localeCompare(b.k));
    return rows;
  }

  function draw() {
    const ps = papers.filter(p => p.examId === exam);
    const s = stats(ps);
    const gs = groups(ps);
    const card = (label, value, sub = '', tone = '') => html`<div class="card stat-card" style="padding:14px"><span class="xs muted" style="text-transform:uppercase;letter-spacing:.05em;font-weight:700">${label}</span><strong style="font-size:24px;display:block;font-family:var(--font-display)" class="${tone ? 'text-' + tone : ''}">${value}</strong>${sub ? html`<span class="xs muted">${sub}</span>` : ''}</div>`;
    view.innerHTML = String(html`
      ${pageHead({ title: 'Paper Import Management', subtitle: 'Research, import and verification status of every previous-year paper record, counted from the records stored in this browser.',
        crumbs: [{ label: 'Previous-year papers', href: '#/pyq' }, { label: 'Import management' }],
        actions: String(html`<button class="btn" data-act="offline">${icon('download')} Keep original PDFs offline</button><a class="btn btn-primary" href="#/import?tab=pdf">${icon('file-up')} Import a paper</a>`) })}
      <div class="row" style="margin-bottom:14px">${tabs([['ugc-net', 'UGC NET'], ['rbi-grade-b', 'RBI Grade B']], exam, 'data-exam')}</div>
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:16px">
        ${card('Paper records', fmtNum(s.total), 'cycle × subject × paper')}
        ${card('Researched', fmtNum(s.researched), pctStr(s.researched, s.total) + ' of records')}
        ${card('Official source available', fmtNum(s.available))}
        ${card('Imported papers', fmtNum(s.imported), pctStr(s.imported, s.available) + ' of available')}
        ${card('Imported questions', fmtNum(s.questions))}
        ${card('Verified questions', fmtNum(s.verifiedQ), pctStr(s.verifiedQ, s.questions) + ' checked against the PDF', s.verifiedQ < s.questions ? 'warning' : 'success')}
        ${card('Answer keys imported', fmtNum(s.keysImported), `${fmtNum(s.keyedQ)} questions with an official answer`)}
        ${card('Missing answer keys', fmtNum(s.missingKeyPapers), `${fmtNum(s.missingKeyQ)} questions not officially verified`, s.missingKeyPapers ? 'warning' : '')}
        ${card('Verification pending', fmtNum(s.pending), 'imported papers')}
        ${card('Failed / incomplete', fmtNum(s.failed), 'broken link or text not fully extracted', s.failed ? 'danger' : '')}
        ${card('Duplicate questions', fmtNum(s.duplicates), 'same text in more than one paper')}
      </div>
      <section class="card" style="margin-bottom:16px"><div class="card-head"><h2>${icon('list-checks')} Records by status</h2></div>
        <div class="row" style="flex-wrap:wrap;gap:8px">${Object.entries(STATUS).sort((a, b) => a[1].order - b[1].order).map(([k, v]) => html`<a class="badge ${v.tone ? 'badge-' + v.tone : ''}" style="font-size:13px;padding:6px 10px" href="#/pyq?exam=${exam}&status=${k}">${v.label}: ${fmtNum(s.byStatus[k] || 0)}</a>`)}</div>
        ${exam === 'rbi-grade-b' ? html`<p class="small muted mt-2">RBI does not publish Grade B question papers or answer keys, so every RBI record is “Not publicly available”. Memory-based or coaching material can be imported under its own label; it is never counted as an official paper.</p>` : html`<p class="small muted mt-2">June 2009 – July 2018: official UGC NET Bureau archive (${meta ? 'catalogue loaded ' + fmtDate(meta.appliedAt) : 'catalogue not loaded yet'}; researched 7 December 2026). December 2018 onwards (NTA, computer-based): question papers were shown only in candidate logins and are not publicly available.</p>`}
      </section>
      ${exam === 'ugc-net' ? html`<section class="card" style="margin-bottom:16px"><div class="card-head"><h2>${icon('bar-chart-3')} Imported vs available, by year</h2></div><div class="chart-box" style="height:260px"><canvas id="im-chart"></canvas></div></section>` : ''}
      <section class="card"><div class="card-head"><h2>${icon('table')} Progress by ${groupBy}</h2>${tabs([['year', 'Year'], ['subject', 'Subject']], groupBy, 'data-by')}</div>
        <div class="table-wrap"><table class="table"><thead><tr><th>${groupBy === 'year' ? 'Year' : 'Subject'}</th><th class="num">Records</th><th class="num">Source available</th><th class="num">Imported</th><th class="num">Questions</th><th class="num">Verified Q</th><th class="num">Official key Q</th><th class="num">Failed</th><th>Progress</th></tr></thead><tbody>
          ${gs.slice(0, groupBy === 'subject' ? 120 : 60).map(g => html`<tr><td>${g.k}</td><td class="num">${g.s.total}</td><td class="num">${g.s.available}</td><td class="num">${g.s.imported}</td><td class="num">${g.s.questions}</td><td class="num">${g.s.verifiedQ}</td><td class="num">${g.s.keyedQ}</td><td class="num">${g.s.failed || ''}</td><td style="min-width:120px"><div class="progress" title="${pctStr(g.s.imported, g.s.available)} of available papers imported"><i style="width:${g.s.available ? Math.floor((g.s.imported / g.s.available) * 100) : 0}%"></i></div><span class="xs muted">${pctStr(g.s.imported, g.s.available)}</span></td></tr>`)}
        </tbody></table></div>
        ${groupBy === 'subject' && gs.length > 120 ? html`<p class="xs muted">Showing the first 120 subjects.</p>` : ''}
      </section>
      ${logs.length ? html`<section class="card mt-4"><div class="card-head"><h2>${icon('history')} Your import log</h2></div><div class="list">${logs.sort((a, b) => b.importedAt - a.importedAt).slice(0, 20).map(l => html`<div class="list-item"><span class="list-item__body"><span class="list-item__title">${l.note || l.fileName || l.kind}</span><span class="list-item__meta">${fmtDate(l.importedAt)} · ${l.kind}${(l.count ?? l.added) != null ? ' · ' + (l.count ?? l.added) + ' items' : ''}</span></span></div>`)}</div></section>` : ''}`);
    icons(view);
    const cv = view.querySelector('#im-chart');
    if (cv) {
      const years = [...new Set(ps.map(p => p.year))].sort();
      const c = chartColors();
      const count = (y, f) => ps.filter(p => p.year === y && f(p)).length;
      makeChart(cv, { type: 'bar', data: { labels: years, datasets: [
        { label: 'Imported', data: years.map(y => count(y, p => (p.questionIds || []).length)), backgroundColor: c.success, stack: 's' },
        { label: 'Failed / incomplete', data: years.map(y => count(y, p => ['failed', 'import-incomplete'].includes(statusOf(p)))), backgroundColor: c.danger, stack: 's' },
        { label: 'Source available, not imported', data: years.map(y => count(y, p => statusOf(p) === 'source-available')), backgroundColor: c.info, stack: 's' },
        { label: 'Not publicly available', data: years.map(y => count(y, p => statusOf(p) === 'not-publicly-available')), backgroundColor: c.grid, stack: 's' },
      ] }, options: { maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true, type: 'logarithmic', title: { display: true, text: 'papers (log scale)' } } } } });
    }
  }
  draw();
  on(view, 'click', '[data-exam]', (e, b) => { exam = b.dataset.exam; draw(); });
  on(view, 'click', '[data-by]', (e, b) => { groupBy = b.dataset.by; draw(); });
  on(view, 'click', '[data-act="offline"]', async (e, b) => {
    const paths = papers.flatMap(p => [p.pdfPath, p.keyPdfPath]).filter(Boolean);
    if (!paths.length) { toast('No bundled PDFs to store', 'info'); return; }
    b.disabled = true; let done = 0, failed = 0;
    for (const path of paths) {
      try { const r = await fetch(path); if (!r.ok) throw 0; await r.arrayBuffer(); done++; } catch { failed++; }
      b.textContent = `Storing ${done + failed}/${paths.length}…`;
    }
    b.disabled = false; b.innerHTML = String(html`${icon('check')} PDFs stored offline`); icons(b);
    toast(failed ? `${done} PDFs stored; ${failed} could not be fetched (are you offline?)` : `${done} original PDFs are now available offline`, failed ? 'warning' : 'success');
  });
}
