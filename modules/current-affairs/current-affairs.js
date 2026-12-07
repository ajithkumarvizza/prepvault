// Current affairs: entries the student writes or imports. Every entry must carry its source
// and publication date. Nothing is bundled, because current affairs dated by this app would
// be unverifiable. Quizzes use questions the student attaches to entries.
import { db, uid, logActivity } from '../../js/database.js';
import { html, raw, fmtDate, monthKey, debounce, downloadBlob, esc } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, toast, modal, confirmDialog } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';
import { toggleBookmark } from '../../js/user-data.js';
import { editQuestion } from '../../js/question-editor.js';
import { normalizeQuestion } from '../../js/content-loader.js';
import { buildCustom } from '../../js/examination-engine.js';
import { navigate } from '../../js/router.js';

export const CA_CATEGORIES = ['Economy', 'Banking & finance', 'RBI & monetary policy', 'Government schemes', 'Budget & fiscal', 'International', 'Agriculture & rural', 'Science & technology', 'Environment', 'Education & research', 'Reports & indices', 'Appointments & awards', 'Other'];
const monthLabel = m => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }); };

/** Validates and normalises one entry; returns [entry, error]. */
export function normaliseEntry(x, defaults = {}) {
  const e = { ...defaults, ...x };
  const title = String(e.title || '').trim();
  const body = String(e.body || e.summary || '').trim();
  const publishedOn = String(e.publishedOn || e.date || '').slice(0, 10);
  const source = typeof e.source === 'string' ? { name: e.source } : (e.source || {});
  if (!title) return [null, 'missing title'];
  if (!body) return [null, `“${title}”: missing body`];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(publishedOn) || isNaN(new Date(publishedOn).getTime())) return [null, `“${title}”: publication date must be YYYY-MM-DD`];
  if (!String(source.name || '').trim()) return [null, `“${title}”: source name is required`];
  return [{
    id: e.id || uid('ca'), title, body, publishedOn, month: publishedOn.slice(0, 7),
    category: CA_CATEGORIES.includes(e.category) ? e.category : 'Other',
    examId: ['ugc-net', 'rbi-grade-b', 'both'].includes(e.examId) ? e.examId : 'both',
    source: { name: String(source.name).trim(), url: String(source.url || '').trim() },
    tags: Array.isArray(e.tags) ? e.tags.map(String) : String(e.tags || '').split(',').map(s => s.trim()).filter(Boolean),
    questionIds: e.questionIds || [], origin: 'user-import', createdAt: e.createdAt || Date.now(), updatedAt: Date.now(),
  }, null];
}

/** Splits extracted document text into draft entries: a short line followed by a paragraph starts an entry. */
export function splitIntoDrafts(text) {
  const blocks = text.replace(/\r/g, '').split(/\n\s*\n+/).map(b => b.trim()).filter(Boolean);
  const drafts = [];
  for (const b of blocks) {
    const lines = b.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length > 1 && lines[0].length <= 120 && !/[.;:]$/.test(lines[0])) drafts.push({ title: lines[0].replace(/^[\d•\-*.)\s]+/, ''), body: lines.slice(1).join(' ') });
    else if (drafts.length && b.length < 400 && !/^[A-Z][^.]{0,100}$/.test(b)) drafts[drafts.length - 1].body += '\n\n' + lines.join(' ');
    else drafts.push({ title: lines[0].slice(0, 100).replace(/^[\d•\-*.)\s]+/, ''), body: lines.join(' ') });
  }
  return drafts.filter(d => d.title && d.body);
}

