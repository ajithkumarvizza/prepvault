import { html, round, fmtDate } from '../../js/utils.js';
import { icon, pageHead, emptyState, levelBadge, on, toast } from '../../js/ui.js';
import { getProfile, EXAM_META } from '../../js/state.js';
import { weakAreaReport, typeLabel } from '../../js/analytics-engine.js';
import { THRESHOLDS, recommendedPracticeSize, isWeak } from '../../js/weak-area-engine.js';
import { entityHref } from '../../js/syllabus-service.js';
import { tabs } from '../../js/components.js';
import { buildCustom } from '../../js/examination-engine.js';
import { navigate } from '../../js/router.js';
import { db } from '../../js/database.js';

export async function render(view, { query }) {
  const profile = await getProfile();
  const examId = profile.activeExam;
  const report = await weakAreaReport(examId);
  let level = query.level || 'topic';
  let tab = query.tab || 'weak';

  function row(e) {
    const hasMat = level === 'topic';
    return html`<details class="card" style="padding:16px 18px;margin-bottom:10px">
      <summary style="cursor:pointer;list-style:none;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
        <strong class="grow">${e.name}</strong>
        ${e.meta?.subjectId && level !== 'subject' ? html`<span class="xs muted">${report.levels.subject.find(s => s.id === e.meta.subjectId)?.name || ''}</span>` : ''}
        ${levelBadge(e.classification)}
        <span class="small nowrap">${e.attempts ? html`${e.correct}/${e.attempts} · ${round(e.accuracy, 0)}%` : 'no answers'}</span>
        ${e.confidence && e.attempts ? html`<span class="badge" title="Confidence depends on sample size">${e.confidence} confidence</span>` : ''}
      </summary>
      <div class="grid grid-2 mt-4">
        <div>
          <div class="mini-stats">
            <div class="mini-stat"><span>Attempts</span><strong>${e.attempts}</strong></div>
            <div class="mini-stat"><span>Correct</span><strong>${e.correct ?? 0}</strong></div>
            <div class="mini-stat"><span>Incorrect</span><strong>${e.incorrect ?? 0}</strong></div>
            <div class="mini-stat"><span>Mastery score</span><strong>${e.mastery == null ? '—' : round(e.mastery, 0)}</strong></div>
            <div class="mini-stat"><span>Repeated mistakes</span><strong>${e.repeatedMistakes ?? 0}</strong></div>
            <div class="mini-stat"><span>Trend</span><strong style="font-size:15px">${e.trend ? e.trend.direction + ' (' + (e.trend.delta > 0 ? '+' : '') + e.trend.delta + ')' : 'needs ≥8'}</strong></div>
          </div>
        </div>
        <div>
          <p class="label">Why this classification</p>
          <ul class="small text-2">${(e.reasons || []).map(r => html`<li>${r}</li>`)}</ul>
          ${e.lastAt ? html`<p class="xs muted">Last answered ${fmtDate(e.lastAt)}</p>` : ''}
          <div class="row mt-2">
            ${level !== 'type' ? html`<a class="btn btn-sm" href="${entityHref(level, e.id, e.meta)}">${icon('book-open')} Study material</a>` : ''}
            ${hasMat || level === 'unit' || level === 'chapter' ? html`<button class="btn btn-sm btn-primary" data-practice="${e.id}">${icon('play')} ${recommendedPracticeSize(e)}-question practice</button>` : ''}
          </div>
        </div>
      </div>
    </details>`;
  }

  function draw() {
    const list = report.levels[level] || [];
    const groups = {
      weak: list.filter(isWeak).sort((a, b) => a.mastery - b.mastery),
      average: list.filter(e => e.classification === 'average'),
      strong: list.filter(e => ['strong', 'excellent'].includes(e.classification)).sort((a, b) => b.mastery - a.mastery),
      insufficient: list.filter(e => e.classification === 'insufficient'),
      untested: level === 'topic' ? report.notAssessed : [],
    };
    const slow = list.filter(e => e.slow);
    view.innerHTML = String(html`
      ${pageHead({ title: 'Weak Area Analysis', subtitle: `${EXAM_META[examId].name} · based on ${report.totalGraded} graded answer${report.totalGraded === 1 ? '' : 's'} from your completed tests.` })}
      <div class="notice insight" style="margin-bottom:16px">${icon('info')}<div><p><strong>How this works.</strong> Rule-based and transparent. Mastery = 60% recency-weighted accuracy (answers lose half their weight every ${THRESHOLDS.halfLifeDays} days) + 40% a small-sample lower bound (Wilson), minus a penalty for repeated mistakes. Areas with fewer than ${THRESHOLDS.minSample} graded answers are not labelled. Untested areas are “Not assessed”, never weak. Bands: ≥85 Excellent · ≥70 Strong · ≥55 Average · ≥40 Needs improvement · below 40 Critical.</p></div></div>
      ${!report.totalGraded ? html`<div class="card">${emptyState({ iconName: 'crosshair', title: 'Not assessed yet', text: 'Take a test. Weak areas are identified only from your real answers.', action: '<a class="btn btn-primary" href="#/mocks">Take a test</a>' })}</div>` : html`
      <div class="row-between" style="margin-bottom:14px">
        ${tabs([['subject', 'Subject'], ['unit', 'Unit'], ['chapter', 'Chapter'], ['topic', 'Topic'], ['type', 'Question type']], level, 'data-level')}
      </div>
      <div class="grid grid-4" style="margin-bottom:16px">
        <div class="card"><div class="stat"><span class="stat__label" style="color:var(--danger)">Weak (critical + needs improvement)</span><span class="stat__value">${groups.weak.length}</span></div></div>
        <div class="card"><div class="stat"><span class="stat__label">Average</span><span class="stat__value">${groups.average.length}</span></div></div>
        <div class="card"><div class="stat"><span class="stat__label" style="color:var(--success)">Strong / excellent</span><span class="stat__value">${groups.strong.length}</span></div></div>
        <div class="card"><div class="stat"><span class="stat__label">Too few answers / not assessed</span><span class="stat__value">${groups.insufficient.length}<small>/ ${groups.untested.length}</small></span></div></div>
      </div>
      <div style="margin-bottom:14px">${tabs([['weak', `Weak (${groups.weak.length})`], ['average', `Average (${groups.average.length})`], ['strong', `Strong (${groups.strong.length})`], ['insufficient', `Too few answers (${groups.insufficient.length})`], ...(level === 'topic' ? [['untested', `Not assessed (${groups.untested.length})`]] : []), ['time', `Time management (${slow.length})`]], tab)}</div>
      ${tab === 'time' ? (slow.length ? slow.map(row) : html`<div class="card">${emptyState({ iconName: 'timer', title: 'No slow areas detected', text: `An area is flagged when its average time per question exceeds ${THRESHOLDS.slowFactor}× your overall average (${Math.round(report.avgTimeMs / 1000)}s).` })}</div>`)
        : tab === 'untested' ? html`<div class="card"><div class="heat">${groups.untested.map(t => html`<a href="#/topic/${t.id}">${t.name}<span class="xs muted" style="display:block">Not assessed</span></a>`)}</div></div>`
        : (groups[tab]?.length ? groups[tab].map(row) : html`<div class="card">${emptyState({ iconName: 'check', title: 'Nothing in this group' })}</div>`)}
      `}`);
  }
  draw();
  on(view, 'click', '[data-level]', (e, b) => { level = b.dataset.level; if (tab === 'untested' && level !== 'topic') tab = 'weak'; draw(); window.lucide?.createIcons(); });
  on(view, 'click', '[data-tab]', (e, b) => { tab = b.dataset.tab; draw(); window.lucide?.createIcons(); });
  on(view, 'click', '[data-practice]', async (e, b) => {
    const id = b.dataset.practice;
    const ent = report.levels[level].find(x => x.id === id);
    const key = { topic: 'topicId', chapter: 'chapterId', unit: 'unitId' }[level];
    try {
      const t = await buildCustom({ examId, kind: 'weak-practice', title: `Weak-area practice: ${ent.name}`, filter: { [key]: id }, count: recommendedPracticeSize(ent) });
      navigate(`/test/${t.id}`);
    } catch (err) { toast(err.message, 'error'); }
  });
}
export { typeLabel, db };
