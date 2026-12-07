// Centralised authentication for the single predefined user.
//
// How it works
// - The owner sets the username and password with `node tools/set-credentials.mjs`. That writes
//   js/auth-config.js containing only: a random salt, an iteration count and a PBKDF2-SHA-256
//   verifier derived from "username \0 password". The plain username and password are stored nowhere.
// - Login derives the same verifier from what was typed and compares it in constant time. The
//   username and password are checked together, so a failure never reveals which one was wrong.
// - A successful login writes a session record (no secrets) to localStorage with an absolute expiry
//   (AUTH_CONFIG.sessionHours). The session is bound to the current credentials: changing them
//   invalidates every existing session.
//
// Security limits (also in README → "Login"): this is an access restriction for a frontend-only,
// offline app, not strong authentication. Anyone who can open the browser's developer tools on
// this device can read the source, forge a session record or read IndexedDB directly. Genuine
// protection needs verification by a trusted server or a native OS authentication layer.
import { AUTH_CONFIG } from './auth-config.js';

export const SESSION_KEY = 'pv.auth.session';
const THROTTLE_KEY = 'pv.auth.throttle';
const SESSION_VERSION = 1;
const enc = new TextEncoder();

// ---- pure helpers (unit-tested in tests/auth.test.mjs) -----------------------------------------
export const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
export const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/** PBKDF2-SHA-256 over "username \0 password". Same derivation as tools/set-credentials.mjs. */
export async function deriveVerifier(username, password, saltB64, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(`${username}\u0000${password}`), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(saltB64), iterations }, key, 256);
  return b64(bits);
}

/** Constant-time string comparison (length is not secret: both are fixed-length base64). */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Short fingerprint of the configured credentials; sessions carry it so a credential change ends them. */
export const configFingerprint = cfg => (cfg ? `${cfg.salt.slice(0, 8)}${cfg.verifier.slice(0, 8)}` : '');

export function isValidConfig(cfg) {
  return !!cfg && cfg.version === 1 && typeof cfg.salt === 'string' && typeof cfg.verifier === 'string'
    && Number.isInteger(cfg.iterations) && cfg.iterations >= 100000 && Number(cfg.sessionHours) > 0;
}

/** Validates a stored session record against the configuration and the clock. Returns a reason. */
export function checkSession(session, cfg, now = Date.now()) {
  if (!isValidConfig(cfg)) return { ok: false, reason: 'not-configured' };
  if (!session || typeof session !== 'object') return { ok: false, reason: 'none' };
  if (session.v !== SESSION_VERSION || session.fp !== configFingerprint(cfg)) return { ok: false, reason: 'invalid' };
  if (!Number.isFinite(session.issuedAt) || !Number.isFinite(session.expiresAt)) return { ok: false, reason: 'invalid' };
  if (session.issuedAt > now + 60000) return { ok: false, reason: 'invalid' }; // issued "in the future": clock tampering
  if (session.expiresAt - session.issuedAt > cfg.sessionHours * 3600000 + 1000) return { ok: false, reason: 'invalid' };
  if (now >= session.expiresAt) return { ok: false, reason: 'expired' };
  return { ok: true, reason: 'ok' };
}

/** Lock-out after repeated failures: 5 free attempts, then 30 s doubling up to 15 minutes. */
export function lockoutMs(fails) {
  return fails < 5 ? 0 : Math.min(30000 * 2 ** (fails - 5), 15 * 60000);
}

// ---- browser state -------------------------------------------------------------------------------
const read = key => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };

export const isConfigured = () => isValidConfig(AUTH_CONFIG);
export const sessionHours = () => Number(AUTH_CONFIG?.sessionHours) || 0;
export const cryptoAvailable = () => !!globalThis.crypto?.subtle;

export function sessionState(now = Date.now()) { return checkSession(read(SESSION_KEY), AUTH_CONFIG, now); }
export const isAuthenticated = () => sessionState().ok;
export function currentSession() { return isAuthenticated() ? read(SESSION_KEY) : null; }

export function throttleState(now = Date.now()) {
  const t = read(THROTTLE_KEY) || { fails: 0, until: 0 };
  return { fails: t.fails || 0, waitMs: Math.max(0, (t.until || 0) - now) };
}

/**
 * Checks the credentials and, if they match, starts a session.
 * Resolves { ok: true } or { ok: false, error: 'empty'|'locked'|'invalid'|'not-configured'|'no-crypto', waitMs }.
 */
export async function login(username, password) {
  if (!isConfigured()) return { ok: false, error: 'not-configured' };
  if (!cryptoAvailable()) return { ok: false, error: 'no-crypto' };
  if (!username || !password) return { ok: false, error: 'empty' };
  const t = throttleState();
  if (t.waitMs > 0) return { ok: false, error: 'locked', waitMs: t.waitMs };

  const derived = await deriveVerifier(username, password, AUTH_CONFIG.salt, AUTH_CONFIG.iterations);
  if (!safeEqual(derived, AUTH_CONFIG.verifier)) {
    const fails = t.fails + 1;
    const wait = lockoutMs(fails);
    localStorage.setItem(THROTTLE_KEY, JSON.stringify({ fails, until: Date.now() + wait }));
    return { ok: false, error: wait ? 'locked' : 'invalid', waitMs: wait, attemptsLeft: Math.max(0, 5 - fails) };
  }
  localStorage.removeItem(THROTTLE_KEY);
  const now = Date.now();
  localStorage.setItem(SESSION_KEY, JSON.stringify({
    v: SESSION_VERSION, user: username, fp: configFingerprint(AUTH_CONFIG),
    issuedAt: now, expiresAt: now + AUTH_CONFIG.sessionHours * 3600000,
  }));
  return { ok: true };
}

/** Ends the session only. User data in IndexedDB is never touched. */
export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
  try { sessionStorage.removeItem('pv.unlocked'); } catch { /* PIN unlock flag */ }
}

/** Internal paths that may be restored after login (never external URLs). */
export function safeNext(next) {
  const p = String(next || '');
  return /^\/[A-Za-z0-9\-_/:%.?=&]*$/.test(p) && !p.startsWith('//') && !p.startsWith('/login') ? p : '/dashboard';
}

/** Leaves the app and shows the login page in a fresh document (drops all in-memory page state). */
let leaving = false;
export function goToLogin({ reason = '', next = '' } = {}) {
  if (leaving) return; // the first caller's reason wins (the hash change below re-triggers the router guard)
  leaving = true;
  const qs = new URLSearchParams();
  if (reason) qs.set('reason', reason);
  if (next && safeNext(next) !== '/dashboard') qs.set('next', next);
  const q = qs.toString();
  location.replace(`${location.pathname}#/login${q ? '?' + q : ''}`);
  location.reload();
}

export function logout() {
  clearSession();
  goToLogin({ reason: 'logged-out' });
}

/**
 * Keeps checking the session while the app is open: on an interval, when the tab becomes visible,
 * when the page is restored from the back/forward cache and when another tab logs out.
 */
export function watchSession() {
  const check = () => {
    const s = sessionState();
    if (!s.ok) {
      const hash = location.hash.replace(/^#/, '');
      goToLogin({ reason: s.reason === 'expired' ? 'expired' : 'signed-out', next: hash.startsWith('/login') ? '' : hash });
    }
  };
  setInterval(check, 30000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  addEventListener('pageshow', e => { if (e.persisted) check(); });
  addEventListener('storage', e => { if (e.key === SESSION_KEY) check(); });
}
