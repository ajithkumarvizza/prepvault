// Hash router. Each route lazily imports a page module exposing
// `render(view, { params, query })` which may return a cleanup function.
import { destroyCharts, icons, setTitle, emptyState } from './ui.js';
import { html } from './utils.js';
import { addHelpChip } from './guide/help.js';

const M = p => () => import(`../modules/${p}`);

export const routes = [
  { path: '/welcome', load: M('onboarding/welcome.js'), title: 'Welcome', bare: true },
  { path: '/onboarding', load: M('onboarding/onboarding.js'), title: 'Set up', bare: true },
  { path: '/dashboard', load: M('dashboard/dashboard.js'), title: 'Dashboard', nav: 'dashboard', help: 'dashboard' },
  { path: '/exams', load: M('dashboard/exam-selection.js'), title: 'Choose examination', nav: 'exams', help: 'exams' },
  { path: '/ugc-net', load: M('ugc-net/ugc-net.js'), title: 'UGC NET', nav: 'ugc-net', help: 'exams/ugc' },
  { path: '/rbi', load: M('rbi-grade-b/rbi.js'), title: 'RBI Grade B', nav: 'rbi', help: 'exams/rbi' },
  { path: '/syllabus', load: M('syllabus/syllabus.js'), title: 'Syllabus Explorer', nav: 'syllabus', help: 'syllabus' },
  { path: '/syllabus/:subjectId', load: M('syllabus/syllabus.js'), title: 'Syllabus Explorer', nav: 'syllabus', help: 'syllabus' },
  { path: '/library', load: M('study-materials/library.js'), title: 'Subject Library', nav: 'library', help: 'materials' },
  { path: '/materials/:subjectId', load: M('study-materials/materials.js'), title: 'Study Materials', nav: 'library', help: 'materials' },
  { path: '/chapter/:chapterId', load: M('study-materials/chapter.js'), title: 'Chapter', nav: 'library', help: 'materials' },
  { path: '/topic/:topicId', load: M('study-materials/topic.js'), title: 'Topic', nav: 'library', help: 'materials/reader' },
  { path: '/pyq', load: M('previous-papers/pyq-library.js'), title: 'Previous-Year Papers', nav: 'pyq', help: 'pyq' },
  { path: '/pyq/:paperId', load: M('previous-papers/pyq-paper.js'), title: 'Previous-Year Paper', nav: 'pyq', help: 'pyq/use-paper' },
  { path: '/pyq/:paperId/view', load: M('previous-papers/pdf-view.js'), title: 'Original Paper', nav: 'pyq', help: 'pyq/use-paper' },
  { path: '/coverage', load: M('previous-papers/import-management.js'), title: 'Paper Import Management', nav: 'pyq', help: 'pyq/import' },
  { path: '/paper-imports', load: M('previous-papers/import-management.js'), title: 'Paper Import Management', nav: 'pyq', help: 'pyq/import' },
  { path: '/import', load: M('previous-papers/importer.js'), title: 'Content Import', nav: 'import', help: 'pyq/import' },
  { path: '/practice', load: M('practice/centre.js'), title: 'Practice & Preparation Centre', nav: 'practice', help: 'practice' },
  { path: '/practice/:scopeId', load: M('practice/scope.js'), title: 'Level Tests', nav: 'practice', help: 'practice/how' },
  { path: '/level-analytics', load: M('practice/level-analytics.js'), title: 'Level Analytics', nav: 'levels', help: 'practice/how' },
  { path: '/mocks', load: M('mock-tests/mock-library.js'), title: 'Mock Test Library', nav: 'mocks', help: 'simulator' },
  { path: '/test/:testId', load: M('mock-tests/instructions.js'), title: 'Test Instructions', nav: 'mocks', help: 'simulator/controls' },
  { path: '/exam/:attemptId', load: M('examination/exam.js'), title: 'Examination', bare: true },
  { path: '/submitted/:attemptId', load: M('examination/submitted.js'), title: 'Test Submitted', nav: 'mocks', help: 'results' },
  { path: '/results/:resultId', load: M('results/result.js'), title: 'Detailed Results', nav: 'history', help: 'results' },
  { path: '/analytics', load: M('analytics/analytics.js'), title: 'Performance Analytics', nav: 'analytics', help: 'results/compare' },
  { path: '/weak-areas', load: M('analytics/weak-areas.js'), title: 'Weak Area Analysis', nav: 'weak', help: 'weak-areas' },
  { path: '/history', load: M('results/history.js'), title: 'Exam History', nav: 'history', help: 'history' },
  { path: '/mistakes', load: M('mistakes/mistakes.js'), title: 'Mistake Notebook', nav: 'mistakes', help: 'mistakes' },
  { path: '/revision', load: M('revision/revision.js'), title: 'Smart Revision Centre', nav: 'revision', help: 'revision' },
  { path: '/planner', load: M('revision/planner.js'), title: 'Daily Study Planner', nav: 'planner', help: 'planner' },
  { path: '/planner/week', load: M('revision/planner-week.js'), title: 'Weekly Study Planner', nav: 'planner', help: 'planner/tracking' },
  { path: '/current-affairs', load: M('current-affairs/current-affairs.js'), title: 'Current Affairs', nav: 'ca', help: 'current-affairs' },
  { path: '/qbank', load: M('qbank/hub.js'), title: 'Topic Question Bank', nav: 'qhub', help: 'practice/qbank' },
  { path: '/qbank/:subjectId', load: M('qbank/hub.js'), title: 'Topic Question Bank', nav: 'qhub', help: 'practice/qbank' },
  { path: '/learn/:attemptId', load: M('qbank/learn.js'), title: 'Learning Mode', nav: 'qhub', help: 'practice/qbank' },
  { path: '/question-bank', load: M('mock-tests/question-bank.js'), title: 'Question Bank', nav: 'qbank', help: 'simulator/start' },
  { path: '/bookmarks', load: M('study-materials/bookmarks.js'), title: 'Bookmarks', nav: 'bookmarks', help: 'materials/save' },
  { path: '/notes', load: M('study-materials/notes.js'), title: 'Personal Notes', nav: 'notes', help: 'materials/save' },
  { path: '/trends', load: M('analytics/trends.js'), title: 'PYQ Trend Intelligence', nav: 'trends', help: 'trends' },
  { path: '/cutoffs', load: M('analytics/cutoffs.js'), title: 'Cut-off Comparison', nav: 'cutoffs', help: 'results/compare' },
  { path: '/readiness', load: M('analytics/readiness.js'), title: 'Exam Readiness', nav: 'readiness', help: 'dashboard/updates' },
  { path: '/formulas', load: M('study-materials/formulas.js'), title: 'Formula & Shortcut Library', nav: 'formulas', help: 'formulas' },
  { path: '/descriptive', load: M('rbi-grade-b/descriptive.js'), title: 'Descriptive Answer Practice', nav: 'descriptive', help: 'descriptive' },
  { path: '/interview', load: M('rbi-grade-b/interview.js'), title: 'Interview Preparation', nav: 'interview', help: 'interview' },
  { path: '/backup', load: M('settings/backup.js'), title: 'Backup & Restore', nav: 'backup', help: 'backup' },
  { path: '/storage', load: M('settings/storage.js'), title: 'Storage Management', nav: 'storage', help: 'settings/data' },
  { path: '/settings', load: M('settings/settings.js'), title: 'Settings', nav: 'settings', help: 'settings' },
  { path: '/about', load: M('settings/about.js'), title: 'About & Privacy', nav: 'about', help: 'offline' },
  { path: '/search', load: M('dashboard/search.js'), title: 'Search', nav: 'search' },
  { path: '/guide', load: M('guide/guide.js'), title: 'User Guide & Help Centre', nav: 'guide' },
  { path: '/guide/:sectionId', load: M('guide/guide.js'), title: 'User Guide & Help Centre', nav: 'guide' },
];

