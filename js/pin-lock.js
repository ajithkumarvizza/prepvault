// Optional local PIN. The PIN is stored only as a salted PBKDF2 hash. This deters casual access
// on a shared device; it is not encryption of the database (browsers do not offer that).
import { getSetting, setSetting } from './database.js';

const enc = new TextEncoder();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export async function hashPin(pin, saltB64) {
  const salt = saltB64 ? unb64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 150000 }, key, 256);
  return { salt: b64(salt), hash: b64(bits) };
}

export async function setPin(pin) {
  if (!/^\d{4,8}$/.test(pin)) throw new Error('PIN must be 4 to 8 digits');
  await setSetting('pin', await hashPin(pin));
}
export async function clearPin() { await setSetting('pin', null); }
export async function hasPin() { return !!(await getSetting('pin')); }
export async function verifyPin(pin) {
  const stored = await getSetting('pin');
  if (!stored) return true;
  const { hash } = await hashPin(pin, stored.salt);
  return hash === stored.hash;
}

/** Blocks app start-up with a lock screen until the correct PIN is entered. */
export async function checkPinLock() {
  if (!(await hasPin())) return;
  if (sessionStorage.getItem('pv.unlocked') === '1') return;
  await new Promise(resolve => {
    const el = document.createElement('div');
    el.className = 'exam-paused';
    el.innerHTML = `<form style="width:min(320px,100%)" autocomplete="off">
        <div class="brand-mark" style="margin:0 auto 16px;width:52px;height:52px;font-size:19px">PV</div>
        <h2 style="margin-bottom:6px">PrepVault is locked</h2>
        <p style="color:#a9b6d8;margin-bottom:16px">Enter your PIN to continue.</p>
        <input class="input" type="password" inputmode="numeric" maxlength="8" aria-label="PIN" style="text-align:center;font-size:22px;letter-spacing:.4em" autofocus>
        <p class="pin-err" style="color:#ef5a67;min-height:22px;margin:8px 0"></p>
        <button class="btn btn-primary btn-block" type="submit">Unlock</button>
      </form>`;
    document.body.appendChild(el);
    const input = el.querySelector('input');
    input.focus();
    let tries = 0;
    el.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault();
      if (await verifyPin(input.value)) { sessionStorage.setItem('pv.unlocked', '1'); el.remove(); resolve(); return; }
      tries++;
      el.querySelector('.pin-err').textContent = tries >= 5 ? 'Incorrect PIN. Wait 30 seconds before trying again.' : 'Incorrect PIN.';
      input.value = '';
      if (tries >= 5) { input.disabled = true; setTimeout(() => { input.disabled = false; tries = 0; input.focus(); }, 30000); }
    });
  });
}
