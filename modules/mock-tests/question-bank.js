import { db, uid } from '../../js/database.js';
import { html, debounce, downloadBlob, similarity, questionHash, groupBy, SOURCE_LABELS } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, toast, confirmDialog, modal, sourceBadge } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';
import { nameMaps } from '../../js/syllabus-service.js';
import { questionReview, typeName } from '../../js/components.js';
import { editQuestion } from '../../js/question-editor.js';
import { buildCustom } from '../../js/examination-engine.js';
import { normalizeQuestion } from '../../js/content-loader.js';
import { toggleBookmark } from '../../js/user-data.js';
import { navigate } from '../../js/router.js';

const PAGE = 25;

export async function render(view, { query }) {
  const profile = await getProfile();
  const names = await nameMaps();
  let all = await db.questionBank.toArray();
  const f = { exam: profile.activeExam, subject: '', unit: '', topic: '', year: '', difficulty: '', type: '', source: '', verification: '', q: query.q || '' };
  let page = 0;

  const filtered = () => all.filter(x => (!f.exam || x.examId === f.exam) && (!f.subject || x.subjectId === f.subject) && (!f.unit || x.unitId === f.unit)
    && (!f.topic || x.topicId === f.topic) && (!f.year || String(x.year) === f.year) && (!f.difficulty || x.difficulty === f.difficulty) && (!f.type || x.type === f.type)
    && (!f.source || x.sourceType === f.source) && (!f.verification || x.verification === f.verification)
    && (!f.q || (x.id === f.q) || `${x.text} ${x.passage || ''} ${(x.tags || []).join(' ')}`.toLowerCase().includes(f.q.toLowerCase())));

  const opt = (vals, cur, label = v => v) => vals.map(v => html`<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${label(v)}</option>`);

  function draw() {
    const list = filtered();
    const pool = all.filter(x => !f.exam || x.examId === f.exam);
    const subjects = [...new Set(pool.map(x => x.subjectId))];
    const units = [...new Set(pool.filter(x => !f.subject || x.subjectId === f.subject).map(x => x.unitId).filter(Boolean))];
    const topics = [...new Set(pool.filter(x => (!f.unit || x.unitId === f.unit) && (!f.subject || x.subjectId === f.subject)).map(x => x.topicId).filter(Boolean))];
    const years = [...new Set(pool.map(x => x.year).filter(Boolean))].sort();
    const pages = Math.max(1, Math.ceil(list.length / PAGE)); page = Math.min(page, pages - 1);
    view.innerHTML = String(html`
      ${pageHead({ title: 'Question Bank', subtitle: `${all.length} questions stored locally. Every question carries its source type, so practice questions can never pass for previous-year questions.`,
        actions: String(html`<button class="btn" data-act="dupes">${icon('copy-check')} Find duplicates</button><button class="btn" data-act="export">${icon('download')} Export</button><a class="btn" href="#/import?tab=questions">${icon('upload')} Import</a><button class="btn btn-primary" data-act="new">${icon('plus')} Add question</button>`) })}
      <div class="card" style="margin-bottom:14px">
        <div class="row"><input class="input grow" id="qb-q" value="${f.q}" placeholder="Search question text, passage or tags" aria-label="Search questions"></div>
        <div class="form-grid mt-4">
          <div class="field"><label>Exam</label><select class="select" data-f="exam"><option value="">All</option>${opt(['ugc-net', 'rbi-grade-b'], f.exam, v => v === 'ugc-net' ? 'UGC NET' : 'RBI Grade B')}</select></div>
          <div class="field"><label>Subject</label><select class="select" data-f="subject"><option value="">All</option>${opt(subjects, f.subject, v => names.get(v)?.name || v)}</select></div>
          <div class="field"><label>Unit</label><select class="select" data-f="unit"><option value="">All</option>${opt(units, f.unit, v => names.get(v)?.name || v)}</select></div>
          <div class="field"><label>Topic</label><select class="select" data-f="topic"><option value="">All</option>${opt(topics, f.topic, v => names.get(v)?.name || v)}</select></div>
          <div class="field"><label>Year</label><select class="select" data-f="year"><option value="">Any</option>${opt(years, f.year)}</select></div>
          <div class="field"><label>Difficulty</label><select class="select" data-f="difficulty"><option value="">Any</option>${opt(['easy', 'medium', 'hard'], f.difficulty)}</select></div>
          <div class="field"><label>Type</label><select class="select" data-f="type"><option value="">Any</option>${opt([...new Set(pool.map(x => x.type))], f.type, typeName)}</select></div>
          <div class="field"><label>Source</label><select class="select" data-f="source"><option value="">Any</option>${opt(Object.keys(SOURCE_LABELS).filter(k => k !== 'ai-authored' && k !== 'user'), f.source, v => SOURCE_LABELS[v])}</select></div>
          <div class="field"><label>Verification</label><select class="select" data-f="verification"><option value="">Any</option>${opt(['unreviewed', 'verified', 'needs-correction', 'rejected'], f.verification)}</select></div>
        </div>
        <div class="row-between mt-4"><span class="small text-2"><strong>${list.length}</strong> matching question${list.length === 1 ? '' : 's'}</span>
          <div class="row"><label class="small" for="qb-n">Practice</label><select class="select" id="qb-n" style="width:90px">${[10, 20, 30, 50].map(n => html`<option>${n}</option>`)}</select><button class="btn btn-primary btn-sm" data-act="practice" ${list.length ? '' : 'disabled'}>${icon('play')} Random test from filter</button></div></div>
      </div>
      ${list.length ? html`${list.slice(page * PAGE, page * PAGE + PAGE).map((q, i) => html`<details class="card" style="padding:14px 16px;margin-bottom:8px">
          <summary style="cursor:pointer;list-style:none;display:flex;gap:10px;align-items:flex-start"><span class="badge">${page * PAGE + i + 1}</span><span class="grow small">${q.text.split('\n')[0].slice(0, 180)}</span>${sourceBadge(q.source || { type: q.sourceType })}</summary>
          <div class="mt-4">${questionReview(q, { extra: String(html`<div class="row-between mt-4"><span class="xs muted">${q.id} · ${names.get(q.subjectId)?.name || ''} › ${names.get(q.unitId)?.name || '—'} › ${names.get(q.topicId)?.name || '—'} · ${q.verification}${q.year ? ' · ' + q.year : ''}</span>
            <span class="row"><button class="btn btn-sm" data-bm="${q.id}">${icon('bookmark')} Bookmark</button><button class="btn btn-sm" data-edit="${q.id}">${icon('pencil')} Edit</button><button class="btn btn-sm btn-ghost" data-del="${q.id}">${icon('trash-2')}</button></span></div>`) })}</div></details>`)}
        <div class="row-between mt-4"><button class="btn btn-sm" data-page="-1" ${page ? '' : 'disabled'}>${icon('chevron-left')} Previous</button><span class="small muted">Page ${page + 1} of ${pages}</span><button class="btn btn-sm" data-page="1" ${page < pages - 1 ? '' : 'disabled'}>Next ${icon('chevron-right')}</button></div>`
        : html`<div class="card">${emptyState({ iconName: 'database', title: 'No questions match' })}</div>`}`);
    view.querySelector('#qb-q').addEventListener('input', debounce(e => { f.q = e.target.value; page = 0; draw(); window.lucide?.createIcons(); const i = view.querySelector('#qb-q'); i.focus(); i.setSelectionRange(f.q.length, f.q.length); }, 250));
  }
  draw();

  view.addEventListener('change', e => { const k = e.target.dataset.f; if (!k) return; f[k] = e.target.value; if (k === 'exam') f.subject = f.unit = f.topic = ''; if (k === 'subject') f.unit = f.topic = ''; if (k === 'unit') f.topic = ''; page = 0; draw(); window.lucide?.createIcons(); });
  on(view, 'click', '[data-page]', (e, b) => { page += Number(b.dataset.page); draw(); window.lucide?.createIcons(); window.scrollTo({ top: 0 }); });
  on(view, 'click', '[data-bm]', async (e, b) => { const q = all.find(x => x.id === b.dataset.bm); const onNow = await toggleBookmark({ type: 'question', refId: q.id, title: q.text.slice(0, 100), href: `#/question-bank?q=${q.id}`, examId: q.examId, meta: names.get(q.subjectId)?.name }); toast(onNow ? 'Bookmarked' : 'Bookmark removed', 'success', 1400); });
  on(view, 'click', '[data-edit]', async (e, b) => {
    const q = all.find(x => x.id === b.dataset.edit);
    const edited = await editQuestion(q);
    if (!edited) return;
    const norm = normalizeQuestion(edited, { origin: q.origin });
    await db.questionBank.put(norm); all = await db.questionBank.toArray(); toast('Question saved. Past results keep the version you answered.', 'success'); draw(); window.lucide?.createIcons();
  });
  on(view, 'click', '[data-del]', async (e, b) => {
    const q = all.find(x => x.id === b.dataset.del);
    if (q.origin === 'bundled') {
      if (await confirmDialog({ title: 'Reject this bundled question?', message: 'Bundled questions are marked “rejected” instead of deleted, so a content update cannot bring them back silently. Rejected questions are excluded from tests.', confirmLabel: 'Mark rejected', danger: true })) {
        await db.questionBank.update(q.id, { verification: 'rejected', userEdited: true });
      } else return;
    } else if (await confirmDialog({ title: 'Delete question?', message: 'Past results that include it are unaffected.', confirmLabel: 'Delete', danger: true })) await db.questionBank.delete(q.id);
    else return;
    all = await db.questionBank.toArray(); draw(); window.lucide?.createIcons();
  });
  on(view, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act;
    if (act === 'new') {
      const q = await editQuestion({ examId: f.exam || profile.activeExam, subjectId: f.subject || undefined, source: { type: 'practice' } }, { examId: f.exam || profile.activeExam });
      if (!q) return;
      const norm = normalizeQuestion({ ...q, id: uid('q-user'), origin: 'user-import', bank: 'user' }, { origin: 'user-import' });
      const dup = all.find(x => x.hash === norm.hash);
      if (dup && !(await confirmDialog({ title: 'Possible duplicate', message: `An identical question already exists (${dup.id}). Save anyway?`, confirmLabel: 'Save anyway' }))) return;
      await db.questionBank.add(norm); all = await db.questionBank.toArray(); toast('Question added', 'success'); draw(); window.lucide?.createIcons();
    }
    if (act === 'export') {
      const list = filtered();
      downloadBlob(new Blob([JSON.stringify({ bank: 'export', exportedAt: new Date().toISOString(), questions: list }, null, 1)], { type: 'application/json' }), `questions-${list.length}.json`);
    }
    if (act === 'practice') {
      try {
        const n = Number(view.querySelector('#qb-n').value);
        const ids = filtered().filter(q => q.type !== 'descriptive' && q.verification !== 'rejected').map(q => q.id);
        const pick = ids.sort(() => Math.random() - 0.5).slice(0, n);
        const t = await buildCustom({ examId: f.exam || profile.activeExam, kind: 'custom', title: 'Custom test from question bank', questionIds: pick });
        navigate(`/test/${t.id}`);
      } catch (err) { toast(err.message, 'error'); }
    }
    if (act === 'dupes') {
      const pool = filtered();
      const exact = [...groupBy(pool, q => q.hash || questionHash(q)).values()].filter(g => g.length > 1);
      const near = [];
      const bySubj = groupBy(pool, q => q.subjectId);
      for (const g of bySubj.values()) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
        if (g[i].hash === g[j].hash) continue;
        const s = similarity(g[i].text, g[j].text); if (s >= 0.8) near.push([g[i], g[j], s]);
        if (near.length > 50) break;
      }
      await modal({ title: 'Duplicate detection', wide: true, body: String(html`<p>Scanned ${pool.length} questions (current filter). Exact duplicates share normalised text and options; near-duplicates have ≥80% word overlap within a subject.</p>
        <h3 style="font-size:15px;margin:12px 0 6px">Exact duplicates: ${exact.length} group${exact.length === 1 ? '' : 's'}</h3>${exact.map(g => html`<div class="card" style="padding:10px;margin-bottom:6px;background:var(--bg-sunken)"><p class="small">${g[0].text.slice(0, 160)}</p><p class="xs muted">${g.map(q => q.id).join(', ')}</p></div>`)}
        <h3 style="font-size:15px;margin:12px 0 6px">Near-duplicates: ${near.length}</h3>${near.map(([a, b2, s]) => html`<div class="card" style="padding:10px;margin-bottom:6px;background:var(--bg-sunken)"><p class="xs muted">${Math.round(s * 100)}% similar · ${a.id} ↔ ${b2.id}</p><p class="small">${a.text.slice(0, 120)}</p><p class="small">${b2.text.slice(0, 120)}</p></div>`)}
        ${!exact.length && !near.length ? html`<p class="small" style="color:var(--success)">No duplicates found.</p>` : ''}`) });
    }
  });
}
