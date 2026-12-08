// Topic Question Bank hub: unit cards → topics → LOW / MEDIUM / HIGH practice, a practice
// launcher with eight modes, analytics from real attempts, a coverage dashboard and the
// owner's management tools (reports, verification review, audit trail, export).
import { db } from '../../js/database.js';
import { html, raw, esc, fmtDate, fmtDateTime, debounce, downloadBlob } from '../../js/utils.js';
import { icon, icons, pageHead, on, toast, modal, progressBar, emptyState, makeChart, chartColors } from '../../js/ui.js';
import { questionReview, tabs } from '../../js/components.js';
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

function levelPills(qs) {
  return html`${LEVELS.map(l => { const n = qs.filter(q => q.difficulty === l.id).length; return html`<span class="badge badge-${n >= MIN_PER_LEVEL ? l.tone : ''}" title="${l.label}: ${n} questions">${l.short} ${n}</span>`; })}`;
}

// ---- tabs ------------------------------------------------------------------------------------
function topicsTab(d, unitSel) {
  const byUnit = u => d.questions.filter(q => q.unitId === u.id);
  const unit = d.units.find(u => u.id === unitSel) || null;
  return html`
    <div class="qb-units">${d.units.map(u => { const qs = byUnit(u); const s = summarize(qs.filter(usable), d.stats);
      return html`<a class="qb-unit card ${unit?.id === u.id ? 'is-active' : ''}" href="#/qbank/${d.subject.id}?unit=${u.id}&keepScroll=1">
        <span class="qb-unit__no">Unit ${u.number}</span><strong>${u.name}</strong>
        <span class="qb-unit__meta">${s.total} questions · ${d.topics.filter(t => t.unitId === u.id).length} topics</span>
        <span class="qb-unit__lv">${levelPills(qs.filter(usable))}</span>
        <span class="qb-unit__prog">${progressBar(s.completion)}<span class="xs muted">${s.attempted} attempted · accuracy ${pct(s.accuracy)}</span></span>
      </a>`; })}</div>
    ${unit ? unitTopics(d, unit) : html`<div class="notice mt-4">${icon('mouse-pointer-click')}<div><p>Choose a unit to see its topics and start <strong>LOW – Beginner</strong>, <strong>MEDIUM – Intermediate</strong> or <strong>HIGH – Advanced / JRF</strong> practice.</p></div></div>`}`;
}

