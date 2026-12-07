import { db } from '../../js/database.js';
import { html, fmtMarks } from '../../js/utils.js';
import { icon, pageHead, emptyState, toast } from '../../js/ui.js';
import { startAttempt } from '../../js/examination-engine.js';
import { navigate } from '../../js/router.js';

export async function render(view, { params }) {
  const test = await db.mockTests.get(params.testId);
  if (!test) { view.innerHTML = String(emptyState({ iconName: 'file-x', title: 'Test not found', action: '<a class="btn" href="#/mocks">Mock library</a>' })); return; }
  const n = test.sections.reduce((s, x) => s + x.questionIds.length, 0);
  const max = test.sections.reduce((s, x) => s + x.questionIds.length * x.marksPerQuestion, 0);
  const resume = await db.examAttempts.where('testId').equals(test.id).filter(a => a.status === 'in-progress').first();
  const legend = [['not-visited', 'Not visited', 'You have not opened the question yet.'], ['not-answered', 'Not answered', 'Opened but no answer saved.'], ['answered', 'Answered', 'Answer saved — will be evaluated.'], ['marked', 'Marked for review', 'No answer; flagged to revisit. Not evaluated.'], ['answered-marked', 'Answered & marked for review', `Answer saved and flagged. ${test.evaluateMarkedAnswered !== false ? 'Will be evaluated.' : 'Will NOT be evaluated under this pattern.'}`]];

  view.innerHTML = String(html`
    <div class="instructions">
      ${pageHead({ title: test.title, subtitle: test.patternName ? `Marking rules from: ${test.patternName}` : '', crumbs: [{ label: 'Mock tests', href: '#/mocks' }, { label: 'Instructions' }] })}
      ${test.scaled ? html`<div class="notice warning" style="margin-bottom:16px">${icon('alert-triangle')}<div><p><strong>Shortened test.</strong> The official pattern has ${test.scaled.fullSize} questions in ${test.scaled.officialDurationMin} minutes; your local bank supplied ${test.scaled.actual}, so time is scaled to ${test.durationMin} minutes. ${test.shortfalls.map(s => `${s.section}: ${s.got}/${s.wanted}.`).join(' ')}</p></div></div>` : ''}
      <div class="grid grid-4" style="margin-bottom:18px">
        <div class="card"><div class="stat"><span class="stat__label">Questions</span><span class="stat__value">${n}</span></div></div>
        <div class="card"><div class="stat"><span class="stat__label">Maximum marks</span><span class="stat__value">${fmtMarks(max)}</span></div></div>
        <div class="card"><div class="stat"><span class="stat__label">Duration</span><span class="stat__value">${test.durationMin}<small>min</small></span></div></div>
        <div class="card"><div class="stat"><span class="stat__label">Sections</span><span class="stat__value">${test.sections.length}</span><span class="stat__meta">${test.sectionalTiming ? 'Separately timed' : 'Common timer'}</span></div></div>
      </div>
      <section class="card">
        <h2 style="font-size:17px;margin-bottom:10px">${icon('scale', 'xs')} Marking scheme</h2>
        <div class="table-wrap"><table class="table"><thead><tr><th>Section</th><th class="num">Questions</th><th class="num">Correct</th><th class="num">Incorrect</th><th class="num">Unanswered</th>${test.sectionalTiming ? html`<th class="num">Time</th>` : ''}</tr></thead>
          <tbody>${test.sections.map(s => html`<tr><td>${s.name}</td><td class="num">${s.questionIds.length}</td><td class="num">+${fmtMarks(s.marksPerQuestion)}</td><td class="num">${s.negativeMarks ? '−' + fmtMarks(s.negativeMarks) : '0'}</td><td class="num">0</td>${test.sectionalTiming ? html`<td class="num">${s.timeMin} min</td>` : ''}</tr>`)}</tbody></table></div>
        <h2 style="font-size:17px;margin:22px 0 10px">${icon('info', 'xs')} General instructions</h2>
        <ol class="text-2" style="line-height:1.8">
          ${test.instructions ? html`<li><strong>${test.instructions}</strong></li>` : ''}
          ${test.kind === 'pyq' ? html`<li>Questions without an official answer key are shown but <strong>not graded</strong> ("Answer not officially verified").</li>` : ''}
          <li>The countdown timer at the top shows the time remaining. When it reaches zero the test is submitted automatically.</li>
          ${test.sectionalTiming ? html`<li>Sections are separately timed. When a section's time ends you move to the next section and cannot return.</li>` : html`<li>You may move freely between questions and sections.</li>`}
          <li>Click an option and then <strong>Save &amp; Next</strong>. Selecting an option and moving away also keeps it (auto-save).</li>
          <li><strong>Mark for Review</strong> flags a question to revisit. <strong>Clear Response</strong> removes your answer.</li>
          <li>Every change is saved on this device immediately. If the browser closes or the device restarts, reopen the app and resume. The timer ${(await db.appSettings.get('timerMode'))?.value === 'continue' ? 'keeps running while the app is closed (strict mode).' : 'pauses while the app is closed (practice mode, changeable in Settings).'}</li>
          <li>Keyboard: <span class="kbd">1</span>–<span class="kbd">5</span> or <span class="kbd">A</span>–<span class="kbd">E</span> choose options, <span class="kbd">→</span>/<span class="kbd">←</span> next/previous, <span class="kbd">M</span> mark, <span class="kbd">C</span> clear.</li>
        </ol>
        <h2 style="font-size:17px;margin:22px 0 10px">${icon('palette', 'xs')} Question palette</h2>
        <table class="table legend-table"><tbody>${legend.map(([k, l, d]) => html`<tr><td style="width:60px"><span class="pq s-${k}" style="width:40px">1</span></td><td><strong>${l}</strong></td><td class="text-2">${d}</td></tr>`)}</tbody></table>
        <label class="check mt-6"><input type="checkbox" id="agree"> I have read the instructions and am ready to begin.</label>
        <div class="row mt-4">
          <button class="btn btn-primary btn-lg" id="begin" disabled>${icon('play')} ${resume ? 'Resume test' : 'Begin test'}</button>
          <a class="btn btn-lg" href="#/mocks">Back</a>
        </div>
      </section>
    </div>`);
  const agree = view.querySelector('#agree'); const begin = view.querySelector('#begin');
  if (resume) { agree.checked = true; begin.disabled = false; }
  agree.addEventListener('change', () => { begin.disabled = !agree.checked; });
  begin.addEventListener('click', async () => {
    try {
      const att = await startAttempt(test.id);
      if (document.documentElement.requestFullscreen && (await db.appSettings.get('fullscreenExam'))?.value !== false) document.documentElement.requestFullscreen().catch(() => {});
      navigate(`/exam/${att.id}`);
    } catch (err) { toast(err.message, 'error'); }
  });
}
