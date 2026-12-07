import { db } from '../../js/database.js';
import { html } from '../../js/utils.js';
import { icon, pageHead, on, toast } from '../../js/ui.js';
import { getProfile, saveProfile, EXAM_META } from '../../js/state.js';

export async function render(view) {
  const profile = await getProfile();
  const exams = await db.examConfigurations.where('kind').equals('exam').toArray();
  const counts = {};
  for (const e of exams) {
    counts[e.id] = {
      subjects: await db.subjects.where('examId').equals(e.id).count(),
      questions: await db.questionBank.where('examId').equals(e.id).count(),
      results: await db.examResults.where('examId').equals(e.id).count(),
      patterns: await db.examConfigurations.where('examId').equals(e.id).filter(p => p.kind === 'pattern').count(),
    };
  }
  view.innerHTML = String(html`
    ${pageHead({ title: 'Choose your examination', subtitle: 'Each examination is an independent system: its own syllabus, question bank, marking scheme, patterns and analytics. Switching never mixes data.' })}
    <div class="grid grid-2">
      ${exams.map(e => {
        const m = EXAM_META[e.id]; const c = counts[e.id]; const active = profile.activeExam === e.id;
        return html`<div class="card exam-tile" style="padding:26px">
          <div class="row-between"><span class="exam-tile__icon ${e.id === 'ugc-net' ? 'bg-teal' : 'bg-purple'}">${icon(m.icon)}</span>${active ? html`<span class="badge badge-success">${icon('check')} Active</span>` : ''}</div>
          <div><h2 style="font-size:22px">${e.name}</h2><p class="small muted" style="margin:4px 0 0">${e.authority}</p></div>
          <div class="mini-stats">
            <div class="mini-stat"><span>Subjects</span><strong>${c.subjects}</strong></div>
            <div class="mini-stat"><span>Questions</span><strong>${c.questions}</strong></div>
            <div class="mini-stat"><span>Patterns</span><strong>${c.patterns}</strong></div>
            <div class="mini-stat"><span>Your tests</span><strong>${c.results}</strong></div>
          </div>
          <div><span class="label">Tracks</span><ul class="small text-2 mt-2">${e.tracks.map(t => html`<li>${t.name}${t.subjects.length ? '' : html` <span class="badge badge-warning">configure from notification</span>`}</li>`)}</ul></div>
          <div class="row mt-2">
            ${active ? html`<a class="btn btn-primary" href="${m.home}">${icon('arrow-right')} Open ${e.name}</a>` : html`<button class="btn btn-primary" data-activate="${e.id}">${icon('repeat')} Make active</button><a class="btn" href="${m.home}">View</a>`}
            <a class="btn btn-ghost" href="${e.officialUrl}" target="_blank" rel="noopener noreferrer">${icon('external-link')} Official site</a>
          </div>
        </div>`;
      })}
    </div>
    <div class="notice mt-6">${icon('info')}<div><p>Official websites open in your browser as ordinary links. PrepVault itself never contacts them and never sends your data anywhere.</p></div></div>`);
  on(view, 'click', '[data-activate]', async (e, b) => {
    const id = b.dataset.activate;
    await saveProfile({ activeExam: id, exams: [...new Set([...(profile.exams || []), id])] });
    window.dispatchEvent(new Event('pv:refresh-shell'));
    toast(`Now preparing for ${EXAM_META[id].name}`, 'success');
    location.hash = EXAM_META[id].home;
  });
}