function compile(path) {
  const keys = [];
  const re = new RegExp('^' + path.replace(/:[^/]+/g, m => { keys.push(m.slice(1)); return '([^/]+)'; }) + '/?$');
  return { re, keys };
}
const compiled = routes.map(r => ({ ...r, ...compile(r.path) }));

export function parseHash(hash = location.hash) {
  const h = hash.replace(/^#/, '') || '/dashboard';
  const [path, qs = ''] = h.split('?');
  const query = Object.fromEntries(new URLSearchParams(qs));
  for (const r of compiled) {
    const m = path.match(r.re);
    if (m) {
      const params = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { route: r, params, query, path };
    }
  }
  return { route: null, params: {}, query, path };
}

export function navigate(to, { replace = false } = {}) {
  const target = to.startsWith('#') ? to : '#' + to;
  if (replace) { history.replaceState(null, '', target); window.dispatchEvent(new HashChangeEvent('hashchange')); }
  else location.hash = target;
}

let cleanup = null;
let renderSeq = 0;
const guards = [];
/** A guard may return a redirect path (string) to divert navigation. */
export function addGuard(fn) { guards.push(fn); }
const listeners = [];
export function onRoute(fn) { listeners.push(fn); }

export async function render() {
  const seq = ++renderSeq;
  const match = parseHash();
  for (const g of guards) {
    const redirect = await g(match);
    if (redirect && redirect !== match.path) { navigate(redirect, { replace: true }); return; }
  }
  const view = document.getElementById('view');
  if (typeof cleanup === 'function') { try { await cleanup(); } catch (e) { console.error(e); } }
  cleanup = null;
  destroyCharts();
  listeners.forEach(fn => fn(match));
  if (!match.route) {
    setTitle('Not found');
    view.innerHTML = String(emptyState({ iconName: 'compass', title: 'Page not found', text: 'This address does not match any page.', action: '<a class="btn btn-primary" href="#/dashboard">Go to dashboard</a>' }));
    icons(view);
    return;
  }
  setTitle(match.route.title);
  try {
    const mod = await match.route.load();
    if (seq !== renderSeq) return; // a newer navigation started
    const fresh = view.cloneNode(false); // drop old listeners
    view.replaceWith(fresh);
    fresh.innerHTML = '<div class="loading-view" aria-busy="true"><div class="skeleton" style="height:110px"></div><div class="skeleton" style="height:260px"></div></div>';
    const out = await mod.render(fresh, match);
    if (seq !== renderSeq) { if (typeof out === 'function') out(); return; }
    cleanup = out;
    icons(fresh);
    addHelpChip(fresh, match.route);
    if (!match.query.keepScroll) window.scrollTo({ top: 0 });
  } catch (err) {
    console.error(err);
    const v = document.getElementById('view');
    v.innerHTML = String(html`<div class="card">${emptyState({ iconName: 'bug', title: 'This page failed to load', text: String(err?.message || err) })}</div>`);
    icons(v);
  }
}
