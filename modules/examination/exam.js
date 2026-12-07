// Computer-based test interface.
import { db } from '../../js/database.js';
import { html, raw, fmtClock, esc } from '../../js/utils.js';
import { icon, icons, emptyState, modal, toast, setTitle } from '../../js/ui.js';
import { loadResponses, saveResponse, saveAttemptState, submitAttempt } from '../../js/examination-engine.js';
import { paletteStatus, isAnswered } from '../../js/evaluation-engine.js';
import { typeName } from '../../js/components.js';
import { navigate } from '../../js/router.js';

export async function render(view, { params }) {
  let att = await db.examAttempts.get(params.attemptId);
  if (!att) { view.innerHTML = String(emptyState({ iconName: 'file-x', title: 'Attempt not found', action: '<a class="btn" href="#/mocks">Mock tests</a>' })); return; }
  if (att.status === 'submitted') { navigate(`/results/${att.resultId}`, { replace: true }); return; }
  if (att.status !== 'in-progress') { view.innerHTML = String(emptyState({ iconName: 'file-x', title: 'This attempt was abandoned', action: '<a class="btn" href="#/mocks">Mock tests</a>' })); return; }
  setTitle(att.title);

  // strict mode: time kept running while the app was closed
  if (att.timerMode === 'continue' && att.lastActiveAt) {
    const away = Math.max(0, Date.now() - att.lastActiveAt);
    att.elapsedMs += away;
    if (att.sectionalTiming) att.sectionElapsedMs[att.sectionIndex] += away;
  }

  const responses = await loadResponses(att.id);
  const flat = att.sections.flatMap((s, si) => s.questionIds.filter(id => att.questions[id]).map(id => ({ id, si, sec: s })));
  let idx = Math.max(0, flat.findIndex(f => f.id === att.currentQuestionId));
  if (att.sectionalTiming && flat[idx].si !== att.sectionIndex) idx = flat.findIndex(f => f.si === att.sectionIndex);
  let qStart = performance.now();
  let lastTick = performance.now();
  let paused = false;
  let zoom = Number(sessionStorage.getItem('pv.zoom') || 1);
  let submitting = false;
  let dirtySince = 0;

  view.className = 'view exam-host'; view.style.padding = '0'; view.style.maxWidth = 'none';
  const resp = id => responses[id] || (responses[id] = { questionId: id, visited: false, marked: false, answer: null, timeMs: 0 });

  function remainingMs() {
    if (att.sectionalTiming) return att.sections[att.sectionIndex].timeMin * 60000 - att.sectionElapsedMs[att.sectionIndex];
    return att.durationMs - att.elapsedMs;
  }

  async function visit(i) {
    // account time to the question being left
    const cur = flat[idx];
    const spent = performance.now() - qStart;
    if (cur && !paused) { const r = resp(cur.id); r.timeMs = (r.timeMs || 0) + spent; await saveResponse(att.id, cur.id, { timeMs: r.timeMs }); }
    idx = i; qStart = performance.now();
    const next = flat[idx]; const r = resp(next.id);
    if (!r.visited) { r.visited = true; await saveResponse(att.id, next.id, { visited: true }); }
    att.currentQuestionId = next.id;
    await saveAttemptState(att.id, { currentQuestionId: next.id, elapsedMs: att.elapsedMs, sectionElapsedMs: att.sectionElapsedMs, sectionIndex: att.sectionIndex });
    draw();
  }

  function counts(filterSi = null) {
    const c = { 'not-visited': 0, 'not-answered': 0, answered: 0, marked: 0, 'answered-marked': 0 };
    flat.filter(f => filterSi == null || f.si === filterSi).forEach(f => { c[paletteStatus(responses[f.id])]++; });
    return c;
  }

  function draw() {
    const f = flat[idx]; const q = att.questions[f.id]; const r = resp(f.id);
    const secQs = flat.filter(x => x.si === f.si);
    const posInSec = secQs.findIndex(x => x.id === f.id) + 1;
    const c = counts(att.sectionalTiming ? att.sectionIndex : null);
    const multi = q.type === 'multi';
    const sel = new Set(Array.isArray(r.answer) ? r.answer.map(String) : []);
    view.innerHTML = String(html`
      <div class="exam ${view.querySelector('.exam')?.classList.contains('palette-open') ? 'palette-open' : ''}" style="--exam-zoom:${zoom}">
        <header class="exam-top">
          <div class="brand-mark" style="width:32px;height:32px;font-size:12px">PV</div>
          <div class="exam-top__title"><strong>${att.title}</strong><span>${att.patternName || ''}</span></div>
          <span class="save-state" id="save-state">${icon('check')} Saved on device</span>
          <div class="exam-timer" id="timer" role="timer" aria-live="off" title="${att.sectionalTiming ? 'Time left in this section' : 'Time left'}">${icon('clock')}<span id="timer-txt">${fmtClock(remainingMs())}</span></div>
          ${att.timerMode !== 'continue' ? html`<button class="icon-btn" data-act="pause" aria-label="Pause test" title="Pause (practice mode)">${icon('pause')}</button>` : ''}
          <button class="icon-btn exam-tool" data-act="zoom-out" aria-label="Decrease text size">${icon('zoom-out')}</button>
          <button class="icon-btn exam-tool" data-act="zoom-in" aria-label="Increase text size">${icon('zoom-in')}</button>
          <button class="icon-btn exam-tool" data-act="fullscreen" aria-label="Toggle full screen">${icon(document.fullscreenElement ? 'minimize' : 'maximize')}</button>
          <button class="palette-toggle" data-act="palette" aria-label="Question palette: ${c.answered + c['answered-marked']} of ${att.sectionalTiming ? secQs.length : flat.length} answered">${icon('grid-3x3')}<span class="palette-toggle__count">${c.answered + c['answered-marked']}/${att.sectionalTiming ? secQs.length : flat.length}</span></button>
        </header>
        <nav class="exam-sections" aria-label="Sections">
          ${att.sections.map((s, si) => html`<button class="sec-tab ${si === f.si ? 'is-active' : ''}" data-sec="${si}" ${att.sectionalTiming && si !== att.sectionIndex ? 'disabled' : ''}>${s.name}<small>${s.questionIds.length} Q${att.sectionalTiming ? ' · ' + s.timeMin + 'm' : ''}</small></button>`)}
        </nav>
        <div class="exam-body">
          <section class="exam-q" id="exam-q" aria-label="Question">
            <div class="exam-q__head">
              <h2>Question ${posInSec} <span class="muted small">of ${secQs.length}</span></h2>
              <span class="badge">${typeName(q.type)}</span>
              <span class="exam-q__marks">+${f.sec.marksPerQuestion}${f.sec.negativeMarks ? ' / −' + f.sec.negativeMarks : ' / no negative'}</span>
            </div>
            ${q.passage ? html`<div class="passage ${q.type === 'di' ? 'mono' : ''}" tabindex="0" aria-label="${q.type === 'di' ? 'Data' : 'Passage'}">${q.passage}</div>` : ''}
            ${q.image ? html`<img src="${q.image}" alt="Question diagram" style="max-width:100%;border-radius:10px;margin-bottom:14px">` : ''}
            <div class="q-stem">${q.text}</div>
            ${q.type === 'numerical' ? html`
              <label class="label" for="num-ans">Your answer (numerical)</label>
              <input class="input num-input" id="num-ans" inputmode="decimal" autocomplete="off" value="${r.answer?.value ?? ''}" placeholder="Type a number">`
            : q.type === 'descriptive' ? html`
              <textarea class="textarea" id="desc-ans" style="min-height:260px" placeholder="Write your answer…">${typeof r.answer === 'string' ? r.answer : ''}</textarea>
              <p class="xs muted" id="wc">${wordCount(r.answer)} words · descriptive answers are not auto-scored</p>`
            : html`<div class="options" role="${multi ? 'group' : 'radiogroup'}" aria-label="Options">${(q.options || []).map((o, i) => html`
                <button class="option ${sel.has(String(o.id)) ? 'is-selected' : ''}" data-opt="${o.id}" role="${multi ? 'checkbox' : 'radio'}" aria-checked="${sel.has(String(o.id))}">
                  <span class="option__key">${o.id}</span><span class="option__text">${o.text}</span></button>`)}</div>
              ${multi ? html`<p class="xs muted mt-2">Select all that apply.</p>` : ''}`}
          </section>
          <aside class="exam-palette" aria-label="Question palette">
            <div class="palette-head"><strong>Question palette</strong><span class="muted small">${c.answered + c['answered-marked']} of ${att.sectionalTiming ? secQs.length : flat.length} answered</span><button class="icon-btn" data-act="palette" aria-label="Close palette">${icon('x')}</button></div>
            <div class="palette-legend">
              <div><span class="pq s-answered">${c.answered}</span>Answered</div>
              <div><span class="pq s-not-answered">${c['not-answered']}</span>Not answered</div>
              <div><span class="pq s-not-visited">${c['not-visited']}</span>Not visited</div>
              <div><span class="pq s-marked">${c.marked}</span>Marked</div>
              <div style="grid-column:1/-1"><span class="pq s-answered-marked">${c['answered-marked']}</span>Answered &amp; marked for review</div>
            </div>
            <div class="palette-grid">
              ${att.sections.map((s, si) => (att.sectionalTiming && si !== att.sectionIndex) ? '' : html`
                <div class="palette-section">${s.name}</div>
                ${flat.filter(x => x.si === si).map((x, k) => html`<button class="pq s-${paletteStatus(responses[x.id])} ${x.id === f.id ? 'is-current' : ''}" data-go="${flat.indexOf(x)}" aria-label="Question ${k + 1}, ${paletteStatus(responses[x.id]).replace('-', ' ')}">${k + 1}</button>`)}`)}
            </div>
            <div class="palette-summary"><span>Total: ${flat.length}</span><span>Answered: ${c.answered + c['answered-marked']}</span></div>
          </aside>
        </div>
        <footer class="exam-foot">
          <button class="btn" data-act="mark">${icon('flag')} <span class="lbl-long">Mark for review &amp; next</span><span class="lbl-short">Mark</span></button>
          <button class="btn" data-act="clear">${icon('eraser')} <span class="lbl-long">Clear response</span><span class="lbl-short">Clear</span></button>
          <span class="spacer"></span>
          <button class="btn" data-act="prev" ${idx === 0 || (att.sectionalTiming && flat[idx - 1]?.si !== att.sectionIndex) ? 'disabled' : ''}>${icon('chevron-left')} <span class="lbl-long">Previous</span><span class="lbl-short">Prev</span></button>
          <button class="btn btn-primary" data-act="next"><span class="lbl-long">Save &amp; next</span><span class="lbl-short">Next</span> ${icon('chevron-right')}</button>
          ${att.sectionalTiming && att.sectionIndex < att.sections.length - 1 ? html`<button class="btn btn-insight" data-act="next-section">${icon('skip-forward')} Next section</button>` : ''}
          <button class="btn btn-danger" data-act="submit">${icon('send')} Submit</button>
        </footer>
        <button class="palette-scrim" data-act="palette" aria-label="Close palette" tabindex="-1"></button>
        <div class="palette-sheet-foot">
          <div class="palette-sheet-tools">
            <button class="icon-btn" data-act="zoom-out" aria-label="Decrease text size">${icon('zoom-out')}</button>
            <button class="icon-btn" data-act="zoom-in" aria-label="Increase text size">${icon('zoom-in')}</button>
            <button class="icon-btn" data-act="fullscreen" aria-label="Toggle full screen">${icon(document.fullscreenElement ? 'minimize' : 'maximize')}</button>
          </div>
          ${att.sectionalTiming && att.sectionIndex < att.sections.length - 1 ? html`<button class="btn btn-insight" data-act="next-section">${icon('skip-forward')} Next section</button>` : ''}
          <button class="btn btn-danger" data-act="submit">${icon('send')} Submit test</button>
        </div>
        ${paused ? html`<div class="exam-paused"><div><h2>Test paused</h2><p style="color:#a9b6d8">The timer is stopped. Questions are hidden while paused.</p><button class="btn btn-primary btn-lg" data-act="resume">${icon('play')} Resume</button></div></div>` : ''}
      </div>`);
    icons(view);
    view.querySelector('.option.is-selected, .option, #num-ans, #desc-ans')?.focus({ preventScroll: true });
    wireInputs();
  }

  function flashSaved() {
    const s = view.querySelector('#save-state'); if (!s) return;
    s.style.opacity = '0.4'; setTimeout(() => { s.style.opacity = '1'; }, 200);
  }

  async function setAnswer(answer) {
    const f = flat[idx]; const r = resp(f.id);
    r.answer = answer; r.visited = true;
    await saveResponse(att.id, f.id, { answer, visited: true });
    flashSaved();
  }

  function wireInputs() {
    const num = view.querySelector('#num-ans');
    if (num) num.addEventListener('input', () => {
      const v = num.value.trim();
      if (v && Number.isNaN(Number(v))) { num.setCustomValidity('Enter a number'); return; }
      num.setCustomValidity('');
      setAnswer(v ? { value: v } : null);
    });
    const desc = view.querySelector('#desc-ans');
    if (desc) desc.addEventListener('input', () => { view.querySelector('#wc').textContent = `${wordCount(desc.value)} words · descriptive answers are not auto-scored`; dirtySince = Date.now(); setAnswer(desc.value); });
  }

  view.addEventListener('click', async e => {
    const opt = e.target.closest('[data-opt]');
    if (opt) {
      const q = att.questions[flat[idx].id]; const r = resp(flat[idx].id);
      let ans;
      if (q.type === 'multi') { const s = new Set(r.answer || []); s.has(opt.dataset.opt) ? s.delete(opt.dataset.opt) : s.add(opt.dataset.opt); ans = [...s].sort(); if (!ans.length) ans = null; }
      else ans = [opt.dataset.opt];
      await setAnswer(ans); draw(); return;
    }
    const go = e.target.closest('[data-go]');
    if (go) { await visit(Number(go.dataset.go)); view.querySelector('.exam')?.classList.remove('palette-open'); return; }
    const sec = e.target.closest('[data-sec]');
    if (sec && !sec.disabled) { const i = flat.findIndex(x => x.si === Number(sec.dataset.sec)); if (i >= 0) await visit(i); return; }
    const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
    const act = b.dataset.act;
    const nextIdx = () => { const n = idx + 1; if (n >= flat.length) return idx; if (att.sectionalTiming && flat[n].si !== att.sectionIndex) return idx; return n; };
    if (act === 'next') { if (nextIdx() === idx) toast(att.sectionalTiming ? 'Last question of this section' : 'This is the last question. Review or submit.', 'info', 2200); await visit(nextIdx()); }
    else if (act === 'prev') await visit(Math.max(0, idx - 1));
    else if (act === 'mark') { const r = resp(flat[idx].id); r.marked = true; await saveResponse(att.id, flat[idx].id, { marked: true, visited: true }); await visit(nextIdx()); }
    else if (act === 'clear') { const r = resp(flat[idx].id); r.answer = null; r.marked = false; await saveResponse(att.id, flat[idx].id, { answer: null, marked: false }); draw(); }
    else if (act === 'submit') confirmSubmit();
    else if (act === 'next-section') confirmNextSection();
    else if (act === 'zoom-in' || act === 'zoom-out') { zoom = Math.min(1.6, Math.max(0.85, zoom + (act === 'zoom-in' ? 0.1 : -0.1))); sessionStorage.setItem('pv.zoom', zoom); view.querySelector('.exam').style.setProperty('--exam-zoom', zoom); }
    else if (act === 'fullscreen') { if (document.fullscreenElement) document.exitFullscreen?.(); else document.documentElement.requestFullscreen?.().catch(() => toast('Full screen is not available here', 'warning')); setTimeout(draw, 200); }
    else if (act === 'palette') view.querySelector('.exam').classList.toggle('palette-open');
    else if (act === 'pause') { paused = true; await persist(); draw(); }
    else if (act === 'resume') { paused = false; lastTick = performance.now(); qStart = performance.now(); draw(); }
  });

  function summaryTable(sis) {
    return html`<div class="table-wrap"><table class="table"><thead><tr><th>Section</th><th class="num">Answered</th><th class="num">Not answered</th><th class="num">Marked</th><th class="num">Not visited</th></tr></thead><tbody>
      ${sis.map(si => { const c = counts(si); return html`<tr><td>${att.sections[si].name}</td><td class="num">${c.answered + c['answered-marked']}</td><td class="num">${c['not-answered']}</td><td class="num">${c.marked + c['answered-marked']}</td><td class="num">${c['not-visited']}</td></tr>`; })}</tbody></table></div>`;
  }

  async function confirmSubmit() {
    const sis = att.sectionalTiming ? att.sections.map((_, i) => i).filter(i => i >= att.sectionIndex) : att.sections.map((_, i) => i);
    const ok = await modal({
      title: 'Submit test?', iconName: 'send', wide: true,
      body: String(html`<p>Once submitted, answers cannot be changed. Your result is saved permanently in Exam History.</p>${summaryTable(sis)}
        ${att.evaluateMarkedAnswered === false ? html`<p class="small mt-2">Under this pattern, “answered &amp; marked for review” questions are <strong>not</strong> evaluated.</p>` : html`<p class="small mt-2">“Answered &amp; marked for review” questions will be evaluated.</p>`}`),
      actions: [{ label: 'Return to test', value: false }, { label: 'Submit test', value: true, kind: 'danger' }],
    });
    if (ok) doSubmit(false);
  }
  async function confirmNextSection() {
    const ok = await modal({ title: 'Move to the next section?', iconName: 'skip-forward', body: String(html`<p>You cannot return to <strong>${att.sections[att.sectionIndex].name}</strong> after moving on.</p>${summaryTable([att.sectionIndex])}`), actions: [{ label: 'Stay', value: false }, { label: 'Move on', value: true, kind: 'primary' }] });
    if (ok) advanceSection();
  }
  async function advanceSection(auto = false) {
    if (att.sectionIndex >= att.sections.length - 1) return doSubmit(true);
    att.sectionIndex++;
    await saveAttemptState(att.id, { sectionIndex: att.sectionIndex, sectionElapsedMs: att.sectionElapsedMs, elapsedMs: att.elapsedMs });
    if (auto) toast(`Time over for the previous section. Now: ${att.sections[att.sectionIndex].name}`, 'warning', 5000);
    await visit(flat.findIndex(x => x.si === att.sectionIndex));
  }

  async function persist() {
    const cur = flat[idx];
    const spent = performance.now() - qStart; qStart = performance.now();
    if (cur && !paused) { const r = resp(cur.id); r.timeMs = (r.timeMs || 0) + spent; await saveResponse(att.id, cur.id, { timeMs: r.timeMs }); }
    await saveAttemptState(att.id, { elapsedMs: att.elapsedMs, sectionElapsedMs: att.sectionElapsedMs, sectionIndex: att.sectionIndex, currentQuestionId: cur?.id });
  }

  async function doSubmit(auto) {
    if (submitting) return; submitting = true;
    clearInterval(timer);
    try {
      await persist();
      const result = await submitAttempt(att.id, { auto });
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      navigate(`/submitted/${att.id}`, { replace: true });
      if (auto) toast('Time is up — your test was submitted automatically.', 'warning', 6000);
      return result;
    } catch (err) { submitting = false; toast('Submission failed: ' + err.message + '. Your answers are still saved.', 'error', 8000); }
  }

  const warnOn = (await db.appSettings.get('showWarnings'))?.value !== false;
  const warned = new Set();
  const timer = setInterval(async () => {
    const now = performance.now(); const dt = now - lastTick; lastTick = now;
    if (paused || submitting) return;
    att.elapsedMs += dt;
    if (att.sectionalTiming) att.sectionElapsedMs[att.sectionIndex] += dt;
    const rem = remainingMs();
    const t = view.querySelector('#timer-txt'); if (t) t.textContent = fmtClock(rem);
    view.querySelector('#timer')?.classList.toggle('low', rem < 5 * 60000);
    if (warnOn) for (const mark of [5 * 60000, 60000]) {
      const k = `${att.sectionalTiming ? att.sectionIndex : 'all'}-${mark}`;
      if (rem <= mark && rem > mark - 2000 && !warned.has(k)) { warned.add(k); toast(`${mark / 60000} minute${mark > 60000 ? 's' : ''} left${att.sectionalTiming ? ' in this section' : ''}`, 'warning', 4000); }
    }
    if (Math.round(att.elapsedMs / 1000) % 5 === 0) saveAttemptState(att.id, { elapsedMs: att.elapsedMs, sectionElapsedMs: att.sectionElapsedMs });
    if (rem <= 0) {
      if (att.sectionalTiming && att.sectionIndex < att.sections.length - 1) advanceSection(true);
      else doSubmit(true);
    }
  }, 1000);

  const onKey = e => {
    if (paused || e.target.closest('input, textarea') || document.querySelector('.modal-backdrop')) return;
    const q = att.questions[flat[idx].id];
    const k = e.key.toUpperCase();
    const opts = q.options || [];
    let oi = -1;
    if (/^[1-9]$/.test(e.key)) oi = Number(e.key) - 1; else if (/^[A-E]$/.test(k) && !e.ctrlKey && !e.metaKey) oi = opts.findIndex(o => o.id === k);
    if (oi >= 0 && opts[oi]) { e.preventDefault(); view.querySelector(`[data-opt="${CSS.escape(opts[oi].id)}"]`)?.click(); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); view.querySelector('[data-act="next"]').click(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); view.querySelector('[data-act="prev"]').click(); }
    else if (k === 'M') view.querySelector('[data-act="mark"]').click();
    else if (k === 'C' && !e.ctrlKey && !e.metaKey) view.querySelector('[data-act="clear"]').click();
  };
  document.addEventListener('keydown', onKey);
  const onHide = () => { if (document.visibilityState === 'hidden') persist(); };
  document.addEventListener('visibilitychange', onHide);
  const onUnload = e => { persist(); e.preventDefault(); e.returnValue = ''; };
  window.addEventListener('beforeunload', onUnload);
  window.addEventListener('pagehide', persist);

  // Layout only: when the on-screen keyboard opens, shrink the exam to the visual viewport
  // and keep the focused answer field in view.
  const vv = window.visualViewport;
  const onViewport = () => {
    const ex = view.querySelector('.exam'); if (!ex || !vv) return;
    const kb = window.innerHeight - vv.height > 120;
    ex.classList.toggle('kb-open', kb);
    ex.style.setProperty('--vv-h', kb ? `${Math.round(vv.height)}px` : '');
    const a = document.activeElement;
    if (kb && a && a.matches('#num-ans, #desc-ans') && view.contains(a)) requestAnimationFrame(() => a.scrollIntoView({ block: 'center', behavior: 'auto' }));
  };
  const onFocusIn = e => { if (e.target.matches?.('#num-ans, #desc-ans')) setTimeout(onViewport, 300); };
  vv?.addEventListener('resize', onViewport);
  view.addEventListener('focusin', onFocusIn);

  await visit(idx);

  return async () => {
    vv?.removeEventListener('resize', onViewport);
    view.removeEventListener('focusin', onFocusIn);
    clearInterval(timer);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('beforeunload', onUnload);
    window.removeEventListener('pagehide', persist);
    if (!submitting) { await persist(); toast('Test saved. Resume it any time from Mock Tests.', 'info'); }
    view.className = 'view'; view.style.padding = ''; view.style.maxWidth = '';
  };
}

function wordCount(s) { return typeof s === 'string' && s.trim() ? s.trim().split(/\s+/).length : 0; }
export { raw, esc, isAnswered };
