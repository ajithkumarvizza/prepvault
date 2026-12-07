import { db } from '../../js/database.js';
import { html, fmtMarks, fmtDate, fmtDuration, round, toCsv, downloadBlob, startOfDay } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, makeChart, chartColors } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';
import { nameMaps } from '../../js/syllabus-service.js';
import { tabs } from '../../js/components.js';

export async function render(view, { query }) {
  const profile = await getProfile();
  const all = (await db.examResults.toArray()).sort((a, b) => b.submittedAt - a.submittedAt);
  const names = await nameMaps();
  const f = { exam: query.exam || profile.activeExam, kind: '', from: '', to: '', min: '', max: '', subject: '' };
  let tab = query.tab || 'list';
  let compare = [];

  const kinds = [...new Set(all.map(r => r.kind))];
  const subjects = [...new Set(all.flatMap(r => r.bySubject.map(s => s.id)))];
  const filtered = () => all.filter(r => (!f.exam || r.examId === f.exam) && (!f.kind || r.kind === f.kind)
    && (!f.from || r.submittedAt >= new Date(f.from).getTime()) && (!f.to || r.submittedAt < startOfDay(new Date(f.to).getTime()) + 86400000)
    && (f.min === '' || r.percentage >= Number(f.min)) && (f.max === '' || r.percentage <= Number(f.max))
    && (!f.subject || r.bySubject.some(s => s.id === f.subject)));

  function compareView() {
    const rs = compare.map(id => all.find(r => r.id === id)).filter(Boolean).sort((a, b) => a.submittedAt - b.submittedAt);
    const list = filtered();
    if (rs.length < 2) {
      const mocks = list.filter(r => r.kind === 'full-mock' || r.kind === 'pyq').sort((a, b) => a.submittedAt - b.submittedAt);
      return html`<div class="card">${emptyState({ iconName: 'git-compare', title: 'Pick two attempts to compare', text: 'Tick two rows in the list, or use a quick comparison:', action: String(html`<div class="row" style="justify-content:center">
        ${list.length >= 2 ? html`<button class="btn" data-quick="prev">Previous vs latest attempt</button>` : ''}${mocks.length >= 2 ? html`<button class="btn" data-quick="mock">First mock vs latest mock</button>` : ''}</div>`) })}</div>`;
    }
    const [a, b] = rs;
    const d = (x, y, suffix = '', inv = false) => { const v = round(y - x, 1); const good = inv ? v < 0 : v > 0; return html`<span class="${v === 0 ? 'muted' : good ? '' : ''}" style="color:${v === 0 ? 'var(--text-3)' : good ? 'var(--success)' : 'var(--danger)'}">${v > 0 ? '+' : ''}${v}${suffix}</span>`; };
    const secIds = [...new Set([...a.bySubject, ...b.bySubject].map(s => s.id))];
    const topicIds = [...new Set([...a.byTopic, ...b.byTopic].map(s => s.id))];
    const acc = (r, lvl, id) => r[lvl].find(x => x.id === id)?.accuracy;
    return html`<div class="stack">
      <div class="table-wrap"><table class="table"><thead><tr><th>Metric</th><th>${a.title}<br><span class="xs muted">${fmtDate(a.submittedAt)}</span></th><th>${b.title}<br><span class="xs muted">${fmtDate(b.submittedAt)}</span></th><th class="num">Change</th></tr></thead><tbody>
        <tr><td>Percentage</td><td>${round(a.percentage, 1)}%</td><td>${round(b.percentage, 1)}%</td><td class="num">${d(a.percentage, b.percentage, ' pts')}</td></tr>
        <tr><td>Accuracy</td><td>${a.accuracy == null ? '—' : round(a.accuracy, 1) + '%'}</td><td>${b.accuracy == null ? '—' : round(b.accuracy, 1) + '%'}</td><td class="num">${a.accuracy != null && b.accuracy != null ? d(a.accuracy, b.accuracy, ' pts') : '—'}</td></tr>
        <tr><td>Attempt rate</td><td>${round(a.attemptRate, 0)}%</td><td>${round(b.attemptRate, 0)}%</td><td class="num">${d(a.attemptRate, b.attemptRate, ' pts')}</td></tr>
        <tr><td>Avg time / question (speed)</td><td>${Math.round(a.avgTimePerQuestionMs / 1000)}s</td><td>${Math.round(b.avgTimePerQuestionMs / 1000)}s</td><td class="num">${d(a.avgTimePerQuestionMs / 1000, b.avgTimePerQuestionMs / 1000, 's', true)}</td></tr>
        <tr><td>Questions</td><td>${a.totalQuestions}</td><td>${b.totalQuestions}</td><td></td></tr>
      </tbody></table></div>
      <section class="card"><h3 style="font-size:15px;margin-bottom:8px">Subject-wise accuracy</h3><div class="table-wrap"><table class="table"><thead><tr><th>Subject</th><th class="num">First</th><th class="num">Second</th><th class="num">Change</th></tr></thead><tbody>
        ${secIds.map(id => { const x = acc(a, 'bySubject', id), y = acc(b, 'bySubject', id); return html`<tr><td>${names.get(id)?.name || id}</td><td class="num">${x == null ? '—' : round(x, 0) + '%'}</td><td class="num">${y == null ? '—' : round(y, 0) + '%'}</td><td class="num">${x != null && y != null ? d(x, y, ' pts') : '—'}</td></tr>`; })}</tbody></table></div></section>
      <section class="card"><h3 style="font-size:15px;margin-bottom:8px">Topic-wise accuracy (topics present in either test)</h3><div class="table-wrap"><table class="table"><thead><tr><th>Topic</th><th class="num">First</th><th class="num">Second</th><th class="num">Change</th></tr></thead><tbody>
        ${topicIds.map(id => { const x = acc(a, 'byTopic', id), y = acc(b, 'byTopic', id); return html`<tr><td>${names.get(id)?.name || id}</td><td class="num">${x == null ? '—' : round(x, 0) + '%'}</td><td class="num">${y == null ? '—' : round(y, 0) + '%'}</td><td class="num">${x != null && y != null ? d(x, y, ' pts') : html`<span class="xs muted">only in one test</span>`}</td></tr>`; })}</tbody></table></div>
        <p class="xs muted mt-2">Topic comparisons rest on few questions per test. Use Weak Areas for conclusions based on all your answers.</p></section>
    </div>`;
  }

  function draw() {
    const list = filtered();
    view.innerHTML = String(html`
      ${pageHead({ title: 'Exam History', subtitle: 'Every completed test is preserved. Results are never overwritten. Retakes are stored as new attempts.',
        actions: String(html`<button class="btn" data-act="csv" ${list.length ? '' : 'disabled'}>${icon('file-spreadsheet')} Export CSV</button><button class="btn" data-act="print" ${list.length ? '' : 'disabled'}>${icon('printer')} Export PDF</button>`) })}
      <div class="card" style="margin-bottom:16px"><div class="form-grid">
        <div class="field"><label for="f-exam">Exam</label><select class="select" id="f-exam" data-f="exam"><option value="">All</option><option value="ugc-net" ${f.exam === 'ugc-net' ? 'selected' : ''}>UGC NET</option><option value="rbi-grade-b" ${f.exam === 'rbi-grade-b' ? 'selected' : ''}>RBI Grade B</option></select></div>
        <div class="field"><label for="f-kind">Test type</label><select class="select" id="f-kind" data-f="kind"><option value="">All</option>${kinds.map(k => html`<option ${f.kind === k ? 'selected' : ''}>${k}</option>`)}</select></div>
        <div class="field"><label for="f-subject">Subject</label><select class="select" id="f-subject" data-f="subject"><option value="">All</option>${subjects.map(s => html`<option value="${s}" ${f.subject === s ? 'selected' : ''}>${names.get(s)?.name || s}</option>`)}</select></div>
        <div class="field"><label for="f-from">From</label><input class="input" type="date" id="f-from" data-f="from" value="${f.from}"></div>
        <div class="field"><label for="f-to">To</label><input class="input" type="date" id="f-to" data-f="to" value="${f.to}"></div>
        <div class="field"><label>Score % range</label><div class="row" style="flex-wrap:nowrap"><input class="input" type="number" min="0" max="100" placeholder="min" data-f="min" value="${f.min}" aria-label="Minimum score percent"><input class="input" type="number" min="0" max="100" placeholder="max" data-f="max" value="${f.max}" aria-label="Maximum score percent"></div></div>
      </div></div>
      <div style="margin-bottom:16px">${tabs([['list', `Attempts (${list.length})`], ['timeline', 'Progress timeline'], ['compare', `Compare${compare.length ? ' (' + compare.length + ')' : ''}`]], tab)}</div>
      ${tab === 'list' ? (list.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th><span class="sr-only">Compare</span></th><th>Examination</th><th>Type</th><th>Attempt date</th><th class="num">Score</th><th class="num">%</th><th class="num">Accuracy</th><th class="num">Correct</th><th class="num">Wrong</th><th class="num">Time</th><th>Status</th></tr></thead><tbody>
          ${list.map(r => html`<tr><td><input type="checkbox" data-cmp="${r.id}" ${compare.includes(r.id) ? 'checked' : ''} aria-label="Select for comparison"></td>
            <td><a href="#/results/${r.id}">${r.title}</a><br><span class="xs muted">${r.examId === 'ugc-net' ? 'UGC NET' : 'RBI Grade B'}${r.patternName ? ' · ' + r.patternName : ''}</span></td><td><span class="badge">${r.kind}</span></td><td class="nowrap">${fmtDate(r.submittedAt)}</td>
            <td class="num">${fmtMarks(r.score)}/${fmtMarks(r.maxMarks)}</td><td class="num">${round(r.percentage, 1)}</td><td class="num">${r.accuracy == null ? '—' : round(r.accuracy, 0) + '%'}</td><td class="num">${r.correct}</td><td class="num">${r.incorrect}</td><td class="num nowrap">${fmtDuration(r.timeTakenMs)}</td><td>${r.autoSubmitted ? html`<span class="badge badge-warning">Time-out</span>` : html`<span class="badge badge-success">Submitted</span>`}</td></tr>`)}
        </tbody></table></div>` : html`<div class="card">${emptyState({ iconName: 'history', title: all.length ? 'No attempts match these filters' : 'No completed tests yet', action: all.length ? '' : '<a class="btn btn-primary" href="#/mocks">Take a test</a>' })}</div>`) : ''}
      ${tab === 'timeline' ? (list.length ? html`<section class="card"><div class="chart-box"><canvas id="c-trend"></canvas></div></section>
          <section class="card mt-4"><div class="timeline">${list.map(r => html`<div class="timeline__item"><strong><a href="#/results/${r.id}">${r.title}</a></strong> <span class="badge">${r.kind}</span><br><span class="small text-2">${fmtDate(r.submittedAt, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} · ${fmtMarks(r.score)}/${fmtMarks(r.maxMarks)} (${round(r.percentage, 1)}%) · accuracy ${r.accuracy == null ? '—' : round(r.accuracy, 0) + '%'}</span></div>`)}</div></section>`
        : html`<div class="card">${emptyState({ iconName: 'activity', title: 'No attempts to plot' })}</div>`) : ''}
      ${tab === 'compare' ? compareView() : ''}`);
    if (tab === 'timeline' && list.length) {
      const c = chartColors(); const asc = list.slice().reverse();
      makeChart(view.querySelector('#c-trend'), { type: 'line', data: { labels: asc.map(r => fmtDate(r.submittedAt, { day: 'numeric', month: 'short' })), datasets: [
        { label: 'Score %', data: asc.map(r => round(r.percentage, 1)), borderColor: c.primary, backgroundColor: c.primary + '22', fill: true, tension: 0.3 },
        { label: 'Accuracy %', data: asc.map(r => r.accuracy == null ? null : round(r.accuracy, 1)), borderColor: c.insight, tension: 0.3 }] },
        options: { scales: { y: { min: 0, max: 100 } }, plugins: { tooltip: { callbacks: { title: items => asc[items[0].dataIndex].title } } } } });
    }
  }
  draw();
  view.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.f) { f[el.dataset.f] = el.value; draw(); window.lucide?.createIcons(); }
    if (el.dataset.cmp) { compare = el.checked ? [...compare, el.dataset.cmp].slice(-2) : compare.filter(x => x !== el.dataset.cmp); draw(); window.lucide?.createIcons(); }
  });
  on(view, 'click', '[data-tab]', (e, b) => { tab = b.dataset.tab; draw(); window.lucide?.createIcons(); });
  on(view, 'click', '[data-quick]', (e, b) => {
    const list = filtered().slice().sort((a, c) => a.submittedAt - c.submittedAt);
    if (b.dataset.quick === 'prev') compare = list.slice(-2).map(r => r.id);
    else { const m = list.filter(r => r.kind === 'full-mock' || r.kind === 'pyq'); compare = [m[0].id, m[m.length - 1].id]; }
    draw(); window.lucide?.createIcons();
  });
  on(view, 'click', '[data-act]', (e, b) => {
    if (b.dataset.act === 'print') { tab = 'list'; draw(); setTimeout(() => window.print(), 100); }
    if (b.dataset.act === 'csv') {
      const csv = toCsv(filtered(), [
        { label: 'Examination', key: 'title' }, { label: 'Exam', key: 'examId' }, { label: 'Pattern', key: 'patternName' }, { label: 'Type', key: 'kind' },
        { label: 'Date', value: r => new Date(r.submittedAt).toISOString() }, { label: 'Score', key: 'score' }, { label: 'Max', key: 'maxMarks' },
        { label: 'Percentage', key: 'percentage' }, { label: 'Accuracy', key: 'accuracy' }, { label: 'Correct', key: 'correct' }, { label: 'Incorrect', key: 'incorrect' },
        { label: 'Unanswered', key: 'unanswered' }, { label: 'Time (s)', value: r => Math.round(r.timeTakenMs / 1000) }]);
      downloadBlob(new Blob([csv], { type: 'text/csv' }), `exam-history-${new Date().toISOString().slice(0, 10)}.csv`);
    }
  });
}
