import { db } from '../../js/database.js';
import { html, fmtDate, fmtMarks, round } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, toast, verificationBadge, icons } from '../../js/ui.js';
import { questionReview, tabs, keyTypeBadge } from '../../js/components.js';
import { markingFor, saveTest } from '../../js/examination-engine.js';
import { navigate } from '../../js/router.js';
import { toggleBookmark } from '../../js/user-data.js';
import { STATUS, statusOf, AVAILABILITY, KEY_STATUS, MATERIAL, examName, originalMarking } from '../../js/pyq-meta.js';

export { paperStatus } from './pyq-library.js';

/** Builds (or reuses) the test for a paper with the marking of the original paper. */
export async function startPaper(p, qs) {
  const orig = originalMarking(p);
  const m = orig || await markingFor(p.examId, p.subjectId);
  const usable = qs.filter(q => q.verification !== 'rejected');
  const dur = p.durationMin || Math.ceil(usable.length * (m.secondsPerQuestion || 72) / 60);
  const test = await saveTest({
    title: p.name, kind: 'pyq', examId: p.examId, paperId: p.id, patternId: m.patternId || null, patternName: m.patternName,
    sections: [{ id: p.subjectId || 'paper', name: p.paper || p.subjectId, subjectId: p.subjectId, questionIds: usable.map(q => q.id), marksPerQuestion: m.marksPerQuestion, negativeMarks: m.negativeMarks, timeMin: null, attemptLimit: p.attemptAny || null }],
    durationMin: dur, sectionalTiming: false, evaluateMarkedAnswered: true,
    instructions: p.attemptAny ? `This paper has ${usable.length} questions. As in the original paper, answer any ${p.attemptAny}: if you answer more, only the first ${p.attemptAny} answered (in question order) are evaluated.` : null,
  });
  return test;
}

