import { db } from '../../js/database.js';
import { html, fmtDate } from '../../js/utils.js';
import { icon, pageHead } from '../../js/ui.js';

export async function render(view) {
  const manifest = await db.contentMeta.get('manifest');
  const li = (ic, t, d) => html`<li class="list-item" style="align-items:flex-start"><span class="list-item__icon">${icon(ic)}</span><span class="list-item__body"><span class="list-item__title">${t}</span><span class="list-item__meta">${d}</span></span></li>`;
  view.innerHTML = String(html`
    ${pageHead({ title: 'About & Privacy', subtitle: 'PrepVault: an offline-first preparation workspace for UGC NET and RBI Grade B.' })}
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr));align-items:start">
      <section class="card"><div class="card-head"><h2>${icon('shield-check')} Privacy</h2></div>
        <ul class="list">
          ${li('hard-drive', 'Everything stays on this device', 'Test history, answers, notes, bookmarks, progress, uploaded documents and settings are stored in this browser’s IndexedDB. There is no server, account or cloud database.')}
          ${li('wifi-off', 'Nothing is transmitted', 'The app makes no network requests with your data. It contains no analytics, advertising or tracking scripts, and all fonts and libraries are bundled locally. A Content-Security-Policy restricts scripts to the app itself.')}
          ${li('key-round', 'Single-user login, no sign-up', 'Only the one user configured by the owner can log in. There is no registration, guest access or online account; the password is checked on this device against a salted PBKDF2 hash and is never stored or sent. This is an access restriction, not strong security: someone with developer-tools access to this browser can bypass it or read the local database. An optional PIN (Settings) adds a second prompt.')}
          ${li('file-lock-2', 'Backups are yours', 'Backups are files you download. You can encrypt them with a passphrase (AES-256-GCM, PBKDF2 key derivation). Where you keep them is up to you.')}
          ${li('external-link', 'Links you open', 'Source links (NTA, RBI, newspapers) open in your browser like any website. The app itself sends nothing to them.')}
        </ul></section>
      <section class="card"><div class="card-head"><h2>${icon('badge-check')} Content integrity</h2></div>
        <ul class="list">
          ${li('archive', 'No fabricated papers', 'Bundled previous-year papers are official UGC NET Bureau papers (June 2009 – July 2018), each with its source link. Answers come only from official keys; where no key exists the app says “Answer not officially verified” and does not grade. NTA-era and RBI Grade B papers are not publicly archived, and the library says so.')}
          ${li('tags', 'Every question shows its source', 'Official original, official with verified key, memory-based, practice, or AI-generated. Trend statistics use only verified official questions.')}
          ${li('sparkles', 'AI-written material is labelled', 'Bundled notes, practice questions, formulas, descriptive prompts and interview guidance were drafted with AI from the official syllabi and are marked pending expert review. Explanations, topic tags and suggested answers on previous-year questions were also drafted with AI and are labelled so. Verify important facts with standard textbooks and official sources.')}
          ${li('bar-chart-3', 'No fake analytics', 'Dashboards and analysis use only results you have recorded. Weak areas need at least 5 graded answers before a label is given.')}
          ${li('calendar-clock', 'Patterns are versioned', 'Exam patterns are stored as configuration tied to a notification and year (Settings → Exam patterns), so a new notification means a new version, not a code change.')}
        </ul></section>
      <section class="card"><div class="card-head"><h2>${icon('info')} Version</h2></div>
        <table class="table"><tbody>
          <tr><td class="text-2">Content version</td><td>${manifest?.version || '—'}</td></tr>
          <tr><td class="text-2">Database schema</td><td>v${db.verno}</td></tr>
          <tr><td class="text-2">Content last checked</td><td>${manifest?.checkedAt ? fmtDate(manifest.checkedAt) : '—'}</td></tr>
          <tr><td class="text-2">Works offline</td><td>${'serviceWorker' in navigator ? 'Yes, after the first visit' : 'Service workers unavailable in this browser'}</td></tr>
        </tbody></table>
        <p class="xs muted mt-2">Open-source components bundled: Dexie.js (Apache-2.0), Chart.js (MIT), PDF.js (Apache-2.0), Lucide icons (ISC), Inter and Plus Jakarta Sans and JetBrains Mono fonts (OFL).</p></section>
      <section class="card"><div class="card-head"><h2>${icon('smartphone')} Mobile app plan</h2></div>
        <p class="small text-2">Today you can install PrepVault as a Progressive Web App (browser menu → Install / Add to Home screen) and use it offline.</p>
        <p class="small text-2 mt-2">The code is organised so that a native Android/iOS app can later be packaged with <strong>Capacitor</strong>: the UI and engines are plain ES modules, and all storage goes through one data layer (<code>js/database.js</code>). That layer can be swapped for <strong>SQLite</strong> (via a Capacitor SQLite plugin) for larger question banks and file-system access, with a one-off migration using the same backup format. Data would still stay on the device.</p></section>
    </div>`);
}
