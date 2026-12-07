import { db, logActivity } from '../../js/database.js';
import { html, raw, debounce, relTime } from '../../js/utils.js';
import { icon, icons, pageHead, emptyState, toast, on, verificationBadge, sourceBadge, progressBar, confirmDialog } from '../../js/ui.js';
import { nameMaps } from '../../js/syllabus-service.js';
import { toggleBookmark, isBookmarked, getProgress, setProgress, notesFor, saveNote, deleteNote, highlightsFor, addHighlight, removeHighlight } from '../../js/user-data.js';
import { questionReview, tabs } from '../../js/components.js';
import { buildCustom } from '../../js/examination-engine.js';
import { logStudy } from '../../js/analytics-engine.js';
import { navigate } from '../../js/router.js';

export async function render(view, { params, query }) {
  const topic = await db.topics.get(params.topicId);
  if (!topic) { view.innerHTML = String(emptyState({ iconName: 'book-x', title: 'Topic not found', action: '<a class="btn" href="#/library">Back to library</a>' })); return; }
  const names = await nameMaps();
  const mat = await db.studyMaterials.where('topicId').equals(topic.id).first();
  const questions = await db.questionBank.where('topicId').equals(topic.id).toArray();
  const pyqs = questions.filter(q => ['official-original', 'official-key-verified'].includes(q.sourceType));
  const siblings = (await db.topics.where('subjectId').equals(topic.subjectId).toArray()).sort((a, b) => a.chapterId.localeCompare(b.chapterId) || (a.order ?? 0) - (b.order ?? 0));
  const idx = siblings.findIndex(t => t.id === topic.id);
  let progress = await getProgress(topic.id);
  progress = await setProgress(topic, { status: progress?.status === 'completed' ? 'completed' : 'reading', opens: (progress?.opens || 0) + 1, lastOpenedAt: Date.now() });
  await logActivity('topic-open', { topicId: topic.id });
  let tab = query.tab || 'notes';
  const startedAt = Date.now();
  let visibleMs = 0, visibleSince = document.visibilityState === 'visible' ? Date.now() : null;
  const onVis = () => {
    if (document.visibilityState === 'visible') visibleSince = Date.now();
    else if (visibleSince) { visibleMs += Date.now() - visibleSince; visibleSince = null; }
  };
  document.addEventListener('visibilitychange', onVis);

  async function draw() {
    const bm = await isBookmarked('topic', topic.id);
    const notes = await notesFor('topic', topic.id);
    const hls = await highlightsFor(topic.id);
    view.innerHTML = String(html`
      <div class="reader-progress" id="rp" style="width:${progress.scrollPct || 0}%"></div>
      ${pageHead({ title: topic.name, subtitle: topic.subtopics?.length ? 'Covers: ' + topic.subtopics.join(' · ') : '',
        crumbs: [{ label: names.get(topic.subjectId)?.name, href: `#/materials/${topic.subjectId}` }, { label: names.get(topic.unitId)?.name, href: `#/syllabus/${topic.subjectId}?unit=${topic.unitId}` }, { label: names.get(topic.chapterId)?.name, href: `#/chapter/${topic.chapterId}` }],
        actions: String(html`
          <button class="btn ${bm ? 'btn-insight' : ''}" data-act="bookmark" aria-pressed="${bm}">${icon(bm ? 'bookmark-check' : 'bookmark')} ${bm ? 'Bookmarked' : 'Bookmark'}</button>
          ${mat ? html`<button class="btn" data-act="print">${icon('file-down')} Save as PDF</button>` : ''}
          <button class="btn ${progress.status === 'completed' ? '' : 'btn-primary'}" data-act="complete">${icon(progress.status === 'completed' ? 'rotate-ccw' : 'check-circle-2')} ${progress.status === 'completed' ? 'Mark as not completed' : 'Mark as completed'}</button>`) })}
      <div class="row" style="margin-bottom:16px">${tabs([['notes', 'Study notes'], ['revision', 'Quick revision'], ['practice', `Practice (${questions.length})`], ['pyq', `Previous-year (${pyqs.length})`], ['mynotes', `My notes (${notes.length})`]], tab)}</div>
      <div class="reader">
        <div class="card" id="content" style="padding:28px">${renderTab(tab, { mat, questions, pyqs, notes, topic })}</div>
        <aside class="reader__aside">
          <div class="card">
            <div class="row-between small"><span class="text-2">Reading progress</span><strong id="rp-num">${Math.round(progress.scrollPct || 0)}%</strong></div>
            ${progressBar(progress.scrollPct || 0)}
            <p class="xs muted mt-2" style="margin-bottom:0">Status: <strong>${progress.status}</strong> · opened ${progress.opens} time${progress.opens > 1 ? 's' : ''}${progress.completedAt ? ' · completed ' + relTime(progress.completedAt) : ''}</p>
          </div>
          ${questions.length ? html`<div class="card card-insight"><h3 style="font-size:14px;margin-bottom:6px">${icon('timer', 'xs')} Topic practice</h3><p class="small text-2">${questions.length} question${questions.length > 1 ? 's' : ''} mapped to this topic. Results feed your weak-area analysis.</p><button class="btn btn-primary btn-block" data-act="practice">${icon('play')} Start ${Math.min(questions.length, 20)}-question quiz</button></div>` : ''}
          <div class="card"><h3 style="font-size:14px;margin-bottom:8px">${icon('highlighter', 'xs')} Highlights</h3>
            <p class="xs muted">Select text in the notes, then press <span class="kbd">H</span> or the button.</p>
            <button class="btn btn-sm btn-block" data-act="highlight">${icon('highlighter')} Highlight selection</button>
            <div class="list mt-2">${hls.map(h => html`<div class="list-item" style="padding:6px 0"><span class="list-item__body small"><mark>${h.text.slice(0, 90)}</mark></span><button class="icon-btn" data-unhl="${h.id}" aria-label="Remove highlight">${icon('x')}</button></div>`)}</div>
          </div>
          <div class="card"><h3 style="font-size:14px;margin-bottom:8px">${icon('notebook-pen', 'xs')} Quick note</h3>
            <textarea class="textarea" id="quick-note" placeholder="Write a note for this topic…" style="min-height:80px"></textarea>
            <button class="btn btn-sm btn-block mt-2" data-act="save-note">${icon('save')} Save note</button></div>
          <div class="row-between">
            ${idx > 0 ? html`<a class="btn btn-sm" href="#/topic/${siblings[idx - 1].id}" title="${siblings[idx - 1].name}">${icon('arrow-left')} Previous</a>` : html`<span></span>`}
            ${idx < siblings.length - 1 ? html`<a class="btn btn-sm" href="#/topic/${siblings[idx + 1].id}" title="${siblings[idx + 1].name}">Next ${icon('arrow-right')}</a>` : ''}
          </div>
        </aside>
      </div>`);
    icons(view);
    applyHighlights(view.querySelector('#content'), hls);
  }

  function renderTab(t, { mat, questions, pyqs, notes }) {
    if (t === 'notes') return mat ? materialHtml(mat) : emptyState({ iconName: 'file-question', title: 'Study notes not available yet', text: 'No notes are bundled for this topic, and nothing has been made up to fill the gap. Use the syllabus outline, practise the mapped questions, or import your own material from Content Import.', action: '<a class="btn" href="#/import?tab=materials">Import material</a>' });
    if (t === 'revision') return mat ? html`<h2 style="font-size:18px;margin-bottom:10px">Quick revision</h2><ul class="prose">${(mat.revisionNotes || []).map(r => html`<li>${r}</li>`)}</ul>
      ${mat.keyPoints?.length ? html`<h3 class="mt-6" style="font-size:15px">Key points</h3><ul class="prose">${mat.keyPoints.map(k => html`<li>${k}</li>`)}</ul>` : ''}
      ${mat.formulas?.length ? html`<h3 class="mt-6" style="font-size:15px">Formulas</h3>${mat.formulas.map(f => html`<div class="formula mt-2"><strong>${f.name}:</strong> ${f.expression}${f.note ? html`\n${f.note}` : ''}</div>`)}` : ''}`
      : emptyState({ iconName: 'list-checks', title: 'No revision notes yet' });
    if (t === 'practice') return questions.length ? html`<p class="small muted">Answers are hidden until you reveal them. For scored practice, start a quiz instead.</p>${questions.map((q, i) => html`<details class="q-review mt-2"><summary style="cursor:pointer"><strong>Q${i + 1}.</strong> ${q.text.split('\n')[0].slice(0, 140)}</summary><div class="mt-2">${questionReview(q, { showKey: true })}</div></details>`)}`
      : emptyState({ iconName: 'help-circle', title: 'No practice questions mapped to this topic yet' });
    if (t === 'pyq') return pyqs.length ? html`${pyqs.map((q, i) => questionReview(q, { index: i + 1 }))}` : emptyState({ iconName: 'archive', title: 'No verified previous-year questions for this topic', text: 'Questions appear here only after an official paper has been imported, mapped to topics and verified. Practice questions are never shown as previous-year questions.', action: '<a class="btn" href="#/pyq">Previous-year library</a>' });
    if (t === 'mynotes') return html`<div class="field"><label for="note-body">New note</label><textarea class="textarea" id="note-body" placeholder="Your own explanation, mnemonic or doubt…"></textarea></div><button class="btn btn-primary mt-2" data-act="save-note-main">${icon('save')} Save note</button>
      <div class="stack mt-6">${notes.map(n => html`<div class="card" style="padding:14px;background:var(--bg-sunken)"><div class="row-between"><span class="xs muted">${relTime(n.updatedAt)}</span><button class="icon-btn" data-delnote="${n.id}" aria-label="Delete note">${icon('trash-2')}</button></div><p style="white-space:pre-wrap;margin:6px 0 0">${n.body}</p></div>`)}</div>`;
    return '';
  }

  await draw();

  const saveScroll = debounce(async pct => { progress = await setProgress(topic, { scrollPct: Math.max(progress.scrollPct || 0, pct) }); }, 800);
  const onScroll = () => {
    const el = view.querySelector('#content'); if (!el || tab !== 'notes') return;
    const r = el.getBoundingClientRect();
    const pct = Math.max(0, Math.min(100, ((window.innerHeight - r.top) / r.height) * 100));
    const bar = document.getElementById('rp'); if (bar) bar.style.width = pct + '%';
    const n = document.getElementById('rp-num'); if (n) n.textContent = Math.round(Math.max(progress.scrollPct || 0, pct)) + '%';
    saveScroll(Math.round(pct));
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  const onKey = e => { if (e.key.toLowerCase() === 'h' && !e.target.closest('input,textarea')) doHighlight(); };
  document.addEventListener('keydown', onKey);

  async function doHighlight() {
    const sel = window.getSelection(); const text = sel?.toString().trim();
    if (!text || text.length < 3) { toast('Select some text in the notes first', 'warning'); return; }
    if (!view.querySelector('#content')?.contains(sel.anchorNode)) { toast('Highlights work inside the study notes', 'warning'); return; }
    await addHighlight(topic.id, text); sel.removeAllRanges();
    toast('Highlight saved', 'success', 1800); draw();
  }

  on(view, 'click', '[data-tab]', (e, b) => { tab = b.dataset.tab; draw(); });
  on(view, 'click', '[data-unhl]', async (e, b) => { await removeHighlight(b.dataset.unhl); draw(); });
  on(view, 'click', '[data-delnote]', async (e, b) => { if (await confirmDialog({ title: 'Delete note?', message: 'This note will be removed from this device.', confirmLabel: 'Delete', danger: true })) { await deleteNote(b.dataset.delnote); draw(); } });
  on(view, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act;
    if (act === 'bookmark') {
      const on_ = await toggleBookmark({ type: 'topic', refId: topic.id, title: topic.name, href: `#/topic/${topic.id}`, examId: topic.examId, meta: names.get(topic.subjectId)?.name });
      toast(on_ ? 'Bookmarked' : 'Bookmark removed', 'success', 1600); draw();
    } else if (act === 'complete') {
      progress = await setProgress(topic, progress.status === 'completed' ? { status: 'reading', completedAt: null } : { status: 'completed', scrollPct: 100 });
      toast(progress.status === 'completed' ? 'Topic completed. A revision is scheduled for tomorrow.' : 'Marked as not completed', 'success'); draw();
    } else if (act === 'practice') {
      await startPractice();
    } else if (act === 'highlight') doHighlight();
    else if (act === 'print') window.print();
    else if (act === 'save-note' || act === 'save-note-main') {
      const ta = view.querySelector(act === 'save-note' ? '#quick-note' : '#note-body');
      if (!ta.value.trim()) { toast('Write something first', 'warning'); return; }
      await saveNote({ refType: 'topic', refId: topic.id, title: topic.name, body: ta.value.trim(), examId: topic.examId, href: `#/topic/${topic.id}` });
      toast('Note saved', 'success', 1600); draw();
    }
  });

  async function startPractice() {
    try {
      const test = await buildCustom({ examId: topic.examId, title: `Topic quiz: ${topic.name}`, kind: 'topic', filter: { topicId: topic.id }, count: 20 });
      navigate(`/test/${test.id}`);
    } catch (err) { toast(err.message, 'error'); }
  }
  if (query.practice === '1' && questions.length) startPractice();

  return () => {
    window.removeEventListener('scroll', onScroll);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onVis);
    if (visibleSince) visibleMs += Date.now() - visibleSince;
    logStudy({ examId: topic.examId, topicId: topic.id, subjectId: topic.subjectId, kind: 'reading', durationMs: Math.min(visibleMs, Date.now() - startedAt) });
  };
}

