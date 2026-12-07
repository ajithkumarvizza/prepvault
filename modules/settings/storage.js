import { db, USER_TABLES, getSetting, logActivity } from '../../js/database.js';
import { html, bytes, round } from '../../js/utils.js';
import { icon, pageHead, on, toast, confirmDialog, progressBar, promptDialog } from '../../js/ui.js';
import { storageEstimate, isPersisted, requestPersistence, tableSizes } from '../../js/storage.js';
import { clearProfileCache } from '../../js/state.js';
import { syncContent } from '../../js/content-loader.js';

const LABEL = {
  examAttempts: 'Test attempts', questionResponses: 'Answers given in tests', examResults: 'Results', performanceAnalytics: 'Analytics cache', weakAreas: 'Weak-area snapshots', practiceTests: 'Practice Centre tests (frozen question sets)', topicPerformance: 'Topic × level performance (derived)', difficultyPerformance: 'Level performance (derived)',
  bookmarks: 'Bookmarks', personalNotes: 'Notes', highlights: 'Highlights', mistakeNotebook: 'Mistake notebook', revisionSchedule: 'Revision schedule', studyPlanner: 'Planner tasks',
  studySessions: 'Study sessions', readingProgress: 'Reading progress', activityLog: 'Activity log', descriptiveAnswers: 'Descriptive answers', cutoffs: 'Cut-offs', appSettings: 'Settings',
  mockTests: 'Saved tests', importHistory: 'Import history', examConfigurations: 'Exam patterns', syllabus: 'Syllabus versions', subjects: 'Subjects', units: 'Units', chapters: 'Chapters', topics: 'Topics',
  studyMaterials: 'Study materials', questionBank: 'Question bank', previousYearPapers: 'Paper records', answerKeys: 'Answer keys', currentAffairs: 'Current affairs', formulas: 'Formulas', contentMeta: 'Content versions',
};