function entryForm(e = {}, profile) {
  return String(html`<form class="stack" id="ca-form">
    <div class="field"><label for="ca-title">Headline</label><input class="input" id="ca-title" value="${e.title || ''}" required autofocus></div>
    <div class="field"><label for="ca-body">Summary / notes</label><textarea class="textarea" id="ca-body" style="min-height:140px">${e.body || ''}</textarea></div>
    <div class="form-grid">
      <div class="field"><label for="ca-date">Publication date</label><input class="input" type="date" id="ca-date" value="${e.publishedOn || new Date().toISOString().slice(0, 10)}" required></div>
      <div class="field"><label for="ca-cat">Category</label><select class="select" id="ca-cat">${CA_CATEGORIES.map(c => html`<option ${c === e.category ? 'selected' : ''}>${c}</option>`)}</select></div>
      <div class="field"><label for="ca-exam">Relevant for</label><select class="select" id="ca-exam">${[['both', 'Both examinations'], ['rbi-grade-b', 'RBI Grade B'], ['ugc-net', 'UGC NET']].map(([v, l]) => html`<option value="${v}" ${v === (e.examId || (profile?.activeExam === 'ugc-net' ? 'ugc-net' : 'both')) ? 'selected' : ''}>${l}</option>`)}</select></div>
    </div>
    <div class="form-grid">
      <div class="field"><label for="ca-src">Source name</label><input class="input" id="ca-src" value="${e.source?.name || ''}" placeholder="e.g. RBI press release, PIB, The Hindu" required></div>
      <div class="field"><label for="ca-url">Source URL (optional)</label><input class="input" id="ca-url" type="url" value="${e.source?.url || ''}" placeholder="https://…"></div>
    </div>
    <div class="field"><label for="ca-tags">Tags (comma separated)</label><input class="input" id="ca-tags" value="${(e.tags || []).join(', ')}"></div>
    <p class="xs" id="ca-err" style="color:var(--danger)"></p></form>`);
}
const readForm = el => ({ title: el.querySelector('#ca-title').value, body: el.querySelector('#ca-body').value, publishedOn: el.querySelector('#ca-date').value, category: el.querySelector('#ca-cat').value, examId: el.querySelector('#ca-exam').value, source: { name: el.querySelector('#ca-src').value, url: el.querySelector('#ca-url').value }, tags: el.querySelector('#ca-tags').value });

async function editEntry(existing, profile) {
  let result = null;
  const v = await modal({ title: existing?.id ? 'Edit entry' : 'Add current-affairs entry', wide: true, iconName: 'newspaper', body: entryForm(existing || {}, profile),
    actions: [{ label: 'Cancel', value: null }, { label: 'Save entry', kind: 'primary', value: 'save', validate: el => {
      const [e, err] = normaliseEntry({ ...readForm(el), id: existing?.id, questionIds: existing?.questionIds, createdAt: existing?.createdAt });
      el.querySelector('#ca-err').textContent = err || ''; result = e; return !err; } }] });
  if (v !== 'save' || !result) return null;
  await db.currentAffairs.put(result);
  return result;
}

