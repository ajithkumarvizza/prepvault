import { db } from '../../js/database.js';
import { html, debounce } from '../../js/utils.js';
import { icon, pageHead, on, toast, verificationBadge } from '../../js/ui.js';
import { getProfile, saveProfile } from '../../js/state.js';
import { syllabusProgress } from '../../js/syllabus-service.js';
import { subjectCard, patternTable } from '../../js/components.js';
import { resultsFor } from '../../js/analytics-engine.js';

export async function render(view) {
  const profile = await getProfile();
  const all = await db.subjects.where('examId').equals('ugc-net').toArray();
  const p1 = all.find(s => s.id === 'ugc-p1');
  const p2list = all.filter(s => s.paper === 'Paper 2').sort((a, b) => Number(a.code) - Number(b.code));
  const mine = all.find(s => s.id === profile.ugcSubject);
  const patterns = await db.examConfigurations.where('examId').equals('ugc-net').filter(p => p.kind === 'pattern').toArray();
  const main = patterns.find(p => p.id === 'ugc-net-cbt-2024') || patterns[0];
  const qCounts = {};
  for (const s of [p1, mine].filter(Boolean)) qCounts[s.id] = await db.questionBank.where('subjectId').equals(s.id).count();
  const progs = {};
  for (const s of [p1, mine].filter(Boolean)) progs[s.id] = await syllabusProgress([s.id]);
  const results = await resultsFor('ugc-net');
  const papers = await db.previousYearPapers.where('examId').equals('ugc-net').toArray();

  view.innerHTML = String(html`
    ${pageHead({ title: 'UGC NET preparation', subtitle: 'Paper 1 (common to all candidates) and your Paper 2 subject, organised exactly as the official syllabus.', crumbs: [{ label: 'Examinations', href: '#/exams' }, { label: 'UGC NET' }],
      actions: String(html`<a class="btn" href="#/syllabus/ugc-p1">${icon('list-tree')} Syllabus</a><a class="btn btn-primary" href="#/mocks">${icon('timer')} Mock tests</a>`) })}
    ${profile.activeExam !== 'ugc-net' ? html`<div class="notice warning" style="margin-bottom:16px">${icon('alert-triangle')}<div><p>Your active examination is RBI Grade B. Dashboards and plans follow the active exam. <button class="btn btn-sm" data-activate>Make UGC NET active</button></p></div></div>` : ''}
    <div class="grid grid-2">
      ${p1 ? subjectCard(p1, progs[p1.id], qCounts[p1.id]) : ''}
      ${mine ? subjectCard(mine, progs[mine.id], qCounts[mine.id]) : html`<div class="card">${icon('book-plus')}<h3 class="mt-2">Choose your Paper 2 subject</h3><p class="small muted">Select it below or in Settings.</p></div>`}
    </div>
    ${mine?.syllabusStatus === 'not-imported' ? html`<div class="notice warning mt-4">${icon('file-warning')}<div><p><strong>${mine.name}:</strong> the official unit-wise syllabus is not bundled. Download the syllabus PDF for subject code ${mine.code} from the official NTA site and add it via <a href="#/import?tab=syllabus">Content Import → Syllabus</a>. Nothing has been invented in its place.</p></div></div>` : ''}
    ${mine?.syllabusStatus === 'units-only' ? html`<div class="notice mt-4">${icon('info')}<div><p><strong>${mine.name}:</strong> official unit titles are included; chapter- and topic-level detail can be added by importing the full official syllabus.</p></div></div>` : ''}

    <div class="grid grid-3 mt-6">
      <a class="card card-link" href="#/pyq?exam=ugc-net"><div class="stat"><span class="stat__label">${icon('archive')} Previous-year papers</span><span class="stat__value">${papers.filter(p => (p.questionIds || []).length).length}<small>/ ${papers.length} cycles imported</small></span><span class="stat__meta">Official papers only, after verification</span></div></a>
      <a class="card card-link" href="#/history"><div class="stat"><span class="stat__label">${icon('award')} Tests taken</span><span class="stat__value">${results.length}</span><span class="stat__meta">${results.length ? 'Latest: ' + results[results.length - 1].title : 'None yet'}</span></div></a>
      <a class="card card-link" href="#/trends"><div class="stat"><span class="stat__label">${icon('trending-up')} PYQ trends</span><span class="stat__value">${icon('arrow-right')}</span><span class="stat__meta">Unit-wise distribution of verified questions</span></div></a>
    </div>

    <section class="card mt-6">
      <div class="card-head"><h2>${icon('clipboard-list')} Examination pattern</h2><a class="small" href="#/settings?tab=patterns">Manage patterns</a></div>
      ${main ? patternTable(main) : html`<p class="muted">No pattern configured.</p>`}
    </section>

    <section class="card mt-6">
      <div class="card-head"><h2>${icon('library')} All Paper 2 subjects (${p2list.length})</h2><input class="input" id="p2-filter" placeholder="Filter by name or code" style="max-width:260px"></div>
      <div class="table-wrap"><table class="table" id="p2-table"><thead><tr><th>Code</th><th>Subject</th><th>Syllabus</th><th></th></tr></thead><tbody>
        ${p2list.map(s => html`<tr data-name="${(s.code + ' ' + s.name).toLowerCase()}"><td>${s.code}</td><td>${s.name}</td><td>${s.syllabusStatus === 'units-only' ? html`<span class="badge badge-info">Unit titles</span>` : html`<span class="badge badge-danger">Not imported</span>`}</td>
          <td class="nowrap">${s.id === profile.ugcSubject ? html`<span class="badge badge-success">Your subject</span>` : html`<button class="btn btn-sm" data-pick="${s.id}">Set as my subject</button>`} <a class="btn btn-sm btn-ghost" href="#/syllabus/${s.id}">View</a></td></tr>`)}
      </tbody></table></div>
      <p class="xs muted mt-2">Subject codes compiled from the NTA subject list. Always confirm against the Information Bulletin of the cycle you are taking.</p>
    </section>`);

  view.querySelector('#p2-filter').addEventListener('input', debounce(e => {
    const q = e.target.value.toLowerCase().trim();
    view.querySelectorAll('#p2-table tbody tr').forEach(tr => { tr.hidden = q && !tr.dataset.name.includes(q); });
  }, 120));
  on(view, 'click', '[data-pick]', async (e, b) => {
    await saveProfile({ ugcSubject: b.dataset.pick });
    toast('Paper 2 subject updated', 'success');
    window.dispatchEvent(new Event('pv:refresh-shell'));
    const { render: rr } = await import('../../js/router.js'); rr();
  });
  on(view, 'click', '[data-activate]', async () => {
    await saveProfile({ activeExam: 'ugc-net' });
    window.dispatchEvent(new Event('pv:refresh-shell'));
    const { render: rr } = await import('../../js/router.js'); rr();
  });
}
export { verificationBadge };