export async function render(view) {
  let sizes = null;
  async function draw() {
    const est = await storageEstimate();
    const persisted = await isPersisted();
    const last = await getSetting('lastBackupAt');
    const used = est.supported ? est.usage : null;
    const pctUsed = est.supported && est.quota ? used / est.quota * 100 : 0;
    view.innerHTML = String(html`
      ${pageHead({ title: 'Storage Management', subtitle: 'Everything is stored in this browser\'s IndexedDB on this device. Monitor space, protect the data from automatic clean-up, and remove what you no longer need.' })}
      <div class="grid grid-auto" style="margin-bottom:16px">
        <div class="card"><div class="stat"><span class="stat__label">${icon('hard-drive')} Used by PrepVault</span><span class="stat__value">${used == null ? 'Unknown' : bytes(used)}</span><span class="stat__meta">${est.supported ? `of about ${bytes(est.quota)} the browser allows (${round(pctUsed, 2)}%)` : 'This browser does not report storage usage'}</span>${est.supported ? html`<div class="mt-2">${progressBar(pctUsed, pctUsed > 80 ? 'danger' : pctUsed > 60 ? 'warning' : '')}</div>` : ''}</div></div>
        <div class="card"><div class="stat"><span class="stat__label">${icon(persisted ? 'shield-check' : 'shield')} Persistent storage</span><span class="stat__value" style="font-size:20px">${persisted == null ? 'Not supported' : persisted ? 'Granted' : 'Not granted'}</span>
          <span class="stat__meta">${persisted ? 'The browser will not delete this data to free space.' : 'Without it the browser may clear data when the disk is nearly full. Installing the app usually helps.'}</span>
          ${persisted === false ? html`<button class="btn btn-sm mt-2" data-act="persist">${icon('shield-plus')} Request persistence</button>` : ''}</div></div>
        <div class="card"><div class="stat"><span class="stat__label">${icon('archive')} Last backup</span><span class="stat__value" style="font-size:20px">${last ? new Date(last).toLocaleDateString() : 'Never'}</span><span class="stat__meta"><a href="#/backup">Backup & restore</a></span></div></div>
      </div>
      ${pctUsed > 80 ? html`<div class="notice danger" style="margin-bottom:16px">${icon('alert-octagon')}<div><p>Storage is over 80% of the browser's allowance. Back up, then delete old imported PDFs/content or the activity log.</p></div></div>` : ''}
      <section class="card"><div class="card-head"><h2>${icon('database')} Tables</h2>${sizes ? '' : html`<button class="btn btn-sm" data-act="measure">${icon('ruler')} Measure sizes</button>`}</div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Store</th><th>Kind</th><th class="num">Records</th><th class="num">Approx. size</th><th></th></tr></thead><tbody>
          ${(sizes || await Promise.all(db.tables.map(async t => ({ name: t.name, count: await t.count(), bytes: null })))).map(t => html`<tr><td>${LABEL[t.name] || t.name}<br><span class="xs muted">${t.name}</span></td><td class="small">${USER_TABLES.includes(t.name) ? 'Your data' : 'Content'}</td><td class="num">${t.count}</td><td class="num">${t.bytes == null ? '—' : bytes(t.bytes)}</td>
            <td>${['activityLog', 'performanceAnalytics', 'weakAreas', 'importHistory', 'topicPerformance', 'difficultyPerformance'].includes(t.name) && t.count ? html`<button class="btn btn-sm" data-clear="${t.name}">Clear</button>` : ''}</td></tr>`)}
        </tbody></table></div><p class="xs muted mt-2">Sizes are estimated from the JSON size of each record; the browser's own figure above includes indexes and overhead.</p></section>
      <section class="card mt-4"><div class="card-head"><h2>${icon('refresh-cw')} Bundled content</h2></div>
        <p class="small text-2">Re-apply the study content that ships with the app (syllabus, notes, practice questions, catalogue). Your own records and anything you imported or edited are never overwritten.</p>
        <button class="btn mt-2" data-act="reseed">${icon('refresh-cw')} Re-apply bundled content</button></section>
      <section class="card mt-4" style="border-color:var(--danger)"><div class="card-head"><h2 style="color:var(--danger)">${icon('trash-2')} Danger zone</h2></div>
        <div class="stack">
          <div class="row-between"><div><strong class="small">Delete test history</strong><p class="xs muted">Attempts, answers, results, analytics, mistake notebook and question revision items.</p></div><button class="btn btn-danger btn-sm" data-act="wipe-tests">Delete</button></div>
          <div class="row-between"><div><strong class="small">Erase everything</strong><p class="xs muted">Deletes the entire local database (your data and content) and restarts the app at the welcome screen.</p></div><button class="btn btn-danger btn-sm" data-act="wipe-all">Erase all data</button></div>
        </div></section>`);
  }
  const redraw = async () => { await draw(); window.lucide?.createIcons(); };
  await redraw();

  on(view, 'click', '[data-clear]', async (e, b) => {
    if (!await confirmDialog({ title: `Clear ${LABEL[b.dataset.clear]}?`, message: 'These records are derived or historical and can be safely removed.', confirmLabel: 'Clear', danger: true })) return;
    await db.table(b.dataset.clear).clear(); sizes = null; toast('Cleared', 'success', 1200); await redraw();
  });
  on(view, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act;
    if (act === 'persist') { const ok = await requestPersistence(); toast(ok ? 'Persistent storage granted' : 'The browser declined. Installing the app or bookmarking it often helps; try again later.', ok ? 'success' : 'warning', 5000); await redraw(); }
    if (act === 'measure') { b.disabled = true; sizes = await tableSizes(); await redraw(); }
    if (act === 'reseed') {
      b.disabled = true;
      await db.contentMeta.where('key').startsWith('file:').delete();
      try { const r = await syncContent(); toast(`Re-applied ${r.applied.length} content files`, 'success'); } catch (err) { toast(err.message, 'error'); }
      b.disabled = false;
    }
    if (act === 'wipe-tests') {
      if (!await confirmDialog({ title: 'Delete all test history?', message: 'Results, answers, analytics and the mistake notebook will be deleted. Notes, bookmarks, progress and settings stay. This cannot be undone without a backup.', confirmLabel: 'Delete test history', danger: true })) return;
      await db.transaction('rw', db.examAttempts, db.questionResponses, db.examResults, db.performanceAnalytics, db.weakAreas, db.mistakeNotebook, db.revisionSchedule, db.mockTests, db.practiceTests, db.topicPerformance, db.difficultyPerformance, async () => {
        for (const t of [db.examAttempts, db.questionResponses, db.examResults, db.performanceAnalytics, db.weakAreas, db.mistakeNotebook, db.mockTests, db.practiceTests, db.topicPerformance, db.difficultyPerformance]) await t.clear();
        await db.revisionSchedule.where('refType').equals('question').delete();
      });
      await logActivity('wipe-tests');
      sizes = null; toast('Test history deleted', 'success'); window.dispatchEvent(new Event('pv:refresh-shell')); await redraw();
    }
    if (act === 'wipe-all') {
      const typed = await promptDialog({ title: 'Erase all data?', label: 'Everything stored by PrepVault in this browser will be deleted. Type ERASE to confirm.', confirmLabel: 'Erase everything' });
      if (typed !== 'ERASE') { if (typed != null) toast('Not erased: you must type ERASE', 'warning'); return; }
      db.close();
      await new Promise(res => { const r = indexedDB.deleteDatabase('prepvault'); r.onsuccess = r.onerror = r.onblocked = () => res(); });
      localStorage.removeItem('pv.ui'); sessionStorage.clear(); clearProfileCache();
      location.hash = '#/welcome'; location.reload();
    }
  });
}
