// Topic Question Bank. Designed to be simple first:
//   Home  → "Continue", three one-tap shortcuts, a one-line progress summary and unit cards
//   Unit  → a plain list of topics, each with one progress bar and one Practise button
//   Practise sheet → choose level, "Learn as I go" or "Test me", and how many questions
// The advanced tools (custom practice with every filter, detailed progress, coverage and
// question management) are one tap away under "More tools", never in the way.
import { db } from '../../js/database.js';
import { html, raw, esc, fmtDate, fmtDateTime, debounce, downloadBlob } from '../../js/utils.js';
import { icon, icons, pageHead, on, toast, modal, progressBar, emptyState, makeChart, chartColors } from '../../js/ui.js';
import { questionReview } from '../../js/components.js';
import { navigate } from '../../js/router.js';
import { getProfile } from '../../js/state.js';
import { editQuestion } from '../../js/question-editor.js';
import {
  LEVELS, FORMATS, SOURCE_GROUPS, MODES, formatOf, usable, subjectQuestions, questionStats, summarize, selectPool,
  startSession, recommendations, resolveReport, saveQuestionWithAudit, REPORT_REASONS,
} from '../../js/qbank.js';

const MIN_PER_LEVEL = 10; // one Practice Centre test per level
const pct = v => (v == null ? '—' : v + '%');

