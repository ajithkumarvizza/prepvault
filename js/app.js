// Application bootstrap: opens the database, seeds content, renders the shell and starts routing.
import { openDatabase, db, getSetting } from './database.js';
import { syncContent } from './content-loader.js';
import { render, addGuard, onRoute, navigate, parseHash } from './router.js';
import { icons, toast, modal } from './ui.js';
import { getProfile, activeExam, saveProfile, EXAM_META, getUi, setUi, applyUi } from './state.js';
import { esc, debounce } from './utils.js';
import { globalSearch } from './search.js';
import { requestPersistence } from './storage.js';
import { startReminderLoop, collectNotifications } from './notifications.js';
import { checkPinLock } from './pin-lock.js';
import { isAuthenticated, sessionState, goToLogin, logout, watchSession, safeNext, currentSession } from './auth.js';
import { showLogin } from './login.js';

const NAV = [
  { group: 'Overview', items: [
    { id: 'dashboard', label: 'Dashboard', icon: 'layout-dashboard', href: '#/dashboard' },
    { id: 'exams', label: 'Examinations', icon: 'layers', href: '#/exams' },
    { id: 'ugc-net', label: 'UGC NET', icon: 'graduation-cap', href: '#/ugc-net' },
    { id: 'rbi', label: 'RBI Grade B', icon: 'landmark', href: '#/rbi' },
    { id: 'readiness', label: 'Exam Readiness', icon: 'gauge', href: '#/readiness' },
  ]},
  { group: 'Learn', items: [
    { id: 'syllabus', label: 'Syllabus Explorer', icon: 'list-tree', href: '#/syllabus' },
    { id: 'library', label: 'Subject Library', icon: 'library', href: '#/library' },
    { id: 'formulas', label: 'Formulas & Shortcuts', icon: 'sigma', href: '#/formulas' },
    { id: 'ca', label: 'Current Affairs', icon: 'newspaper', href: '#/current-affairs' },
    { id: 'bookmarks', label: 'Bookmarks', icon: 'bookmark', href: '#/bookmarks' },
    { id: 'notes', label: 'Personal Notes', icon: 'notebook-pen', href: '#/notes' },
  ]},
  { group: 'Practice', items: [
    { id: 'pyq', label: 'Previous-Year Papers', icon: 'archive', href: '#/pyq' },
    { id: 'practice', label: 'Practice Centre', icon: 'layers-3', href: '#/practice' },
    { id: 'qhub', label: 'Topic Question Bank', icon: 'library-big', href: '#/qbank' },
    { id: 'mocks', label: 'Mock Tests', icon: 'timer', href: '#/mocks' },
    { id: 'qbank', label: 'Question Bank', icon: 'database', href: '#/question-bank' },
    { id: 'descriptive', label: 'Descriptive Practice', icon: 'pen-line', href: '#/descriptive' },
    { id: 'interview', label: 'Interview Prep', icon: 'messages-square', href: '#/interview' },
  ]},
  { group: 'Analyse', items: [
    { id: 'history', label: 'Exam History', icon: 'history', href: '#/history' },
    { id: 'analytics', label: 'Performance Analytics', icon: 'bar-chart-3', href: '#/analytics' },
    { id: 'levels', label: 'Level Analytics', icon: 'signal', href: '#/level-analytics' },
    { id: 'weak', label: 'Weak Areas', icon: 'crosshair', href: '#/weak-areas' },
    { id: 'trends', label: 'PYQ Trends', icon: 'trending-up', href: '#/trends' },
    { id: 'cutoffs', label: 'Cut-off Comparison', icon: 'git-compare', href: '#/cutoffs' },
  ]},
  { group: 'Revise & Plan', items: [
    { id: 'mistakes', label: 'Mistake Notebook', icon: 'book-x', href: '#/mistakes' },
    { id: 'revision', label: 'Revision Centre', icon: 'repeat', href: '#/revision' },
    { id: 'planner', label: 'Study Planner', icon: 'calendar-check', href: '#/planner' },
  ]},
  { group: 'Data & App', items: [
    { id: 'import', label: 'Content Import', icon: 'file-up', href: '#/import' },
    { id: 'backup', label: 'Backup & Restore', icon: 'hard-drive-download', href: '#/backup' },
    { id: 'storage', label: 'Storage', icon: 'hard-drive', href: '#/storage' },
    { id: 'settings', label: 'Settings', icon: 'settings', href: '#/settings' },
    { id: 'about', label: 'About & Privacy', icon: 'shield-check', href: '#/about' },
  ]},
  { group: 'Help', items: [
    { id: 'guide', label: 'User Guide & Help', icon: 'life-buoy', href: '#/guide' },
  ]},
];
const BOTTOM = [
  { id: 'dashboard', label: 'Home', icon: 'layout-dashboard', href: '#/dashboard' },
  { id: 'library', label: 'Learn', icon: 'library', href: '#/library' },
  { id: 'mocks', label: 'Tests', icon: 'timer', href: '#/mocks' },
  { id: 'analytics', label: 'Analytics', icon: 'bar-chart-3', href: '#/analytics' },
  { id: 'menu', label: 'More', icon: 'menu', href: '#menu' },
];