export async function render(view, { query }) {
  const profile = await getProfile();
  let month = query.month || 'all', cat = query.cat || 'all', examF = query.exam || 'all', q = '', openId = query.id || null, tab = query.tab || 'browse';
  const draft = { text: '', drafts: [], source: '', url: '', date: '', category: 'Other', examId: 'both', name: '' };

  async function draw() {
    const all = (await db.currentAffairs.toArray()).sort((a, b) => b.publishedOn.localeCompare(a.publishedOn));
    const months = [...new Set(all.map(e => e.month))].sort().reverse();
    const list = all.filter(e => (month === 'all' || e.month === month) && (cat === 'all' || e.category === cat) && (examF === 'all' || e.examId === examF || e.examId === 'both')
      && (!q || `${e.title} ${e.body} ${e.tags.join(' ')} ${e.source.name}`.toLowerCase().includes(q.toLowerCase())));
    const quizQ = list.reduce((n, e) => n + (e.questionIds || []).length, 0);
    const byMonth = new Map(); list.forEach(e => { if (!byMonth.has(e.month)) byMonth.set(e.month, []); byMonth.get(e.month).push(e); });

    view.innerHTML = String(html`
      ${pageHead({ title: 'Current Affairs', subtitle: 'Monthly current affairs that you add or import. Each entry keeps its source and publication date. The app ships no current-affairs content of its own, because it could not be kept accurate offline.',
        actions: String(html`<button class="btn" data-act="export" ${all.length ? '' : 'disabled'}>${icon('download')} Export JSON</button><button class="btn btn-primary" data-act="add">${icon('plus')} Add entry</button>`) })}
      <div class="tabs" style="margin-bottom:14px">${[['browse', 'Browse', 'newspaper'], ['import', 'Import', 'file-up'], ['quiz', 'Quiz', 'list-checks']].map(([k, l, ic]) => html`<button class="tab ${tab === k ? 'is-active' : ''}" data-tab="${k}">${icon(ic, 'xs')} ${l}</button>`)}</div>
      ${tab === 'browse' ? html`
        <div class="card" style="padding:12px;margin-bottom:14px"><div class="row">
          <input class="input" id="ca-q" placeholder="Search headlines, notes, tags or sources" value="${q}" style="flex:2;min-width:200px" aria-label="Search current affairs">
          <select class="select" id="ca-month" style="flex:1;min-width:150px" aria-label="Month"><option value="all">All months</option>${months.map(m => html`<option value="${m}" ${m === month ? 'selected' : ''}>${monthLabel(m)}</option>`)}</select>
          <select class="select" id="ca-catf" style="flex:1;min-width:150px" aria-label="Category"><option value="all">All categories</option>${CA_CATEGORIES.map(c => html`<option ${c === cat ? 'selected' : ''}>${c}</option>`)}</select>
          <select class="select" id="ca-examf" style="flex:1;min-width:140px" aria-label="Examination">${[['all', 'Any examination'], ['rbi-grade-b', 'RBI Grade B'], ['ugc-net', 'UGC NET']].map(([v, l]) => html`<option value="${v}" ${v === examF ? 'selected' : ''}>${l}</option>`)}</select>
        </div></div>
        ${!all.length ? html`<div class="card">${emptyState({ iconName: 'newspaper', title: 'No current affairs yet', text: 'Add entries as you read official releases (RBI, PIB, ministries) or newspapers, or import a monthly compilation as JSON or PDF. Always record the source and publication date.', action: '<div class="row" style="justify-content:center"><button class="btn btn-primary" data-act="add">Add the first entry</button><button class="btn" data-tab="import">Import</button></div>' })}</div>`
          : !list.length ? html`<div class="card">${emptyState({ iconName: 'search-x', title: 'Nothing matches these filters' })}</div>` : ''}
        ${[...byMonth.entries()].map(([m, es]) => html`<h2 style="font-size:16px;margin:16px 0 10px">${monthLabel(m)} <span class="muted small">· ${es.length} entr${es.length === 1 ? 'y' : 'ies'}</span></h2>
          <div class="stack">${es.map(e => html`<article class="card" id="ca-${e.id}" style="${e.id === openId ? 'outline:2px solid var(--brand)' : ''}">
            <div class="row-between" style="align-items:flex-start;gap:12px"><div><h3 style="font-size:15.5px;margin-bottom:4px">${e.title}</h3>
              <div class="row" style="gap:6px"><span class="badge">${e.category}</span><span class="badge">${e.examId === 'both' ? 'Both' : e.examId === 'ugc-net' ? 'UGC NET' : 'RBI Grade B'}</span>${(e.questionIds || []).length ? html`<span class="badge badge-insight">${icon('list-checks')} ${e.questionIds.length} quiz Q</span>` : ''}</div></div>
              <div class="row" style="gap:4px;flex-wrap:nowrap"><button class="icon-btn" data-bm="${e.id}" aria-label="Bookmark">${icon('bookmark')}</button><button class="icon-btn" data-addq="${e.id}" aria-label="Add quiz question" title="Add quiz question">${icon('list-plus')}</button><button class="icon-btn" data-edit="${e.id}" aria-label="Edit">${icon('pencil')}</button><button class="icon-btn" data-del="${e.id}" aria-label="Delete">${icon('trash-2')}</button></div></div>
            <p class="reading mt-2" style="white-space:pre-line">${e.body}</p>
            <p class="xs muted mt-2">${icon('link', 'xs')} Source: ${e.source.url ? html`<a href="${e.source.url}" target="_blank" rel="noopener noreferrer">${e.source.name}</a>` : e.source.name} · published ${fmtDate(new Date(e.publishedOn).getTime())}${e.tags.length ? ' · ' + e.tags.map(t => '#' + t).join(' ') : ''}</p>
          </article>`)}</div>`)}` : ''}
      ${tab === 'import' ? html`<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr));align-items:start">
        <section class="card"><div class="card-head"><h2>${icon('file-text')} From a PDF or text</h2></div>
          <p class="small text-2">Text is extracted on this device (scanned image PDFs need OCR first; paste the OCR text instead). The text is split into draft entries that you review before saving.</p>
          <div class="field mt-4"><label for="ca-file">PDF or .txt file</label><input class="input" type="file" id="ca-file" accept="application/pdf,.pdf,.txt,text/plain"></div>
          <div class="field mt-2"><label for="ca-text">…or paste text</label><textarea class="textarea" id="ca-text" style="min-height:120px">${draft.text}</textarea></div>
          <div class="form-grid mt-2">
            <div class="field"><label for="ca-dsrc">Source for these entries</label><input class="input" id="ca-dsrc" value="${draft.source}" placeholder="e.g. PIB monthly compilation"></div>
            <div class="field"><label for="ca-ddate">Publication date</label><input class="input" type="date" id="ca-ddate" value="${draft.date}"></div>
            <div class="field"><label for="ca-durl">Source URL (optional)</label><input class="input" id="ca-durl" value="${draft.url}"></div>
            <div class="field"><label for="ca-dcat">Default category</label><select class="select" id="ca-dcat">${CA_CATEGORIES.map(c => html`<option ${c === draft.category ? 'selected' : ''}>${c}</option>`)}</select></div>
          </div>
          <button class="btn mt-4" data-act="split">${icon('scissors')} Split into draft entries</button>
          ${draft.drafts.length ? html`<div class="mt-4"><p class="small"><strong>${draft.drafts.length} drafts.</strong> Untick any you don't want and correct headlines before saving.</p>
            <div class="stack mt-2" style="max-height:420px;overflow:auto">${draft.drafts.map((d, i) => html`<div class="card" style="padding:10px"><label class="check"><input type="checkbox" data-keep="${i}" ${d.keep !== false ? 'checked' : ''}> Keep</label>
              <input class="input mt-2" data-dt="${i}" value="${d.title}" aria-label="Headline ${i + 1}"><textarea class="textarea mt-2" data-db="${i}" style="min-height:60px">${d.body}</textarea></div>`)}</div>
            <button class="btn btn-primary mt-4" data-act="save-drafts">${icon('save')} Save selected entries</button></div>` : ''}
        </section>
        <section class="card"><div class="card-head"><h2>${icon('braces')} From JSON</h2></div>
          <p class="small text-2">Format: <code>{"items":[{"title","body","publishedOn":"YYYY-MM-DD","category","examId":"rbi-grade-b|ugc-net|both","source":{"name","url"},"tags":[]}]}</code>. Entries without a source name or a valid date are rejected.</p>
          <div class="field mt-4"><label for="ca-json">JSON file</label><input class="input" type="file" id="ca-json" accept="application/json,.json"></div>
        </section></div>` : ''}
      ${tab === 'quiz' ? html`<section class="card"><div class="card-head"><h2>${icon('list-checks')} Current-affairs quiz</h2></div>
        <p class="small text-2">Quizzes use only the questions you attach to entries (the ${icon('list-plus', 'xs')} button on each entry). With the filters below there ${quizQ === 1 ? 'is 1 question' : `are ${quizQ} questions`}.</p>
        <div class="row mt-4"><select class="select" id="ca-qmonth" style="max-width:240px" aria-label="Quiz month"><option value="all">All months</option>${months.map(m => html`<option value="${m}" ${m === month ? 'selected' : ''}>${monthLabel(m)}</option>`)}</select>
          <button class="btn btn-primary" data-act="quiz" ${quizQ ? '' : 'disabled'}>${icon('play')} Start quiz</button></div>
        ${!quizQ ? html`<p class="small muted mt-4">No quiz questions yet for this selection.</p>` : ''}</section>` : ''}`);

    const qi = view.querySelector('#ca-q');
    qi?.addEventListener('input', debounce(async ev => { q = ev.target.value; await redraw(); const s = view.querySelector('#ca-q'); s.focus(); s.setSelectionRange(q.length, q.length); }, 220));
    if (openId) view.querySelector('#ca-' + CSS.escape(openId))?.scrollIntoView({ block: 'center' });
  }
  const redraw = async () => { await draw(); window.lucide?.createIcons(); };
  const syncDraftInputs = () => {
    const g = id => view.querySelector(id);
    if (!g('#ca-text')) return;
    draft.text = g('#ca-text').value; draft.source = g('#ca-dsrc').value; draft.date = g('#ca-ddate').value; draft.url = g('#ca-durl').value; draft.category = g('#ca-dcat').value;
    view.querySelectorAll('[data-dt]').forEach(i => { draft.drafts[i.dataset.dt].title = i.value; });
    view.querySelectorAll('[data-db]').forEach(i => { draft.drafts[i.dataset.db].body = i.value; });
    view.querySelectorAll('[data-keep]').forEach(i => { draft.drafts[i.dataset.keep].keep = i.checked; });
  };
  await draw();

  view.addEventListener('change', async ev => {
    const t = ev.target;
    if (t.id === 'ca-month' || t.id === 'ca-qmonth') { month = t.value; await redraw(); }
    if (t.id === 'ca-catf') { cat = t.value; await redraw(); }
    if (t.id === 'ca-examf') { examF = t.value; await redraw(); }
    if (t.id === 'ca-file' && t.files[0]) {
      const f = t.files[0];
      try {
        if (/\.txt$/i.test(f.name) || f.type === 'text/plain') draft.text = await f.text();
        else {
          toast('Extracting text…', 'info', 1500);
          const { extractPdf } = await import('../../js/pdf-importer.js');
          const res = await extractPdf(await f.arrayBuffer());
          draft.text = res.pages.map(p => p.lines.join('\n')).join('\n\n');
          if (!draft.text.trim()) toast('No text layer found: this looks like a scanned PDF. Run OCR first and paste the text.', 'warning', 6000);
        }
        syncDraftInputs(); view.querySelector('#ca-text').value = draft.text;
      } catch (err) { toast('Could not read the file: ' + err.message, 'error'); }
    }
    if (t.id === 'ca-json' && t.files[0]) {
      try {
        const data = JSON.parse(await t.files[0].text());
        const items = Array.isArray(data) ? data : data.items || [];
        const ok = [], errors = [];
        for (const x of items) { const [e, err] = normaliseEntry(x); if (err) errors.push(err); else ok.push(e); }
        if (!ok.length) { toast(errors.length ? 'Nothing imported: ' + errors.slice(0, 2).join('; ') : 'No items found in the file', 'error', 6000); return; }
        const existing = await db.currentAffairs.toArray();
        const key = e => (e.title + '|' + e.publishedOn).toLowerCase();
        const seen = new Set(existing.map(key));
        const fresh = ok.filter(e => !seen.has(key(e)));
        await db.currentAffairs.bulkPut(fresh);
        await db.importHistory.put({ id: uid('imp'), kind: 'current-affairs', fileName: t.files[0].name, importedAt: Date.now(), count: fresh.length, skipped: ok.length - fresh.length, rejected: errors.length });
        await logActivity('import', { kind: 'current-affairs', count: fresh.length });
        toast(`Imported ${fresh.length} entr${fresh.length === 1 ? 'y' : 'ies'}${ok.length - fresh.length ? `, ${ok.length - fresh.length} duplicates skipped` : ''}${errors.length ? `, ${errors.length} rejected` : ''}`, errors.length ? 'warning' : 'success', 5000);
        tab = 'browse'; await redraw();
      } catch (err) { toast('Invalid JSON: ' + err.message, 'error'); }
    }
  });

  on(view, 'click', '[data-tab]', async (ev, b) => { syncDraftInputs(); tab = b.dataset.tab; await redraw(); });
  on(view, 'click', '[data-act]', async (ev, b) => {
    const act = b.dataset.act;
    if (act === 'add') { const e = await editEntry(null, profile); if (e) { toast('Entry saved', 'success', 1500); openId = e.id; tab = 'browse'; await redraw(); } }
    if (act === 'export') {
      const items = await db.currentAffairs.toArray();
      downloadBlob(new Blob([JSON.stringify({ items: items.map(({ questionIds, origin, ...r }) => r) }, null, 2)], { type: 'application/json' }), `current-affairs-${monthKey()}.json`);
    }
    if (act === 'split') {
      syncDraftInputs();
      if (!draft.text.trim()) { toast('Choose a file or paste text first', 'warning'); return; }
      draft.drafts = splitIntoDrafts(draft.text).slice(0, 300);
      if (!draft.drafts.length) toast('Could not find separate entries — try adding a blank line between items', 'warning');
      await redraw();
    }
    if (act === 'save-drafts') {
      syncDraftInputs();
      const chosen = draft.drafts.filter(d => d.keep !== false);
      const ok = [], errs = [];
      for (const d of chosen) { const [e, err] = normaliseEntry({ ...d, source: { name: draft.source, url: draft.url }, publishedOn: draft.date, category: draft.category, examId: 'both' }); if (err) errs.push(err); else ok.push(e); }
      if (errs.length) { toast('Fix before saving: ' + errs[0], 'error', 6000); return; }
      await db.currentAffairs.bulkPut(ok);
      await db.importHistory.put({ id: uid('imp'), kind: 'current-affairs', fileName: 'document text', importedAt: Date.now(), count: ok.length });
      toast(`Saved ${ok.length} entries`, 'success'); draft.drafts = []; draft.text = ''; tab = 'browse'; await redraw();
    }
    if (act === 'quiz') {
      const all = await db.currentAffairs.toArray();
      const ids = all.filter(e => month === 'all' || e.month === month).flatMap(e => e.questionIds || []);
      const exists = (await db.questionBank.bulkGet(ids)).filter(Boolean);
      if (!exists.length) { toast('No quiz questions found', 'warning'); return; }
      const examId = exists[0].examId;
      try {
        const test = await buildCustom({ examId, title: `Current affairs quiz — ${month === 'all' ? 'all months' : monthLabel(month)}`, kind: 'current-affairs', questionIds: exists.filter(x => x.examId === examId).map(x => x.id) });
        navigate(`/test/${test.id}`);
      } catch (err) { toast(err.message, 'error'); }
    }
  });
  on(view, 'click', '[data-edit]', async (ev, b) => { const cur = await db.currentAffairs.get(b.dataset.edit); if (await editEntry(cur, profile)) { toast('Saved', 'success', 1200); await redraw(); } });
  on(view, 'click', '[data-del]', async (ev, b) => {
    const cur = await db.currentAffairs.get(b.dataset.del);
    if (!await confirmDialog({ title: 'Delete this entry?', message: `“${cur.title}”${(cur.questionIds || []).length ? ' and its quiz questions' : ''} will be removed.`, confirmLabel: 'Delete', danger: true })) return;
    await db.questionBank.bulkDelete(cur.questionIds || []);
    await db.currentAffairs.delete(cur.id); await redraw();
  });
  on(view, 'click', '[data-bm]', async (ev, b) => {
    const cur = await db.currentAffairs.get(b.dataset.bm);
    const onNow = await toggleBookmark({ type: 'current-affairs', refId: cur.id, title: cur.title, href: `#/current-affairs?id=${cur.id}`, examId: cur.examId === 'both' ? null : cur.examId, meta: cur.month });
    toast(onNow ? 'Bookmarked' : 'Bookmark removed', 'success', 1200);
  });
  on(view, 'click', '[data-addq]', async (ev, b) => {
    const cur = await db.currentAffairs.get(b.dataset.addq);
    const examId = cur.examId === 'ugc-net' ? 'ugc-net' : 'rbi-grade-b';
    const subj = examId === 'rbi-grade-b' ? 'rbi-ga' : 'ugc-p1';
    const firstSubject = (await db.subjects.get(subj)) ? subj : (await db.subjects.where('examId').equals(examId).first())?.id;
    const qn = await editQuestion({ examId, subjectId: firstSubject, type: 'mcq', text: '', options: [], answer: [], source: { type: 'practice', reference: cur.source.name }, verification: 'unreviewed', explanation: cur.title }, { examId });
    if (!qn) return;
    const row = normalizeQuestion({ ...qn, id: qn.id || uid('q'), examId, bank: 'current-affairs', origin: 'user-import', caId: cur.id, source: { ...(qn.source || {}), type: qn.source?.type || 'practice', note: `Written by you from: ${cur.source.name}, ${cur.publishedOn}` } });
    await db.questionBank.put(row);
    await db.currentAffairs.update(cur.id, { questionIds: [...(cur.questionIds || []), row.id] });
    toast('Quiz question added', 'success', 1500); await redraw();
  });
}
