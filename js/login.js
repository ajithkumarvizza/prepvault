// Login page for the single predefined user. Shown before the app shell boots: no page module,
// database or route is loaded until login succeeds. There is no sign-up, registration, guest
// access or password recovery: the credentials are set only by the owner (tools/set-credentials.mjs).
import { icons } from './ui.js';
import { esc } from './utils.js';
import { login, isConfigured, cryptoAvailable, throttleState, safeNext } from './auth.js';

const REASONS = {
  expired: { tone: 'warning', icon: 'clock', text: 'Your session has expired. Please log in again.' },
  'logged-out': { tone: 'success', icon: 'check-circle-2', text: 'You have been logged out. Your study data is still saved on this device.' },
  'signed-out': { tone: 'info', icon: 'info', text: 'Please log in to continue.' },
};

function parseLoginHash() {
  const h = location.hash.replace(/^#/, '') || '/dashboard';
  if (h.startsWith('/login')) {
    const q = new URLSearchParams(h.split('?')[1] || '');
    return { next: safeNext(q.get('next')), reason: q.get('reason') || '' };
  }
  // any other address (a bookmarked or typed internal URL) is remembered and restored after login
  return { next: safeNext(h), reason: '' };
}

const fmtWait = ms => { const s = Math.ceil(ms / 1000); return s >= 60 ? `${Math.ceil(s / 60)} minute${s >= 120 ? 's' : ''}` : `${s} seconds`; };

/** Renders the login page and resolves with the internal path to open once login succeeds. */
export function showLogin() {
  const { next, reason } = parseLoginHash();
  const loginHash = `#/login${next !== '/dashboard' ? '?next=' + encodeURIComponent(next) : ''}`;
  history.replaceState(null, '', loginHash);
  document.title = 'Log in · PrepVault';

  const app = document.getElementById('app');
  app.hidden = true;
  const configured = isConfigured();
  const crypto = cryptoAvailable();
  const notice = REASONS[reason];

  const root = document.createElement('main');
  root.className = 'login';
  root.id = 'login';
  root.innerHTML = `
    <section class="login__art" aria-hidden="true">
      <div class="row"><div class="brand-mark">PV</div><strong class="login__brand">PrepVault</strong></div>
      <div>
        <h2>Your UGC NET and RBI Grade B preparation, in one private place.</h2>
        <p>Syllabus, official previous-year papers, practice tests, analytics and revision. Everything stays on this device.</p>
      </div>
      <p class="xs login__foot">Independent study tool. Not affiliated with NTA, UGC or the Reserve Bank of India.</p>
    </section>
    <section class="login__panel">
      <form class="login__box" id="login-form" novalidate autocomplete="on">
        <div class="login__mobile-brand"><div class="brand-mark">PV</div><strong class="login__brand">PrepVault</strong></div>
        <h1>Log in</h1>
        <p class="text-2 login__sub">This app is restricted to its owner. Enter your username and password.</p>
        ${notice ? `<div class="notice ${notice.tone}" role="status"><i data-lucide="${notice.icon}"></i><div><p>${esc(notice.text)}</p></div></div>` : ''}
        ${!configured ? `<div class="notice danger" role="alert"><i data-lucide="key-round"></i><div><p><strong>Login has not been set up.</strong> The owner must set the username and password from the project folder: <code>node tools/set-credentials.mjs</code> for a local copy, or <code>node tools/set-credentials.mjs --github</code> for the GitHub Pages site (then redeploy). Reload this page afterwards.</p></div></div>` : ''}
        ${configured && !crypto ? `<div class="notice danger" role="alert"><i data-lucide="shield-alert"></i><div><p><strong>Secure login is unavailable here.</strong> Open the app over HTTPS or from localhost; browsers disable the required cryptography on plain HTTP.</p></div></div>` : ''}
        <div class="field">
          <label for="login-user">Username</label>
          <input class="input" id="login-user" name="username" type="text" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="64" aria-describedby="login-user-err" required>
          <p class="login__err" id="login-user-err" aria-live="polite"></p>
        </div>
        <div class="field">
          <label for="login-pass">Password</label>
          <div class="login__pass">
            <input class="input" id="login-pass" name="password" type="password" autocomplete="current-password" maxlength="256" aria-describedby="login-pass-err login-caps" required>
            <button class="icon-btn" type="button" id="login-toggle" aria-label="Show password" aria-pressed="false" aria-controls="login-pass"><i data-lucide="eye"></i></button>
          </div>
          <p class="login__hint" id="login-caps" hidden><i data-lucide="arrow-big-up"></i> Caps Lock is on</p>
          <p class="login__err" id="login-pass-err" aria-live="polite"></p>
        </div>
        <div class="notice danger login__alert" id="login-alert" role="alert" hidden><i data-lucide="alert-octagon"></i><div><p id="login-alert-text"></p></div></div>
        <button class="btn btn-primary btn-lg btn-block" type="submit" id="login-submit"><span class="login__label">Log in</span></button>
        <p class="xs muted login__privacy"><i data-lucide="lock"></i> Your password is checked on this device and never stored or sent anywhere.</p>
      </form>
    </section>`;
  document.body.appendChild(root);
  icons(root);

  const form = root.querySelector('#login-form');
  const user = root.querySelector('#login-user');
  const pass = root.querySelector('#login-pass');
  const submit = root.querySelector('#login-submit');
  const alertBox = root.querySelector('#login-alert');
  const alertText = root.querySelector('#login-alert-text');
  const userErr = root.querySelector('#login-user-err');
  const passErr = root.querySelector('#login-pass-err');
  const usable = configured && crypto;

  [user, pass, submit].forEach(el => { el.disabled = !usable; });
  if (usable) user.focus();

  // keep the address on the login page if the user presses Back/Forward while logged out
  const keepLoginHash = () => { if (!location.hash.startsWith('#/login')) history.replaceState(null, '', loginHash); };
  addEventListener('hashchange', keepLoginHash);

  const toggle = root.querySelector('#login-toggle');
  toggle.addEventListener('click', () => {
    const show = pass.type === 'password';
    pass.type = show ? 'text' : 'password';
    toggle.setAttribute('aria-pressed', String(show));
    toggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    toggle.innerHTML = `<i data-lucide="${show ? 'eye-off' : 'eye'}"></i>`;
    icons(toggle);
    pass.focus();
  });
  const caps = root.querySelector('#login-caps');
  pass.addEventListener('keyup', e => { caps.hidden = !e.getModifierState?.('CapsLock'); });

  const setFieldError = (input, el, msg) => { el.textContent = msg; input.setAttribute('aria-invalid', msg ? 'true' : 'false'); };
  const showAlert = msg => { alertText.textContent = msg; alertBox.hidden = !msg; icons(alertBox); };
  user.addEventListener('input', () => setFieldError(user, userErr, ''));
  pass.addEventListener('input', () => setFieldError(pass, passErr, ''));

  let lockTimer = null;
  const startLockCountdown = waitMs => {
    clearInterval(lockTimer);
    submit.disabled = true;
    const end = Date.now() + waitMs;
    const tick = () => {
      const left = end - Date.now();
      if (left <= 0) { clearInterval(lockTimer); submit.disabled = false; showAlert(''); return; }
      showAlert(`Too many incorrect attempts. Try again in ${fmtWait(left)}.`);
    };
    tick(); lockTimer = setInterval(tick, 1000);
  };
  if (usable && throttleState().waitMs > 0) startLockCountdown(throttleState().waitMs);

  const setBusy = busy => {
    submit.disabled = busy; user.disabled = busy; pass.disabled = busy; toggle.disabled = busy;
    submit.setAttribute('aria-busy', String(busy));
    submit.innerHTML = busy ? '<span class="spinner" aria-hidden="true"></span><span class="login__label">Checking…</span>' : '<span class="login__label">Log in</span>';
  };

  return new Promise(resolve => {
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (!usable || submit.disabled) return;
      showAlert('');
      const u = user.value.trim();
      const p = pass.value;
      setFieldError(user, userErr, u ? '' : 'Enter your username.');
      setFieldError(pass, passErr, p ? '' : 'Enter your password.');
      if (!u || !p) { (u ? pass : user).focus(); return; }
      setBusy(true);
      let res;
      try { res = await login(u, p); } catch (err) { res = { ok: false, error: 'failed', message: err.message }; }
      if (res.ok) {
        removeEventListener('hashchange', keepLoginHash);
        clearInterval(lockTimer);
        pass.value = '';
        root.remove();
        app.hidden = false;
        resolve(next);
        return;
      }
      setBusy(false);
      pass.value = '';
      pass.focus();
      if (res.error === 'locked') startLockCountdown(res.waitMs);
      else if (res.error === 'invalid') showAlert(`Incorrect username or password.${res.attemptsLeft <= 2 ? ` ${res.attemptsLeft} attempt${res.attemptsLeft === 1 ? '' : 's'} left before a short lock-out.` : ''}`);
      else if (res.error === 'empty') showAlert('Enter your username and password.');
      else showAlert(`Login could not be completed${res.message ? ': ' + res.message : ''}.`);
    });
  });
}