export async function render(view, { params, query }) {
  const p = await db.previousYearPapers.get(params.paperId);
  if (!p) { view.innerHTML = String(emptyState({ iconName: 'file-x', title: 'Paper not found', action: '<a class="btn" href="#/pyq">Library</a>' })); return; }
  const qs = (await db.questionBank.bulkGet(p.questionIds || [])).filter(Boolean).sort((a, b) => (a.number || 0) - (b.number || 0));
  const key = await db.answerKeys.where('paperId').equals(p.id).first();
  const results = (await db.examResults.toArray()).filter(r => r.paperId === p.id).sort((a, b) => b.submittedAt - a.submittedAt);
  if (query.start && qs.length) { const t = await startPaper(p, qs); navigate(`/test/${t.id}`); return; }
  let tab = query.tab || 'overview';
  const st = STATUS[statusOf(p)];
  const row = (k, v) => html`<tr><td class="text-2" style="width:40%">${k}</td><td style="overflow-wrap:anywhere">${v ?? '—'}</td></tr>`;
  const keyed = qs.filter(q => q.keyStatus === 'official' || q.keyStatus === 'dropped').length;
  const verified = qs.filter(q => q.verification === 'verified-against-pdf' || q.verification === 'verified').length;
  const concerns = qs.filter(q => q.keyConcern);
  const tIds = [...new Set(qs.flatMap(q => [q.topicId, q.unitId]).filter(Boolean))];
  const names = new Map([...(await db.topics.bulkGet(tIds)), ...(await db.units.bulkGet(tIds))].filter(Boolean).map(t => [t.id, t.name]));

  function keyTable() {
    if (!qs.length) return '';
    return html`<div class="table-wrap"><table class="table"><thead><tr><th>Q</th><th>Official answer</th><th>Key type</th><th>Topic</th></tr></thead><tbody>
      ${qs.map(q => html`<tr><td class="num">${q.number}</td><td>${q.keyStatus === 'dropped' ? html`<span class="badge badge-info">Dropped</span>` : q.answer?.length ? html`<strong>${q.answer.join(' or ')}</strong>${q.options?.length ? html` <span class="xs muted">(${q.answer.map(a => q.options.find(o => o.id === a)?.label || a).join(', ')} in the booklet)</span>` : ''}` : html`<span class="badge badge-warning">Answer not officially verified</span>${q.suggestedAnswer?.length ? html` <span class="xs muted">suggested ${q.suggestedAnswer.join(', ')} (unofficial)</span>` : ''}`}</td><td>${keyTypeBadge(q.answerKeyType)}</td><td class="xs">${names.get(q.topicId) || names.get(q.unitId) || '—'}</td></tr>`)}
    </tbody></table></div>`;
  }

  function body() {
    if (tab === 'key') return html`<section class="card">
      <div class="card-head"><h2>${icon('key-round')} Answer key</h2>${p.keyPdfPath ? html`<a class="btn btn-sm" href="#/pyq/${p.id}/view?doc=key">${icon('file-text', 'xs')} Original key PDF</a>` : ''}</div>
      ${key ? html`<p class="small">${key.versions?.at(-1)?.label || 'Official answer key'}. ${key.url ? html`<a href="${key.url}" target="_blank" rel="noopener noreferrer">Official source</a>` : ''}</p>
        ${key.versions?.length > 1 ? html`<details class="mt-2"><summary class="small">Key version history (${key.versions.length})</summary><ul class="small">${key.versions.map((v, i) => html`<li>v${i + 1}: ${v.label} · ${v.addedAt ? fmtDate(v.addedAt) : ''}</li>`)}</ul></details>` : ''}`
      : html`<div class="notice warning">${icon('alert-triangle')}<div><p><strong>Answer not officially verified.</strong> No official answer key for this paper is available on the official archive. These questions are not graded in tests; where a suggested answer is shown, it was worked out independently and is labelled unofficial.</p></div></div>`}
      ${concerns.length ? html`<div class="notice mt-4">${icon('message-square-warning')}<div><p><strong>${concerns.length} question${concerns.length > 1 ? 's' : ''} where the reviewer questions the official key.</strong> The official answer is still used for grading: ${concerns.map(q => 'Q' + q.number).join(', ')}.</p></div></div>` : ''}
      <div class="mt-4">${keyTable()}</div></section>`;
    if (tab === 'questions') return html`<section class="card"><div class="card-head"><h2>${icon('list')} Questions (${qs.length})</h2><span class="xs muted">Answers are shown. Attempt the paper first for a fair test.</span></div>
      ${qs.map(q => questionReview(q, { index: q.number, extra: String(html`<div class="row mt-2">${q.flags?.length || q.figureNote ? html`<a class="btn btn-sm" href="#/pyq/${p.id}/view?page=${q.page || 1}">${icon('file-text', 'xs')} Original page ${q.page || ''}</a>` : ''}${q.keyConcern ? html`<span class="xs muted">Reviewer note on the key: ${q.keyConcern}</span>` : ''}</div>`) }))}</section>`;
    return html`<div class="stack">
      ${!qs.length ? html`<div class="card">${emptyState({ iconName: st.tone === 'danger' ? 'file-x' : 'file-question', title: st.label, text: p.importNote || p.researchNote || 'Import the official question paper and answer key to make this paper available as a test.' })}</div>` : html`
        <section class="card"><div class="card-head"><h2>${icon('clipboard-check')} About this paper</h2></div>
          <div class="mini-stats" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))">
            <div class="mini-stat"><span>Questions</span><strong>${qs.length}</strong></div>
            <div class="mini-stat"><span>Official key answers</span><strong>${keyed}</strong></div>
            <div class="mini-stat"><span>Checked against PDF</span><strong>${verified}</strong></div>
            <div class="mini-stat"><span>Max marks</span><strong>${p.maxMarks || '—'}</strong></div>
          </div>
          ${p.attemptAny ? html`<p class="small mt-4">${icon('info', 'xs')} As in the original booklet: ${qs.length} questions, answer any ${p.attemptAny} (2 marks each, no negative marking). Only the first ${p.attemptAny} answers in question order are evaluated.</p>` : ''}
          ${keyed < qs.length ? html`<p class="small mt-2">${icon('alert-triangle', 'xs')} ${qs.length - keyed} question${qs.length - keyed > 1 ? 's have' : ' has'} no official answer: <strong>Answer not officially verified</strong>. ${keyed ? '' : 'Your score will count only questions with an official answer, so here it shows attempts and suggested answers rather than marks.'}</p>` : ''}
          <div class="row mt-4"><button class="btn btn-primary" data-act="attempt">${icon('play')} Start examination</button>${p.pdfPath ? html`<a class="btn" href="#/pyq/${p.id}/view">${icon('file-text')} View question paper</a>` : ''}<button class="btn" data-tab="key">${icon('key-round')} View answer key</button></div>
        </section>`}
      ${results.length ? html`<section class="card"><div class="card-head"><h2>${icon('award')} Your attempts</h2></div><div class="list">${results.map(r => html`<a class="list-item" href="#/results/${r.id}"><span class="list-item__body"><span class="list-item__title">${fmtMarks(r.score)}/${fmtMarks(r.maxMarks)} (${round(r.percentage, 1)}%)</span><span class="list-item__meta">${fmtDate(r.submittedAt)} · accuracy ${r.accuracy == null ? '—' : round(r.accuracy, 0) + '%'}${r.ungraded ? ` · ${r.ungraded} not graded` : ''}</span></span></a>`)}</div></section>` : ''}
    </div>`;
  }

  function draw() {
    view.innerHTML = String(html`
      ${pageHead({ title: p.name, subtitle: `${p.authority ? p.authority.split(' (')[0] : examName(p.examId)} · ${p.cycle}`, crumbs: [{ label: 'Previous-year papers', href: '#/pyq' }, { label: p.cycle }],
        actions: String(html`<button class="btn" data-act="bm">${icon('bookmark')} Bookmark</button>${qs.length ? '' : (statusOf(p) === 'source-available' ? html`<a class="btn btn-primary" href="#/import?tab=pdf&paper=${p.id}">${icon('file-up')} Import this paper</a>` : '')}`) })}
      <div class="grid" style="grid-template-columns:minmax(0,1fr) minmax(0,360px);align-items:start" id="pp-grid">
        <div class="stack">
          ${qs.length ? html`<div>${tabs([['overview', 'Overview'], ['questions', `Questions (${qs.length})`], ['key', 'Answer key']], tab)}</div>` : ''}
          ${body()}
        </div>
        <aside class="card"><h3 style="font-size:15px;margin-bottom:10px">${icon('file-badge', 'xs')} Paper record</h3>
          <table class="table"><tbody>
            ${row('Status', html`<span class="badge ${st.tone ? 'badge-' + st.tone : ''}">${st.label}</span>`)}
            ${row('Examination', examName(p.examId))}
            ${row('Year / cycle', `${p.year} · ${p.cycle}`)}
            ${row('Paper', p.paper)}${p.phase ? row('Phase', p.phase) : ''}
            ${p.subjectName ? row('Subject', `${p.subjectName}${p.subjectCode && p.subjectCode !== '00' ? ' (code ' + p.subjectCode + ')' : ''}`) : ''}
            ${p.set ? row('Booklet set', p.set + (p.otherSets?.length ? ` (other sets published: ${p.otherSets.filter(Boolean).join(', ')})` : '')) : ''}
            ${row('Language', p.language)}
            ${row('Total questions', p.totalQuestions)}${row('Maximum marks', p.maxMarks)}${row('Duration', p.durationMin ? p.durationMin + ' min' : null)}
            ${row('Material type', MATERIAL[p.materialType] || p.materialType)}
            ${row('Availability', AVAILABILITY[p.availability] || p.availability)}
            ${row('Official source', p.sourceUrl ? html`<a href="${p.sourceUrl}" target="_blank" rel="noopener noreferrer">${p.sourceUrl}</a>` : null)}
            ${p.sourcePage ? row('Listed on', html`<a href="${p.sourcePage}" target="_blank" rel="noopener noreferrer">${p.sourcePage}</a>`) : ''}
            ${row('Answer key', html`${KEY_STATUS[p.answerKeyStatus] || p.answerKeyStatus || '—'}${p.answerKeyUrl ? html` · <a href="${p.answerKeyUrl}" target="_blank" rel="noopener noreferrer">source</a>` : ''}`)}
            ${row('Verification', verificationBadge(p.verificationStatus))}
            ${p.review ? row('Review', `${p.review.verified}/${qs.length} questions checked against the PDF by ${p.review.by || 'a reviewer'}`) : ''}
            ${row('Copyright / licence', p.copyrightStatus)}
            ${row('Import date', p.importedAt ? fmtDate(p.importedAt) : 'Not imported')}
          </tbody></table>
          ${p.researchNote ? html`<p class="xs muted mt-2">${p.researchNote}</p>` : ''}
          ${p.archiveNote ? html`<p class="xs muted mt-2">${p.archiveNote}${p.alsoListedAt?.length ? html` Also linked as <a href="${p.alsoListedAt[0]}" target="_blank" rel="noopener noreferrer">this file</a>.` : ''}</p>` : ''}
        </aside>
      </div>`);
    if (matchMedia('(max-width: 1100px)').matches) view.querySelector('#pp-grid').style.gridTemplateColumns = 'minmax(0,1fr)';
    icons(view);
  }
  draw();

  on(view, 'click', '[data-tab]', (e, b) => { tab = b.dataset.tab; draw(); history.replaceState(null, '', `#/pyq/${p.id}?tab=${tab}`); });
  on(view, 'click', '[data-act]', async (e, b) => {
    if (b.dataset.act === 'bm') { const onNow = await toggleBookmark({ type: 'paper', refId: p.id, title: p.name, href: `#/pyq/${p.id}`, examId: p.examId }); toast(onNow ? 'Bookmarked' : 'Removed', 'success', 1400); }
    if (b.dataset.act === 'attempt') { const t = await startPaper(p, qs); navigate(`/test/${t.id}`); }
  });
}
