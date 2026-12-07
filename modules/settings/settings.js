import { db, uid, getSetting, setSetting } from '../../js/database.js';
import { html, raw, fmtDateTime } from '../../js/utils.js';
import { icon, pageHead, on, toast, confirmDialog, modal, promptDialog } from '../../js/ui.js';
import { getProfile, saveProfile, getUi, setUi, EXAM_META } from '../../js/state.js';
import { tabs, patternTable } from '../../js/components.js';
import { setPin, clearPin, hasPin, verifyPin } from '../../js/pin-lock.js';
import { currentSession, sessionHours } from '../../js/auth.js';
import { notificationPermission, requestNotificationPermission, startReminderLoop } from '../../js/notifications.js';
import { CATEGORIES } from '../analytics/cutoffs.js';

const TABS = [['profile', 'Profile'], ['appearance', 'Appearance'], ['exam', 'Examination'], ['reminders', 'Reminders'], ['security', 'Security'], ['patterns', 'Exam patterns']];

export async function render(view, { query }) {
  let tab = TABS.some(t => t[0] === query.tab) ? query.tab : 'profile';
  let patExam = query.exam || (await getProfile()).activeExam;

  async function draw() {
    const p = await getProfile();
    const ui = getUi();
    const p2 = (await db.subjects.where('examId').equals('ugc-net').toArray()).filter(s => s.paper === 'paper2' || s.id.startsWith('ugc-p2')).sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));
    const rbiCfg = await db.examConfigurations.get('rbi-grade-b');
    const tracks = rbiCfg?.tracks || [];
    const ugcTracks = (await db.examConfigurations.get('ugc-net'))?.tracks || [];
    let body = '';

    if (tab === 'profile') body = html`<form class="card stack" id="f-profile" style="max-width:760px">
      <div class="form-grid"><div class="field"><label for="s-name">Your name (stays on this device)</label><input class="input" id="s-name" value="${p.name || ''}" maxlength="40"></div>
        <div class="field"><label for="s-cat">Category (for cut-off comparison)</label><select class="select" id="s-cat">${CATEGORIES.map(c => html`<option ${c === (p.category || 'General (UR)') ? 'selected' : ''}>${c}</option>`)}</select></div></div>
      <fieldset style="border:0;padding:0"><legend class="small" style="font-weight:650;margin-bottom:6px">Examinations I'm preparing for</legend>
        ${Object.values(EXAM_META).map(m => html`<label class="check" style="margin-right:16px"><input type="checkbox" name="s-exams" value="${m.id}" ${(p.exams || []).includes(m.id) ? 'checked' : ''}> ${m.name}</label>`)}</fieldset>
      <div class="form-grid">
        <div class="field"><label for="s-p2">UGC NET Paper 2 subject</label><select class="select" id="s-p2"><option value="">Not chosen</option>${p2.map(s => html`<option value="${s.id}" ${s.id === p.ugcSubject ? 'selected' : ''}>${s.code} — ${s.name}${s.syllabusStatus === 'not-imported' ? ' (syllabus to import)' : ''}</option>`)}</select></div>
        <div class="field"><label for="s-track">RBI Grade B track</label><select class="select" id="s-track">${tracks.map(t => html`<option value="${t.id}" ${t.id === (p.rbiTrack || 'rbi-general') ? 'selected' : ''}>${t.name}${t.subjects.length ? '' : ' — configure from notification'}</option>`)}</select></div>
      </div>
      <div class="form-grid">
        <div class="field"><label for="s-date">Target exam date</label><input class="input" type="date" id="s-date" value="${p.examDate || ''}"><span class="hint">From the official notification. Leave blank if not announced.</span></div>
        <div class="field"><label for="s-hours">Study hours per day</label><input class="input" type="number" id="s-hours" min="0.5" max="14" step="0.5" value="${p.dailyHours || 3}"></div>
        <div class="field"><label for="s-level">Current level</label><select class="select" id="s-level">${[['beginner', 'Just starting'], ['intermediate', 'Covered some syllabus'], ['advanced', 'Revising / attempting mocks']].map(([v, l]) => html`<option value="${v}" ${v === p.level ? 'selected' : ''}>${l}</option>`)}</select></div>
      </div>
      <div><button class="btn btn-primary" type="submit">${icon('save')} Save profile</button></div></form>`;

    if (tab === 'appearance') body = html`<div class="card stack" style="max-width:760px">
      <div class="field"><span class="small" style="font-weight:650">Theme</span><div class="tabs mt-2">${[['system', 'System', 'monitor'], ['light', 'Light', 'sun'], ['dark', 'Dark', 'moon']].map(([v, l, ic]) => html`<button class="tab ${(ui.theme || 'system') === v ? 'is-active' : ''}" data-ui="theme" data-v="${v}">${icon(ic, 'xs')} ${l}</button>`)}</div></div>
      <div class="field"><span class="small" style="font-weight:650">Accent colour (custom theme)</span><div class="row mt-2">${[['teal', '#0f8f8a'], ['ocean', '#2f6fdb'], ['violet', '#6d4ae0'], ['emerald', '#14935a'], ['saffron', '#c7650a']].map(([v, c]) => html`<button class="btn ${(ui.accent || 'teal') === v ? 'btn-primary' : ''}" data-ui="accent" data-v="${v}" aria-pressed="${(ui.accent || 'teal') === v}"><span style="display:inline-block;width:14px;height:14px;border-radius:50%;background:${c}"></span> ${v[0].toUpperCase() + v.slice(1)}</button>`)}</div></div>
      <div class="field"><span class="small" style="font-weight:650">Density</span><div class="tabs mt-2">${[['comfortable', 'Comfortable'], ['compact', 'Compact']].map(([v, l]) => html`<button class="tab ${(ui.density || 'comfortable') === v ? 'is-active' : ''}" data-ui="density" data-v="${v}">${l}</button>`)}</div></div>
      <div class="field"><span class="small" style="font-weight:650">Motion</span><div class="tabs mt-2">${[['full', 'Animations on'], ['reduced', 'Reduced motion']].map(([v, l]) => html`<button class="tab ${(ui.motion || 'full') === v ? 'is-active' : ''}" data-ui="motion" data-v="${v}">${l}</button>`)}</div></div>
      <div class="field"><label for="s-scale" class="small" style="font-weight:650">Reading text size: <span id="s-scale-v">${Math.round((ui.readingScale || 1) * 100)}%</span></label><input type="range" id="s-scale" min="0.85" max="1.4" step="0.05" value="${ui.readingScale || 1}" style="max-width:320px"><p class="reading small mt-2">Sample: Teaching aptitude covers the levels of teaching, learner characteristics and methods of evaluation.</p></div></div>`;

    if (tab === 'exam') {
      const timerMode = await getSetting('timerMode', 'pause');
      const fs = await getSetting('fullscreenExam', true);
      const sw = await getSetting('showWarnings', true);
      body = html`<div class="card stack" style="max-width:760px">
        <fieldset style="border:0;padding:0"><legend class="small" style="font-weight:650;margin-bottom:6px">When the app is closed during a test</legend>
          <label class="check"><input type="radio" name="s-timer" value="pause" ${timerMode === 'pause' ? 'checked' : ''}> Pause the timer (practice). You can also pause manually during the test.</label>
          <label class="check mt-2"><input type="radio" name="s-timer" value="continue" ${timerMode === 'continue' ? 'checked' : ''}> Keep the timer running (strict, like the real exam). No manual pause.</label></fieldset>
        <label class="check"><input type="checkbox" id="s-fs" ${fs !== false ? 'checked' : ''}> Open tests in full screen</label>
        <label class="check"><input type="checkbox" id="s-warn" ${sw !== false ? 'checked' : ''}> Warn before the time runs out (5 minutes and 1 minute)</label>
        <p class="xs muted">Marking rules are not set here. They come from the exam pattern of each test (see Exam patterns).</p></div>`;
    }

    if (tab === 'reminders') {
      const r = await getSetting('reminders', { enabled: false, time: '19:00' });
      const perm = await notificationPermission();
      body = html`<div class="card stack" style="max-width:760px">
        <p class="small text-2">A daily reminder lists due revisions, unfinished tests and today's planned tasks. It is generated on this device. Browsers only show it while PrepVault (or its installed window) is open, so check the bell icon too.</p>
        <label class="check"><input type="checkbox" id="s-rem" ${r.enabled ? 'checked' : ''}> Daily study reminder</label>
        <div class="field" style="max-width:200px"><label for="s-remtime">Time</label><input class="input" type="time" id="s-remtime" value="${r.time || '19:00'}"></div>
        <p class="small">Notification permission: <strong>${perm}</strong> ${perm === 'default' ? html`<button class="btn btn-sm" data-act="perm">Allow notifications</button>` : ''}${perm === 'denied' ? html`<span class="xs muted">(blocked, change it in your browser's site settings)</span>` : ''}</p>
        <div><button class="btn btn-primary" data-act="save-rem">${icon('save')} Save reminder</button></div></div>`;
    }

    if (tab === 'security') {
      const pin = await hasPin();
      const ses = currentSession();
      body = html`<div class="card stack" style="max-width:760px">
        <h3 style="font-size:15.5px;display:flex;align-items:center;gap:8px">${icon('user-round')} Login</h3>
        <p class="small">Signed in as <strong>${ses?.user || ''}</strong>. This session ends <strong>${ses ? fmtDateTime(ses.expiresAt) : '—'}</strong> (sessions last ${sessionHours()} hours).</p>
        <p class="small text-2">There is exactly one login, set by the app owner with <code>node tools/set-credentials.mjs</code>; the same command changes the password or the session length and signs out every session. There is no sign-up or password recovery. Logging out keeps all your study data on this device.</p>
        <div class="row"><button class="btn" data-logout>${icon('log-out')} Log out</button></div>
      </div>
      <div class="card stack" style="max-width:760px;margin-top:14px">
        <h3 style="font-size:15.5px;display:flex;align-items:center;gap:8px">${icon('lock')} Optional PIN</h3>
        <p class="small text-2">An optional 4–8 digit PIN is asked when the app opens. It deters casual access on a shared computer. The PIN is stored as a salted PBKDF2 hash. It does not encrypt the database, so for real protection use your device's own login and encrypted backups.</p>
        <p class="small">Status: <strong>${pin ? 'PIN is set' : 'No PIN'}</strong></p>
        <div class="row">${pin ? html`<button class="btn" data-act="pin-change">${icon('key-round')} Change PIN</button><button class="btn btn-danger" data-act="pin-clear">${icon('lock-open')} Remove PIN</button><button class="btn" data-act="lock">${icon('lock')} Lock now</button>` : html`<button class="btn btn-primary" data-act="pin-set">${icon('lock')} Set a PIN</button>`}</div></div>`;
    }

    if (tab === 'patterns') {
      const pats = (await db.examConfigurations.where('examId').equals(patExam).filter(r => r.kind === 'pattern').toArray()).sort((a, b) => String(b.effectiveFrom).localeCompare(String(a.effectiveFrom)));
      const trackName = id => (patExam === 'rbi-grade-b' ? tracks : ugcTracks).find(t => t.id === id)?.name || id;
      const emptyTracks = patExam === 'rbi-grade-b' ? tracks.filter(t => !pats.some(pp => pp.trackId === t.id && !pp.archived)) : [];
      body = html`
        <div class="notice" style="margin-bottom:14px">${icon('info')}<div><p>Patterns are configuration, versioned by notification and year. Tests copy their marking from the newest active pattern that contains the subject. When a new notification changes the pattern, <strong>clone</strong> the old version, enter the new figures and the notification reference, and archive the old one. Past results keep the rules they were taken under.</p></div></div>
        <div class="row" style="margin-bottom:14px"><div class="tabs">${[['ugc-net', 'UGC NET'], ['rbi-grade-b', 'RBI Grade B']].map(([k, l]) => html`<button class="tab ${patExam === k ? 'is-active' : ''}" data-patexam="${k}">${l}</button>`)}</div><button class="btn btn-primary" data-act="pat-new">${icon('plus')} New pattern</button></div>
        ${emptyTracks.map(t => html`<div class="notice warning" style="margin-bottom:10px">${icon('alert-triangle')}<div><p><strong>${t.name}</strong> has no pattern. ${t.note || ''}</p><button class="btn btn-sm mt-2" data-act="pat-new" data-track="${t.id}">${icon('plus')} Configure from notification</button></div></div>`)}
        <div class="stack">${pats.map(pt => html`<section class="card" style="${pt.archived ? 'opacity:.65' : ''}">
          <div class="row-between" style="align-items:flex-start"><div><h3 style="font-size:15.5px">${pt.name}</h3>
            <p class="xs muted">${trackName(pt.trackId)} · effective ${pt.effectiveFrom || '?'}${pt.effectiveTo ? '–' + pt.effectiveTo : ' onwards'} · ${pt.origin === 'user' ? 'Your version' : 'Bundled'}${pt.archived ? ' · Archived' : ''}</p>
            <p class="xs muted">Notification: ${pt.notification || '—'} · Verification: ${pt.verification || '—'}</p></div>
            <div class="row" style="gap:6px"><button class="btn btn-sm" data-pat="clone" data-id="${pt.id}">${icon('copy')} Clone</button>${pt.origin === 'user' ? html`<button class="btn btn-sm" data-pat="edit" data-id="${pt.id}">${icon('pencil')} Edit</button>` : ''}<button class="btn btn-sm" data-pat="archive" data-id="${pt.id}">${icon(pt.archived ? 'archive-restore' : 'archive')} ${pt.archived ? 'Restore' : 'Archive'}</button>${pt.origin === 'user' ? html`<button class="icon-btn" data-pat="delete" data-id="${pt.id}" aria-label="Delete">${icon('trash-2')}</button>` : ''}</div></div>
          <div class="mt-2">${patternTable(pt)}</div></section>`)}</div>`;
    }

    view.innerHTML = String(html`
      ${pageHead({ title: 'Settings', subtitle: 'Preferences are saved on this device only.' })}
      <div style="margin-bottom:16px;overflow-x:auto">${tabs(TABS, tab)}</div>
      ${body}`);
  }
  const redraw = async () => { await draw(); window.lucide?.createIcons(); };
  await redraw();

  async function editPattern(base, { clone = false, trackId = null } = {}) {
    const exam = base?.examId || patExam;
    const subjects = await db.subjects.where('examId').equals(exam).toArray();
    const cfg = await db.examConfigurations.get(exam);
    const pt = base ? structuredClone(base) : { examId: exam, trackId: trackId || cfg?.tracks?.[0]?.id, name: '', notification: '', effectiveFrom: String(new Date().getFullYear()), effectiveTo: null, durationMin: 120, sectionalTiming: false, verification: 'entered-by-user-from-notification', sections: [{ id: 's1', name: '', subjectRef: subjects[0]?.id || '', questions: 50, marksPerQuestion: 1, negativeMarks: 0, timeMin: null }], unansweredMarks: 0, notes: '' };
    if (clone) { pt.name = pt.name + ' (new version)'; pt.notification = ''; pt.effectiveFrom = String(new Date().getFullYear()); pt.verification = 'entered-by-user-from-notification'; }
    const refs = [...subjects.map(s => ({ v: s.id, l: `${s.code ? s.code + ' — ' : ''}${s.name}` })), ...(exam === 'ugc-net' ? [{ v: 'ugc-p2-*', l: 'Paper 2 — the student’s chosen subject' }] : [])];
    const secRow = (s, i) => `<tr data-sec="${i}"><td><input class="input" data-f="name" value="${(s.name || '').replace(/"/g, '&quot;')}" aria-label="Section name"></td>
      <td><select class="select" data-f="subjectRef" aria-label="Subject">${refs.map(r => `<option value="${r.v}" ${r.v === s.subjectRef ? 'selected' : ''}>${r.l.replace(/</g, '&lt;')}</option>`).join('')}</select></td>
      <td><input class="input" type="number" min="1" data-f="questions" value="${s.questions}" style="width:80px" aria-label="Questions"></td>
      <td><input class="input" type="number" step="any" data-f="marksPerQuestion" value="${s.marksPerQuestion}" style="width:80px" aria-label="Marks"></td>
      <td><input class="input" type="number" step="any" min="0" data-f="negativeMarks" value="${s.negativeMarks}" style="width:80px" aria-label="Negative"></td>
      <td><input class="input" type="number" min="0" data-f="timeMin" value="${s.timeMin ?? ''}" style="width:80px" aria-label="Section minutes"></td>
      <td><button type="button" class="icon-btn" data-rm="${i}" aria-label="Remove section">✕</button></td></tr>`;
    const formHtml = String(html`<form class="stack" id="pf">
      <div class="form-grid"><div class="field"><label for="pf-name">Pattern name</label><input class="input" id="pf-name" value="${pt.name}" required autofocus></div>
        <div class="field"><label for="pf-track">Track</label><select class="select" id="pf-track">${(cfg?.tracks || []).map(t => html`<option value="${t.id}" ${t.id === pt.trackId ? 'selected' : ''}>${t.name}</option>`)}</select></div></div>
      <div class="form-grid"><div class="field"><label for="pf-notif">Official notification reference</label><input class="input" id="pf-notif" value="${pt.notification || ''}" placeholder="e.g. RBI advt. 2025 dated …" required></div>
        <div class="field"><label for="pf-from">Effective from (year)</label><input class="input" id="pf-from" value="${pt.effectiveFrom || ''}" required></div>
        <div class="field"><label for="pf-to">Effective to (optional)</label><input class="input" id="pf-to" value="${pt.effectiveTo || ''}"></div></div>
      <div class="form-grid"><div class="field"><label for="pf-dur">Total duration (minutes)</label><input class="input" type="number" id="pf-dur" value="${pt.durationMin}" min="1"></div>
        <div class="field"><label class="check" style="margin-top:26px"><input type="checkbox" id="pf-sect" ${pt.sectionalTiming ? 'checked' : ''}> Sectional timing</label></div></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Section</th><th>Subject</th><th>Qs</th><th>+Marks</th><th>−Neg</th><th>Min</th><th></th></tr></thead><tbody id="pf-secs">${raw(pt.sections.map(secRow).join(''))}</tbody></table></div>
      <button type="button" class="btn btn-sm" id="pf-add">+ Section</button>
      <div class="field"><label for="pf-notes">Notes</label><textarea class="textarea" id="pf-notes" style="min-height:60px">${pt.notes || ''}</textarea></div>
      <p class="xs" id="pf-err" style="color:var(--danger)"></p></form>`);
    let out = null;
    const readSecs = el => [...el.querySelectorAll('[data-sec]')].map((tr, i) => { const g = f => tr.querySelector(`[data-f="${f}"]`).value; return { id: pt.sections[i]?.id || 's' + (i + 1), name: g('name').trim(), subjectRef: g('subjectRef'), questions: Number(g('questions')), marksPerQuestion: Number(g('marksPerQuestion')), negativeMarks: Number(g('negativeMarks')), timeMin: g('timeMin') === '' ? null : Number(g('timeMin')) }; });
    const v = await modal({ title: base && !clone ? 'Edit pattern' : clone ? 'New version of pattern' : 'New exam pattern', wide: true, iconName: 'settings-2', body: formHtml,
      onMount: el => {
        el.querySelector('#pf-add').addEventListener('click', () => { pt.sections = readSecs(el); pt.sections.push({ id: 's' + (pt.sections.length + 1), name: '', subjectRef: refs[0]?.v || '', questions: 10, marksPerQuestion: 1, negativeMarks: 0, timeMin: null }); el.querySelector('#pf-secs').innerHTML = pt.sections.map(secRow).join(''); });
        el.querySelector('#pf-secs').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (!b) return; pt.sections = readSecs(el); pt.sections.splice(Number(b.dataset.rm), 1); el.querySelector('#pf-secs').innerHTML = pt.sections.map(secRow).join(''); });
      },
      actions: [{ label: 'Cancel', value: null }, { label: 'Save pattern', kind: 'primary', value: 'ok', validate: el => {
        const g = s => el.querySelector(s).value.trim();
        const secs = readSecs(el);
        const sect = el.querySelector('#pf-sect').checked;
        let err = '';
        if (!g('#pf-name')) err = 'Name the pattern.';
        else if (!g('#pf-notif')) err = 'Enter the notification this pattern comes from.';
        else if (!g('#pf-from')) err = 'Enter the year it takes effect.';
        else if (!secs.length) err = 'Add at least one section.';
        else if (secs.some(s => !s.name || !(s.questions > 0) || !(s.marksPerQuestion > 0) || s.negativeMarks < 0)) err = 'Each section needs a name, a question count, positive marks and non-negative penalty.';
        else if (sect && secs.some(s => !(s.timeMin > 0))) err = 'With sectional timing, every section needs minutes.';
        else if (!(Number(g('#pf-dur')) > 0)) err = 'Enter the total duration.';
        el.querySelector('#pf-err').textContent = err;
        if (err) return false;
        out = { ...(clone ? {} : base || {}), id: base && !clone ? base.id : uid('pat'), kind: 'pattern', origin: 'user', userEdited: true, examId: exam, trackId: g('#pf-track'), name: g('#pf-name'), notification: g('#pf-notif'),
          effectiveFrom: g('#pf-from'), effectiveTo: g('#pf-to') || null, durationMin: sect ? secs.reduce((a, s) => a + s.timeMin, 0) : Number(g('#pf-dur')), sectionalTiming: sect, sections: secs,
          verification: 'entered-by-user-from-notification', unansweredMarks: 0, notes: g('#pf-notes'), clonedFrom: clone ? base.id : base?.clonedFrom || null, archived: false, updatedAt: Date.now() };
        return true;
      } }] });
    if (v === 'ok' && out) { await db.examConfigurations.put(out); return out; }
    return null;
  }

  on(view, 'click', '[data-tab]', async (e, b) => { tab = b.dataset.tab; history.replaceState(null, '', `#/settings?tab=${tab}`); await redraw(); });
  on(view, 'click', '[data-patexam]', async (e, b) => { patExam = b.dataset.patexam; await redraw(); });
  on(view, 'click', '[data-ui]', async (e, b) => { setUi({ [b.dataset.ui]: b.dataset.v }); await redraw(); });
  on(view, 'click', '[data-pat]', async (e, b) => {
    const pt = await db.examConfigurations.get(b.dataset.id);
    const act = b.dataset.pat;
    if (act === 'clone' && await editPattern(pt, { clone: true })) toast('New pattern version saved', 'success');
    if (act === 'edit' && await editPattern(pt)) toast('Pattern saved', 'success');
    if (act === 'archive') { await db.examConfigurations.update(pt.id, { archived: !pt.archived, userEdited: true }); toast(pt.archived ? 'Pattern restored' : 'Pattern archived: new tests will not use it', 'success'); }
    if (act === 'delete' && await confirmDialog({ title: 'Delete this pattern?', message: 'Tests already taken keep their marking. New tests will no longer offer it.', confirmLabel: 'Delete', danger: true })) await db.examConfigurations.delete(pt.id);
    await redraw();
  });

  view.addEventListener('input', e => { if (e.target.id === 's-scale') { setUi({ readingScale: Number(e.target.value) }); view.querySelector('#s-scale-v').textContent = Math.round(e.target.value * 100) + '%'; } });
  view.addEventListener('change', async e => {
    if (e.target.name === 's-timer') { await setSetting('timerMode', e.target.value); toast('Saved', 'success', 1000); }
    if (e.target.id === 's-fs') { await setSetting('fullscreenExam', e.target.checked); toast('Saved', 'success', 1000); }
    if (e.target.id === 's-warn') { await setSetting('showWarnings', e.target.checked); toast('Saved', 'success', 1000); }
  });
  view.addEventListener('submit', async e => {
    if (e.target.id !== 'f-profile') return;
    e.preventDefault();
    const exams = [...view.querySelectorAll('input[name="s-exams"]:checked')].map(i => i.value);
    if (!exams.length) { toast('Choose at least one examination', 'warning'); return; }
    const cur = await getProfile();
    await saveProfile({ name: view.querySelector('#s-name').value.trim(), category: view.querySelector('#s-cat').value, exams, activeExam: exams.includes(cur.activeExam) ? cur.activeExam : exams[0],
      ugcSubject: view.querySelector('#s-p2').value || null, rbiTrack: view.querySelector('#s-track').value, examDate: view.querySelector('#s-date').value,
      dailyHours: Number(view.querySelector('#s-hours').value) || 3, level: view.querySelector('#s-level').value });
    window.dispatchEvent(new Event('pv:refresh-shell'));
    toast('Profile saved', 'success');
  });
  on(view, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act;
    if (act === 'pat-new' && await editPattern(null, { trackId: b.dataset.track || null })) { toast('Pattern saved', 'success'); await redraw(); }
    if (act === 'perm') { const r = await requestNotificationPermission(); toast('Permission: ' + r, r === 'granted' ? 'success' : 'warning'); await redraw(); }
    if (act === 'save-rem') { await setSetting('reminders', { enabled: view.querySelector('#s-rem').checked, time: view.querySelector('#s-remtime').value || '19:00' }); await setSetting('reminderLastShown', null); startReminderLoop(); toast('Reminder saved', 'success'); }
    if (act === 'pin-set' || act === 'pin-change') {
      if (act === 'pin-change') { const old = await promptDialog({ title: 'Current PIN', label: 'Enter your current PIN', type: 'password', confirmLabel: 'Continue' }); if (old == null) return; if (!await verifyPin(old)) { toast('Wrong PIN', 'error'); return; } }
      const a = await promptDialog({ title: 'New PIN', label: '4 to 8 digits', type: 'password' }); if (a == null) return;
      const c = await promptDialog({ title: 'Confirm PIN', label: 'Enter the same PIN again', type: 'password' }); if (c == null) return;
      if (a !== c) { toast('PINs do not match', 'warning'); return; }
      try { await setPin(a); sessionStorage.setItem('pv.unlocked', '1'); toast('PIN set', 'success'); } catch (err) { toast(err.message, 'error'); }
      await redraw();
    }
    if (act === 'pin-clear') {
      const old = await promptDialog({ title: 'Remove PIN', label: 'Enter your current PIN', type: 'password', confirmLabel: 'Remove' }); if (old == null) return;
      if (!await verifyPin(old)) { toast('Wrong PIN', 'error'); return; }
      await clearPin(); toast('PIN removed', 'success'); await redraw();
    }
    if (act === 'lock') { sessionStorage.removeItem('pv.unlocked'); location.reload(); }
  });
}