const app = document.getElementById('app');

async function renderSidebar() {
  const exam = await activeExam();
  const meta = EXAM_META[exam];
  const due = await db.revisionSchedule.where('dueAt').below(Date.now() + 1).filter(r => r.status === 'pending').count().catch(() => 0);
  document.getElementById('sidebar').innerHTML = `
    <div class="sidebar__brand">
      <div class="brand-mark" aria-hidden="true">PV</div>
      <div class="brand-text"><strong>PrepVault</strong><span>UGC NET · RBI Grade B</span></div>
    </div>
    <div class="sidebar__exam">
      <button class="exam-switch" id="exam-switch" title="Switch active examination">
        <i class="dot ${exam === 'rbi-grade-b' ? 'rbi' : ''}"></i><span>Preparing: ${esc(meta.name)}</span><i data-lucide="chevrons-up-down"></i>
      </button>
    </div>
    <nav class="sidebar__nav">
      ${NAV.map(g => `
        <div class="nav-group">
          <div class="nav-group__label">${g.group}</div>
          ${g.items.map(i => `<a class="nav-link" data-nav="${i.id}" href="${i.href}" title="${i.label}"><i data-lucide="${i.icon}"></i><span>${i.label}</span>${i.id === 'revision' && due ? `<b class="count">${due}</b>` : ''}</a>`).join('')}
        </div>`).join('')}
    </nav>
    <div class="sidebar__foot"><i data-lucide="lock" class="ok" style="width:14px;height:14px"></i><span>Stored only on this device</span></div>
    <div class="sidebar__account"><i data-lucide="user-round"></i><span title="Signed in">${esc(currentSession()?.user || '')}</span><button class="sidebar__logout" type="button" data-logout title="Log out" aria-label="Log out"><i data-lucide="log-out"></i><span>Log out</span></button></div>`;
  icons(document.getElementById('sidebar'));
  document.getElementById('exam-switch').addEventListener('click', switchExamDialog);
}

async function switchExamDialog() {
  const cur = await activeExam();
  const picked = await modal({
    title: 'Switch examination',
    body: `<p>Dashboards, recommendations and planners follow the active examination. Your data for both examinations is kept separately and is never mixed.</p>
      <div class="choice-grid">${Object.values(EXAM_META).map(m => `
        <button class="choice ${m.id === cur ? 'is-selected' : ''}" data-resolve="${m.id}"><span class="choice__icon"><i data-lucide="${m.icon}"></i></span><span><strong>${m.name}</strong><span>${m.id === 'ugc-net' ? 'Paper 1 + Paper 2 subjects' : 'General · DEPR · DSIM'}</span></span></button>`).join('')}</div>`,
    actions: [{ label: 'Cancel', value: null }],
  });
  if (picked && picked !== cur) {
    await saveProfile({ activeExam: picked });
    toast(`Now preparing for ${EXAM_META[picked].name}`, 'success');
    await renderSidebar();
    render();
  }
}

