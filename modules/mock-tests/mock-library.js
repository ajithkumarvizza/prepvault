import { db } from '../../js/database.js';
import { html, fmtDate, fmtMarks, round } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, toast, confirmDialog } from '../../js/ui.js';
import { getProfile, EXAM_META } from '../../js/state.js';
import { examSubjects, subjectTree } from '../../js/syllabus-service.js';
import { patternsFor, buildFromPattern, buildCustom } from '../../js/examination-engine.js';
import { tabs } from '../../js/components.js';
import { navigate } from '../../js/router.js';

export async function render(view, { query }) {
  const profile = await getProfile();
  const examId = profile.activeExam;
  let tab = query.tab || 'full';
  const subjects = await examSubjects(examId);
  const patterns = await patternsFor(examId);
  const inProgress = await db.examAttempts.where('status').equals('in-progress').filter(a => a.examId === examId).toArray();
  const saved = (await db.mockTests.where('examId').equals(examId).toArray()).sort((a, b) => b.createdAt - a.createdAt);
  const results = await db.examResults.where('examId').equals(examId).toArray();
  const lastByTest = new Map(results.map(r => [r.testId, r]));
  const bankCount = await db.questionBank.where('examId').equals(examId).count();
  const trees = {};
  for (const s of subjects) trees[s.id] = await subjectTree(s.id);

  const draw = () => {
    view.innerHTML = String(html`
      ${pageHead({ title: 'Mock Test Library', subtitle: `${EXAM_META[examId].name} · ${bankCount} questions in your local bank. Every test uses the marking scheme of the selected ${EXAM_META[examId].name} pattern.` ,
        actions: String(html`<a class="btn" href="#/question-bank">${icon('database')} Question bank</a><a class="btn" href="#/pyq">${icon('archive')} Previous-year papers</a>`) })}
      ${inProgress.length ? html`<div class="notice warning" style="margin-bottom:16px">${icon('play-circle')}<div><p><strong>Unfinished test${inProgress.length > 1 ? 's' : ''}.</strong> Answers are saved. ${inProgress.map(a => html`<a class="btn btn-sm" href="#/exam/${a.id}" style="margin-left:6px">Resume “${a.title}”</a>`)}</p></div></div>` : ''}
      <div style="margin-bottom:18px">${tabs([['full', 'Full-length mocks'], ['sectional', 'Sectional tests'], ['topic', 'Unit / topic tests'], ['quick', 'Quick & adaptive'], ['saved', `My tests (${saved.length})`]], tab)}</div>
      <div id="tab-body">${body()}</div>`);
  };

  function body() {
    if (tab === 'full') return html`
      <div class="notice" style="margin-bottom:16px">${icon('info')}<div><p>Full-length mocks follow the official section sizes. If the local bank holds fewer questions than a section needs, the test is shortened, time is scaled in proportion, and you are told before you start. Bundled questions are AI-generated practice items, not previous-year questions.</p></div></div>
      <div class="grid grid-2">${patterns.map(p => html`
        <div class="card exam-tile">
          <div class="row-between"><span class="exam-tile__icon ${examId === 'ugc-net' ? 'bg-teal' : 'bg-purple'}">${icon('clipboard-list')}</span><span class="badge">${p.durationMin} min · ${p.sections.reduce((s, x) => s + x.questions, 0)} Q</span></div>
          <h3 style="font-size:16px">${p.name}</h3>
          <p class="small muted" style="margin:0">${p.sections.map(s => `${s.name}: ${s.questions} Q × ${fmtMarks(s.marksPerQuestion)}${s.negativeMarks ? ' (−' + fmtMarks(s.negativeMarks) + ')' : ''}`).join(' · ')}</p>
          <div class="row mt-2"><button class="btn btn-primary" data-pattern="${p.id}">${icon('play')} Generate & start</button><button class="btn btn-ghost" data-pattern="${p.id}" data-adaptive="1" title="Weights the selection towards your weak and unassessed topics">${icon('sparkles')} Adaptive version</button></div>
        </div>`)}</div>
      ${!patterns.length ? emptyState({ iconName: 'clipboard-x', title: 'No exam pattern configured', action: '<a class="btn" href="#/settings?tab=patterns">Configure patterns</a>' }) : ''}`;
    if (tab === 'sectional') return html`<div class="grid grid-auto">${subjects.map(s => html`
        <div class="card exam-tile"><h3 style="font-size:15px">${s.name}</h3><p class="small muted" style="margin:0">Section-only practice with this subject's official marking.</p>
          <div class="row"><select class="select" data-count-for="${s.id}" style="max-width:120px" aria-label="Number of questions">${[10, 20, 30, 50].map(n => html`<option value="${n}" ${n === 20 ? 'selected' : ''}>${n} Q</option>`)}</select>
          <button class="btn btn-primary" data-sectional="${s.id}">${icon('play')} Start</button></div></div>`)}</div>`;
    if (tab === 'topic') {
      const sel = query.subject && trees[query.subject] ? query.subject : subjects[0]?.id;
      const tree = trees[sel];
      return html`<div class="card">
        <div class="form-grid">
          <div class="field"><label for="t-subject">Subject</label><select class="select" id="t-subject">${subjects.map(s => html`<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${s.name}</option>`)}</select></div>
          <div class="field"><label for="t-unit">Unit</label><select class="select" id="t-unit"><option value="">All units</option>${(tree?.units || []).map(u => html`<option value="${u.id}" ${u.id === query.unit ? 'selected' : ''}>${u.number}. ${u.name}</option>`)}</select></div>
          <div class="field"><label for="t-chapter">Chapter</label><select class="select" id="t-chapter"><option value="">All chapters</option>${(tree?.units || []).flatMap(u => u.chapters).map(c => html`<option value="${c.id}" data-unit="${c.unitId}" ${c.id === query.chapter ? 'selected' : ''}>${c.name}</option>`)}</select></div>
          <div class="field"><label for="t-topic">Topic</label><select class="select" id="t-topic"><option value="">All topics</option>${(tree?.units || []).flatMap(u => u.chapters.flatMap(c => c.topics)).map(t => html`<option value="${t.id}" data-chapter="${t.chapterId}">${t.name}</option>`)}</select></div>
          <div class="field"><label for="t-diff">Difficulty</label><select class="select" id="t-diff"><option value="">Any</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></div>
          <div class="field"><label for="t-count">Questions</label><select class="select" id="t-count">${[10, 15, 20, 30, 50].map(n => html`<option ${n === 15 ? 'selected' : ''}>${n}</option>`)}</select></div>
        </div>
        <div class="row mt-4"><button class="btn btn-primary" id="t-start">${icon('play')} Build & start test</button><span class="small muted" id="t-avail"></span></div>
      </div>`;
    }
    if (tab === 'quick') return html`<div class="grid grid-3">
        <div class="card card-insight exam-tile"><span class="exam-tile__icon bg-purple">${icon('sparkles')}</span><h3 style="font-size:15px">Adaptive practice</h3><p class="small text-2" style="margin:0">20 questions weighted towards critical, weak and unassessed topics, based on your recorded answers.</p><button class="btn btn-insight" data-quick="adaptive">${icon('play')} Start</button></div>
        <div class="card exam-tile"><span class="exam-tile__icon bg-amber">${icon('rotate-ccw')}</span><h3 style="font-size:15px">Retry my mistakes</h3><p class="small text-2" style="margin:0">Questions from your Mistake Notebook that are still active.</p><button class="btn btn-primary" data-quick="mistakes">${icon('play')} Start</button></div>
        <div class="card exam-tile"><span class="exam-tile__icon bg-green">${icon('shuffle')}</span><h3 style="font-size:15px">Random 10</h3><p class="small text-2" style="margin:0">A quick mixed quiz across your subjects. Good for maintenance revision.</p><button class="btn btn-primary" data-quick="random">${icon('play')} Start</button></div>
      </div>`;
    if (tab === 'saved') return saved.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Test</th><th>Type</th><th class="num">Questions</th><th class="num">Time</th><th>Created</th><th>Last result</th><th></th></tr></thead><tbody>
        ${saved.map(t => { const r = lastByTest.get(t.id); const n = t.sections.reduce((s, x) => s + x.questionIds.length, 0); return html`<tr><td>${t.title}</td><td><span class="badge">${t.kind}</span></td><td class="num">${n}</td><td class="num">${t.durationMin}m</td><td class="nowrap">${fmtDate(t.createdAt)}</td><td>${r ? html`<a href="#/results/${r.id}">${fmtMarks(r.score)}/${fmtMarks(r.maxMarks)} (${round(r.percentage, 0)}%)</a>` : '—'}</td>
          <td class="nowrap"><a class="btn btn-sm" href="#/test/${t.id}">${icon('play')} ${r ? 'Retake' : 'Start'}</a> <button class="btn btn-sm btn-ghost" data-deltest="${t.id}" aria-label="Delete test definition">${icon('trash-2')}</button></td></tr>`; })}
      </tbody></table></div><p class="xs muted mt-2">Deleting a test definition never deletes its results — those stay in Exam History.</p>`
      : emptyState({ iconName: 'list', title: 'No saved tests yet', text: 'Tests you generate are kept here so you can retake the exact same set.' });
    return '';
  }

  draw();
  const go = async fn => { try { const t = await fn(); navigate(`/test/${t.id}`); } catch (err) { toast(err.message, 'error', 6000); } };
  on(view, 'click', '[data-tab]', (e, b) => { tab = b.dataset.tab; draw(); wireTopic(); });
  on(view, 'click', '[data-pattern]', (e, b) => go(() => buildFromPattern(b.dataset.pattern, { adaptive: !!b.dataset.adaptive, title: (b.dataset.adaptive ? 'Adaptive ' : '') + 'Full mock — ' + new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) })));
  on(view, 'click', '[data-sectional]', (e, b) => {
    const s = subjects.find(x => x.id === b.dataset.sectional);
    const n = Number(view.querySelector(`[data-count-for="${s.id}"]`).value);
    go(() => buildCustom({ examId, kind: 'sectional', title: `Sectional: ${s.shortName || s.name}`, filter: { subjectId: s.id }, count: n }));
  });
  on(view, 'click', '[data-quick]', async (e, b) => {
    const k = b.dataset.quick;
    if (k === 'adaptive') go(() => buildCustom({ examId, kind: 'adaptive', title: 'Adaptive practice', filter: { subjectId: subjects.map(s => s.id) }, count: 20, adaptive: true }));
    if (k === 'random') go(() => buildCustom({ examId, kind: 'quick', title: 'Random 10', filter: { subjectId: subjects.map(s => s.id) }, count: 10 }));
    if (k === 'mistakes') {
      const ids = (await db.mistakeNotebook.where('examId').equals(examId).filter(m => m.status === 'active').toArray()).map(m => m.questionId).slice(0, 30);
      if (!ids.length) { toast('Your Mistake Notebook has no active questions yet', 'info'); return; }
      go(() => buildCustom({ examId, kind: 'mistakes', title: 'Retry my mistakes', questionIds: ids }));
    }
  });
  on(view, 'click', '[data-deltest]', async (e, b) => {
    if (await confirmDialog({ title: 'Delete this test definition?', message: 'Past results of this test remain in Exam History.', confirmLabel: 'Delete', danger: true })) {
      await db.mockTests.delete(b.dataset.deltest); saved.splice(saved.findIndex(t => t.id === b.dataset.deltest), 1); draw();
    }
  });

  function wireTopic() {
    if (tab !== 'topic') return;
    const $ = s => view.querySelector(s);
    const filterOpts = () => {
      const u = $('#t-unit').value, c = $('#t-chapter').value;
      [...$('#t-chapter').options].forEach(o => { if (o.value) o.hidden = !!u && o.dataset.unit !== u; });
      [...$('#t-topic').options].forEach(o => { if (o.value) o.hidden = (!!c && o.dataset.chapter !== c) || (!!u && !o.dataset.chapter.startsWith(u)); });
    };
    const avail = async () => {
      let pool = await db.questionBank.where('subjectId').equals($('#t-subject').value).toArray();
      const f = { unitId: $('#t-unit').value, chapterId: $('#t-chapter').value, topicId: $('#t-topic').value, difficulty: $('#t-diff').value };
      for (const [k, v] of Object.entries(f)) if (v) pool = pool.filter(q => q[k] === v);
      $('#t-avail').textContent = `${pool.length} matching question${pool.length === 1 ? '' : 's'} available`;
    };
    $('#t-subject').addEventListener('change', e => navigate(`/mocks?tab=topic&subject=${e.target.value}`, { replace: true }));
    ['#t-unit', '#t-chapter', '#t-topic', '#t-diff'].forEach(s => $(s).addEventListener('change', () => { filterOpts(); avail(); }));
    filterOpts(); avail();
    $('#t-start').addEventListener('click', () => {
      const f = { subjectId: $('#t-subject').value, unitId: $('#t-unit').value, chapterId: $('#t-chapter').value, topicId: $('#t-topic').value, difficulty: $('#t-diff').value };
      const label = $('#t-topic').value ? $('#t-topic').selectedOptions[0].text : $('#t-chapter').value ? $('#t-chapter').selectedOptions[0].text : $('#t-unit').value ? $('#t-unit').selectedOptions[0].text : $('#t-subject').selectedOptions[0].text;
      go(() => buildCustom({ examId, kind: 'topic', title: `Practice: ${label}`, filter: f, count: Number($('#t-count').value) }));
    });
  }
  wireTopic();
}
