// Unit tests for js/auth.js: credential verification, session validation, throttling and redirects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { deriveVerifier, safeEqual, checkSession, configFingerprint, isValidConfig, lockoutMs, safeNext } from '../js/auth.js';

const ITER = 100000; // smaller than production (600k) to keep tests fast; same algorithm
function makeConfig(username, password, extra = {}) {
  const salt = randomBytes(16);
  const verifier = pbkdf2Sync(Buffer.from(`${username}\u0000${password}`, 'utf8'), salt, ITER, 32, 'sha256').toString('base64');
  return { version: 1, iterations: ITER, salt: salt.toString('base64'), verifier, sessionHours: 12, ...extra };
}
const cfg = makeConfig('owner', 'correct horse battery');
const verify = async (u, p) => safeEqual(await deriveVerifier(u, p, cfg.salt, cfg.iterations), cfg.verifier);
const session = (over = {}, now = Date.now()) => ({ v: 1, user: 'owner', fp: configFingerprint(cfg), issuedAt: now, expiresAt: now + 12 * 3600000, ...over });

test('browser verifier matches the one written by tools/set-credentials.mjs', async () => {
  assert.equal(await deriveVerifier('owner', 'correct horse battery', cfg.salt, ITER), cfg.verifier);
});
test('correct username and password are accepted', async () => assert.equal(await verify('owner', 'correct horse battery'), true));
test('incorrect username is rejected', async () => assert.equal(await verify('0wner', 'correct horse battery'), false));
test('incorrect password is rejected', async () => assert.equal(await verify('owner', 'correct horse batterY'), false));
test('both incorrect are rejected', async () => assert.equal(await verify('admin', 'admin'), false));
test('username is exact: case, spaces and the separator cannot be abused', async () => {
  assert.equal(await verify('Owner', 'correct horse battery'), false);
  assert.equal(await verify('owner ', 'correct horse battery'), false);
  assert.equal(await verify('owner\u0000correct', 'horse battery'), false);
  assert.equal(await verify('', ''), false);
});

test('safeEqual', () => {
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
  assert.equal(safeEqual('abc', 'abcd'), false);
  assert.equal(safeEqual(undefined, 'a'), false);
});

test('valid session is accepted', () => assert.deepEqual(checkSession(session(), cfg), { ok: true, reason: 'ok' }));
test('missing session', () => assert.equal(checkSession(null, cfg).reason, 'none'));
test('expired session', () => {
  const now = Date.now();
  assert.equal(checkSession(session({ issuedAt: now - 13 * 3600000, expiresAt: now - 3600000 }), cfg, now).reason, 'expired');
});
test('session from other credentials is invalid (credential change signs everyone out)', () => {
  const other = makeConfig('owner', 'a different password');
  assert.equal(checkSession(session(), other).reason, 'invalid');
});
test('tampered sessions are invalid', () => {
  const now = Date.now();
  assert.equal(checkSession(session({ expiresAt: now + 1000 * 3600000 }), cfg, now).reason, 'invalid'); // lifetime extended
  assert.equal(checkSession(session({ issuedAt: now + 3600000 }), cfg, now).reason, 'invalid');        // issued in the future
  assert.equal(checkSession(session({ v: 99 }), cfg, now).reason, 'invalid');
  assert.equal(checkSession(session({ expiresAt: 'never' }), cfg, now).reason, 'invalid');
  assert.equal(checkSession('yes', cfg, now).reason, 'none');
});
test('no configuration means locked', () => {
  assert.equal(checkSession(session(), null).reason, 'not-configured');
  assert.equal(isValidConfig(null), false);
  assert.equal(isValidConfig({ ...cfg, iterations: 1000 }), false);
  assert.equal(isValidConfig(cfg), true);
});

test('lock-out: 5 free attempts, then 30 s doubling, capped at 15 minutes', () => {
  assert.equal(lockoutMs(4), 0);
  assert.equal(lockoutMs(5), 30000);
  assert.equal(lockoutMs(6), 60000);
  assert.equal(lockoutMs(30), 15 * 60000);
});

test('post-login redirect only allows internal app paths', () => {
  assert.equal(safeNext('/history'), '/history');
  assert.equal(safeNext('/topic/ugc-p1-t1?tab=practice'), '/topic/ugc-p1-t1?tab=practice');
  assert.equal(safeNext('//evil.example'), '/dashboard');
  assert.equal(safeNext('https://evil.example'), '/dashboard');
  assert.equal(safeNext('javascript:alert(1)'), '/dashboard');
  assert.equal(safeNext('/login?next=/x'), '/dashboard');
  assert.equal(safeNext(''), '/dashboard');
  assert.equal(safeNext(null), '/dashboard');
});