function renderTopbar() {
  const ui = getUi();
  document.getElementById('topbar').innerHTML = `
    <button class="icon-btn" id="menu-btn" aria-label="Toggle navigation"><i data-lucide="panel-left"></i></button>
    <div class="topbar__title"></div>
    <div class="topbar__search" id="search-wrap">
      <i data-lucide="search"></i>
      <input id="global-search" type="search" placeholder="Search topics, questions, notes, pages…" aria-label="Global search" autocomplete="off">
      <kbd>/</kbd>
      <div class="popover search-results" id="search-pop" hidden></div>
    </div>
    <div class="topbar__actions">
      <button class="icon-btn" id="search-btn-mobile" aria-label="Search" style="display:none"><i data-lucide="search"></i></button>
      <a class="icon-btn" href="#/guide" title="User Guide & Help Centre" aria-label="User Guide and Help Centre"><i data-lucide="life-buoy"></i></a>
      <a class="icon-btn" href="#/mocks" title="Start a test" aria-label="Start a test"><i data-lucide="play-circle"></i></a>
      <div style="position:relative">
        <button class="icon-btn" id="notif-btn" aria-label="Notifications" aria-haspopup="true"><i data-lucide="bell"></i><i class="badge-dot" id="notif-dot" hidden></i></button>
        <div class="popover" id="notif-pop" hidden></div>
      </div>
      <button class="icon-btn" type="button" data-logout title="Log out" aria-label="Log out"><i data-lucide="log-out"></i></button>
      <button class="icon-btn" id="theme-btn" aria-label="Toggle dark mode"><i data-lucide="${document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon'}"></i></button>
    </div>`;
  icons(document.getElementById('topbar'));
  const mq = matchMedia('(max-width: 900px)');
  const sb = document.getElementById('search-btn-mobile');
  const syncMobile = () => { sb.style.display = mq.matches ? '' : 'none'; };
  syncMobile(); mq.addEventListener('change', syncMobile);
  sb.addEventListener('click', () => { const w = document.getElementById('search-wrap'); w.classList.toggle('is-open'); w.querySelector('input').focus(); });

  document.getElementById('menu-btn').addEventListener('click', toggleNav);
  document.getElementById('theme-btn').addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme !== 'dark';
    setUi({ theme: dark ? 'dark' : 'light' });
    renderTopbar(); render();
  });
  if (ui.collapsed && !mq.matches) app.classList.add('is-collapsed');
  wireSearch();
  wireNotifications();
}

function toggleNav() {
  if (matchMedia('(max-width: 900px)').matches) {
    const open = !app.classList.contains('is-drawer-open');
    app.classList.toggle('is-drawer-open', open);
    let scrim = document.querySelector('.drawer-scrim');
    if (open && !scrim) { scrim = document.createElement('div'); scrim.className = 'drawer-scrim'; scrim.addEventListener('click', toggleNav); document.body.appendChild(scrim); }
    if (!open) scrim?.remove();
  } else {
    const c = !app.classList.contains('is-collapsed');
    app.classList.toggle('is-collapsed', c);
    setUi({ collapsed: c });
  }
}

