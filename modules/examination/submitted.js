import { db } from '../../js/database.js';
import { html, fmtMarks, fmtDuration, round } from '../../js/utils.js';
import { icon, emptyState } from '../../js/ui.js';

export async function render(view, { params }) {
  const att = await db.examAttempts.get(params.attemptId);
  const res = att?.resultId ? await db.examResults.get(att.resultId) : null;
  if (!res) { view.innerHTML = String(emptyState({ iconName: 'file-x', title: 'Result not found', action: '<a class="btn" href="#/history">Exam history</a>' })); return; }
  const mistakes = res.rows.filter(r => r.status === 'incorrect').length;
  view.innerHTML = String(html`
    <div style="max-width:760px;margin:4vh auto 0">
      <div class="card card-hero" style="padding:32px;text-align:center">
        <div class="empty__icon" style="background:rgba(47,191,124,.2);color:#46d39a">${icon('check-circle-2')}</div>
        <h1 style="font-size:26px">Test submitted${res.autoSubmitted ? ' automatically (time over)' : ''}</h1>
        <p class="muted" style="margin:6px 0 22px">${res.title} · saved permanently on this device</p>
        <div class="score-big" style="color:#fff">${fmtMarks(res.score)}<small style="color:#a9b6d8"> / ${fmtMarks(res.maxMarks)}</small></div>
        <p class="muted mt-2">${round(res.percentage, 1)}% · accuracy ${res.accuracy == null ? '—' : round(res.accuracy, 1) + '%'} · ${fmtDuration(res.timeTakenMs)}</p>
        <div class="mini-stats mt-4" style="text-align:left">
          <div class="mini-stat"><span>Correct</span><strong>${res.correct}</strong></div>
          <div class="mini-stat"><span>Incorrect</span><strong>${res.incorrect}</strong></div>
          <div class="mini-stat"><span>Unanswered</span><strong>${res.unanswered}</strong></div>
          <div class="mini-stat"><span>Negative marks</span><strong>${res.negativeMarks ? '−' + fmtMarks(res.negativeMarks) : '0'}</strong></div>
        </div>
      </div>
      <div class="card mt-4">
        <h2 style="font-size:16px;margin-bottom:10px">${icon('workflow', 'xs')} What happened after submission</h2>
        <ul class="text-2" style="line-height:1.9">
          <li>Marked with the scheme in the test's configuration (${res.patternName || 'practice marking'}).</li>
          <li>${mistakes ? `${mistakes} incorrectly answered question${mistakes > 1 ? 's were' : ' was'} added to your Mistake Notebook and scheduled for revision tomorrow.` : 'No incorrect answers, so nothing was added to the Mistake Notebook.'}</li>
          <li>Weak-area analysis was recalculated from all your graded answers.</li>
          ${res.ungraded ? html`<li>${res.ungraded} answered question${res.ungraded > 1 ? 's have' : ' has'} no officially verified answer, so ${res.ungraded > 1 ? 'they were' : 'it was'} not graded and ${res.ungraded > 1 ? 'are' : 'is'} left out of the maximum marks.</li>` : ''}
          ${res.notEvaluated ? html`<li>${res.notEvaluated} answer${res.notEvaluated > 1 ? 's were' : ' was'} beyond the paper's "attempt any" limit and not evaluated (only the first answers in question order count, as in the original instructions).</li>` : ''}
          ${res.pendingReview ? html`<li>${res.pendingReview} descriptive answer${res.pendingReview > 1 ? 's need' : ' needs'} self-review; they are not auto-scored.</li>` : ''}
        </ul>
        <div class="row mt-4">
          <a class="btn btn-primary" href="#/results/${res.id}">${icon('bar-chart-3')} Detailed results</a>
          ${mistakes ? html`<a class="btn" href="#/mistakes">${icon('book-x')} Mistake notebook</a>` : ''}
          <a class="btn" href="#/weak-areas">${icon('crosshair')} Weak areas</a>
          <a class="btn btn-ghost" href="#/mocks">${icon('timer')} Another test</a>
        </div>
      </div>
    </div>`);
}
