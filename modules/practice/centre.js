import { db, getSetting, setSetting } from '../../js/database.js';
import { html, downloadBlob, fmtNum } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, icons, toast } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';
import { LEVELS, LENGTHS, TESTS_PER_LEVEL, scopesFor, scopeState, generationRequest, levelRecommendations, pad2 } from '../../js/practice-engine.js';

export async function render(view, { query }) {
  const profile = await getProfile();
  const exams = profile.exams?.length ? profile.exams : ['ugc-net', 'rbi-grade-b'];
  let exam = query.exam && exams.includes(query.exam) ? query.exam : (profile.activeExam || exams[0]);
  let length = Number(await getSetting('practice.length', 10)) || 10;
  let subjectId = query.subject || null;
  let states = [], subjects = [], subject = null;

  async function load() {
    subjects = (await db.subjects.where('examId').equals(exam).toArray()).filter(s => s.unitCount || s.units?.length);
    const preferred = exam === 'ugc-net' ? ['ugc-p1', profile.ugcSubject] : [];
    if (!subjectId || !subjects.some(s => s.id === subjectId)) subjectId = preferred.find(id => subjects.some(s => s.id === id)) || subjects[0]?.id || null;
    subject = subjects.find(s => s.id === subjectId) || null;
    states = subject ? await Promise.all((await scopesFor(subject.id)).map(sc => scopeState(sc, length))) : [];
  }

  function levelPill(st, L) {
    const lv = st.levels[L.id];
    const tone = lv.available === TESTS_PER_LEVEL ? 'success' : lv.available ? 'warning' : 'danger';
    return html`<span class="badge badge-${tone}" title="${lv.pool} eligible ${L.label} questions · ${lv.available}/10 tests can be built at ${length} questions · ${lv.completed} completed">${L.label}: ${lv.available}/10${lv.completed ? html` · ${lv.completed} done` : ''}</span>`;
  }

  function draw() {
    const totals = { tests: 0, available: 0, completed: 0, shortfall: 0, inProgress: 0 };
    for (const st of states) for (const L of LEVELS) { const lv = st.levels[L.id]; totals.tests += TESTS_PER_LEVEL; totals.available += lv.available; totals.completed += lv.completed; totals.shortfall += lv.shortfall; totals.inProgress += lv.tests.filter(t => t.status === 'in-progress').length; }
    const recs = states.flatMap(levelRecommendations).slice(0, 6);
    const byUnit = new Map(); states.forEach(st => { const k = st.scope.unit?.id; if (!byUnit.has(k)) byUnit.set(k, []); byUnit.get(k).push(st); });
    const gaps = states.flatMap(st => LEVELS.filter(L => st.levels[L.id].shortfall).map(L => ({ st, L, lv: st.levels[L.id] })));
    view.innerHTML = String(html`
      ${pageHead({ title: 'Practice & Preparation Centre', subtitle: 'Every topic has Beginner, Moderate and High levels with ten tests each. Tests use real questions from your bank, matched to the level by difficulty, and no question repeats across a level’s tests.',
        actions: String(html`<a class="btn" href="#/level-analytics">${icon('signal')} Level analytics</a>`) })}
      <div class="row" style="margin-bottom:12px;flex-wrap:wrap;gap:10px;align-items:flex-end">
        <div class="tabs">${exams.map(e => html`<button class="tab ${exam === e ? 'is-active' : ''}" data-exam="${e}">${e === 'ugc-net' ? 'UGC NET' : 'RBI Grade B'}</button>`)}</div>
        <div class="field" style="margin:0;min-width:min(320px,100%)"><label class="label" for="pc-subject">Subject</label><select class="select" id="pc-subject">${subjects.map(s => html`<option value="${s.id}" ${s.id === subjectId ? 'selected' : ''}>${s.name}${s.code ? ' (' + s.code + ')' : ''}</option>`)}</select></div>
        <div class="field" style="margin:0"><label class="label" for="pc-len">Questions per test</label><select class="select" id="pc-len">${LENGTHS.map(n => html`<option value="${n}" ${n === length ? 'selected' : ''}>${n}</option>`)}</select></div>
      </div>
      ${!subject ? html`<div class="card">${emptyState({ iconName: 'layers-3', title: 'No syllabus for this exam yet', text: 'Import a syllabus to build level tests.' })}</div>` : html`
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:16px">
        ${[['Topics' + (states[0]?.scope.kind === 'unit' ? ' (units)' : ''), states.length], ['Level tests', fmtNum(totals.tests)], ['Can be built now', `${fmtNum(totals.available)} (${totals.tests ? Math.floor(totals.available / totals.tests * 100) : 0}%)`], ['Completed', fmtNum(totals.completed)], ['In progress', fmtNum(totals.inProgress)], ['Questions missing', fmtNum(totals.shortfall)]].map(([l, v]) => html`<div class="card" style="padding:14px"><span class="xs muted" style="text-transform:uppercase;letter-spacing:.05em;font-weight:700">${l}</span><strong style="display:block;font-size:22px;font-family:var(--font-display)">${v}</strong></div>`)}
      </div>
      ${totals.shortfall ? html`<div class="notice warning" style="margin-bottom:16px">${icon('alert-triangle')}<div><p><strong>The question bank cannot fill every test yet.</strong> At ${length} questions per test, ${fmtNum(totals.tests - totals.available)} of ${fmtNum(totals.tests)} tests are missing questions. They are shown as gaps, not padded with repeated questions. <a href="#gaps">See the gap report</a> to export a labelled generation request.</p></div></div>` : ''}
      ${recs.length ? html`<section class="card" style="margin-bottom:16px"><div class="card-head"><h2>${icon('compass')} Suggested next tests</h2><span class="xs muted">From your results. Every level stays open.</span></div>
        ${recs.map(r => html`<div class="reco"><span class="reco__icon">${icon('arrow-right')}</span><div class="grow"><strong>${r.scope.name}: ${r.text}</strong><div class="reco__why">Why: ${r.why}</div></div><a class="btn btn-sm btn-primary" href="#/practice/${r.scope.id}?level=${r.test.level}">Open</a></div>`)}</section>` : ''}
      <section class="stack">
        ${[...byUnit.values()].map(list => { const u = list[0].scope.unit; const done = list.reduce((s, st) => s + LEVELS.reduce((a, L) => a + st.levels[L.id].completed, 0), 0); return html`
          <details class="card" ${byUnit.size <= 3 ? 'open' : ''} style="padding:0">
            <summary style="padding:14px 16px;cursor:pointer;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><strong style="flex:1;min-width:200px">Unit ${u?.number ?? ''} · ${u?.name || ''}</strong><span class="xs muted">${list.length} ${list[0].scope.kind === 'unit' ? 'unit' : 'topics'} · ${done} tests completed</span></summary>
            <div class="list" style="padding:0 8px 8px">
              ${list.map(st => html`<a class="list-item" href="#/practice/${st.scope.id}" style="flex-wrap:wrap;gap:8px">
                <span class="list-item__body" style="min-width:200px"><span class="list-item__title">${st.scope.name}</span><span class="list-item__meta">${st.scope.chapter ? st.scope.chapter.name + ' · ' : ''}${st.total} questions in bank${st.unrated ? ` · ${st.unrated} without difficulty` : ''}${st.ungradeable ? ` · ${st.ungradeable} without a verified key` : ''}</span></span>
                <span class="row" style="gap:6px;flex-wrap:wrap">${LEVELS.map(L => levelPill(st, L))}</span></a>`)}
            </div></details>`; })}
      </section>
      <section class="card mt-4" id="gaps"><div class="card-head"><h2>${icon('clipboard-list')} Gap report</h2>
        ${gaps.length ? html`<button class="btn btn-sm" data-act="export-gaps">${icon('download')} Export generation request</button>` : ''}</div>
        ${gaps.length ? html`
          <p class="small">To build all ${TESTS_PER_LEVEL} tests of a level at ${length} questions each, a topic needs ${TESTS_PER_LEVEL * length} distinct questions of that difficulty. The rows below show what is missing. The app does not invent questions to close the gap.</p>
          <ol class="small text-2" style="line-height:1.8">
            <li>Export the generation request. It holds syllabus ids, levels and counts only; it contains no personal data.</li>
            <li>Create new questions for it: written by you or a teacher, or AI-generated. Each must carry <code>source.type</code> <strong>"ai-generated"</strong> (or "practice" if written by a person), never a previous-year or official label.</li>
            <li>Import the file under <a href="#/import?tab=questions">Content Import → Question file</a>. These questions keep their AI-generated label everywhere, and new tests are built from them automatically.</li>
          </ol>
          <div class="table-wrap mt-2"><table class="table"><thead><tr><th>Topic</th><th>Level</th><th class="num">Eligible questions</th><th class="num">Needed for 10 tests</th><th class="num">Missing</th><th class="num">Tests possible</th></tr></thead><tbody>
            ${gaps.slice(0, 200).map(({ st, L, lv }) => html`<tr><td><a href="#/practice/${st.scope.id}">${st.scope.name}</a></td><td>${L.label}</td><td class="num">${lv.pool}</td><td class="num">${lv.needed}</td><td class="num">${lv.shortfall}</td><td class="num">${lv.available}/10</td></tr>`)}
          </tbody></table></div>${gaps.length > 200 ? html`<p class="xs muted">First 200 of ${gaps.length} rows; the export includes all.</p>` : ''}`
        : html`<p class="small">Every level of every topic can be filled at ${length} questions per test.</p>`}
      </section>`}`);
    icons(view);
  }

  await load(); draw();
  on(view, 'click', '[data-exam]', async (e, b) => { exam = b.dataset.exam; subjectId = null; await load(); draw(); });
  on(view, 'change', '#pc-subject', async (e, s) => { subjectId = s.value; await load(); draw(); });
  on(view, 'change', '#pc-len', async (e, s) => { length = Number(s.value); await setSetting('practice.length', length); await load(); draw(); });
  on(view, 'click', '[data-act="export-gaps"]', () => {
    const req = generationRequest({ examId: exam, subject, states, length });
    downloadBlob(new Blob([JSON.stringify(req, null, 2)], { type: 'application/json' }), `generation-request-${subject.id}-${req.createdOn}.json`);
    toast(`Exported ${req.items.length} gap items`, 'success');
  });
}
