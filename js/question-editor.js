// Modal form to create or correct a question (used by the Question Bank and the PDF import review).
import { db } from './database.js';
import { html, raw, esc, SOURCE_LABELS } from './utils.js';
import { modal } from './ui.js';
import { typeName } from './components.js';

const TYPES = ['mcq', 'multi', 'assertion-reason', 'match', 'sequence', 'numerical', 'comprehension', 'di', 'descriptive'];

/** Resolves with the edited question object (not yet saved) or null if cancelled. */
export async function editQuestion(q, { examId } = {}) {
  const exam = q.examId || examId;
  const subjects = await db.subjects.where('examId').equals(exam).toArray();
  const units = await db.units.toArray();
  const topics = await db.topics.toArray();
  const opts = [...(q.options || [])];
  while (opts.length < 4) opts.push({ id: String.fromCharCode(65 + opts.length), text: '' });
  const ans = Array.isArray(q.answer) ? q.answer : [];
  const body = String(html`
    <form id="qe" class="stack" style="color:var(--text)">
      <div class="form-grid">
        <div class="field"><label for="qe-type">Type</label><select class="select" id="qe-type">${TYPES.map(t => html`<option value="${t}" ${t === (q.type || 'mcq') ? 'selected' : ''}>${typeName(t)}</option>`)}</select></div>
        <div class="field"><label for="qe-diff">Difficulty</label><select class="select" id="qe-diff">${['easy', 'medium', 'hard'].map(d => html`<option ${d === (q.difficulty || 'medium') ? 'selected' : ''}>${d}</option>`)}</select></div>
        <div class="field"><label for="qe-src">Source type</label><select class="select" id="qe-src">${Object.entries(SOURCE_LABELS).filter(([k]) => k !== 'ai-authored' && k !== 'user').map(([k, l]) => html`<option value="${k}" ${k === (q.source?.type || q.sourceType || 'practice') ? 'selected' : ''}>${l}</option>`)}</select></div>
        <div class="field"><label for="qe-ver">Verification</label><select class="select" id="qe-ver">${['unreviewed', 'verified', 'needs-correction', 'rejected'].map(v => html`<option ${v === (q.verification || 'unreviewed') ? 'selected' : ''}>${v}</option>`)}</select></div>
      </div>
      <div class="form-grid">
        <div class="field"><label for="qe-subj">Subject</label><select class="select" id="qe-subj">${subjects.map(s => html`<option value="${s.id}" ${s.id === q.subjectId ? 'selected' : ''}>${s.code ? s.code + ' — ' : ''}${s.name}</option>`)}</select></div>
        <div class="field"><label for="qe-unit">Unit</label><select class="select" id="qe-unit"></select></div>
        <div class="field"><label for="qe-topic">Topic</label><select class="select" id="qe-topic"></select></div>
      </div>
      <div class="field"><label for="qe-passage">Passage / data (optional, shared by a set)</label><textarea class="textarea" id="qe-passage" style="min-height:70px">${q.passage || ''}</textarea></div>
      <div class="field"><label for="qe-text">Question text</label><textarea class="textarea" id="qe-text" required>${q.text || ''}</textarea></div>
      <div id="qe-opts" class="stack" style="gap:8px">${opts.map((o, i) => html`<div class="row" style="flex-wrap:nowrap"><label class="check" title="Correct answer"><input type="checkbox" class="qe-key" value="${o.id}" ${ans.includes(o.id) ? 'checked' : ''}> ${o.id}</label><input class="input qe-opt" data-id="${o.id}" value="${o.text}" placeholder="Option ${o.id}"></div>`)}</div>
      <div class="row"><button type="button" class="btn btn-sm" id="qe-add">+ Option</button><span class="xs muted">Tick the correct option(s).</span></div>
      <div class="field" id="qe-numwrap"><label for="qe-num">Numerical answer</label><div class="row" style="flex-wrap:nowrap"><input class="input" id="qe-num" value="${q.answer?.value ?? ''}" placeholder="Value"><input class="input" id="qe-tol" value="${q.answer?.tolerance ?? 0}" placeholder="Tolerance" aria-label="Tolerance"></div></div>
      <div class="field"><label for="qe-exp">Explanation</label><textarea class="textarea" id="qe-exp" style="min-height:70px">${q.explanation || ''}</textarea></div>
      <div class="form-grid"><div class="field"><label for="qe-year">Year (official papers)</label><input class="input" id="qe-year" type="number" value="${q.year || ''}"></div>
        <div class="field"><label for="qe-srcnote">Source reference</label><input class="input" id="qe-srcnote" value="${q.source?.reference || q.source?.label || ''}" placeholder="e.g. NTA paper, Q.17"></div></div>
      <p class="xs muted" id="qe-err" style="color:var(--danger)"></p>
    </form>`);
  return modal({
    title: q.id ? 'Edit question' : 'New question', wide: true, body,
    actions: [{ label: 'Cancel', value: null }, {
      label: 'Save', kind: 'primary',
      validate: el => {
        const type = el.querySelector('#qe-type').value;
        const err = el.querySelector('#qe-err');
        if (!el.querySelector('#qe-text').value.trim()) { err.textContent = 'Question text is required.'; return false; }
        if (type === 'numerical') { if (el.querySelector('#qe-num').value.trim() === '' || Number.isNaN(Number(el.querySelector('#qe-num').value))) { err.textContent = 'Enter a numerical answer.'; return false; } }
        else if (type !== 'descriptive') {
          const keys = [...el.querySelectorAll('.qe-key:checked')];
          const filled = [...el.querySelectorAll('.qe-opt')].filter(i => i.value.trim()).length;
          if (filled < 2) { err.textContent = 'At least two options are needed.'; return false; }
          if (!keys.length) { err.textContent = 'Tick the correct option.'; return false; }
          if (type !== 'multi' && keys.length > 1) { err.textContent = 'Single-answer types take one correct option (use Multiple select otherwise).'; return false; }
        }
        return true;
      },
      collect: el => {
        const type = el.querySelector('#qe-type').value;
        const options = type === 'numerical' || type === 'descriptive' ? [] : [...el.querySelectorAll('.qe-opt')].filter(i => i.value.trim()).map(i => ({ id: i.dataset.id, text: i.value.trim() }));
        const topicId = el.querySelector('#qe-topic').value || null;
        const t = topics.find(x => x.id === topicId);
        const srcType = el.querySelector('#qe-src').value;
        return {
          ...q, type, examId: exam, options,
          answer: type === 'numerical' ? { value: Number(el.querySelector('#qe-num').value), tolerance: Number(el.querySelector('#qe-tol').value) || 0 } : type === 'descriptive' ? null : [...el.querySelectorAll('.qe-key:checked')].map(c => c.value).filter(id => options.some(o => o.id === id)),
          text: el.querySelector('#qe-text').value.trim(), passage: el.querySelector('#qe-passage').value.trim() || null,
          explanation: el.querySelector('#qe-exp').value.trim(), difficulty: el.querySelector('#qe-diff').value,
          subjectId: el.querySelector('#qe-subj').value, unitId: el.querySelector('#qe-unit').value || null, chapterId: t?.chapterId || null, topicId,
          verification: el.querySelector('#qe-ver').value, year: Number(el.querySelector('#qe-year').value) || null,
          source: { ...(q.source || {}), type: srcType, label: SOURCE_LABELS[srcType], reference: el.querySelector('#qe-srcnote').value.trim() || undefined },
          sourceType: srcType, userEdited: true, updatedAt: Date.now(),
        };
      },
    }],
    onMount: el => {
      const $ = s => el.querySelector(s);
      const fillUnits = () => {
        const s = $('#qe-subj').value;
        $('#qe-unit').innerHTML = '<option value="">—</option>' + units.filter(u => u.subjectId === s).sort((a, b) => a.number - b.number).map(u => `<option value="${esc(u.id)}" ${u.id === q.unitId ? 'selected' : ''}>${u.number}. ${esc(u.name)}</option>`).join('');
        fillTopics();
      };
      const fillTopics = () => {
        const u = $('#qe-unit').value;
        $('#qe-topic').innerHTML = '<option value="">—</option>' + topics.filter(t => t.unitId === u).map(t => `<option value="${esc(t.id)}" ${t.id === q.topicId ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
      };
      const syncType = () => { const t = $('#qe-type').value; $('#qe-numwrap').hidden = t !== 'numerical'; $('#qe-opts').hidden = t === 'numerical' || t === 'descriptive'; $('#qe-add').hidden = $('#qe-opts').hidden; };
      $('#qe-subj').addEventListener('change', fillUnits); $('#qe-unit').addEventListener('change', fillTopics); $('#qe-type').addEventListener('change', syncType);
      $('#qe-add').addEventListener('click', () => {
        const n = el.querySelectorAll('.qe-opt').length; if (n >= 6) return;
        const id = String.fromCharCode(65 + n);
        $('#qe-opts').insertAdjacentHTML('beforeend', `<div class="row" style="flex-wrap:nowrap"><label class="check"><input type="checkbox" class="qe-key" value="${id}"> ${id}</label><input class="input qe-opt" data-id="${id}" placeholder="Option ${id}"></div>`);
      });
      fillUnits(); syncType();
    },
  });
}
export { raw };