function wireSearch() {
  const input = document.getElementById('global-search');
  const pop = document.getElementById('search-pop');
  let focusIdx = -1;
  const run = debounce(async () => {
    const q = input.value.trim();
    if (q.length < 2) { pop.hidden = true; return; }
    const groups = await globalSearch(q, 6);
    const total = groups.reduce((n, g) => n + g.items.length, 0);
    pop.innerHTML = total ? groups.filter(g => g.items.length).map(g => `<div class="group">${esc(g.label)}</div>${g.items.map(it => `<a href="${it.href}"><i data-lucide="${it.icon}"></i><span>${esc(it.title)}<br><span class="xs muted">${esc(it.meta || '')}</span></span></a>`).join('')}`).join('') +
      `<a href="#/search?q=${encodeURIComponent(q)}"><i data-lucide="search"></i><span>See all results for “${esc(q)}”</span></a>`
      : `<div class="empty small" style="padding:16px">No matches for “${esc(q)}”.</div>`;
    pop.hidden = false; focusIdx = -1;
    icons(pop);
  }, 180);
  input.addEventListener('input', run);
  input.addEventListener('focus', () => { if (input.value.trim().length > 1) run(); });
  input.addEventListener('keydown', e => {
    const links = [...pop.querySelectorAll('a')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      focusIdx = (focusIdx + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
      links.forEach((l, i) => l.classList.toggle('is-focus', i === focusIdx));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (focusIdx >= 0 && links[focusIdx]) location.hash = links[focusIdx].getAttribute('href');
      else if (input.value.trim()) navigate('/search?q=' + encodeURIComponent(input.value.trim()));
      pop.hidden = true; input.blur();
    } else if (e.key === 'Escape') { pop.hidden = true; input.blur(); }
  });
  document.addEventListener('click', e => { if (!e.target.closest('#search-wrap')) { pop.hidden = true; document.getElementById('search-wrap')?.classList.remove('is-open'); } });
  pop.addEventListener('click', e => { if (e.target.closest('a')) { pop.hidden = true; input.value = ''; } });
  document.addEventListener('keydown', e => {
    if (e.key === '/' && !e.target.closest('input, textarea, select, [contenteditable]') && !app.classList.contains('is-bare')) { e.preventDefault(); input.focus(); }
  });
}

function wireNotifications() {
  const btn = document.getElementById('notif-btn');
  const pop = document.getElementById('notif-pop');
  btn.addEventListener('click', async e => {
    e.stopPropagation();
    if (!pop.hidden) { pop.hidden = true; return; }
    const items = await collectNotifications();
    pop.innerHTML = `<div class="card-head" style="padding:6px 8px 0;margin:0"><h3>Reminders</h3><a class="small" href="#/settings">Settings</a></div>` +
      (items.length ? `<div class="list">${items.map(n => `<a class="list-item" href="${n.href}" style="padding:10px 8px"><span class="list-item__icon"><i data-lucide="${n.icon}"></i></span><span class="list-item__body"><span class="list-item__title">${esc(n.title)}</span><span class="list-item__meta">${esc(n.meta)}</span></span></a>`).join('')}</div>`
        : `<div class="empty small" style="padding:18px 8px"><p>You're all caught up. Reminders appear here for due revisions, unfinished tests and today's plan.</p></div>`);
    pop.hidden = false; icons(pop);
  });
  pop.addEventListener('click', e => { if (e.target.closest('a')) pop.hidden = true; });
  document.addEventListener('click', e => { if (!e.target.closest('#notif-pop') && !e.target.closest('#notif-btn')) pop.hidden = true; });
  refreshNotifDot();
}
export async function refreshNotifDot() {
  const items = await collectNotifications();
  const dot = document.getElementById('notif-dot');
  if (dot) dot.hidden = !items.some(i => i.urgent);
}

function renderBottomNav() {
  const el = document.getElementById('bottom-nav');
  el.innerHTML = BOTTOM.map(b => `<a href="${b.href}" data-nav="${b.id}"><i data-lucide="${b.icon}"></i>${b.label}</a>`).join('');
  icons(el);
  el.querySelector('[data-nav="menu"]').addEventListener('click', e => { e.preventDefault(); toggleNav(); });
}

function highlightNav(match) {
  const id = match.route?.nav;
  document.querySelectorAll('[data-nav]').forEach(a => {
    const on = a.dataset.nav === id;
    a.classList.toggle('is-active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  app.classList.toggle('is-bare', !!match.route?.bare);
  if (app.classList.contains('is-drawer-open')) toggleNav();
}

async function boot() {
  applyUi();
  // Registered first, before the login gate, so the login page itself works offline and updates arrive.
  if ('serviceWorker' in navigator && location.protocol !== 'file:') registerServiceWorker();
  // Login gate: nothing else (database, content, routes, page modules) starts until the single
  // configured user has a valid session. The router guard below re-checks on every navigation.
  if (!isAuthenticated()) {
    const next = await showLogin();
    history.replaceState(null, '', '#' + next);
  } else if (location.hash.startsWith('#/login')) {
    history.replaceState(null, '', '#' + safeNext(new URLSearchParams(location.hash.split('?')[1] || '').get('next')));
  }
  watchSession();
  document.addEventListener('click', e => { if (e.target.closest('[data-logout]')) { e.preventDefault(); logout(); } });
  document.addEventListener('click', e => { const b = e.target.closest('[data-qact]'); if (b) { e.preventDefault(); questionAction(b); } });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if ((getUi().theme || 'system') === 'system') applyUi(); });
  try {
    await openDatabase();
  } catch (err) {
    document.getElementById('view').innerHTML = `<div class="card"><h2>Local storage is unavailable</h2><p class="muted">IndexedDB could not be opened (${esc(err.message)}). Private/incognito windows and some embedded browsers block it. Open the app in a normal browser window.</p></div>`;
    return;
  }
  await checkPinLock();
  try {
    const res = await syncContent();
    if (res.applied.length && (await getProfile())) toast(`Content updated (${res.applied.length} file${res.applied.length > 1 ? 's' : ''}). Your records are unchanged.`, 'info');
  } catch (err) {
    console.error(err);
    toast('Some bundled content could not be loaded: ' + err.message, 'warning', 7000);
  }
  addGuard(match => {
    const s = sessionState();
    if (!s.ok) { // expired, removed or tampered session: leave the app for the login page
      goToLogin({ reason: s.reason === 'expired' ? 'expired' : 'signed-out', next: match.path.startsWith('/login') ? '' : location.hash.replace(/^#/, '') });
      return new Promise(() => {}); // never resolves: nothing renders while the page reloads
    }
    if (match.path === '/login') return safeNext(match.query.next); // already logged in
    return null;
  });
  addGuard(async match => {
    const profile = await getProfile();
    if (!profile?.onboarded && !['/welcome', '/onboarding', '/about', '/backup'].includes(match.path) && !match.path.startsWith('/guide')) return '/welcome';
    return null;
  });
  onRoute(highlightNav);
  await renderSidebar();
  renderTopbar();
  renderBottomNav();
  window.addEventListener('hashchange', render);
  window.addEventListener('pv:refresh-shell', async () => { await renderSidebar(); highlightNav(parseHash()); refreshNotifDot(); });
  await render();
  if ((await getSetting('persistRequested')) !== true) requestPersistence(true);
  startReminderLoop();
}

/** Bookmark / add to revision / report buttons under any reviewed question (components.questionActions). */
async function questionAction(btn) {
  const qid = btn.closest('[data-qid]')?.dataset.qid;
  const q = qid && await db.questionBank.get(qid);
  if (!q) return;
  const act = btn.dataset.qact;
  const qb = await import('./qbank.js');
  if (act === 'bookmark') {
    const { toggleBookmark } = await import('./user-data.js');
    const on = await toggleBookmark({ type: 'question', refId: q.id, title: q.text.slice(0, 120), href: `#/question-bank?q=${encodeURIComponent(q.id)}`, examId: q.examId, meta: q.topicId || '' });
    btn.innerHTML = `<i data-lucide="${on ? 'bookmark-check' : 'bookmark'}"></i> ${on ? 'Bookmarked' : 'Bookmark'}`; icons(btn);
    toast(on ? 'Question bookmarked.' : 'Bookmark removed.', 'success', 2000);
  } else if (act === 'revise') {
    const r = await qb.addToRevision(q);
    btn.disabled = true; btn.innerHTML = '<i data-lucide="check"></i> In revision'; icons(btn);
    toast(`Added to the Revision Centre (next review ${new Date(r.dueAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}).`, 'success', 2600);
  } else if (act === 'report') {
    const reasons = Object.entries(qb.REPORT_REASONS);
    const res = await modal({
      title: 'Report a problem with this question', iconName: 'flag',
      body: `<p class="small text-2" style="margin-top:0">Your report is saved on this device and listed under Question Bank Hub → Manage, where the question can be corrected. It is not sent anywhere.</p>
        <fieldset class="stack" style="border:0;padding:0;margin:0">${reasons.map(([k, l], i) => `<label class="check"><input type="radio" name="rep" value="${k}" ${i ? '' : 'checked'}> ${esc(l)}</label>`).join('')}</fieldset>
        <div class="field mt-4"><label for="rep-d">Details (optional)</label><textarea class="textarea" id="rep-d" rows="3" placeholder="What is wrong, and what should it be?"></textarea></div>`,
      actions: [{ label: 'Cancel', value: null }, { label: 'Save report', kind: 'primary', collect: el => ({ reason: el.querySelector('input[name=rep]:checked').value, details: el.querySelector('#rep-d').value.trim() }) }],
    });
    if (res) { await qb.reportQuestion(q, res); btn.disabled = true; btn.innerHTML = '<i data-lucide="check"></i> Reported'; icons(btn); toast('Report saved. Review it in Question Bank Hub → Manage.', 'success', 3000); }
  }
}

/**
 * Service worker with an update prompt. A new deployment installs in the background; the student
 * chooses when to switch (an unfinished test is saved either way). `updateViaCache: 'none'` makes
 * the browser re-check service-worker.js and sw-precache.js on the server, not in the HTTP cache.
 */
function registerServiceWorker() {
  const sw = navigator.serviceWorker;
  let reloading = false;
  sw.addEventListener('controllerchange', () => { if (!reloading && sessionStorage.getItem('pv.sw-update') === '1') { reloading = true; sessionStorage.removeItem('pv.sw-update'); location.reload(); } });
  sw.register('service-worker.js', { updateViaCache: 'none' }).then(reg => {
    const offer = worker => {
      if (!worker || !sw.controller || document.getElementById('sw-update')) return; // first install: nothing to replace
      // On the login page nothing can be lost, so apply the new version straight away (this also
      // picks up a login that was configured after the old version was cached).
      if (document.getElementById('login')) { sessionStorage.setItem('pv.sw-update', '1'); worker.postMessage('skip-waiting'); return; }
      const bar = document.createElement('div');
      bar.id = 'sw-update'; bar.className = 'sw-update'; bar.setAttribute('role', 'status');
      bar.innerHTML = '<i data-lucide="refresh-cw"></i><span>A new version of PrepVault is available.</span><button class="btn btn-sm btn-primary" type="button">Reload</button><button class="icon-btn" type="button" aria-label="Later"><i data-lucide="x"></i></button>';
      document.body.appendChild(bar); icons(bar);
      const [reload, later] = bar.querySelectorAll('button');
      reload.addEventListener('click', () => { sessionStorage.setItem('pv.sw-update', '1'); reload.disabled = true; worker.postMessage('skip-waiting'); });
      later.addEventListener('click', () => bar.remove());
    };
    if (reg.waiting) offer(reg.waiting);
    if (document.getElementById('login')) reg.update().catch(() => { /* offline */ });
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); });
    });
    const check = () => reg.update().catch(() => { /* offline */ });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    setInterval(check, 60 * 60 * 1000);
  }).catch(e => console.warn('SW registration failed', e));
}

boot();
