import { db, logActivity } from '../../js/database.js';
import { html, fmtDate, dayKey } from '../../js/utils.js';
import { icon, icons, pageHead, emptyState, on, toast } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';
import { dueItems, upcomingItems, recordReview, INTERVALS, scheduleItem } from '../../js/revision-engine.js';
import { questionReview } from '../../js/components.js';
import { logStudy } from '../../js/analytics-engine.js';
import { nameMaps } from '../../js/syllabus-service.js';

export async function render(view) {
  const profile = await getProfile();
  const examId = profile.activeExam;
  const names = await nameMaps();
  let due = await dueItems(examId);
  const upcoming = await upcomingItems(examId, 30);
  const all = await db.revisionSchedule.where('refType').anyOf('question', 'topic', 'bookmark').filter(r => r.examId === examId).toArray();
  const mastered = all.filter(r => r.status === 'mastered').length;
  let session = null; // { items, i, revealed, picked, startedAt }

  async function draw() {
    if (session) return drawSession();
    const byDay = new Map();
    upcoming.forEach(u => { const k = dayKey(u.dueAt); byDay.set(k, (byDay.get(k) || 0) + 1); });
    view.innerHTML = String(html`
      ${pageHead({ title: 'Smart Revision Centre', subtitle: `Spaced repetition at ${INTERVALS.join(', ')} days, adjusted by how each review goes. Wrong answers and completed topics are scheduled automatically.` })}
      <div class="grid grid-4" style="margin-bottom:16px">
        <div class="card"><div class="stat"><span class="stat__label" style="color:var(--warning)">Due now</span><span class="stat__value">${due.length}</span></div></div>
        <div class="card"><div class="stat"><span class="stat__label">Next 30 days</span><span class="stat__value">${upcoming.length}</span></div></div>
        <div class="card"><div class="stat"><span class="stat__label">In rotation</span><span class="stat__value">${all.filter(r => r.status === 'pending').length}</span></div></div>
        <div class="card"><div class="stat"><span class="stat__label" style="color:var(--success)">Mastered</span><span class="stat__value">${mastered}</span><span class="stat__meta">passed all ${INTERVALS.length} stages</span></div></div>
      </div>
      <div class="dash-grid">
        <section class="card col-7">
          <div class="card-head"><h2>${icon('list-checks')} Today's revision list</h2>${due.length ? html`<button class="btn btn-primary btn-sm" data-act="start">${icon('play')} Start session (${due.length})</button>` : ''}</div>
          ${due.length ? html`<div class="list">${due.map(r => html`<div class="list-item"><span class="list-item__icon">${icon(r.refType === 'topic' ? 'book-open' : 'help-circle')}</span><span class="list-item__body"><span class="list-item__title">${r.title}</span><span class="list-item__meta">${r.refType === 'topic' ? 'Topic' : 'Question'} · ${names.get(r.subjectId)?.name || ''} · stage ${(r.stage || 0) + 1}/${INTERVALS.length} · due ${fmtDate(r.dueAt, { day: 'numeric', month: 'short' })}${r.lapses ? ' · ' + r.lapses + ' lapse' + (r.lapses > 1 ? 's' : '') : ''}</span></span></div>`)}</div>`
            : emptyState({ iconName: 'party-popper', title: 'Nothing due today', text: all.length ? 'Come back when items fall due. Upcoming reviews are on the right.' : 'Revision items appear after you get a question wrong in a test, mark a topic completed, or add a bookmark below.' })}
        </section>
        <section class="card col-5">
          <div class="card-head"><h2>${icon('calendar-range')} Upcoming reviews</h2></div>
          ${upcoming.length ? html`<div class="list">${[...byDay.entries()].slice(0, 10).map(([d, n]) => html`<div class="list-item"><span class="list-item__icon">${icon('calendar')}</span><span class="list-item__body"><span class="list-item__title">${new Date(d + 'T00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}</span><span class="list-item__meta">${n} item${n > 1 ? 's' : ''}</span></span></div>`)}</div>` : emptyState({ iconName: 'calendar', title: 'No upcoming reviews' })}
          <hr class="divider"><button class="btn btn-sm btn-block" data-act="bookmarks">${icon('bookmark-plus')} Add bookmarked topics to revision</button>
        </section>
      </div>`);
  }

  async function drawSession() {
    const r = session.items[session.i];
    if (!r) {
      await logStudy({ examId, kind: 'revision', durationMs: Date.now() - session.startedAt });
      view.innerHTML = String(html`<div class="card" style="max-width:640px;margin:6vh auto">${emptyState({ iconName: 'check-circle-2', title: 'Session complete', text: `You reviewed ${session.items.length} item${session.items.length > 1 ? 's' : ''}. Each has been rescheduled based on your rating.`, action: '<a class="btn btn-primary" href="#/revision">Back to revision centre</a> <a class="btn" href="#/dashboard">Dashboard</a>' })}</div>`);
      icons(view); session = null; due = await dueItems(examId); return;
    }
    let body = '';
    if (r.refType === 'question') {
      const mk = await db.mistakeNotebook.get('mk-' + r.refId);
      const q = mk?.question || (await db.questionBank.get(r.refId));
      body = q ? html`<div class="q-text" style="margin-bottom:12px">${q.passage ? html`<div class="passage">${q.passage}</div>` : ''}${q.text}</div>
        ${!session.revealed ? html`<div class="options">${(q.options || []).map(o => html`<button class="option ${session.picked === o.id ? 'is-selected' : ''}" data-pick="${o.id}"><span class="option__key">${o.id}</span><span class="option__text">${o.text}</span></button>`)}</div>
          <button class="btn btn-primary mt-4" data-act="reveal">${icon('eye')} ${q.type === 'numerical' ? 'Show answer' : 'Check answer'}</button>`
        : questionReview(q, { selected: session.picked ? [session.picked] : null, status: session.picked ? (q.answer?.includes?.(session.picked) ? 'correct' : 'incorrect') : null })}` : html`<p class="muted">The question is no longer available.</p>`;
    } else {
      const mat = await db.studyMaterials.where('topicId').equals(r.refId).first();
      body = html`<h3 style="font-size:17px">${r.title}</h3>${mat ? html`<p class="text-2 mt-2">Recall the key ideas before revealing the quick-revision notes.</p>` : ''}
        ${!session.revealed ? html`<button class="btn btn-primary mt-4" data-act="reveal">${icon('eye')} Show revision notes</button>`
          : mat ? html`<ul class="prose mt-4">${(mat.revisionNotes || mat.keyPoints || []).map(x => html`<li>${x}</li>`)}</ul><a class="btn btn-sm mt-2" href="#/topic/${r.refId}" target="_blank" rel="noopener">${icon('external-link')} Open full topic</a>` : html`<p class="muted mt-4">No notes for this topic. <a href="#/topic/${r.refId}">Open the topic</a>.</p>`}`;
    }
    view.innerHTML = String(html`
      <div style="max-width:820px;margin:0 auto">
        <div class="row-between" style="margin-bottom:14px"><h1 style="font-size:20px">Revision session</h1><span class="small muted">${session.i + 1} / ${session.items.length}</span></div>
        <div class="progress" style="margin-bottom:18px"><i style="width:${(session.i / session.items.length) * 100}%"></i></div>
        <div class="card" style="padding:24px">${body}</div>
        ${session.revealed ? html`<div class="card mt-4"><p class="label" style="margin-bottom:10px">How well did you recall it?</p><div class="grid grid-3">
          <button class="btn btn-lg" data-rate="again" style="border-color:var(--danger)">${icon('x-circle')} Again<br></button>
          <button class="btn btn-lg" data-rate="hard" style="border-color:var(--warning)">${icon('minus-circle')} Hard</button>
          <button class="btn btn-lg btn-primary" data-rate="good">${icon('check-circle-2')} Good</button></div>
          <p class="xs muted mt-2">Again → back to 1 day · Hard → repeat this stage, shorter · Good → next stage (${INTERVALS.join(' → ')} days)</p></div>` : ''}
        <button class="btn btn-ghost mt-4" data-act="end">${icon('log-out')} End session</button>
      </div>`);
    icons(view);
  }

  await draw();
  on(view, 'click', '[data-act]', async (e, b) => {
    const a = b.dataset.act;
    if (a === 'start') { session = { items: due, i: 0, revealed: false, picked: null, startedAt: Date.now() }; drawSession(); }
    else if (a === 'reveal') { session.revealed = true; drawSession(); }
    else if (a === 'end') { if (session) await logStudy({ examId, kind: 'revision', durationMs: Date.now() - session.startedAt }); session = null; due = await dueItems(examId); draw(); icons(view); }
    else if (a === 'bookmarks') {
      const bms = await db.bookmarks.where('type').equals('topic').toArray();
      let n = 0;
      for (const bm of bms) { const t = await db.topics.get(bm.refId); if (t && t.examId === examId) { await scheduleItem({ refType: 'topic', refId: t.id, title: t.name, examId, subjectId: t.subjectId, topicId: t.id }); n++; } }
      toast(n ? `${n} bookmarked topic${n > 1 ? 's' : ''} scheduled (existing schedules kept)` : 'No bookmarked topics for this exam', n ? 'success' : 'info');
    }
  });
  on(view, 'click', '[data-pick]', (e, b) => { session.picked = b.dataset.pick; drawSession(); });
  on(view, 'click', '[data-rate]', async (e, b) => {
    const r = session.items[session.i];
    await recordReview(r.id, b.dataset.rate);
    await logActivity('revision', { title: r.title });
    session.i++; session.revealed = false; session.picked = null; drawSession();
  });
}
