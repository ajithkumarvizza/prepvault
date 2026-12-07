import { html, esc } from '../../js/utils.js';
import { icon, icons, toast } from '../../js/ui.js';
import { saveProfile, getProfile } from '../../js/state.js';
import { db, logActivity } from '../../js/database.js';
import { navigate } from '../../js/router.js';

export async function render(view) {
  const existing = (await getProfile()) || {};
  const p2 = (await db.subjects.where('examId').equals('ugc-net').toArray()).filter(s => s.paper === 'Paper 2').sort((a, b) => Number(a.code) - Number(b.code));
  const cfg = await db.examConfigurations.get('rbi-grade-b');
  const tracks = cfg?.tracks || [];
  const state = {
    step: 0, name: existing.name || '', exams: existing.exams || [], activeExam: existing.activeExam || null,
    ugcSubject: existing.ugcSubject || '', rbiTrack: existing.rbiTrack || 'rbi-general', examDate: existing.examDate || '',
    dailyHours: existing.dailyHours || 3, level: existing.level || 'beginner',
  };
  view.className = 'view'; view.style.maxWidth = '720px';

  const steps = [
    { title: 'What should we call you?', body: () => html`
        <div class="field"><label for="ob-name">Name (optional, stays on this device)</label>
        <input class="input" id="ob-name" value="${state.name}" placeholder="e.g. Priya" maxlength="40" autofocus></div>`,
      read: el => { state.name = el.querySelector('#ob-name').value.trim(); return true; } },
    { title: 'Which examinations are you preparing for?', body: () => html`
        <p class="text-2">Pick one or both. Each keeps its own syllabus, questions, marking scheme and analytics.</p>
        <div class="choice-grid">
          ${[['ugc-net', 'UGC NET', 'graduation-cap', 'Paper 1 (Teaching & Research Aptitude) + a Paper 2 subject'], ['rbi-grade-b', 'RBI Grade B', 'landmark', 'Grade B (DR): General, DEPR or DSIM']].map(([id, n, ic, d]) => html`
            <button type="button" class="choice ${state.exams.includes(id) ? 'is-selected' : ''}" data-exam="${id}" aria-pressed="${state.exams.includes(id)}">
              <span class="choice__icon">${icon(ic)}</span><span><strong>${n}</strong><span>${d}</span></span></button>`)}
        </div>`,
      read: () => { if (!state.exams.length) { toast('Choose at least one examination', 'warning'); return false; } state.activeExam = state.exams.includes(state.activeExam) ? state.activeExam : state.exams[0]; return true; } },
    { title: 'Subject and track', body: () => html`
        ${state.exams.includes('ugc-net') ? html`<div class="field"><label for="ob-p2">UGC NET Paper 2 subject</label>
          <select class="select" id="ob-p2"><option value="">Select subject…</option>${p2.map(s => html`<option value="${s.id}" ${s.id === state.ugcSubject ? 'selected' : ''}>${s.code} — ${s.name}${s.syllabusStatus === 'not-imported' ? ' (syllabus to import)' : ''}</option>`)}</select>
          <span class="hint">Paper 1 is common to everyone. Subjects marked “syllabus to import” have no bundled syllabus yet; import the official PDF/JSON later from Content Import.</span></div>` : ''}
        ${state.exams.includes('rbi-grade-b') ? html`<div class="field mt-4"><label for="ob-track">RBI Grade B track</label>
          <select class="select" id="ob-track">${tracks.map(t => html`<option value="${t.id}" ${t.id === state.rbiTrack ? 'selected' : ''}>${t.name}${t.subjects.length ? '' : ' — configure from notification'}</option>`)}</select>
          <span class="hint">General Cadre has the complete bundled syllabus. DEPR and DSIM need their paper configuration entered from the official notification.</span></div>` : ''}`,
      read: el => {
        const s = el.querySelector('#ob-p2'); if (s) { if (!s.value) { toast('Choose your Paper 2 subject', 'warning'); return false; } state.ugcSubject = s.value; }
        const t = el.querySelector('#ob-track'); if (t) state.rbiTrack = t.value;
        return true;
      } },
    { title: 'Your target and time', body: () => html`
        <div class="form-grid">
          <div class="field"><label for="ob-date">Target exam date</label><input class="input" type="date" id="ob-date" value="${state.examDate}"><span class="hint">Use the date from the official notification. Leave blank if not announced.</span></div>
          <div class="field"><label for="ob-hours">Study hours per day</label><input class="input" type="number" id="ob-hours" min="0.5" max="14" step="0.5" value="${state.dailyHours}"></div>
          <div class="field"><label for="ob-level">Current preparation level</label><select class="select" id="ob-level">
            ${[['beginner', 'Just starting'], ['intermediate', 'Covered some syllabus'], ['advanced', 'Revising / attempting mocks']].map(([v, l]) => html`<option value="${v}" ${v === state.level ? 'selected' : ''}>${l}</option>`)}</select></div>
        </div>`,
      read: el => {
        state.examDate = el.querySelector('#ob-date').value; state.dailyHours = Number(el.querySelector('#ob-hours').value) || 3; state.level = el.querySelector('#ob-level').value;
        return true;
      } },
  ];

  function draw() {
    const s = steps[state.step];
    view.innerHTML = String(html`
      <div style="padding-top:5vh">
        <div class="row" style="margin-bottom:28px"><div class="brand-mark">PV</div><strong style="font-family:var(--font-display);font-size:18px">PrepVault setup</strong><span class="grow"></span><span class="muted small">Step ${state.step + 1} of ${steps.length}</span></div>
        <div class="steps" aria-hidden="true">${steps.map((_, i) => html`<i class="${i <= state.step ? 'on' : ''}"></i>`)}</div>
        <div class="card" style="padding:28px">
          <h1 style="font-size:24px;margin-bottom:16px">${s.title}</h1>
          <form id="ob-form" novalidate>${s.body()}
            <div class="row-between mt-6">
              ${state.step ? html`<button type="button" class="btn" id="ob-back">${icon('arrow-left')} Back</button>` : html`<a class="btn btn-ghost" href="#/welcome">Cancel</a>`}
              <button type="submit" class="btn btn-primary">${state.step === steps.length - 1 ? 'Finish setup' : 'Continue'} ${icon('arrow-right')}</button>
            </div>
          </form>
        </div>
        <p class="muted small mt-4">${icon('lock', 'xs')} Everything you enter is saved in this browser's IndexedDB only.</p>
      </div>`);
    icons(view);
    view.querySelectorAll('[data-exam]').forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.exam;
      state.exams = state.exams.includes(id) ? state.exams.filter(x => x !== id) : [...state.exams, id];
      draw();
    }));
    view.querySelector('#ob-back')?.addEventListener('click', () => { state.step--; draw(); });
    view.querySelector('#ob-form').addEventListener('submit', async e => {
      e.preventDefault();
      if (!s.read(view)) return;
      if (state.step < steps.length - 1) { state.step++; draw(); view.querySelector('input,select')?.focus(); return; }
      await saveProfile({ ...state, step: undefined, onboarded: true, createdAt: existing.createdAt || Date.now() });
      await logActivity('onboarded', {});
      window.dispatchEvent(new Event('pv:refresh-shell'));
      toast(`Welcome${state.name ? ', ' + state.name : ''}! Your preparation space is ready.`, 'success');
      navigate('/dashboard');
    });
  }
  draw();
  return () => { view.style.maxWidth = ''; };
}
export { esc };
