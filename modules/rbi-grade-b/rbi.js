import { db } from '../../js/database.js';
import { html } from '../../js/utils.js';
import { icon, pageHead, on, toast } from '../../js/ui.js';
import { getProfile, saveProfile } from '../../js/state.js';
import { syllabusProgress } from '../../js/syllabus-service.js';
import { subjectCard, patternTable } from '../../js/components.js';

export async function render(view, { query }) {
  const profile = await getProfile();
  const cfg = await db.examConfigurations.get('rbi-grade-b');
  const trackId = query.track || profile.rbiTrack || 'rbi-general';
  const track = cfg.tracks.find(t => t.id === trackId) || cfg.tracks[0];
  const subjects = (await db.subjects.bulkGet(track.subjects)).filter(Boolean);
  const progs = {}, qc = {};
  for (const s of subjects) { progs[s.id] = await syllabusProgress([s.id]); qc[s.id] = await db.questionBank.where('subjectId').equals(s.id).count(); }
  const patterns = await db.examConfigurations.where('examId').equals('rbi-grade-b').filter(p => p.kind === 'pattern' && p.trackId === track.id).toArray();
  const phase1 = subjects.filter(s => s.phase === 'Phase 1');
  const phase2 = subjects.filter(s => s.phase === 'Phase 2');

  view.innerHTML = String(html`
    ${pageHead({ title: 'RBI Grade B preparation', subtitle: 'Grade B (DR) tracks are kept separate. General, DEPR and DSIM questions are never mixed.', crumbs: [{ label: 'Examinations', href: '#/exams' }, { label: 'RBI Grade B' }],
      actions: String(html`<a class="btn" href="#/current-affairs">${icon('newspaper')} Current affairs</a><a class="btn btn-primary" href="#/mocks">${icon('timer')} Mock tests</a>`) })}
    <div class="tabs" role="tablist">${cfg.tracks.map(t => html`<a class="tab ${t.id === track.id ? 'is-active' : ''}" href="#/rbi?track=${t.id}" role="tab" aria-selected="${t.id === track.id}" style="display:inline-flex;align-items:center">${t.name.replace('Grade B (DR) — ', '')}</a>`)}</div>
    ${profile.rbiTrack !== track.id ? html`<div class="row mt-4"><button class="btn btn-sm" data-track="${track.id}">${icon('check')} Make ${track.name.replace('Grade B (DR) — ', '')} my track</button>${profile.activeExam !== 'rbi-grade-b' ? html`<span class="small muted">Your active examination is UGC NET.</span>` : ''}</div>` : ''}

    ${!subjects.length ? html`
      <div class="card mt-6">
        <div class="empty"><div class="empty__icon">${icon('file-cog')}</div><h3>${track.name} is not configured yet</h3>
          <p>${track.note || ''} No syllabus or questions are bundled for this track, and none have been invented. Enter the paper structure from the official notification under Settings → Exam patterns, and import the official syllabus from Content Import.</p>
          <div class="row" style="justify-content:center"><a class="btn btn-primary" href="#/settings?tab=patterns&track=${track.id}">${icon('settings-2')} Configure patterns</a><a class="btn" href="#/import?tab=syllabus">${icon('file-up')} Import syllabus</a><a class="btn btn-ghost" href="${cfg.officialUrl}" target="_blank" rel="noopener noreferrer">${icon('external-link')} RBI opportunities site</a></div></div>
      </div>` : html`
      <h2 class="mt-6" style="font-size:18px">Phase 1 — Objective</h2>
      <div class="grid grid-auto mt-4">${phase1.map(s => subjectCard(s, progs[s.id], qc[s.id]))}</div>
      <h2 class="mt-6" style="font-size:18px">Phase 2 — Objective + Descriptive</h2>
      <div class="grid grid-auto mt-4">${phase2.map(s => subjectCard(s, progs[s.id], qc[s.id]))}</div>
      <div class="grid grid-3 mt-6">
        <a class="card card-link" href="#/descriptive"><div class="stat"><span class="stat__label">${icon('pen-line')} Descriptive answer practice</span><span class="stat__meta">ESI, F&amp;M and English writing prompts with timer, word count and rubric self-review</span></div></a>
        <a class="card card-link" href="#/interview"><div class="stat"><span class="stat__label">${icon('messages-square')} Interview preparation</span><span class="stat__meta">Question bank with answer frameworks and your own practice notes</span></div></a>
        <a class="card card-link" href="#/current-affairs"><div class="stat"><span class="stat__label">${icon('newspaper')} Current affairs</span><span class="stat__meta">Monthly notes you import, with source and publication date</span></div></a>
      </div>`}

    ${patterns.map(p => html`<section class="card mt-6"><div class="card-head"><h2>${icon('clipboard-list')} ${p.name}</h2><a class="small" href="#/settings?tab=patterns">Manage</a></div>${patternTable(p)}</section>`)}
    <div class="notice mt-6">${icon('info')}<div><p>RBI does not generally publish Grade B question papers or answer keys. Questions bundled here are AI-generated practice items and are labelled as such. Any memory-based paper you import must be marked “memory-based”.</p></div></div>`);

  on(view, 'click', '[data-track]', async (e, b) => {
    await saveProfile({ rbiTrack: b.dataset.track });
    toast('RBI track updated', 'success');
    window.dispatchEvent(new Event('pv:refresh-shell'));
    const { render: rr } = await import('../../js/router.js'); rr();
  });
}
