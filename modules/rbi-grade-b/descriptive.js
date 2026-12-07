// Descriptive answer practice (RBI Phase 2 English writing, ESI and F&M long answers).
// Answers are timed and saved locally; scoring is a rubric self-review by the student.
// The app does not claim to grade writing automatically.
import { db, uid, logActivity } from '../../js/database.js';
import { html, fmtClock, fmtDate, relTime, round } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, toast, confirmDialog, sourceBadge } from '../../js/ui.js';
import { logStudy } from '../../js/analytics-engine.js';

let promptsCache = null;
async function loadPrompts() {
  if (!promptsCache) {
    const res = await fetch('data/content/descriptive-prompts.json');
    promptsCache = res.ok ? (await res.json()).prompts : [];
  }
  return promptsCache;
}
const SUBJ = { 'rbi-ewr': 'English (writing skills)', 'rbi-esi': 'Economic & Social Issues', 'rbi-fm': 'Finance & Management' };
export const wordCount = s => (String(s).trim().match(/\S+/g) || []).length;

export async function render(view, { query }) {
  let prompts = [];
  try { prompts = await loadPrompts(); } catch { prompts = []; }
  let subject = query.subject || 'all';
  let active = query.id || null;
  let answerId = query.answer || null;
  let timer = null, startedAt = 0, elapsedBefore = 0;

  async function custom() { return (await db.descriptiveAnswers.toArray()).filter(a => a.custom).map(a => a.customPrompt); }

  async function drawList() {
    const answers = await db.descriptiveAnswers.toArray();
    const byPrompt = new Map(); answers.forEach(a => { if (!byPrompt.has(a.promptId)) byPrompt.set(a.promptId, []); byPrompt.get(a.promptId).push(a); });
    const list = prompts.filter(p => subject === 'all' || p.subjectId === subject);
    view.innerHTML = String(html`
      ${pageHead({ title: 'Descriptive Answer Practice', subtitle: 'Timed writing practice for RBI Grade B Phase 2: essays, précis, reports, letters and long answers. You type under a timer, then score yourself against a rubric. Everything stays on this device.',
        actions: String(html`<button class="btn" data-act="own">${icon('plus')} Practise my own question</button>`) })}
      <div class="notice" style="margin-bottom:14px">${icon('sparkles')}<div><p>The bundled prompts, rubrics and model outlines were written by AI and are pending expert review. They are practice material, not RBI questions. RBI's online descriptive papers are typed, so typing here is realistic practice.</p></div></div>
      <div class="tabs" style="margin-bottom:14px">${[['all', 'All'], ...Object.entries(SUBJ)].map(([k, l]) => html`<button class="tab ${subject === k ? 'is-active' : ''}" data-subject="${k}">${l}</button>`)}</div>
      ${!prompts.length ? html`<div class="card">${emptyState({ iconName: 'file-x', title: 'Prompts could not be loaded', text: 'The file data/content/descriptive-prompts.json is missing. You can still practise your own question.' })}</div>` : ''}
      <div class="grid grid-auto">${list.map(p => { const done = byPrompt.get(p.id) || []; const last = done.sort((a, b) => b.createdAt - a.createdAt)[0]; return html`
        <button class="card card-link exam-tile" data-open="${p.id}" style="text-align:left;padding:16px">
          <div class="row-between"><span class="badge">${p.type.replace('-', ' ')}</span><span class="xs muted">${p.timeMin} min · ${p.wordLimit} words · ${p.marks} marks</span></div>
          <strong style="font-size:14.5px">${p.title}</strong>
          <span class="xs muted">${SUBJ[p.subjectId] || p.subjectId}</span>
          ${last ? html`<span class="badge badge-success">${icon('check')} ${done.length} attempt${done.length > 1 ? 's' : ''}${last.selfScore != null ? ` · last ${round(last.selfScore, 0)}%` : ''}</span>` : ''}
        </button>`; })}</div>
      ${answers.length ? html`<section class="card mt-4"><div class="card-head"><h2>${icon('history')} Your answers</h2></div><div class="list">
        ${answers.sort((a, b) => b.createdAt - a.createdAt).slice(0, 30).map(a => html`<a class="list-item" href="#/descriptive?id=${encodeURIComponent(a.promptId)}&answer=${a.id}" data-answer="${a.id}" data-pid="${a.promptId}"><span class="list-item__icon">${icon('file-pen-line')}</span><span class="list-item__body"><span class="list-item__title">${a.title}</span><span class="list-item__meta">${relTime(a.createdAt)} · ${a.words} words · ${fmtClock(a.timeMs)}${a.selfScore != null ? ` · self-score ${round(a.selfScore, 0)}%` : ' · not yet self-reviewed'}</span></span></a>`)}</div></section>` : ''}`);
  }

  async function drawPrompt() {
    let p = prompts.find(x => x.id === active);
    const existing = answerId ? await db.descriptiveAnswers.get(answerId) : null;
    if (!p && existing?.customPrompt) p = existing.customPrompt;
    if (!p) { active = null; return drawList(); }
    const ans = existing || { text: '', timeMs: 0 };
    elapsedBefore = ans.timeMs || 0;
    const reviewing = !!existing?.submitted;
    view.innerHTML = String(html`
      ${pageHead({ title: p.title, subtitle: `${SUBJ[p.subjectId] || 'Your own question'} · ${p.type.replace('-', ' ')} · ${p.marks ? p.marks + ' marks · ' : ''}${p.wordLimit} words · ${p.timeMin} min`, crumbs: [{ label: 'Descriptive practice', href: '#/descriptive' }, { label: p.title }] })}
      <div class="grid" style="grid-template-columns:minmax(0,1fr) 340px;align-items:start" id="d-grid">
        <section class="card">
          <p class="reading" style="font-weight:600">${p.prompt}</p>
          ${p.source ? html`<div class="mt-2">${sourceBadge(p.source)}</div>` : ''}
          <div class="row-between mt-4"><span class="badge" id="d-timer">${icon('timer')} <span>${fmtClock(Math.max(0, p.timeMin * 60000 - elapsedBefore))}</span> left</span><span class="small" id="d-words">${wordCount(ans.text)} / ${p.wordLimit} words</span></div>
          <textarea class="textarea mt-2" id="d-text" style="min-height:380px;font-size:15px;line-height:1.65" placeholder="${reviewing ? '' : 'The timer starts when you begin typing.'}" ${reviewing ? 'readonly' : ''} spellcheck="false" aria-label="Your answer">${ans.text}</textarea>
          <p class="xs muted mt-2">Spell-check is off, as in the online exam. ${reviewing ? 'This answer is submitted; you can review and re-score it.' : 'Your draft is saved every few seconds.'}</p>
          ${!reviewing ? html`<div class="row mt-4"><button class="btn btn-primary" data-act="submit">${icon('send')} Finish and self-review</button><button class="btn" data-act="save">${icon('save')} Save draft</button></div>` : ''}
        </section>
        <aside class="stack">
          ${reviewing && p.rubric?.length ? html`<section class="card"><h3 style="font-size:15px;margin-bottom:8px">${icon('clipboard-check', 'xs')} Rubric self-review</h3>
            <p class="xs muted" style="margin-bottom:10px">Score each criterion honestly from 0 to 10. The weighted total is your self-score.</p>
            ${p.rubric.map((r, i) => html`<div class="field" style="margin-bottom:10px"><label for="rb-${i}" class="small">${r.criterion} <span class="muted">(${r.weight}%)</span></label><input class="input" type="range" min="0" max="10" step="1" id="rb-${i}" data-rb="${i}" value="${existing.rubricScores?.[i] ?? 5}"><span class="xs muted" data-rbv="${i}">${existing.rubricScores?.[i] ?? 5}/10</span></div>`)}
            <div class="row-between"><strong>Self-score: <span id="d-self">—</span></strong><button class="btn btn-primary btn-sm" data-act="score">${icon('save')} Save score</button></div>
            <div class="field mt-4"><label for="d-reflect" class="small">What would you improve?</label><textarea class="textarea" id="d-reflect" style="min-height:70px">${existing.reflection || ''}</textarea></div></section>` : ''}
          ${p.guidance?.length ? html`<section class="card"><h3 style="font-size:15px;margin-bottom:8px">${icon('list-checks', 'xs')} A good answer…</h3><ul class="small" style="padding-left:18px">${p.guidance.map(g => html`<li style="margin-bottom:4px">${g}</li>`)}</ul></section>` : ''}
          ${p.modelOutline?.length ? html`<section class="card"><details ${reviewing ? 'open' : ''}><summary class="small" style="cursor:pointer;font-weight:650">${icon('list-tree', 'xs')} Model outline ${reviewing ? '' : '(opening it before writing reduces the value of practice)'}</summary><ol class="small mt-2" style="padding-left:18px">${p.modelOutline.map(g => html`<li style="margin-bottom:4px">${g}</li>`)}</ol></details></section>` : ''}
          ${existing ? html`<button class="btn btn-danger btn-sm" data-act="delete">${icon('trash-2')} Delete this answer</button>` : ''}
        </aside>
      </div>`);
    if (matchMedia('(max-width: 1000px)').matches) view.querySelector('#d-grid').style.gridTemplateColumns = '1fr';
    const ta = view.querySelector('#d-text');
    const tick = () => {
      const el = (startedAt ? Date.now() - startedAt : 0) + elapsedBefore;
      const left = p.timeMin * 60000 - el;
      const t = view.querySelector('#d-timer span'); if (!t) return;
      t.textContent = fmtClock(Math.abs(left)); t.parentElement.lastChild.textContent = left >= 0 ? ' left' : ' over time';
      t.parentElement.className = 'badge ' + (left < 0 ? 'badge-danger' : left < 120000 ? 'badge-warning' : '');
    };
    let lastSave = 0;
    if (!reviewing) ta.addEventListener('input', () => {
      if (!startedAt) { startedAt = Date.now(); timer = setInterval(tick, 1000); }
      const w = wordCount(ta.value); const wEl = view.querySelector('#d-words');
      wEl.textContent = `${w} / ${p.wordLimit} words`; wEl.style.color = w > p.wordLimit * 1.1 ? 'var(--danger)' : '';
      if (Date.now() - lastSave > 4000) { lastSave = Date.now(); saveDraft(p, false); }
    });
    if (reviewing) updateSelf(p);
  }

  function updateSelf(p) {
    let total = 0, wsum = 0;
    view.querySelectorAll('[data-rb]').forEach(r => { const w = p.rubric[r.dataset.rb].weight; total += Number(r.value) / 10 * w; wsum += w; view.querySelector(`[data-rbv="${r.dataset.rb}"]`).textContent = r.value + '/10'; });
    const s = view.querySelector('#d-self'); if (s) s.textContent = wsum ? Math.round(total / wsum * 100) + '%' : '—';
    return wsum ? total / wsum * 100 : null;
  }

  async function saveDraft(p, submitted) {
    const ta = view.querySelector('#d-text'); if (!ta) return null;
    const timeMs = (startedAt ? Date.now() - startedAt : 0) + elapsedBefore;
    const id = answerId || uid('desc');
    const prev = answerId ? await db.descriptiveAnswers.get(answerId) : null;
    const rec = { ...(prev || {}), id, promptId: p.id, title: p.title, subjectId: p.subjectId, text: ta.value, words: wordCount(ta.value), wordLimit: p.wordLimit, timeMs, timeLimitMs: p.timeMin * 60000,
      submitted, createdAt: prev?.createdAt || Date.now(), updatedAt: Date.now(), custom: !!p.custom, customPrompt: p.custom ? p : undefined };
    await db.descriptiveAnswers.put(rec);
    answerId = id;
    if (submitted) { startedAt = 0; elapsedBefore = timeMs; }
    return rec;
  }

  const draw = async () => { clearInterval(timer); timer = null; startedAt = 0; if (active) await drawPrompt(); else await drawList(); window.lucide?.createIcons(); };
  await draw();

  view.addEventListener('input', e => { if (e.target.dataset.rb != null) { const p = prompts.find(x => x.id === active) || null; if (p) updateSelf(p); else db.descriptiveAnswers.get(answerId).then(a => a?.customPrompt && updateSelf(a.customPrompt)); } });
  on(view, 'click', '[data-subject]', async (e, b) => { subject = b.dataset.subject; await draw(); });
  on(view, 'click', '[data-open]', async (e, b) => { active = b.dataset.open; answerId = null; history.replaceState(null, '', `#/descriptive?id=${encodeURIComponent(active)}`); await draw(); });
  on(view, 'click', '[data-answer]', async (e, a) => { e.preventDefault(); active = a.dataset.pid; answerId = a.dataset.answer; history.replaceState(null, '', a.getAttribute('href')); await draw(); });
  on(view, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act;
    const cur = answerId ? await db.descriptiveAnswers.get(answerId) : null;
    const p = prompts.find(x => x.id === active) || cur?.customPrompt;
    if (act === 'own') {
      const { promptDialog } = await import('../../js/ui.js');
      const text = await promptDialog({ title: 'Practise your own question', label: 'Paste or type the question (for example from a mock series you bought)', multiline: true, confirmLabel: 'Start' });
      if (!text?.trim()) return;
      const own = { id: uid('own'), custom: true, title: text.trim().slice(0, 70), prompt: text.trim(), type: 'long-answer', subjectId: null, wordLimit: 400, timeMin: 20, marks: null, rubric: [{ criterion: 'Answers every part of the question', weight: 30 }, { criterion: 'Accuracy of concepts and facts', weight: 30 }, { criterion: 'Structure and flow', weight: 20 }, { criterion: 'Language and word-limit discipline', weight: 20 }] };
      const rec = { id: uid('desc'), promptId: own.id, title: own.title, text: '', words: 0, wordLimit: 400, timeMs: 0, submitted: false, createdAt: Date.now(), updatedAt: Date.now(), custom: true, customPrompt: own };
      await db.descriptiveAnswers.put(rec);
      active = own.id; answerId = rec.id; await draw(); return;
    }
    if (!p) return;
    if (act === 'save') { await saveDraft(p, false); toast('Draft saved', 'success', 1200); }
    if (act === 'submit') {
      const ta = view.querySelector('#d-text');
      if (wordCount(ta.value) < 20 && !await confirmDialog({ title: 'Submit a very short answer?', message: 'Your answer has fewer than 20 words.', confirmLabel: 'Submit anyway' })) return;
      const rec = await saveDraft(p, true);
      await logStudy({ examId: 'rbi-grade-b', subjectId: p.subjectId, kind: 'descriptive', durationMs: rec.timeMs });
      await logActivity('descriptive', { promptId: p.id, words: rec.words });
      toast(`Saved: ${rec.words} words in ${fmtClock(rec.timeMs)}. Now score yourself against the rubric.`, 'success', 4000);
      await draw();
    }
    if (act === 'score') {
      const scores = [...view.querySelectorAll('[data-rb]')].map(r => Number(r.value));
      const self = updateSelf(p);
      await db.descriptiveAnswers.update(answerId, { rubricScores: scores, selfScore: self, reflection: view.querySelector('#d-reflect')?.value || '', reviewedAt: Date.now() });
      toast('Self-review saved', 'success', 1400);
    }
    if (act === 'delete' && await confirmDialog({ title: 'Delete this answer?', confirmLabel: 'Delete', danger: true })) {
      await db.descriptiveAnswers.delete(answerId); answerId = null; active = null; history.replaceState(null, '', '#/descriptive'); await draw();
    }
  });
  return () => clearInterval(timer);
}
