import { html } from '../../js/utils.js';
import { icon } from '../../js/ui.js';
import { getProfile } from '../../js/state.js';

export async function render(view) {
  const profile = await getProfile();
  view.className = 'view welcome-host';
  view.style.padding = '0'; view.style.maxWidth = 'none';
  view.innerHTML = String(html`
    <section class="welcome">
      <div class="welcome__art">
        <div class="row"><div class="brand-mark">PV</div><strong style="font-family:var(--font-display);font-size:18px">PrepVault</strong></div>
        <div>
          <p class="badge" style="background:rgba(255,255,255,.1);color:#d6def3;border-color:transparent;margin-bottom:18px">${icon('lock')} Offline-first · private by design</p>
          <h1>Prepare for UGC NET and RBI Grade B with clarity.</h1>
          <p style="margin-top:14px">Study the official syllabus, practise in a realistic computer-based test, and see exactly which units and topics need work, with the reason behind every recommendation.</p>
          <div class="welcome__features">
            <div class="welcome__feature">${icon('list-tree')}<span>Syllabus-mapped study library with progress tracking</span></div>
            <div class="welcome__feature">${icon('timer')}<span>CBT simulator with palette, review marking and resume</span></div>
            <div class="welcome__feature">${icon('crosshair')}<span>Weak-area detection down to individual topics</span></div>
            <div class="welcome__feature">${icon('shield-check')}<span>Private login, no cloud. Your data stays on this device</span></div>
          </div>
        </div>
        <p class="xs" style="color:#7c89b0;margin:0">Independent study tool. Not affiliated with NTA, UGC or the Reserve Bank of India.</p>
      </div>
      <div class="welcome__panel">
        <div class="welcome__box">
          <h2 style="font-size:26px;margin-bottom:8px">${profile?.onboarded ? 'Welcome back' : 'Get started'}</h2>
          <p class="text-2">Setup takes under a minute. You choose your examination, subject and target date. You can change these later in Settings.</p>
          <div class="stack mt-6">
            <a class="btn btn-primary btn-lg btn-block" href="${profile?.onboarded ? '#/dashboard' : '#/onboarding'}">${profile?.onboarded ? 'Open dashboard' : 'Set up my preparation'} ${icon('arrow-right')}</a>
            <a class="btn btn-lg btn-block" href="#/backup?restore=1&from=welcome">${icon('upload')} Restore from a backup file</a>
            <a class="btn btn-ghost btn-block" href="#/guide">${icon('life-buoy')} Read the user guide first</a>
            <a class="btn btn-ghost btn-block" href="#/about">${icon('shield-check')} How your data is handled</a>
          </div>
          <div class="notice mt-6">${icon('info')}<div><p>Moving from another device? Devices don't share storage. Export a backup on the old device and restore it here.</p></div></div>
        </div>
      </div>
    </section>`);
  return () => { view.style.padding = ''; view.style.maxWidth = ''; view.className = 'view'; };
}
