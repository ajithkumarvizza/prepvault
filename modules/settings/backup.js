import { getSetting, tableCounts } from '../../js/database.js';
import { html, fmtDateTime, relTime, downloadBlob, bytes, dayKey } from '../../js/utils.js';
import { icon, pageHead, on, toast, confirmDialog, modal } from '../../js/ui.js';
import { createBackup, encryptBackup, decryptBackup, parseFile, validate, restore, markBackedUp } from '../../js/backup-manager.js';
import { clearProfileCache } from '../../js/state.js';
import { invalidateNames } from '../../js/syllabus-service.js';

export async function render(view, { query }) {
  let pending = null; // { name, size, data, summary, warnings, createdAt, note }

  async function draw() {
    const last = await getSetting('lastBackupAt');
    const counts = await tableCounts();
    const userRows = ['examResults', 'questionResponses', 'mistakeNotebook', 'personalNotes', 'bookmarks', 'readingProgress', 'revisionSchedule', 'studyPlanner'].reduce((s, k) => s + (counts[k] || 0), 0);
    view.innerHTML = String(html`
      ${pageHead({ title: 'Backup & Restore', subtitle: 'Your data lives only in this browser. Download a backup file regularly and keep it somewhere safe (a USB drive or your own cloud folder). The app never uploads it.' })}
      <div class="notice ${!last && userRows ? 'warning' : ''}" style="margin-bottom:16px">${icon(last ? 'shield-check' : 'shield-alert')}<div><p>${last ? html`Last backup: <strong>${fmtDateTime(last)}</strong> (${relTime(last)}).` : 'No backup has been made from this browser yet.'} Clearing browser data, uninstalling the browser or a private window will erase everything that is not backed up.</p></div></div>
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr));align-items:start">
        <section class="card" id="restore-anchor-export"><div class="card-head"><h2>${icon('download')} Create a backup</h2></div>
          <p class="small text-2">Includes test history and results, answers, mistakes, revision schedule, planner, notes, bookmarks, highlights, reading progress, descriptive answers, cut-offs, settings, and any content you imported or edited. Bundled study content is not included (it ships with the app).</p>
          <div class="field mt-4"><label for="bk-note">Label (optional)</label><input class="input" id="bk-note" placeholder="e.g. Before switching laptops"></div>
          <div class="mt-4"><label class="check"><input type="checkbox" id="bk-enc"> Encrypt with a passphrase (AES-256-GCM)</label></div>
          <div class="field mt-2" id="bk-passwrap" hidden><label for="bk-pass">Passphrase (min. 8 characters)</label><input class="input" id="bk-pass" type="password" autocomplete="new-password"><input class="input mt-2" id="bk-pass2" type="password" placeholder="Repeat passphrase" aria-label="Repeat passphrase" autocomplete="new-password"><span class="hint">If you forget the passphrase the backup cannot be opened. There is no recovery.</span></div>
          <div class="mt-4"><button class="btn btn-primary" data-act="export">${icon('download')} Download backup</button></div></section>
        <section class="card" id="restore"><div class="card-head"><h2>${icon('upload')} Restore from a backup</h2></div>
          <p class="small text-2">The file is checked first (format, schema version, SHA-256 checksum, record keys). Nothing changes until you confirm.</p>
          <div class="field mt-4"><label for="bk-file">Backup file (.json)</label><input class="input" type="file" id="bk-file" accept="application/json,.json"></div>
          ${pending ? html`<div class="card mt-4" style="background:var(--bg-sunken)">
            <p class="small"><strong>${pending.name}</strong> · ${bytes(pending.size)} · made ${pending.createdAt ? fmtDateTime(new Date(pending.createdAt).getTime()) : 'unknown'}${pending.note ? ' · ' + pending.note : ''}</p>
            <p class="small mt-2" style="color:var(--success)">${icon('check-circle-2', 'xs')} Integrity check passed</p>
            ${pending.warnings.map(w => html`<p class="xs" style="color:var(--warning)">${w}</p>`)}
            <div class="table-wrap mt-2"><table class="table"><tbody>${pending.summary.filter(s => s.count).map(s => html`<tr><td class="small">${s.group === 'content' ? 'Imported content: ' : ''}${s.name}</td><td class="num small">${s.count}</td></tr>`)}</tbody></table></div>
            <fieldset class="mt-4" style="border:0;padding:0"><legend class="small" style="font-weight:650">How to restore</legend>
              <label class="check"><input type="radio" name="bk-mode" value="merge" checked> Merge: keep current data, add records from the backup (newer copies win; results are never overwritten)</label>
              <label class="check mt-2"><input type="radio" name="bk-mode" value="replace"> Replace: erase current personal data, then restore the backup</label></fieldset>
            <div class="row mt-4"><button class="btn btn-primary" data-act="restore">${icon('upload')} Restore</button><button class="btn" data-act="cancel">Cancel</button></div></div>` : ''}
        </section>
      </div>`);
  }
  const redraw = async () => { await draw(); window.lucide?.createIcons(); if (query.restore === '1') view.querySelector('#restore')?.scrollIntoView({ block: 'start' }); };
  await redraw();

  view.addEventListener('change', async e => {
    if (e.target.id === 'bk-enc') view.querySelector('#bk-passwrap').hidden = !e.target.checked;
    if (e.target.id === 'bk-file' && e.target.files[0]) {
      const f = e.target.files[0];
      try {
        let { encrypted, file } = parseFile(await f.text());
        if (encrypted) {
          const pass = await modal({ title: 'Encrypted backup', iconName: 'lock', body: '<div class="field"><label for="dp">Passphrase</label><input class="input" id="dp" type="password" autofocus></div>', actions: [{ label: 'Cancel', value: null }, { label: 'Unlock', kind: 'primary', collect: el => el.querySelector('#dp').value }] });
          if (!pass) return;
          file = await decryptBackup(file, pass);
        }
        const v = await validate(file);
        if (!v.ok) { toast('Backup rejected: ' + v.errors.join(' '), 'error', 8000); pending = null; await redraw(); return; }
        pending = { name: f.name, size: f.size, data: v.data, summary: v.summary, warnings: v.warnings, createdAt: file.createdAt, note: file.note };
        await redraw();
      } catch (err) { toast(err.message, 'error', 6000); }
    }
  });
  on(view, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act;
    if (act === 'export') {
      const encOn = view.querySelector('#bk-enc').checked;
      const p1 = view.querySelector('#bk-pass').value, p2 = view.querySelector('#bk-pass2').value;
      if (encOn && p1 !== p2) { toast('Passphrases do not match', 'warning'); return; }
      b.disabled = true;
      try {
        let file = await createBackup({ note: view.querySelector('#bk-note').value.trim() });
        if (encOn) file = await encryptBackup(file, p1);
        downloadBlob(new Blob([JSON.stringify(file)], { type: 'application/json' }), `prepvault-backup-${dayKey()}${encOn ? '-encrypted' : ''}.json`);
        await markBackedUp();
        toast('Backup downloaded. Keep the file somewhere safe.', 'success', 4000);
        await redraw();
      } catch (err) { toast(err.message, 'error', 6000); }
      finally { b.disabled = false; }
    }
    if (act === 'cancel') { pending = null; await redraw(); }
    if (act === 'restore' && pending) {
      const mode = view.querySelector('input[name="bk-mode"]:checked').value;
      if (mode === 'replace' && !await confirmDialog({ title: 'Replace all personal data?', message: 'Your current test history, notes, progress and settings in this browser will be erased and replaced by the backup. Download a backup of the current data first if you might need it.', confirmLabel: 'Erase and restore', danger: true })) return;
      try {
        const n = await restore(pending.data, mode);
        clearProfileCache(); invalidateNames();
        toast(`Restored ${n} records`, 'success', 4000);
        pending = null;
        window.dispatchEvent(new Event('pv:refresh-shell'));
        await redraw();
      } catch (err) { toast('Restore failed, nothing was changed: ' + err.message, 'error', 8000); }
    }
  });
}