export function materialHtml(m) {
  return html`
    <div class="row" style="margin-bottom:14px">${sourceBadge(m.source)}${verificationBadge(m.source?.reviewStatus)}<span class="xs muted">${m.source?.author ? 'Author: ' + m.source.author : ''}</span></div>
    ${m.source?.type === 'ai-authored' ? html`<div class="notice warning" style="margin-bottom:18px">${icon('shield-alert')}<div><p>AI-authored notes pending expert review. Verify important facts against the references at the end before relying on them.</p></div></div>` : ''}
    <article class="prose">
      <p style="font-size:1.08em;color:var(--text-2)">${m.summary}</p>
      ${(m.sections || []).map(s => html`<h2>${s.heading}</h2>${(s.paragraphs || []).map(p => html`<p>${p}</p>`)}`)}
      ${m.definitions?.length ? html`<h2>Definitions</h2><dl class="def-list">${m.definitions.map(d => html`<div><dt>${d.term}</dt><dd>${d.meaning}</dd></div>`)}</dl>` : ''}
      ${m.keyPoints?.length ? html`<h2>Important concepts</h2><ul>${m.keyPoints.map(k => html`<li>${k}</li>`)}</ul>` : ''}
      ${m.table ? html`<h2>${m.table.caption || 'Comparison'}</h2><div class="table-wrap"><table class="table"><thead><tr>${m.table.headers.map(h => html`<th>${h}</th>`)}</tr></thead><tbody>${m.table.rows.map(r => html`<tr>${r.map(c => html`<td>${c}</td>`)}</tr>`)}</tbody></table></div>` : ''}
      ${m.formulas?.length ? html`<h2>Formulas</h2>${m.formulas.map(f => html`<div class="formula" style="margin-bottom:8px"><strong>${f.name}</strong>\n${f.expression}${f.note ? html`\n${f.note}` : ''}</div>`)}` : ''}
      ${m.examples?.length ? html`<h2>Examples</h2>${m.examples.map((ex, i) => html`<div class="card" style="padding:14px 16px;margin-bottom:10px;background:var(--bg-sunken);box-shadow:none"><strong class="small">Example ${i + 1}</strong><p style="white-space:pre-wrap;margin:6px 0 0">${ex}</p></div>`)}` : ''}
      ${m.examTips?.length ? html`<h2>Exam-oriented points</h2><div class="notice insight">${icon('target')}<div><ul>${m.examTips.map(t => html`<li>${t}</li>`)}</ul></div></div>` : ''}
      ${m.references?.length ? html`<h2>References to verify against</h2><ul class="small">${m.references.map(r => html`<li>${r}</li>`)}</ul>` : ''}
    </article>`;
}

function applyHighlights(root, hls) {
  if (!root || !hls.length) return;
  for (const h of hls) {
    const walker = document.createTreeWalker(root.querySelector('.prose') || root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const i = node.nodeValue.indexOf(h.text);
      if (i >= 0) {
        const range = document.createRange();
        range.setStart(node, i); range.setEnd(node, i + h.text.length);
        const mark = document.createElement('mark'); range.surroundContents(mark);
        break;
      }
    }
  }
}
export { raw };