async function loadSubject(subjectId) {
  const [subject, units, chapters, topics, questions, stats, coverage] = await Promise.all([
    db.subjects.get(subjectId), db.units.where('subjectId').equals(subjectId).sortBy('number'),
    db.chapters.where('subjectId').equals(subjectId).toArray(), db.topics.where('subjectId').equals(subjectId).toArray(),
    subjectQuestions(subjectId, { includeRejected: true }), questionStats(subjectId),
    fetch(`data/question-bank/coverage-${subjectId}.json`).then(r => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  const chOrder = new Map(chapters.map(c => [c.id, c.id]));
  topics.sort((a, b) => (a.unitId + chOrder.get(a.chapterId) + String(a.order).padStart(3, '0')).localeCompare(b.unitId + chOrder.get(b.chapterId) + String(b.order).padStart(3, '0')));
  const live = questions.filter(q => q.verification !== 'rejected');
  return { subject, units, chapters, topics, questions: live, all: questions, stats, coverage };
}


// ---- simple screens ---------------------------------------------------------------------------
const LEVEL_TEXT = { easy: 'Basics, definitions and simple problems', medium: 'NET-style: statements, matching, assertion–reason', hard: 'JRF-level: tricky concepts and multi-step problems' };
const LEVEL_NAME = { easy: 'Beginner', medium: 'Intermediate', hard: 'Advanced' };

/** The level to suggest: the first one not yet mastered (70%+ over at least 5 answers). */
function recommendedLevel(qs, stats) {
  for (const l of LEVELS) {
    const s = summarize(qs.filter(q => q.difficulty === l.id), stats);
    if (!s.total) continue;
    if (s.correct + s.incorrect < 5 || s.accuracy < 70) return l.id;
  }
  return 'hard';
}

async function lastSession(subjectId) {
  const tests = (await db.mockTests.where('kind').equals('qbank').toArray()).filter(t => t.qbank?.subjectId === subjectId).sort((a, b) => b.createdAt - a.createdAt);
  const t = tests[0]; if (!t) return null;
  const att = await db.examAttempts.where('testId').equals(t.id).toArray();
  const open = att.find(a => a.status === 'in-progress');
  return { test: t, open, count: t.sections.reduce((n, s) => n + s.questionIds.length, 0) };
}

function homeScreen(d, last) {
  const used = d.questions.filter(usable);
  const all = summarize(used, d.stats);
  const wrong = [...d.stats.entries()].filter(([, s]) => s.last === 'incorrect').length;
  const officialAll = d.questions.filter(q => SOURCE_GROUPS.official.test(q) && q.type !== 'descriptive').length;
  const lastTopic = last?.test.qbank?.selection?.topicIds?.length === 1 ? d.topics.find(t => t.id === last.test.qbank.selection.topicIds[0]) : null;
  const lastLevel = last?.test.qbank?.selection?.levels?.length === 1 ? LEVEL_NAME[last.test.qbank.selection.levels[0]] : null;
  return html`
    ${last ? html`<section class="qs-continue card">
        <span class="qs-continue__icon">${icon(last.open ? 'play' : 'rotate-ccw')}</span>
        <div class="qs-continue__text"><span class="qs-kicker">${last.open ? 'Continue where you stopped' : 'Last practised'}</span>
          <strong>${lastTopic ? lastTopic.name : last.test.title}</strong>
          <span class="small muted">${[lastLevel, `${last.count} questions`, fmtDate(last.test.createdAt)].filter(Boolean).join(' · ')}</span></div>
        ${last.open ? html`<a class="btn btn-primary" href="${last.test.qbank?.mode === 'learning' || last.test.qbank?.mode === 'revision' || last.test.qbank?.mode === 'random' || last.test.qbank?.mode === 'topic' ? `#/learn/${last.open.id}` : `#/test/${last.test.id}`}">${icon('play')} Continue</a>`
          : lastTopic ? html`<button class="btn btn-primary" data-practise="${lastTopic.id}">${icon('play')} Practise again</button>` : ''}
      </section>`
      : html`<section class="qs-welcome card"><span class="qs-continue__icon">${icon('sparkles')}</span><div><strong>New here? Start small.</strong><p class="small muted" style="margin:2px 0 0">Pick any unit below, choose a topic and begin at <b>Beginner</b> level. You will see the answer and explanation after every question.</p></div></section>`}

    <div class="qs-quick">
      <button class="qs-action" data-quick="quick">${icon('zap')}<strong>Quick 10</strong><span>10 random questions from all units, answers as you go</span></button>
      <button class="qs-action" data-quick="mistakes" ${wrong ? '' : 'disabled'}>${icon('repeat')}<strong>Revise my mistakes</strong><span>${wrong ? `${wrong} question${wrong === 1 ? '' : 's'} you got wrong` : 'Nothing to revise yet'}</span></button>
      <button class="qs-action" data-quick="mock">${icon('timer')}<strong>Timed mock</strong><span>50 questions across all units, 60 minutes</span></button>
    </div>

    <p class="qs-summary">${all.attempted
      ? html`${icon('trending-up')} You have answered <b>${all.attempted.toLocaleString('en-IN')}</b> of ${all.total.toLocaleString('en-IN')} questions · accuracy <b>${pct(all.accuracy)}</b> · <a href="#/qbank/${d.subject.id}?tab=progress">See my progress</a>`
      : html`${icon('info')} <b>${(all.total - all.official).toLocaleString('en-IN')}</b> practice questions in ${d.units.length} units, plus <b>${officialAll}</b> official past questions${officialAll > all.official ? ` (${all.official} with an official answer key)` : ''}.`}</p>

    <h2 class="qs-h2">Units</h2>
    <div class="qs-units">${d.units.map(u => {
      const qs = used.filter(q => q.unitId === u.id); const s = summarize(qs, d.stats);
      return html`<a class="qs-unit card" href="#/qbank/${d.subject.id}?unit=${u.id}">
        <span class="qs-unit__no">${u.number}</span>
        <span class="qs-unit__body"><strong>${u.name}</strong>
          <span class="qs-unit__meta">${d.topics.filter(t => t.unitId === u.id).length} topics · ${s.attempted ? `${s.completion}% done${s.accuracy != null ? ` · ${s.accuracy}% correct` : ''}` : `${s.total} questions`}</span>
          ${progressBar(s.completion)}</span>
        ${icon('chevron-right', 'qs-unit__go')}
      </a>`; })}</div>

    <h2 class="qs-h2">More tools</h2>
    <div class="qs-more">
      <a href="#/qbank/${d.subject.id}?tab=custom">${icon('sliders-horizontal')}<span><strong>Custom practice</strong><small>Mix units, question types, sources and modes</small></span></a>
      <a href="#/qbank/${d.subject.id}?tab=progress">${icon('bar-chart-3')}<span><strong>My progress</strong><small>Accuracy by unit, topic and level, with suggestions</small></span></a>
      <a href="#/qbank/${d.subject.id}?tab=coverage">${icon('layout-list')}<span><strong>Question coverage</strong><small>How many questions each topic has</small></span></a>
      <a href="#/qbank/${d.subject.id}?tab=manage">${icon('shield-check')}<span><strong>Manage questions</strong><small>Reports, review and export</small></span></a>
    </div>
    <p class="xs muted qs-note">${icon('info', 'xs')} Practice questions are original questions written with AI from the official syllabus and checked automatically; they are pending expert review. Official past questions show their official answer key. Tap <b>Report a problem</b> under any question you doubt.</p>`;
}

function unitScreen(d, unit) {
  const used = d.questions.filter(usable);
  const us = summarize(used.filter(q => q.unitId === unit.id), d.stats);
  const chapters = d.chapters.filter(c => c.unitId === unit.id).sort((a, b) => a.id.localeCompare(b.id));
  return html`
    <a class="qs-back" href="#/qbank/${d.subject.id}">${icon('arrow-left')} All units</a>
    <header class="qs-unithead"><span class="qs-unit__no">${unit.number}</span><div style="min-width:0"><h1>${unit.name}</h1>
      <p class="small muted">${us.total} questions · ${us.attempted ? `${us.completion}% done · accuracy ${pct(us.accuracy)}` : 'not started yet'}</p></div></header>
    ${chapters.map(c => html`<h2 class="qs-chapter">${c.name}</h2>
      <div class="qs-topics">${d.topics.filter(t => t.chapterId === c.id).map(t => {
        const qs = used.filter(q => q.topicId === t.id); const s = summarize(qs, d.stats);
        return html`<button class="qs-topic" data-practise="${t.id}" ${qs.length ? '' : 'disabled'}>
          <span class="qs-topic__body"><strong>${t.name}</strong>${t.supplementary ? html` <span class="badge">Extra</span>` : ''}
            <span class="qs-topic__meta">${s.attempted ? `${s.attempted} of ${s.total} done${s.accuracy != null ? ` · ${s.accuracy}% correct` : ''}` : `${s.total} questions`}</span>
            ${progressBar(s.completion, s.accuracy == null ? '' : s.accuracy >= 70 ? 'success' : s.accuracy >= 50 ? 'warning' : 'danger')}</span>
          <span class="qs-topic__go">${icon('play')} <span>Practise</span></span>
        </button>`; })}</div>`)}`;
}

/** The practise sheet: level, style and number of questions. */
async function openPractiseSheet(d, topicId) {
  const t = d.topics.find(x => x.id === topicId);
  const qs = d.questions.filter(q => q.topicId === topicId && usable(q));
  const rec = recommendedLevel(qs, d.stats);
  const body = String(html`<form id="qs-sheet" class="qs-sheet">
    <fieldset><legend>1. Choose a level</legend><div class="qs-levels">${LEVELS.map(l => {
      const lq = qs.filter(q => q.difficulty === l.id); const s = summarize(lq, d.stats);
      return html`<label class="qs-level qs-level--${l.id}"><input type="radio" name="level" value="${l.id}" ${l.id === rec ? 'checked' : ''} ${lq.length ? '' : 'disabled'}>
        <span><span class="qs-level__top"><strong>${LEVEL_NAME[l.id]}</strong>${l.id === rec ? html`<span class="badge badge-primary">Recommended</span>` : ''}</span>
          <small>${LEVEL_TEXT[l.id]}</small>
          <small class="qs-level__stat">${lq.length} questions${s.attempted ? ` · ${s.attempted} done · ${pct(s.accuracy)} correct` : ''}</small></span></label>`; })}</div></fieldset>
    <fieldset><legend>2. How do you want to practise?</legend><div class="qs-styles">
      <label class="qs-style"><input type="radio" name="style" value="learning" checked><span>${icon('graduation-cap')}<strong>Learn as I go</strong><small>See the answer and explanation after each question</small></span></label>
      <label class="qs-style"><input type="radio" name="style" value="practice"><span>${icon('clipboard-check')}<strong>Test me</strong><small>Answer all first, then see your score and explanations</small></span></label>
    </div></fieldset>
    <fieldset><legend>3. How many questions?</legend><div class="qs-seg" role="radiogroup">
      ${[['10', '10'], ['20', '20'], ['all', 'All']].map(([v, l], i) => html`<label><input type="radio" name="count" value="${v}" ${i ? '' : 'checked'}><span>${l}</span></label>`)}
    </div></fieldset>
    <label class="check small"><input type="checkbox" name="fresh"> Only questions I have not answered yet</label>
    <div class="qs-sheet__start"><button class="btn btn-primary btn-lg btn-block" type="submit">${icon('play')} Start</button></div>
    <a class="small qs-sheet__more" href="#/qbank/${d.subject.id}?tab=custom&topic=${t.id}">More options (question types, timed exam, sources)</a>
  </form>`);
  await modal({
    title: t.name, iconName: 'play', body, actions: [],
    onMount: el => {
      el.classList.add('qs-modal');
      el.querySelector('.qs-sheet__more').addEventListener('click', () => el.querySelector('[data-close]')?.click());
      el.querySelector('#qs-sheet').addEventListener('submit', async e => {
        e.preventDefault();
        const f = new FormData(e.target);
        const level = f.get('level'); const mode = f.get('style');
        const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
        try {
          const route = await startSession({ subjectId: d.subject.id, examId: d.subject.examId, mode, count: f.get('count'),
            selection: { topicIds: [topicId], levels: [level], pool: f.get('fresh') ? 'unanswered' : 'all' }, title: `${t.name} · ${LEVEL_NAME[level]}` });
          el.querySelector('[data-close]')?.click(); navigate(route);
        } catch (err) { btn.disabled = false; toast(err.message === 'No questions match this selection.' ? 'You have answered every question at this level. Untick “Only questions I have not answered yet” to practise them again.' : err.message, 'warning', 5000); }
      });
    },
  });
}

function launcherForm(d, preset = {}) {
  const sel = { mode: 'learning', units: [], topics: [], levels: [], formats: [], sources: [], pool: 'all', count: '10', ...preset };
  const chk = (name, value, label, on) => html`<label class="chip qb-chip"><input type="checkbox" name="${name}" value="${value}" ${on ? 'checked' : ''}> ${label}</label>`;
  return html`<form class="qb-launch" id="qb-launch" autocomplete="off">
    <fieldset><legend>Mode</legend><div class="qb-modes">${Object.entries(MODES).map(([k, m]) => html`<label class="qb-mode"><input type="radio" name="mode" value="${k}" ${sel.mode === k ? 'checked' : ''}><span>${icon(m.icon)}<strong>${m.label}</strong><small>${m.text}</small></span></label>`)}</div></fieldset>
    <fieldset><legend>Units</legend><div class="qb-chips">${d.units.map(u => chk('units', u.id, `${u.number}. ${u.name}`, sel.units.includes(u.id)))}</div><p class="xs muted">None ticked = all units.</p></fieldset>
    ${sel.topics.length ? html`<fieldset><legend>Topics</legend><div class="qb-chips">${sel.topics.map(id => chk('topics', id, d.topics.find(t => t.id === id)?.name || id, true))}</div></fieldset>` : ''}
    <fieldset><legend>Difficulty</legend><div class="qb-chips">${LEVELS.map(l => chk('levels', l.id, `${l.short} – ${l.label}`, sel.levels.includes(l.id)))}</div></fieldset>
    <fieldset><legend>Question type</legend><div class="qb-chips">${Object.entries(FORMATS).map(([k, l]) => chk('formats', k, l, sel.formats.includes(k)))}</div></fieldset>
    <fieldset><legend>Source</legend><div class="qb-chips">${Object.entries(SOURCE_GROUPS).map(([k, g]) => chk('sources', k, g.label, sel.sources.includes(k)))}</div></fieldset>
    <div class="form-grid">
      <div class="field"><label for="qb-pool">Questions to include</label><select class="select" id="qb-pool" name="pool">${[['all', 'All questions'], ['unanswered', 'Only questions I have not answered'], ['incorrect', 'Only questions I got wrong last time'], ['bookmarked', 'Only bookmarked questions']].map(([v, l]) => html`<option value="${v}" ${sel.pool === v ? 'selected' : ''}>${l}</option>`)}</select></div>
      <div class="field"><label for="qb-count">Number of questions</label><select class="select" id="qb-count" name="count">${['10', '20', '30', '50', 'all'].map(n => html`<option value="${n}" ${sel.count === n ? 'selected' : ''}>${n === 'all' ? 'All matching' : n}</option>`)}</select></div>
    </div>
    <div class="row-between qb-launch__foot"><span class="small" id="qb-avail" role="status" aria-live="polite">Counting…</span><button class="btn btn-primary" type="submit">${icon('play')} Start</button></div>
  </form>`;
}
function readLauncher(form) {
  const fd = new FormData(form); const all = k => fd.getAll(k).map(String);
  return { mode: fd.get('mode'), count: fd.get('count'), selection: { unitIds: all('units'), topicIds: all('topics'), levels: all('levels'), formats: all('formats'), sources: all('sources'), pool: fd.get('pool') } };
}
async function wireLauncher(root, d, { onStart } = {}) {
  const form = root.querySelector('#qb-launch'); const out = root.querySelector('#qb-avail');
  const update = debounce(async () => {
    const { mode, selection } = readLauncher(form); const m = MODES[mode];
    const pool = await selectPool(d.subject.id, { ...selection, ...(m.pool ? { pool: m.pool } : {}), ...(m.levels ? { levels: m.levels } : {}) });
    out.textContent = pool.length ? `${pool.length} matching question${pool.length === 1 ? '' : 's'} available.` : 'No questions match this selection.';
    form.querySelector('[type=submit]').disabled = !pool.length;
  }, 120);
  form.addEventListener('change', update); update();
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const { mode, count, selection } = readLauncher(form);
    try {
      const route = await startSession({ subjectId: d.subject.id, examId: d.subject.examId, mode, count, selection, title: sessionTitle(d, mode, selection) });
      onStart?.(); navigate(route);
    } catch (err) { toast(err.message, 'warning'); }
  });
}
function sessionTitle(d, mode, s) {
  const where = s.topicIds?.length === 1 ? d.topics.find(t => t.id === s.topicIds[0])?.name : s.unitIds?.length === 1 ? `Unit ${d.units.find(u => u.id === s.unitIds[0])?.number}` : d.subject.shortName || d.subject.name;
  const lv = s.levels?.length === 1 ? ` · ${LEVELS.find(l => l.id === s.levels[0]).short}` : '';
  return `${MODES[mode].label}: ${where}${lv}`;
}

function practiceTab(d, topicId) {
  const preset = topicId ? { topics: [topicId], units: [d.topics.find(t => t.id === topicId)?.unitId].filter(Boolean) } : {};
  return html`<div class="grid-2 qb-practice">
    <section class="card">${launcherForm(d, preset)}</section>
    <section class="card"><h3 style="font-size:16px">${icon('search')} Search questions</h3>
      <input class="input mt-2" type="search" id="qb-search" placeholder="Words in the question, tag or subtopic…" aria-label="Search questions">
      <p class="xs muted mt-2">Answers and explanations are shown in search results. Use a practice mode for a fair attempt.</p>
      <div id="qb-search-out" class="stack mt-4"></div></section>
  </div>`;
}

function analyticsTab(d) {
  const used = d.questions.filter(usable);
  const all = summarize(used, d.stats);
  if (!all.attempted) return html`<div class="card">${emptyState({ iconName: 'bar-chart-3', title: 'No attempts in this subject yet', text: 'Analytics here are computed only from questions you have actually answered. Start any practice mode to see unit, topic and difficulty accuracy.', action: '<a class="btn btn-primary" href="#/qbank">Start practising</a>' })}</div>`;
  const topicRows = d.topics.map(t => ({ t, s: summarize(used.filter(q => q.topicId === t.id), d.stats) })).filter(r => r.s.correct + r.s.incorrect >= 5);
  const strong = [...topicRows].sort((a, b) => b.s.accuracy - a.s.accuracy).slice(0, 5);
  const weak = [...topicRows].sort((a, b) => a.s.accuracy - b.s.accuracy).filter(r => r.s.accuracy < 60).slice(0, 5);
  const repeated = [...d.stats.entries()].filter(([id, s]) => s.incorrect >= 2 && used.some(q => q.id === id)).length;
  const recs = recommendations({ topics: d.topics, questions: used, stats: d.stats });
  const lvl = LEVELS.map(l => ({ l, s: summarize(used.filter(q => q.difficulty === l.id), d.stats) }));
  return html`
    <div class="grid-4">
      <div class="card stat"><span class="stat__label">Questions attempted</span><span class="stat__value">${all.attempted}</span><span class="stat__meta">of ${all.total} available (${all.completion}%)</span></div>
      <div class="card stat"><span class="stat__label">Accuracy (latest answer)</span><span class="stat__value">${pct(all.accuracy)}</span><span class="stat__meta">${all.correct} correct · ${all.incorrect} incorrect</span></div>
      <div class="card stat"><span class="stat__label">Average response time</span><span class="stat__value">${all.avgSec ?? '—'}${all.avgSec != null ? html`<small>s</small>` : ''}</span><span class="stat__meta">UGC NET allows about 72s per question</span></div>
      <div class="card stat"><span class="stat__label">Repeated mistakes</span><span class="stat__value">${repeated}</span><span class="stat__meta">questions wrong 2 or more times</span></div>
    </div>
    <div class="grid-2 mt-4">
      <section class="card"><h3 class="card-head">Difficulty-wise accuracy</h3>
        <div class="stack">${lvl.map(({ l, s }) => html`<div><div class="row-between small"><span><span class="badge badge-${l.tone}">${l.short}</span> ${l.label}</span><span>${s.attempted} attempted · <b>${pct(s.accuracy)}</b></span></div>${progressBar(s.accuracy || 0, s.accuracy == null ? '' : s.accuracy >= 70 ? 'success' : s.accuracy >= 50 ? 'warning' : 'danger')}</div>`)}</div>
        <p class="xs muted mt-4">Beginner → Intermediate change: <b>${lvl[0].s.accuracy != null && lvl[1].s.accuracy != null ? (lvl[1].s.accuracy - lvl[0].s.accuracy) + ' pts' : 'not enough data'}</b>. Intermediate → Advanced: <b>${lvl[1].s.accuracy != null && lvl[2].s.accuracy != null ? (lvl[2].s.accuracy - lvl[1].s.accuracy) + ' pts' : 'not enough data'}</b>.</p></section>
      <section class="card"><h3 class="card-head">Progress over time</h3><div style="height:220px"><canvas id="qb-trend" aria-label="Weekly accuracy chart"></canvas></div></section>
    </div>
    <section class="card mt-4"><h3 class="card-head">Unit-wise performance</h3><div class="table-wrap"><table class="table"><thead><tr><th>Unit</th><th>Attempted</th><th>Correct</th><th>Incorrect</th><th>Accuracy</th><th>Avg time</th></tr></thead><tbody>
      ${d.units.map(u => { const s = summarize(used.filter(q => q.unitId === u.id), d.stats); return html`<tr><td>${u.number}. ${u.name}</td><td>${s.attempted}/${s.total}</td><td>${s.correct}</td><td>${s.incorrect}</td><td><b>${pct(s.accuracy)}</b></td><td>${s.avgSec != null ? s.avgSec + 's' : '—'}</td></tr>`; })}
    </tbody></table></div></section>
    <div class="grid-2 mt-4">
      <section class="card"><h3 class="card-head">Strongest topics</h3>${strong.length ? html`<div class="list">${strong.map(r => html`<div class="list-item"><span class="list-item__body"><span class="list-item__title">${r.t.name}</span><span class="list-item__meta">${r.s.correct + r.s.incorrect} answered</span></span><b class="text-success">${r.s.accuracy}%</b></div>`)}</div>` : html`<p class="small muted">A topic needs at least 5 answered questions.</p>`}</section>
      <section class="card"><h3 class="card-head">Weakest topics</h3>${weak.length ? html`<div class="list">${weak.map(r => html`<div class="list-item"><span class="list-item__body"><span class="list-item__title">${r.t.name}</span><span class="list-item__meta">${r.s.correct + r.s.incorrect} answered</span></span><b class="text-danger">${r.s.accuracy}%</b></div>`)}</div>` : html`<p class="small muted">No topic below 60% with at least 5 answers.</p>`}</section>
    </div>
    <section class="card mt-4"><h3 class="card-head">${icon('compass')} Recommendations</h3>
      ${recs.length ? html`<div class="stack">${recs.slice(0, 8).map(r => html`<div class="row-between qb-rec"><p class="small" style="margin:0">${r.text}</p>${r.level ? html`<button class="btn btn-sm" data-launch="level" data-topic="${r.topic.id}" data-level="${r.level}">${icon('play')} ${LEVELS.find(l => l.id === r.level).short}</button>` : html`<button class="btn btn-sm" data-launch="topic" data-topic="${r.topic.id}">${icon('timer')} Practise</button>`}</div>`)}</div>`
        : html`<p class="small muted">No recommendations yet. They appear once a topic has at least 5 answered questions.</p>`}
      <p class="xs muted mt-4">Rule-based, from your own answers only. Topics with fewer than 5 answered questions are not judged.</p></section>`;
}

function coverageTab(d) {
  const used = d.questions.filter(usable);
  const rows = d.units.map(u => {
    const topics = d.topics.filter(t => t.unitId === u.id); const qs = used.filter(q => q.unitId === u.id);
    const per = topics.map(t => { const tq = qs.filter(q => q.topicId === t.id); return { t, n: tq.length, lv: LEVELS.map(l => tq.filter(q => q.difficulty === l.id).length) }; });
    return {
      u, topics: topics.length, populated: per.filter(p => p.n > 0).length, full: per.filter(p => p.lv.every(n => n >= MIN_PER_LEVEL)).length,
      total: qs.length, lv: LEVELS.map(l => qs.filter(q => q.difficulty === l.id).length),
      official: qs.filter(q => SOURCE_GROUPS.official.test(q)).length, officialKey: qs.filter(q => q.sourceType === 'official-key-verified' || q.answerKeyType === 'official-final').length,
      unverified: qs.filter(q => q.verification === 'unreviewed').length, unmapped: qs.filter(q => !q.topicId).length,
      short: per.filter(p => p.lv.some(n => n < MIN_PER_LEVEL)),
    };
  });
  const T = k => rows.reduce((a, r) => a + (Array.isArray(r[k]) ? 0 : r[k]), 0);
  const totalTopics = T('topics'), full = T('full');
  const coveragePct = totalTopics ? Math.floor((full / totalTopics) * 100) : 0;
  const cov = d.coverage;
  return html`
    <div class="notice ${coveragePct < 100 ? 'warning' : 'success'}">${icon(coveragePct < 100 ? 'alert-triangle' : 'check-circle-2')}<div><p><strong>${full} of ${totalTopics} topics (${coveragePct}%) have at least ${MIN_PER_LEVEL} questions at every level.</strong> ${coveragePct < 100 ? 'The topics below still need more questions. Coverage is measured from the questions actually present on this device.' : ''}</p></div></div>
    <div class="grid-4 mt-4">
      <div class="card stat"><span class="stat__label">Questions available</span><span class="stat__value">${T('total')}</span><span class="stat__meta">${rows.reduce((a, r) => a + r.lv[0], 0)} LOW · ${rows.reduce((a, r) => a + r.lv[1], 0)} MEDIUM · ${rows.reduce((a, r) => a + r.lv[2], 0)} HIGH</span></div>
      <div class="card stat"><span class="stat__label">Official PYQs</span><span class="stat__value">${T('official')}</span><span class="stat__meta">${T('officialKey')} with official answer key</span></div>
      <div class="card stat"><span class="stat__label">Unverified (pending expert review)</span><span class="stat__value">${T('unverified')}</span><span class="stat__meta">authored practice questions</span></div>
      <div class="card stat"><span class="stat__label">Duplicates remaining</span><span class="stat__value">${cov ? 0 : '—'}</span><span class="stat__meta">${cov ? `exact and near duplicates are rejected by the quality gate (${Number(cov.duplicates?.nearChecked || 0).toLocaleString('en-IN')} pairs compared)` : 'no build report'}</span></div>
    </div>
    <section class="card mt-4"><h3 class="card-head">Population by unit</h3><div class="table-wrap"><table class="table"><thead><tr><th>Unit</th><th>Topics</th><th>With questions</th><th>Full (${MIN_PER_LEVEL}+ per level)</th><th>Questions</th><th>LOW</th><th>MEDIUM</th><th>HIGH</th><th>Official PYQ</th><th>Official key</th><th>Unverified</th><th>Insufficient topics</th></tr></thead><tbody>
      ${rows.map(r => html`<tr><td>${r.u.number}. ${r.u.name}</td><td>${r.topics}</td><td>${r.populated}</td><td>${r.full}</td><td><b>${r.total}</b></td><td>${r.lv[0]}</td><td>${r.lv[1]}</td><td>${r.lv[2]}</td><td>${r.official}</td><td>${r.officialKey}</td><td>${r.unverified}</td><td>${r.short.length ? html`<span class="text-warning">${r.short.length}</span>` : '0'}</td></tr>`)}
      <tr><td><b>Total</b></td><td>${totalTopics}</td><td>${T('populated')}</td><td>${full}</td><td><b>${T('total')}</b></td><td>${rows.reduce((a, r) => a + r.lv[0], 0)}</td><td>${rows.reduce((a, r) => a + r.lv[1], 0)}</td><td>${rows.reduce((a, r) => a + r.lv[2], 0)}</td><td>${T('official')}</td><td>${T('officialKey')}</td><td>${T('unverified')}</td><td>${rows.reduce((a, r) => a + r.short.length, 0)}</td></tr>
    </tbody></table></div></section>
    ${rows.some(r => r.short.length) ? html`<section class="card mt-4"><h3 class="card-head">Topics with insufficient questions</h3><div class="table-wrap"><table class="table"><thead><tr><th>Topic</th><th>LOW</th><th>MEDIUM</th><th>HIGH</th></tr></thead><tbody>
      ${rows.flatMap(r => r.short).map(p => html`<tr><td>${p.t.name}</td>${p.lv.map(n => html`<td class="${n < MIN_PER_LEVEL ? 'text-warning' : ''}">${n}</td>`)}</tr>`)}</tbody></table></div></section>` : ''}
    ${cov ? html`<section class="card mt-4"><h3 class="card-head">Build report</h3><p class="small">Built ${fmtDate(Date.parse(cov.builtAt))} from ${cov.files} topic files. ${cov.duplicates.removed} duplicate${cov.duplicates.removed === 1 ? '' : 's'} removed; ${cov.pyqMapped} of ${cov.pyqTotal} official Commerce PYQs mapped to topics. Every authored question passed the automated checks in <code>tools/qbank/check.mjs</code> (structure, one correct option, explanations for every option, recomputed numerical answers, no official-source claims, duplicate detection). Authored questions are labelled AI-generated and remain pending expert review.</p></section>` : ''}`;
}

async function manageTab(d, page = 0) {
  const reports = (await db.questionReports.where('subjectId').equals(d.subject.id).toArray()).sort((a, b) => b.createdAt - a.createdAt);
  const audit = (await db.questionAudit.orderBy('at').reverse().limit(40).toArray()).filter(a => d.all.some(q => q.id === a.questionId));
  const pending = d.questions.filter(q => q.verification === 'unreviewed');
  const PAGE = 15; const slice = pending.slice(page * PAGE, page * PAGE + PAGE);
  const open = reports.filter(r => r.status === 'open');
  return html`
    <div class="row" style="flex-wrap:wrap;gap:8px;margin-bottom:12px">
      <button class="btn" data-act="export">${icon('download')} Export questions (JSON)</button>
      <a class="btn" href="#/import?tab=questions">${icon('upload')} Import a verified question set</a>
      <a class="btn btn-ghost" href="#/question-bank">${icon('copy-check')} Find duplicates / edit in Question Bank</a>
    </div>
    <section class="card"><h3 class="card-head">${icon('flag')} Reported questions <span class="badge ${open.length ? 'badge-warning' : ''}">${open.length} open</span></h3>
      ${reports.length ? html`<div class="stack">${reports.map(r => { const q = d.all.find(x => x.id === r.questionId); return html`<article class="qb-report ${r.status}">
        <div class="row-between"><span><span class="badge ${r.status === 'open' ? 'badge-warning' : 'badge-success'}">${r.status}</span> <b>${REPORT_REASONS[r.reason] || r.reason}</b> · ${fmtDateTime(r.createdAt)}</span>
          <span class="row">${q ? html`<button class="btn btn-sm" data-edit="${q.id}">${icon('pencil')} Edit question</button>` : ''}${r.status === 'open' ? html`<button class="btn btn-sm btn-primary" data-resolve="${r.id}">${icon('check')} Resolved</button><button class="btn btn-sm btn-ghost" data-dismiss="${r.id}">Dismiss</button>` : ''}</span></div>
        ${r.details ? html`<p class="small mt-2">“${r.details}”</p>` : ''}
        ${q ? html`<details class="mt-2"><summary class="small">Show question (${q.id})</summary>${questionReview(q)}</details>` : html`<p class="xs muted">Question no longer exists.</p>`}
      </article>`; })}</div>` : html`<p class="small muted">No reports. Use “Report a problem” under any reviewed question to flag a wrong key, ambiguity or outdated figure.</p>`}</section>
    <section class="card mt-4"><h3 class="card-head">${icon('shield-question')} Review unverified questions <span class="badge">${pending.length}</span></h3>
      <p class="small text-2">Authored questions are labelled “AI-generated practice” and stay <b>unreviewed</b> until an expert checks them. Approving marks them verified; every decision is recorded in the audit trail.</p>
      ${slice.length ? html`<div class="stack mt-4">${slice.map(q => html`<article class="qb-review-item">${questionReview(q, { extra: String(html`<div class="row mt-2" style="flex-wrap:wrap"><span class="xs muted" style="flex:1">${q.id} · ${d.topics.find(t => t.id === q.topicId)?.name || '—'}</span>
          <button class="btn btn-sm btn-primary" data-verify="${q.id}" data-to="verified">${icon('badge-check')} Approve</button><button class="btn btn-sm" data-verify="${q.id}" data-to="needs-correction">${icon('alert-triangle')} Needs correction</button><button class="btn btn-sm" data-edit="${q.id}">${icon('pencil')} Edit</button><button class="btn btn-sm btn-danger" data-verify="${q.id}" data-to="rejected">${icon('x')} Reject</button></div>`) })}</article>`)}</div>
        <div class="row-between mt-4"><button class="btn btn-sm" data-page="${page - 1}" ${page ? '' : 'disabled'}>${icon('chevron-left')} Previous</button><span class="small muted">Page ${page + 1} of ${Math.max(1, Math.ceil(pending.length / PAGE))}</span><button class="btn btn-sm" data-page="${page + 1}" ${(page + 1) * PAGE < pending.length ? '' : 'disabled'}>Next ${icon('chevron-right')}</button></div>`
        : html`<p class="small muted mt-2">Nothing waiting for review.</p>`}</section>
    <section class="card mt-4"><h3 class="card-head">${icon('history')} Audit trail (latest)</h3>
      ${audit.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>When</th><th>Question</th><th>Action</th><th>Changed</th></tr></thead><tbody>${audit.map(a => html`<tr><td>${fmtDateTime(a.at)}</td><td class="mono xs">${a.questionId}</td><td>${a.action}</td><td class="small">${a.changes ? Object.keys(a.changes).join(', ') : a.note || ''}</td></tr>`)}</tbody></table></div>`
        : html`<p class="small muted">No edits or verification decisions recorded yet.</p>`}</section>`;
}

// ---- page ------------------------------------------------------------------------------------
export async function render(view, { params, query }) {
  const profile = await getProfile();
  const subjects = (await db.subjects.where('examId').equals('ugc-net').toArray()).filter(s => s.syllabusStatus === 'topics' || s.id === 'ugc-p1' || s.id === 'ugc-p2-008');
  const subjectId = params.subjectId || (subjects.some(s => s.id === profile?.ugcSubject) && profile.ugcSubject !== 'ugc-p1' ? profile.ugcSubject : 'ugc-p2-008');
  const d = await loadSubject(subjectId);
  if (!d.subject) { view.innerHTML = String(html`${pageHead({ title: 'Question Bank' })}<div class="card">${emptyState({ iconName: 'database', title: 'Subject not found' })}</div>`); return; }
  const tab = { practice: 'custom', analytics: 'progress' }[query.tab] || query.tab || '';
  const unit = query.unit && d.units.find(u => u.id === query.unit);
  const subjectSwitch = subjects.length > 1 ? html`<label class="qs-subject"><span class="sr-only">Subject</span><select class="select" id="qb-subject">${subjects.map(s => html`<option value="${s.id}" ${s.id === subjectId ? 'selected' : ''}>${s.shortName || s.name}</option>`)}</select></label>` : '';
  const TOOL = { custom: 'Custom practice', progress: 'My progress', coverage: 'Question coverage', manage: 'Manage questions' };

  let content;
  if (TOOL[tab]) {
    const body = tab === 'custom' ? practiceTab(d, query.topic) : tab === 'progress' ? analyticsTab(d) : tab === 'coverage' ? coverageTab(d) : await manageTab(d, Number(query.page) || 0);
    content = html`<a class="qs-back" href="#/qbank/${subjectId}">${icon('arrow-left')} Question Bank</a>
      <div class="qs-toolhead"><h1>${TOOL[tab]}</h1></div><div id="qb-body">${body}</div>`;
  } else if (unit) content = unitScreen(d, unit);
  else content = html`<header class="qs-head"><div style="min-width:0"><h1>${d.subject.shortName || d.subject.name} Question Bank</h1>
      <p class="muted">Practise topic by topic, at your level.</p></div>${subjectSwitch}</header>${homeScreen(d, await lastSession(subjectId))}`;
  view.innerHTML = String(html`<div class="qs">${content}</div>`);
  icons(view);

  view.querySelector('#qb-subject')?.addEventListener('change', e => navigate(`/qbank/${e.target.value}`));
  on(view, 'click', '[data-practise]', (e, b) => openPractiseSheet(d, b.dataset.practise));
  on(view, 'click', '[data-quick]', async (e, b) => {
    const k = b.dataset.quick; b.disabled = true;
    try {
      const route = k === 'quick' ? await startSession({ subjectId, examId: d.subject.examId, mode: 'random', count: '10', selection: {}, title: 'Quick 10' })
        : k === 'mistakes' ? await startSession({ subjectId, examId: d.subject.examId, mode: 'revision', count: '20', selection: {}, title: 'Revise my mistakes' })
        : await startSession({ subjectId, examId: d.subject.examId, mode: 'exam', count: '50', selection: {}, title: 'Timed mock: 50 questions' });
      navigate(route);
    } catch (err) { b.disabled = false; toast(err.message, 'warning'); }
  });
  on(view, 'click', '[data-launch]', (e, b) => { e.preventDefault(); const tid = b.dataset.topic; if (tid) openPractiseSheet(d, tid); });
  if (tab === 'custom') {
    wireLauncher(view, d);
    const out = view.querySelector('#qb-search-out');
    view.querySelector('#qb-search').addEventListener('input', debounce(async e => {
      const q = e.target.value.trim();
      if (q.length < 3) { out.innerHTML = ''; return; }
      const hits = await selectPool(subjectId, { search: q });
      out.innerHTML = hits.length ? hits.slice(0, 20).map(x => String(html`<details class="card qb-hit"><summary><span class="badge">${LEVEL_NAME[x.difficulty] || ''}</span> ${x.text.slice(0, 140)}</summary>${questionReview(x, { actions: true })}</details>`)).join('') + (hits.length > 20 ? `<p class="xs muted">${hits.length - 20} more. Refine the search.</p>` : '')
        : '<p class="small muted">No questions match.</p>';
      icons(out);
    }, 250));
  }
  if (tab === 'progress' && view.querySelector('#qb-trend')) {
    const weeks = new Map();
    for (const s of d.stats.values()) for (const h of s.history) { if (h.status === 'unanswered') continue; const w = new Date(h.at); w.setHours(0, 0, 0, 0); w.setDate(w.getDate() - ((w.getDay() + 6) % 7)); const k = w.getTime(); const x = weeks.get(k) || { c: 0, n: 0 }; x.n++; if (h.status === 'correct') x.c++; weeks.set(k, x); }
    const keys = [...weeks.keys()].sort((a, b) => a - b).slice(-16); const c = chartColors();
    makeChart(view.querySelector('#qb-trend'), { type: 'line', data: { labels: keys.map(k => fmtDate(k, { day: 'numeric', month: 'short' })), datasets: [{ label: 'Accuracy %', data: keys.map(k => Math.round(weeks.get(k).c / weeks.get(k).n * 100)), borderColor: c.primary, backgroundColor: c.primary, tension: 0.3 }, { label: 'Questions answered', data: keys.map(k => weeks.get(k).n), borderColor: c.insight, backgroundColor: c.insight, yAxisID: 'y1', tension: 0.3 }] },
      options: { scales: { y: { min: 0, max: 100, title: { display: true, text: '%' } }, y1: { position: 'right', grid: { display: false }, beginAtZero: true } } } });
  }
  if (tab === 'manage') {
    const reload = () => navigate(`/qbank/${subjectId}?tab=manage&page=${Number(query.page) || 0}&keepScroll=1`, { replace: true });
    on(view, 'click', '[data-page]', (e, b) => navigate(`/qbank/${subjectId}?tab=manage&page=${b.dataset.page}`));
    on(view, 'click', '[data-resolve]', async (e, b) => { await resolveReport(b.dataset.resolve, { status: 'resolved' }); toast('Report marked resolved.', 'success'); reload(); });
    on(view, 'click', '[data-dismiss]', async (e, b) => { await resolveReport(b.dataset.dismiss, { status: 'dismissed' }); reload(); });
    on(view, 'click', '[data-verify]', async (e, b) => {
      const before = await db.questionBank.get(b.dataset.verify);
      await saveQuestionWithAudit(before, { ...before, verification: b.dataset.to, userEdited: true, updatedAt: Date.now() });
      toast(`Marked ${b.dataset.to}.`, 'success', 1800); reload();
    });
    on(view, 'click', '[data-edit]', async (e, b) => {
      const before = await db.questionBank.get(b.dataset.edit);
      const after = await editQuestion(before, { examId: before.examId });
      if (after) { await saveQuestionWithAudit(before, after); toast('Question saved. Past results keep the version you answered.', 'success'); reload(); }
    });
    on(view, 'click', '[data-act="export"]', () => {
      const data = { bank: `export-${subjectId}`, exportedAt: new Date().toISOString(), questions: d.all.map(({ hash, origin, ...q }) => q) };
      downloadBlob(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), `${subjectId}-questions-${new Date().toISOString().slice(0, 10)}.json`);
    });
  }
}
