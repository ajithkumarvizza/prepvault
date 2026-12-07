import { db, uid, logActivity } from '../../js/database.js';
import { html, fmtDateTime, questionHash, similarity, SOURCE_LABELS, esc } from '../../js/utils.js';
import { icon, icons, pageHead, emptyState, on, toast, confirmDialog, sourceBadge } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';
import { tabs, typeName } from '../../js/components.js';
import { extractPdf, renderPage, parseQuestions, parseAnswerKey, applyKey, suggestTopic } from '../../js/pdf-importer.js';
import { editQuestion } from '../../js/question-editor.js';
import { normalizeQuestion, importSyllabus } from '../../js/content-loader.js';
import { invalidateNames } from '../../js/syllabus-service.js';

const MAX_FILE = 60 * 1024 * 1024;

export async function render(view, { query }) {
  const profile = await getProfile();
  let tab = query.tab || 'pdf';
  // PDF import session state (in memory until saved)
  const st = { step: 1, file: null, buf: null, extracted: null, text: '', keyText: '', parsed: [], issues: [], keyProblems: [], meta: { examId: profile.activeExam, subjectId: '', year: new Date().getFullYear() - 1, cycle: '', paper: '', sourceType: 'official-original', sourceUrl: '', copyright: 'official-public-document', paperId: query.paper || '', expected: '' }, page: 1 };
  if (query.paper) {
    const p = await db.previousYearPapers.get(query.paper);
    if (p) Object.assign(st.meta, { examId: p.examId, subjectId: p.subjectId, year: p.year, cycle: p.cycle, paper: p.paper, sourceUrl: p.sourceUrl, expected: p.totalQuestions || '' });
  }

  async function draw() {
    const subjects = await db.subjects.where('examId').equals(st.meta.examId).toArray();
    const papers = await db.previousYearPapers.where('examId').equals(st.meta.examId).toArray();
    const hist = (await db.importHistory.toArray()).sort((a, b) => b.importedAt - a.importedAt);
    view.innerHTML = String(html`
      ${pageHead({ title: 'Content Import', subtitle: 'Bring in official papers, answer keys, syllabi and study material. Files are processed locally; nothing is uploaded anywhere.' })}
      <div style="margin-bottom:16px">${tabs([['pdf', 'Question paper (PDF / text)'], ['questions', 'Question file (JSON)'], ['syllabus', 'Syllabus (JSON)'], ['materials', 'Study material (JSON)'], ['history', `Import history (${hist.length})`]], tab)}</div>
      ${tab === 'pdf' ? pdfTab(subjects, papers) : ''}
      ${tab === 'questions' ? jsonTab('questions', 'Question file', 'A JSON file with {"questions":[...]} in the PrepVault question schema (as produced by Question Bank → Export). Duplicates (same normalised text and options) are skipped.') : ''}
      ${tab === 'syllabus' ? jsonTab('syllabus', 'Syllabus', 'A JSON syllabus: {"subjects":[{ "id", "examId", "name", "code", "units":[{ "id", "number", "name", "chapters":[{ "id", "name", "topics":[{ "id", "name", "subtopics":[] }] }] }] }]}. Transcribe from the official syllabus PDF; set "source" and "verification". Existing subjects with the same id are replaced by your version.') : ''}
      ${tab === 'materials' ? jsonTab('materials', 'Study material', 'A JSON file {"materials":[...]} in the study-material schema. Each item must reference an existing topicId and should carry a "source" with author and review status.') : ''}
      ${tab === 'history' ? (hist.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>When</th><th>Kind</th><th>File</th><th class="num">Added</th><th class="num">Skipped</th><th>Notes</th></tr></thead><tbody>${hist.map(h => html`<tr><td class="nowrap">${fmtDateTime(h.importedAt)}</td><td>${h.kind}</td><td>${h.fileName || '—'}</td><td class="num">${h.added ?? '—'}</td><td class="num">${h.skipped ?? '—'}</td><td class="small">${h.note || ''}</td></tr>`)}</tbody></table></div>` : html`<div class="card">${emptyState({ iconName: 'history', title: 'No imports yet' })}</div>`) : ''}`);
    icons(view);
    if (tab === 'pdf' && st.step === 3 && st.buf) drawPdfPage();
  }

  function pdfTab(subjects, papers) {
    const stepper = html`<div class="steps" style="max-width:520px">${[1, 2, 3, 4].map(i => html`<i class="${i <= st.step ? 'on' : ''}"></i>`)}</div>
      <p class="small muted" style="margin:-12px 0 16px">Step ${st.step} of 4: ${['Choose source', 'Extract & detect', 'Review & correct', 'Verify & save'][st.step - 1]}</p>`;
    if (st.step === 1) return html`${stepper}
      <div class="notice warning" style="margin-bottom:16px">${icon('scale')}<div><p><strong>Integrity and copyright.</strong> Import only documents you may lawfully use, preferably official papers and answer keys published by NTA or RBI. Label coaching or memory-based papers as “memory-based”. AI-generated questions must never be saved as previous-year questions.</p></div></div>
      <div class="grid grid-2">
        <section class="card"><h3 style="font-size:15px;margin-bottom:10px">${icon('file-text', 'xs')} Paper details</h3>
          <div class="form-grid">
            <div class="field"><label for="m-exam">Exam</label><select class="select" id="m-exam" data-m="examId"><option value="ugc-net" ${st.meta.examId === 'ugc-net' ? 'selected' : ''}>UGC NET</option><option value="rbi-grade-b" ${st.meta.examId === 'rbi-grade-b' ? 'selected' : ''}>RBI Grade B</option></select></div>
            <div class="field"><label for="m-subj">Subject / paper</label><select class="select" id="m-subj" data-m="subjectId"><option value="">Select…</option>${subjects.map(s => html`<option value="${s.id}" ${s.id === st.meta.subjectId ? 'selected' : ''}>${s.code ? s.code + ' — ' : ''}${s.name}</option>`)}</select></div>
            <div class="field"><label for="m-cat">Catalogue entry</label><select class="select" id="m-cat" data-m="paperId"><option value="">New paper record</option>${papers.map(p => html`<option value="${p.id}" ${p.id === st.meta.paperId ? 'selected' : ''}>${p.name}</option>`)}</select></div>
            <div class="field"><label for="m-year">Year</label><input class="input" id="m-year" type="number" data-m="year" value="${st.meta.year}"></div>
            <div class="field"><label for="m-cycle">Cycle / session</label><input class="input" id="m-cycle" data-m="cycle" value="${st.meta.cycle}" placeholder="e.g. December 2024"></div>
            <div class="field"><label for="m-paper">Paper</label><input class="input" id="m-paper" data-m="paper" value="${st.meta.paper}" placeholder="e.g. Paper 2 — Commerce"></div>
            <div class="field"><label for="m-exp">Expected questions</label><input class="input" id="m-exp" type="number" data-m="expected" value="${st.meta.expected}"></div>
            <div class="field"><label for="m-src">Source type</label><select class="select" id="m-src" data-m="sourceType">${['official-original', 'official-key-verified', 'memory-based', 'practice'].map(k => html`<option value="${k}" ${k === st.meta.sourceType ? 'selected' : ''}>${SOURCE_LABELS[k]}</option>`)}</select></div>
            <div class="field"><label for="m-url">Source document URL</label><input class="input" id="m-url" data-m="sourceUrl" value="${st.meta.sourceUrl}" placeholder="https://… (official page)"></div>
            <div class="field"><label for="m-copy">Copyright / licence status</label><select class="select" id="m-copy" data-m="copyright">${[['official-public-document', 'Official public document'], ['permission-obtained', 'Permission obtained'], ['personal-study-use', 'Personal study use only'], ['unknown', 'Unknown']].map(([v, l]) => html`<option value="${v}" ${v === st.meta.copyright ? 'selected' : ''}>${l}</option>`)}</select></div>
          </div></section>
        <section class="card"><h3 style="font-size:15px;margin-bottom:10px">${icon('upload', 'xs')} Question paper</h3>
          <label class="field"><span class="label">PDF file (text-based)</span><input class="input" type="file" id="pdf-file" accept="application/pdf,.pdf"></label>
          <p class="xs muted mt-2">Scanned (image-only) PDFs contain no text layer. On-device OCR is not bundled, so for those, OCR the file with a tool you trust and paste the text below.</p>
          <div class="field mt-4"><label for="paste">…or paste the paper text</label><textarea class="textarea" id="paste" placeholder="1. Question text&#10;(1) option&#10;(2) option…">${st.text}</textarea></div>
          <div class="field mt-4"><label for="key">Answer key (optional, paste)</label><textarea class="textarea" id="key" style="min-height:80px" placeholder="1. (3)  2. (1)  3-B … ; write “dropped” for dropped questions">${st.keyText}</textarea></div>
          <button class="btn btn-primary mt-4" data-act="extract">${icon('scan-text')} Extract questions</button></section>
      </div>`;
    if (st.step === 2 || st.step === 3) {
      const ok = st.parsed.filter(q => q.verified).length;
      return html`${stepper}
        ${st.extracted?.scannedPages?.length ? html`<div class="notice warning" style="margin-bottom:12px">${icon('scan')}<p>${st.extracted.scannedPages.length} page(s) have no text layer (likely scanned): ${st.extracted.scannedPages.slice(0, 20).join(', ')}. OCR is needed for those pages.</p></div>` : ''}
        ${[...st.issues, ...st.keyProblems].length ? html`<div class="notice danger" style="margin-bottom:12px">${icon('alert-triangle')}<div><p><strong>Sequence / key validation</strong></p><ul class="small">${[...st.issues, ...st.keyProblems].slice(0, 30).map(i => html`<li>${i}</li>`)}</ul></div></div>` : html`<div class="notice success" style="margin-bottom:12px">${icon('check')}<p>Question numbering is continuous${st.keyText ? ' and every question has a key' : ''}.</p></div>`}
        <div class="row-between" style="margin-bottom:12px"><span class="small"><strong>${st.parsed.length}</strong> detected · <strong>${st.parsed.filter(q => q.flags.length).length}</strong> flagged · <strong>${ok}</strong> verified</span>
          <div class="row"><button class="btn btn-sm" data-act="back">${icon('arrow-left')} Back</button><button class="btn btn-sm" data-act="verify-clean">${icon('check-check')} Verify all unflagged with keys</button><button class="btn btn-sm btn-primary" data-act="to-save" ${ok ? '' : 'disabled'}>${icon('arrow-right')} Continue to save (${ok})</button></div></div>
        <div class="grid" style="grid-template-columns:minmax(0,1fr) ${st.buf ? 'minmax(320px,44%)' : ''};align-items:start">
          <div class="stack" style="gap:10px">${st.parsed.map((q, i) => html`
            <article class="q-review ${q.verified ? 'correct' : q.flags.length || !q.answer?.length ? 'incorrect' : ''}">
              <div class="row-between"><div class="row"><strong>Q${q.number}</strong><span class="badge">${typeName(q.type)}</span>${q.answer?.length ? html`<span class="badge badge-success">Key: ${q.answer.join(',')}</span>` : q.keyStatus === 'dropped' ? html`<span class="badge badge-info">Dropped</span>` : html`<span class="badge badge-danger">No key</span>`}${q.topicName ? html`<span class="badge badge-insight" title="Suggested by keyword match — confirm">${q.topicName}</span>` : ''}</div>
                <div class="row"><button class="btn btn-sm" data-edit="${i}">${icon('pencil')} Correct</button><label class="check small"><input type="checkbox" data-verify="${i}" ${q.verified ? 'checked' : ''}> Verified</label></div></div>
              <div class="q-text small mt-2">${q.text}</div>
              ${q.options.map(o => html`<div class="opt small ${q.answer?.includes(o.id) ? 'key' : ''}"><strong>${o.id}.</strong> ${o.text}</div>`)}
              ${q.flags.length ? html`<p class="xs mt-2" style="color:var(--warning)">${icon('flag', 'xs')} ${q.flags.join(' · ')}</p>` : ''}
              ${q.duplicateOf ? html`<p class="xs mt-2" style="color:var(--danger)">Duplicate of ${q.duplicateOf} already in the bank — will be skipped.</p>` : ''}
            </article>`)}</div>
          ${st.buf ? html`<aside class="card" style="position:sticky;top:80px;padding:12px"><div class="row-between" style="margin-bottom:8px"><strong class="small">Source PDF</strong><div class="row"><button class="btn btn-sm" data-page="-1" aria-label="Previous page">${icon('chevron-left')}</button><span class="small" id="pg">${st.page}</span><button class="btn btn-sm" data-page="1" aria-label="Next page">${icon('chevron-right')}</button></div></div><div style="max-height:75vh;overflow:auto"><canvas id="pdf-canvas" style="width:100%"></canvas></div></aside>` : ''}
        </div>`;
    }
    if (st.step === 4) {
      const ver = st.parsed.filter(q => q.verified && !q.duplicateOf);
      return html`${stepper}<section class="card">
        <h3 style="font-size:16px">${icon('shield-check', 'xs')} Final verification</h3>
        <ul class="text-2 mt-2"><li>${ver.length} verified question(s) will be saved with source type <strong>${SOURCE_LABELS[st.meta.sourceType]}</strong>.</li>
          <li>${st.parsed.filter(q => !q.verified).length} unverified question(s) will <strong>not</strong> be saved.</li>
          <li>${st.parsed.filter(q => q.duplicateOf).length} duplicate(s) will be skipped.</li>
          <li>Paper record: ${st.meta.paper || st.meta.subjectId} · ${st.meta.cycle || st.meta.year}. The original file is not stored, only the extracted questions and your metadata.</li></ul>
        <label class="check mt-4"><input type="checkbox" id="attest"> I confirm these questions were checked against the source document, and the source type and copyright status are accurate.</label>
        <div class="row mt-4"><button class="btn" data-act="back">${icon('arrow-left')} Back to review</button><button class="btn btn-primary" data-act="save" disabled id="save-btn">${icon('save')} Save to local library</button></div></section>`;
    }
    return '';
  }

  function jsonTab(kind, label, help) {
    return html`<section class="card"><h3 style="font-size:15px;margin-bottom:6px">${label}</h3><p class="small text-2">${help}</p>
      <input class="input mt-2" type="file" accept="application/json,.json" data-json="${kind}">
      <div id="json-report" class="mt-4"></div></section>`;
  }

  async function drawPdfPage() {
    const c = view.querySelector('#pdf-canvas'); if (!c) return;
    try { const total = await renderPage(st.buf, st.page, c); st.total = total; view.querySelector('#pg').textContent = `${st.page} / ${total}`; } catch (e) { console.warn(e); }
  }

  async function runExtract() {
    const fileInput = view.querySelector('#pdf-file');
    st.text = view.querySelector('#paste').value; st.keyText = view.querySelector('#key').value;
    if (!st.meta.subjectId) { toast('Choose the subject / paper first', 'warning'); return; }
    const file = fileInput.files[0];
    if (file) {
      if (file.size > MAX_FILE) { toast('File too large (limit 60 MB)', 'error'); return; }
      if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) { toast('Please choose a PDF file', 'error'); return; }
      st.file = { name: file.name, size: file.size };
      st.buf = await file.arrayBuffer();
      const head = new Uint8Array(st.buf.slice(0, 5));
      if (String.fromCharCode(...head) !== '%PDF-') { toast('This file is not a valid PDF', 'error'); st.buf = null; return; }
      toast('Extracting text…', 'info', 1500);
      try { st.extracted = await extractPdf(st.buf.slice(0)); }
      catch (e) { toast('Could not read the PDF: ' + e.message, 'error', 7000); return; }
      st.text = st.extracted.pages.map(p => p.lines.join('\n')).join('\n');
      // answer key often appears at the end of official PDFs
      if (!st.keyText) { const m = st.text.match(/answer\s*key[\s\S]*$/i); if (m) st.keyText = m[0]; }
    }
    if (!st.text.trim()) { toast('Provide a PDF or paste the paper text', 'warning'); return; }
    const body = st.text.replace(/answer\s*key[\s\S]*$/i, '');
    const { questions, issues } = parseQuestions(body, { expectedCount: Number(st.meta.expected) || null });
    st.parsed = questions; st.issues = issues; st.keyProblems = [];
    if (st.keyText.trim()) st.keyProblems = applyKey(st.parsed, parseAnswerKey(st.keyText));
    // topic suggestions and duplicate detection
    const topics = await db.topics.where('subjectId').equals(st.meta.subjectId).toArray();
    const mats = new Map((await db.studyMaterials.where('subjectId').equals(st.meta.subjectId).toArray()).map(m => [m.topicId, m]));
    const existing = await db.questionBank.where('subjectId').equals(st.meta.subjectId).toArray();
    const hashes = new Map(existing.map(q => [q.hash, q.id]));
    for (const q of st.parsed) {
      const s = suggestTopic(q.text, topics, mats);
      if (s) { q.topicId = s.topic.id; q.unitId = s.topic.unitId; q.chapterId = s.topic.chapterId; q.topicName = s.topic.name; }
      const h = questionHash(q);
      if (hashes.has(h)) q.duplicateOf = hashes.get(h);
      else { const near = existing.find(e => similarity(e.text, q.text) > 0.92); if (near) q.flags.push(`Very similar to existing ${near.id}`); }
    }
    if (!st.parsed.length) { toast('No numbered questions were detected. Check the text format.', 'warning', 6000); return; }
    st.step = 3; draw();
  }

  async function savePaper() {
    const m = st.meta;
    const verified = st.parsed.filter(q => q.verified && !q.duplicateOf);
    const paperId = m.paperId || uid('pyq-user');
    const existing = await db.previousYearPapers.get(paperId);
    const subj = await db.subjects.get(m.subjectId);
    const questionIds = [];
    const rows = verified.map(q => {
      const id = `${paperId}-q${String(q.number).padStart(3, '0')}`;
      questionIds.push(id);
      return normalizeQuestion({
        id, examId: m.examId, subjectId: m.subjectId, unitId: q.unitId || null, chapterId: q.chapterId || null, topicId: q.topicId || null,
        type: q.type, text: q.text, options: q.options, answer: q.answer || [], keyStatus: q.keyStatus, explanation: q.explanation || '', difficulty: q.difficulty || null,
        year: Number(m.year) || null, paperId, number: q.number, tags: [m.cycle].filter(Boolean),
        source: { type: m.sourceType, label: SOURCE_LABELS[m.sourceType], url: m.sourceUrl, document: st.file?.name, reference: `${m.paper || subj?.name} Q.${q.number}`, copyright: m.copyright },
        verification: 'verified', verifiedAt: Date.now(),
      }, { bank: 'user-import', origin: 'user-import' });
    });
    await db.transaction('rw', db.questionBank, db.previousYearPapers, db.answerKeys, db.importHistory, async () => {
      await db.questionBank.bulkPut(rows);
      await db.previousYearPapers.put({
        ...(existing || {}), id: paperId, examId: m.examId, subjectId: m.subjectId, name: existing?.name || `${m.examId === 'ugc-net' ? 'UGC NET' : 'RBI Grade B'} ${m.cycle || m.year} — ${m.paper || subj?.name}`,
        authority: m.examId === 'ugc-net' ? 'National Testing Agency' : 'Reserve Bank of India', year: Number(m.year) || existing?.year, cycle: m.cycle || existing?.cycle, paper: m.paper || existing?.paper,
        totalQuestions: Number(m.expected) || existing?.totalQuestions || rows.length, sourceUrl: m.sourceUrl || existing?.sourceUrl, sourceDocument: st.file?.name || 'pasted text',
        questionIds: [...new Set([...(existing?.questionIds || []), ...questionIds])], importStatus: 'imported',
        verificationStatus: m.sourceType.startsWith('official') ? 'verified-by-user' : 'memory-based', availability: m.sourceType.startsWith('official') ? 'official-paper-available' : existing?.availability,
        answerKeyStatus: st.keyText.trim() ? 'imported' : existing?.answerKeyStatus || 'missing', copyrightStatus: m.copyright, importedAt: Date.now(), origin: existing?.origin === 'catalog' ? 'catalog' : 'user-import', sourceType: m.sourceType,
      });
      if (st.keyText.trim()) await db.answerKeys.put({ id: 'key-' + paperId, paperId, text: st.keyText.slice(0, 20000), importedAt: Date.now() });
      await db.importHistory.add({ id: uid('imp'), kind: 'paper', fileName: st.file?.name || 'pasted text', importedAt: Date.now(), added: rows.length, skipped: st.parsed.length - rows.length, note: `${m.paper || m.subjectId} ${m.cycle || m.year} — ${SOURCE_LABELS[m.sourceType]}` });
    });
    await logActivity('import', { what: `${rows.length} questions` });
    toast(`Saved ${rows.length} verified questions to the local library`, 'success');
    location.hash = `#/pyq/${paperId}`;
  }

  async function importJson(kind, file) {
    const rep = view.querySelector('#json-report');
    let data;
    try { if (file.size > MAX_FILE) throw new Error('File too large'); data = JSON.parse(await file.text()); }
    catch (e) { rep.innerHTML = `<div class="notice danger"><p>Could not read JSON: ${esc(e.message)}</p></div>`; return; }
    let added = 0, skipped = 0; const problems = [];
    if (kind === 'questions') {
      const qs = Array.isArray(data) ? data : data.questions;
      if (!Array.isArray(qs)) { rep.innerHTML = '<div class="notice danger"><p>Expected {"questions": [...]}.</p></div>'; return; }
      const existing = new Set((await db.questionBank.toArray()).map(q => q.hash));
      const subjects = new Set((await db.subjects.toArray()).map(s => s.id));
      const rows = [];
      for (const [i, q] of qs.entries()) {
        if (!q || typeof q.text !== 'string' || !q.examId || !subjects.has(q.subjectId)) { skipped++; problems.push(`Item ${i + 1}: missing text, examId or a known subjectId`); continue; }
        if (q.type !== 'numerical' && q.type !== 'descriptive' && (!Array.isArray(q.options) || !Array.isArray(q.answer) || !q.answer.every(a => q.options.some(o => o.id === a)))) { skipped++; problems.push(`Item ${i + 1}: answer does not match options`); continue; }
        const src = q.source || { type: 'practice' };
        const fromRequest = !!(data.generationRequestId || src.requestId);
        // Integrity: generated questions are always labelled as such and never enter the previous-year bank.
        if (fromRequest && !['ai-generated', 'practice'].includes(src.type)) { skipped++; problems.push(`Item ${i + 1}: created for a generation request, so its source.type must be "ai-generated" or "practice"`); continue; }
        if (['official-original', 'official-key-verified'].includes(src.type) && !src.url && !src.reference) { skipped++; problems.push(`Item ${i + 1}: marked official but has no source URL or reference; not imported`); continue; }
        const bank = src.type === 'ai-generated' ? 'ai-generated' : src.type?.startsWith('official') ? 'user-import' : (q.bank && q.bank !== 'pyq' ? q.bank : 'user-import');
        const norm = normalizeQuestion({ ...q, bank, id: q.id || uid('q-imp'), source: src, ...(src.type === 'ai-generated' ? { verification: q.verification === 'verified' ? 'verified' : 'unreviewed' } : {}) }, { bank, origin: 'user-import' });
        if (existing.has(norm.hash)) { skipped++; continue; }
        existing.add(norm.hash); rows.push(norm);
      }
      await db.questionBank.bulkPut(rows); added = rows.length;
    } else if (kind === 'syllabus') {
      try { added = await importSyllabus(data, 'user-import'); invalidateNames(); } catch (e) { problems.push(e.message); }
    } else if (kind === 'materials') {
      const ms = data.materials;
      if (!Array.isArray(ms)) { rep.innerHTML = '<div class="notice danger"><p>Expected {"materials": [...]}.</p></div>'; return; }
      const rows = [];
      for (const [i, m] of ms.entries()) {
        const t = m?.topicId && await db.topics.get(m.topicId);
        if (!t || !m.title) { skipped++; problems.push(`Item ${i + 1}: unknown topicId or missing title`); continue; }
        if (!m.source) problems.push(`Item ${i + 1}: no source given — marked as your own content`);
        rows.push({ ...m, id: m.id || 'mat-user-' + m.topicId, examId: t.examId, subjectId: t.subjectId, unitId: t.unitId, chapterId: t.chapterId, origin: 'user-import', source: m.source || { type: 'user', author: 'You', reviewStatus: 'own-content' } });
      }
      await db.studyMaterials.bulkPut(rows); added = rows.length;
    }
    await db.importHistory.add({ id: uid('imp'), kind, fileName: file.name, importedAt: Date.now(), added, skipped, note: problems.slice(0, 3).join('; ') });
    await logActivity('import', { what: `${added} ${kind}` });
    rep.innerHTML = String(html`<div class="notice ${added ? 'success' : 'warning'}">${icon(added ? 'check' : 'alert-triangle')}<div><p>Imported ${added}, skipped ${skipped}.</p>${problems.length ? html`<ul class="small">${problems.slice(0, 20).map(p => html`<li>${p}</li>`)}</ul>` : ''}</div></div>`);
    icons(rep);
  }

  await draw();
  view.addEventListener('change', async e => {
    const el = e.target;
    if (el.dataset.m) { st.meta[el.dataset.m] = el.value; if (el.dataset.m === 'examId') { st.meta.subjectId = ''; st.meta.paperId = ''; draw(); } if (el.dataset.m === 'paperId' && el.value) { const p = await db.previousYearPapers.get(el.value); Object.assign(st.meta, { subjectId: p.subjectId, year: p.year, cycle: p.cycle, paper: p.paper, expected: p.totalQuestions || '', sourceUrl: p.sourceUrl }); draw(); } }
    if (el.dataset.verify) { st.parsed[Number(el.dataset.verify)].verified = el.checked; draw(); }
    if (el.dataset.json && el.files[0]) importJson(el.dataset.json, el.files[0]);
    if (el.id === 'attest') view.querySelector('#save-btn').disabled = !el.checked;
  });
  view.addEventListener('input', e => {
    if (e.target.id === 'paste') st.text = e.target.value;
    if (e.target.id === 'key') st.keyText = e.target.value;
    if (e.target.dataset.m && e.target.tagName === 'INPUT') st.meta[e.target.dataset.m] = e.target.value;
  });
  on(view, 'click', '[data-tab]', (e, b) => { tab = b.dataset.tab; draw(); });
  on(view, 'click', '[data-page]', (e, b) => { st.page = Math.max(1, Math.min(st.total || 1, st.page + Number(b.dataset.page))); drawPdfPage(); });
  on(view, 'click', '[data-edit]', async (e, b) => {
    const i = Number(b.dataset.edit); const q = st.parsed[i];
    const edited = await editQuestion({ ...q, examId: st.meta.examId, subjectId: st.meta.subjectId, source: { type: st.meta.sourceType }, verification: 'unreviewed' }, { examId: st.meta.examId });
    if (!edited) return;
    const topic = edited.topicId ? await db.topics.get(edited.topicId) : null;
    st.parsed[i] = { ...q, ...edited, number: q.number, flags: [], topicName: topic?.name, verified: false };
    toast('Corrected — tick “Verified” when it matches the source', 'success', 2500); draw();
  });
  on(view, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act;
    if (act === 'extract') return runExtract();
    if (act === 'back') { st.step = st.step === 4 ? 3 : 1; return draw(); }
    if (act === 'verify-clean') { let n = 0; st.parsed.forEach(q => { if (!q.flags.length && q.answer?.length && !q.duplicateOf) { q.verified = true; n++; } }); toast(`${n} clean question(s) marked verified. Still spot-check them against the PDF.`, 'info', 4000); return draw(); }
    if (act === 'to-save') { st.step = 4; return draw(); }
    if (act === 'save') { if (await confirmDialog({ title: 'Save verified questions?', message: 'They will appear in the Previous-Year Library and the Question Bank.', confirmLabel: 'Save' })) savePaper(); }
  });
}
export { sourceBadge };
