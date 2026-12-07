// Interview preparation: categorised questions with answer frameworks, the student's own
// prepared answers (saved locally), a practice-round mode with a speaking timer, and
// readiness marks per question.
import { db, uid } from '../../js/database.js';
import { html, fmtClock, shuffle, relTime } from '../../js/utils.js';
import { icon, pageHead, emptyState, on, toast, sourceBadge } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';
import { toggleBookmark } from '../../js/user-data.js';

let cache = null;
async function load() {
  if (!cache) { const r = await fetch('data/content/interview.json'); cache = r.ok ? (await r.json()).categories : []; }
  return cache;
}
const noteId = qid => `int-note-${qid}`;
const STATUS = { new: ['', 'Not prepared'], drafted: ['warning', 'Answer drafted'], confident: ['success', 'Confident'] };

export async function render(view, { query }) {
  const profile = await getProfile();
  let cats = [];
  try { cats = await load(); } catch { cats = []; }
  let examId = query.exam || profile.activeExam;
  let catId = query.cat || null;
  let practice = null; // { queue, i, startedAt }
  let tick = null;

  async function notes() {
    const ns = await db.personalNotes.where('refType').equals('interview').toArray();
    return new Map(ns.map(n => [n.refId, n]));
  }

  async function draw() {
    clearInterval(tick);
    const mine = cats.filter(c => c.examId === examId);
    const ns = await notes();
    if (practice) return drawPractice(ns);
    const cat = mine.find(c => c.id === catId);
    const all = mine.flatMap(c => c.questions);
    const confident = all.filter(q => ns.get(q.id)?.status === 'confident').length;
    view.innerHTML = String(html`
      ${pageHead({ title: 'Interview Preparation', subtitle: examId === 'rbi-grade-b' ? 'RBI Grade B interview (Phase 3): common question areas with answer frameworks. Draft your own answers and rehearse them aloud against a timer.' : 'UGC NET has no interview, but JRF holders face PhD admission interviews and Assistant Professor candidates face selection interviews. Prepare for those here.',
        actions: String(html`<button class="btn btn-primary" data-act="practice" ${all.length ? '' : 'disabled'}>${icon('mic')} Practice round (5 random)</button>`) })}
      <div class="row" style="margin-bottom:14px"><div class="tabs">${[['rbi-grade-b', 'RBI Grade B'], ['ugc-net', 'UGC NET (PhD / faculty)']].map(([k, l]) => html`<button class="tab ${examId === k ? 'is-active' : ''}" data-exam="${k}">${l}</button>`)}</div>
        <span class="small text-2">${confident} of ${all.length} questions marked confident</span></div>
      <div class="notice" style="margin-bottom:14px">${icon('sparkles')}<div><p>Questions and frameworks are AI-authored guidance, pending expert review. They are typical question areas, not questions from actual interviews. Your own answers matter more than any template.</p></div></div>
      ${!cats.length ? html`<div class="card">${emptyState({ iconName: 'file-x', title: 'Interview content could not be loaded' })}</div>` : ''}
      <div class="grid" style="grid-template-columns:minmax(220px,280px) 1fr;align-items:start" id="iv-grid">
        <nav class="card" style="padding:8px" aria-label="Categories"><div class="list">${mine.map(c => { const ok = c.questions.filter(q => ns.get(q.id)?.status === 'confident').length; return html`<a class="list-item" href="#/interview?cat=${c.id}&exam=${examId}" data-cat="${c.id}" style="${c.id === catId ? 'background:var(--bg-hover);border-radius:10px' : ''}"><span class="list-item__body"><span class="list-item__title">${c.name}</span><span class="list-item__meta">${ok}/${c.questions.length} confident</span></span></a>`; })}</div></nav>
        <div class="stack">${!cat ? html`<div class="card">${emptyState({ iconName: 'messages-square', title: 'Choose a category', text: 'Each question has why it is asked, an answer framework, pitfalls and a space for your own answer.' })}</div>`
          : cat.questions.map(q => { const n = ns.get(q.id); const [tone, lab] = STATUS[n?.status || 'new']; return html`
          <article class="card" id="q-${q.id}"><div class="row-between" style="align-items:flex-start"><h3 style="font-size:15.5px">${q.question}</h3><span class="badge ${tone ? 'badge-' + tone : ''}">${lab}</span></div>
            <p class="small text-2 mt-2"><strong>Why it's asked:</strong> ${q.whyAsked}</p>
            <div class="grid mt-2" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px">
              <div><strong class="small">Answer framework</strong><ul class="small" style="padding-left:18px;margin-top:4px">${q.answerFramework.map(x => html`<li>${x}</li>`)}</ul></div>
              <div><strong class="small">Pitfalls</strong><ul class="small" style="padding-left:18px;margin-top:4px">${(q.pitfalls || []).map(x => html`<li>${x}</li>`)}</ul></div></div>
            <div class="field mt-4"><label for="ans-${q.id}" class="small">Your answer (bullet points work best)</label><textarea class="textarea" id="ans-${q.id}" data-ans="${q.id}" style="min-height:90px">${n?.body || ''}</textarea></div>
            <div class="row mt-2"><button class="btn btn-sm" data-save="${q.id}">${icon('save')} Save</button><button class="btn btn-sm ${n?.status === 'confident' ? 'btn-primary' : ''}" data-conf="${q.id}">${icon('badge-check')} ${n?.status === 'confident' ? 'Confident' : 'Mark confident'}</button><button class="icon-btn" data-bm="${q.id}" aria-label="Bookmark">${icon('bookmark')}</button>
              <span class="grow"></span>${q.source ? sourceBadge(q.source) : ''}${n ? html`<span class="xs muted">saved ${relTime(n.updatedAt)}</span>` : ''}</div>
          </article>`; })}</div>
      </div>`);
    if (matchMedia('(max-width: 900px)').matches) view.querySelector('#iv-grid').style.gridTemplateColumns = '1fr';
  }

  function drawPractice(ns) {
    const q = practice.queue[practice.i];
    const n = ns.get(q.id);
    view.innerHTML = String(html`
      ${pageHead({ title: 'Practice round', subtitle: `Question ${practice.i + 1} of ${practice.queue.length}. Answer aloud as if facing the board; aim for 60–120 seconds.`, crumbs: [{ label: 'Interview preparation', href: '#/interview' }, { label: 'Practice' }] })}
      <section class="card" style="max-width:760px;margin:0 auto;text-align:center;padding:32px">
        <p class="xs muted">${q.cat}</p>
        <h2 style="font-size:22px;margin:10px 0 18px">${q.question}</h2>
        <div class="badge" id="iv-clock" style="font-size:18px;padding:8px 16px">${icon('mic')} <span>0:00</span></div>
        <div class="row mt-4" style="justify-content:center"><button class="btn" data-act="reveal">${icon('eye')} Show framework${n?.body ? ' & my answer' : ''}</button><button class="btn btn-primary" data-act="next">${practice.i + 1 < practice.queue.length ? 'Next question' : 'Finish'} ${icon('arrow-right')}</button><button class="btn btn-ghost" data-act="stop">End</button></div>
        <div id="iv-reveal" hidden style="text-align:left;margin-top:20px"><ul class="small" style="padding-left:18px">${q.answerFramework.map(x => html`<li>${x}</li>`)}</ul>${n?.body ? html`<div class="card mt-2" style="background:var(--bg-sunken);white-space:pre-line">${n.body}</div>` : ''}</div>
      </section>`);
    practice.startedAt = Date.now();
    tick = setInterval(() => { const s = view.querySelector('#iv-clock span'); if (!s) return clearInterval(tick); const ms = Date.now() - practice.startedAt; s.textContent = fmtClock(ms); s.parentElement.className = 'badge ' + (ms > 150000 ? 'badge-danger' : ms > 120000 ? 'badge-warning' : ''); }, 500);
  }

  async function saveAns(qid, patch = {}) {
    const q = cats.flatMap(c => c.questions.map(x => ({ ...x, cat: c }))).find(x => x.id === qid);
    const prev = await db.personalNotes.get(noteId(qid));
    const ta = view.querySelector(`[data-ans="${CSS.escape(qid)}"]`);
    const body = ta ? ta.value : prev?.body || '';
    const status = patch.status || prev?.status || (body.trim() ? 'drafted' : 'new');
    await db.personalNotes.put({ ...(prev || {}), id: noteId(qid), refType: 'interview', refId: qid, title: 'Interview: ' + q.question, body, status, examId: q.cat.examId, href: `#/interview?cat=${q.cat.id}&exam=${q.cat.examId}`, tags: ['interview'], createdAt: prev?.createdAt || Date.now(), updatedAt: Date.now() });
  }

  const redraw = async () => { await draw(); window.lucide?.createIcons(); };
  await draw();
  on(view, 'click', '[data-exam]', async (e, b) => { examId = b.dataset.exam; catId = null; await redraw(); });
  on(view, 'click', '[data-cat]', async (e, a) => { e.preventDefault(); catId = a.dataset.cat; history.replaceState(null, '', a.getAttribute('href')); await redraw(); });
  on(view, 'click', '[data-save]', async (e, b) => { await saveAns(b.dataset.save); toast('Answer saved', 'success', 1200); await redraw(); });
  on(view, 'click', '[data-conf]', async (e, b) => { const prev = await db.personalNotes.get(noteId(b.dataset.conf)); await saveAns(b.dataset.conf, { status: prev?.status === 'confident' ? 'drafted' : 'confident' }); await redraw(); });
  on(view, 'click', '[data-bm]', async (e, b) => {
    const q = cats.flatMap(c => c.questions.map(x => ({ ...x, cat: c }))).find(x => x.id === b.dataset.bm);
    const onNow = await toggleBookmark({ type: 'interview', refId: q.id, title: q.question, href: `#/interview?cat=${q.cat.id}&exam=${q.cat.examId}`, examId: q.cat.examId });
    toast(onNow ? 'Bookmarked' : 'Bookmark removed', 'success', 1200);
  });
  on(view, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act;
    if (act === 'practice') {
      const pool = cats.filter(c => c.examId === examId).flatMap(c => c.questions.map(q => ({ ...q, cat: c.name })));
      practice = { queue: shuffle(pool).slice(0, 5), i: 0 }; await redraw();
    }
    if (act === 'reveal') view.querySelector('#iv-reveal').hidden = false;
    if (act === 'next') { practice.i++; if (practice.i >= practice.queue.length) { practice = null; toast('Practice round complete', 'success'); } await redraw(); }
    if (act === 'stop') { practice = null; await redraw(); }
  });
  return () => clearInterval(tick);
}