function unitTopics(d, unit) {
  const chapters = d.chapters.filter(c => c.unitId === unit.id).sort((a, b) => a.id.localeCompare(b.id));
  return html`<section class="mt-6" id="qb-topics">
    <div class="row-between"><h2 style="font-size:19px">Unit ${unit.number}: ${unit.name}</h2>
      <button class="btn btn-sm" data-launch="unit" data-unit="${unit.id}">${icon('play')} Practise the whole unit</button></div>
    ${chapters.map(c => html`<h3 class="qb-chapter">${c.name}</h3>
      <div class="stack">${d.topics.filter(t => t.chapterId === c.id).map(t => {
        const qs = d.questions.filter(q => q.topicId === t.id && usable(q)); const s = summarize(qs, d.stats);
        return html`<article class="card qb-topic">
          <div class="qb-topic__head"><div style="min-width:0"><h4>${t.name}${t.supplementary ? html` <span class="badge" title="${t.note || ''}">Supplementary</span>` : ''}</h4>
            ${t.subtopics?.length ? html`<p class="xs muted">${t.subtopics.join(' · ')}</p>` : ''}</div>
            <div class="qb-topic__stats">
              <span><b>${s.total}</b> available</span><span><b>${s.attempted}</b> attempted</span>
              <span class="text-success"><b>${s.correct}</b> correct</span><span class="text-danger"><b>${s.incorrect}</b> incorrect</span>
              <span>accuracy <b>${pct(s.accuracy)}</b></span>${s.official ? html`<span><b>${s.official}</b> official PYQ</span>` : ''}
            </div></div>
          <div class="qb-topic__prog">${progressBar(s.completion)}<span class="xs muted">${s.completion}% of this topic's questions attempted</span></div>
          <div class="qb-levels">${LEVELS.map(l => { const n = qs.filter(q => q.difficulty === l.id).length; const ls = summarize(qs.filter(q => q.difficulty === l.id), d.stats);
            return html`<button class="qb-level qb-level--${l.id}" data-launch="level" data-topic="${t.id}" data-level="${l.id}" ${n ? '' : 'disabled'}>
              <span class="qb-level__name">${icon(l.icon)} ${l.short} – ${l.label}</span>
              <span class="qb-level__n">${n} questions${n && n < MIN_PER_LEVEL ? ' (more coming)' : ''}</span>
              <span class="qb-level__s">${ls.attempted} done · ${pct(ls.accuracy)}</span></button>`; })}
            <button class="btn btn-sm btn-ghost" data-launch="topic" data-topic="${t.id}">${icon('sliders-horizontal')} More options</button>
          </div>
        </article>`; })}</div>`)}
  </section>`;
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

function practiceTab(d) {
  return html`<div class="grid-2 qb-practice">
    <section class="card">${launcherForm(d)}</section>
    <section class="card"><h3 style="font-size:16px">${icon('search')} Search questions</h3>
      <input class="input mt-2" type="search" id="qb-search" placeholder="Words in the question, tag or subtopic…" aria-label="Search questions">
      <p class="xs muted mt-2">Answers and explanations are shown in search results. Use a practice mode for a fair attempt.</p>
      <div id="qb-search-out" class="stack mt-4"></div></section>
  </div>`;
}

function analyticsTab(d) {
  const used = d.questions.filter(usable);
  const all = summarize(used, d.stats);
  if (!all.attempted) return html`<div class="card">${emptyState({ iconName: 'bar-chart-3', title: 'No attempts in this subject yet', text: 'Analytics here are computed only from questions you have actually answered. Start any practice mode to see unit, topic and difficulty accuracy.', action: '<a class="btn btn-primary" href="?tab=practice">Start practising</a>' })}</div>`;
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
  const subjectId = params.subjectId || (profile?.ugcSubject === 'ugc-p2-008' || !profile?.ugcSubject ? 'ugc-p2-008' : subjects.some(s => s.id === profile.ugcSubject) ? profile.ugcSubject : 'ugc-p2-008');
  const d = await loadSubject(subjectId);
  if (!d.subject) { view.innerHTML = String(html`${pageHead({ title: 'Topic Question Bank' })}<div class="card">${emptyState({ iconName: 'database', title: 'Subject not found' })}</div>`); return; }
  const tab = query.tab || 'topics';
  const used = d.questions.filter(usable);
  const all = summarize(used, d.stats);
  const head = pageHead({
    title: 'Topic Question Bank',
    subtitle: `${d.subject.name}${d.subject.code ? ` (code ${d.subject.code})` : ''}: ${all.total} questions across ${d.topics.length} topics · ${all.official} official PYQs · ${all.attempted} attempted`,
    crumbs: [{ label: 'Practice', href: '#/practice' }, { label: 'Topic Question Bank' }],
    actions: String(html`<select class="select" id="qb-subject" aria-label="Subject" style="width:auto">${subjects.map(s => html`<option value="${s.id}" ${s.id === subjectId ? 'selected' : ''}>${s.shortName || s.name}</option>`)}</select>`),
  });
  const tabItems = [['topics', 'Units & topics'], ['practice', 'Practice'], ['analytics', 'Analytics'], ['coverage', 'Coverage'], ['manage', 'Manage']];
  let body;
  if (tab === 'practice') body = practiceTab(d);
  else if (tab === 'analytics') body = analyticsTab(d);
  else if (tab === 'coverage') body = coverageTab(d);
  else if (tab === 'manage') body = await manageTab(d, Number(query.page) || 0);
  else body = topicsTab(d, query.unit);
  view.innerHTML = String(html`${head}
    <div class="notice" style="margin-bottom:14px">${icon('info')}<div><p>Authored questions are original practice questions written with AI from the official ${d.subject.name} syllabus. Every answer passed automated checks, but they are <b>pending expert review</b>; official previous-year questions carry their official key. Use <b>Report a problem</b> under any question you doubt.</p></div></div>
    <div style="margin-bottom:16px">${tabs(tabItems, tab)}</div>
    <div id="qb-body">${body}</div>`);
  icons(view);

  view.querySelector('#qb-subject').addEventListener('change', e => navigate(`/qbank/${e.target.value}?tab=${tab}`));
  on(view, 'click', '[data-tab]', (e, b) => navigate(`/qbank/${subjectId}?tab=${b.dataset.tab}`));
  on(view, 'click', '[data-launch]', async (e, b) => {
    e.preventDefault();
    const preset = b.dataset.launch === 'level' ? { topics: [b.dataset.topic], levels: [b.dataset.level], mode: 'learning' }
      : b.dataset.launch === 'unit' ? { units: [b.dataset.unit], mode: 'practice', count: '20' } : { topics: [b.dataset.topic] };
    if (preset.topics) preset.units = [d.topics.find(t => t.id === preset.topics[0])?.unitId].filter(Boolean);
    let closeIt;
    await modal({
      title: 'Start practice', iconName: 'play', wide: true, body: String(launcherForm(d, preset)), actions: [],
      onMount: el => { closeIt = () => el.querySelector('[data-close]')?.click(); wireLauncher(el, d, { onStart: () => closeIt() }); },
    });
  });
  if (tab === 'practice') {
    wireLauncher(view, d);
    const out = view.querySelector('#qb-search-out');
    view.querySelector('#qb-search').addEventListener('input', debounce(async e => {
      const q = e.target.value.trim();
      if (q.length < 3) { out.innerHTML = ''; return; }
      const hits = await selectPool(subjectId, { search: q });
      out.innerHTML = hits.length ? hits.slice(0, 20).map(x => String(html`<details class="card qb-hit"><summary><span class="badge">${LEVELS.find(l => l.id === x.difficulty)?.short || ''}</span> ${x.text.slice(0, 140)}</summary>${questionReview(x, { actions: true })}</details>`)).join('') + (hits.length > 20 ? `<p class="xs muted">${hits.length - 20} more. Refine the search.</p>` : '')
        : '<p class="small muted">No questions match.</p>';
      icons(out);
    }, 250));
  }
  if (tab === 'analytics' && view.querySelector('#qb-trend')) {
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
