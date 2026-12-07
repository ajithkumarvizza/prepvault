// Local backup and restore. A backup is a JSON file the student downloads; nothing is uploaded.
// It contains every student table plus content the student imported or edited, a SHA-256
// checksum over the payload, and the schema version. Optional encryption: AES-GCM 256 with a
// key derived from a passphrase by PBKDF2-SHA-256 (250 000 iterations).
import { db, USER_TABLES, CONTENT_TABLES, setSetting, logActivity } from './database.js';

export const FORMAT = 'prepvault-backup';
export const FORMAT_ENC = 'prepvault-backup-encrypted';
export const FORMAT_VERSION = 1;
const ITER = 250000;
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export async function sha256(text) {
  const h = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const isUserContent = r => r && (r.origin === 'user-import' || r.userEdited);

/** Collects the data to back up. */
export async function collect() {
  const tables = {};
  for (const name of USER_TABLES) tables[name] = await db.table(name).toArray();
  const content = {};
  for (const name of CONTENT_TABLES) {
    if (name === 'contentMeta') continue;
    const rows = await db.table(name).filter(isUserContent).toArray();
    if (rows.length) content[name] = rows;
  }
  return { tables, content };
}

export async function createBackup({ note = '' } = {}) {
  const payload = await collect();
  const body = JSON.stringify(payload);
  const counts = {};
  for (const [k, v] of Object.entries(payload.tables)) counts[k] = v.length;
  for (const [k, v] of Object.entries(payload.content)) counts['content:' + k] = v.length;
  const manifest = await db.contentMeta.get('manifest');
  return {
    format: FORMAT, formatVersion: FORMAT_VERSION, app: 'PrepVault', schemaVersion: db.verno,
    contentVersion: manifest?.version || null, createdAt: new Date().toISOString(), note,
    counts, checksum: { algorithm: 'SHA-256', value: await sha256(body) }, payload: body,
  };
}

async function deriveKey(passphrase, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptBackup(backup, passphrase) {
  if (!passphrase || passphrase.length < 8) throw new Error('Use a passphrase of at least 8 characters.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(backup)));
  return { format: FORMAT_ENC, formatVersion: FORMAT_VERSION, createdAt: backup.createdAt, kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITER, salt: b64(salt) }, cipher: { name: 'AES-GCM', iv: b64(iv) }, data: b64(data) };
}

export async function decryptBackup(file, passphrase) {
  const key = await deriveKey(passphrase, unb64(file.kdf.salt));
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(file.cipher.iv) }, key, unb64(file.data));
    return JSON.parse(dec.decode(plain));
  } catch { throw new Error('Wrong passphrase, or the file is damaged.'); }
}

/** Parses a backup file's text. Returns { encrypted, file } without validating content yet. */
export function parseFile(text) {
  let file;
  try { file = JSON.parse(text); } catch { throw new Error('This is not a valid backup file (not JSON).'); }
  if (file?.format === FORMAT_ENC) return { encrypted: true, file };
  if (file?.format === FORMAT) return { encrypted: false, file };
  throw new Error('This file is not a PrepVault backup.');
}

/** Full integrity check. Returns { ok, errors, warnings, data, summary }. */
export async function validate(backup) {
  const errors = [], warnings = [];
  if (backup.format !== FORMAT) errors.push('Unknown backup format.');
  if (backup.formatVersion > FORMAT_VERSION) errors.push(`Backup format ${backup.formatVersion} is newer than this app supports (${FORMAT_VERSION}). Update the app first.`);
  if (backup.schemaVersion > db.verno) errors.push(`The backup was made with database schema ${backup.schemaVersion}; this app has ${db.verno}. Update the app first.`);
  if (typeof backup.payload !== 'string') errors.push('Backup payload missing.');
  if (errors.length) return { ok: false, errors, warnings };
  const sum = await sha256(backup.payload);
  if (sum !== backup.checksum?.value) errors.push('Checksum mismatch: the file was modified or is corrupted.');
  let data;
  try { data = JSON.parse(backup.payload); } catch { errors.push('Payload is not valid JSON.'); }
  if (errors.length) return { ok: false, errors, warnings };
  const summary = [];
  for (const [group, allowed] of [['tables', USER_TABLES], ['content', CONTENT_TABLES]]) {
    for (const [name, rows] of Object.entries(data[group] || {})) {
      if (!allowed.includes(name)) { warnings.push(`Ignoring unknown table “${name}”.`); delete data[group][name]; continue; }
      if (!Array.isArray(rows)) { errors.push(`Table “${name}” is not a list.`); continue; }
      const pk = db.table(name).schema.primKey;
      const keyPath = pk.keyPath;
      const bad = pk.auto ? 0 : rows.filter(r => !r || r[keyPath] == null).length;
      if (bad) errors.push(`${bad} record(s) in “${name}” have no ${keyPath}.`);
      if (group === 'content') data[group][name] = rows.filter(isUserContent);
      summary.push({ group, name, count: rows.length });
    }
  }
  return { ok: !errors.length, errors, warnings, data, summary };
}

/**
 * Restores validated data. mode 'merge' keeps existing records and adds or updates from the
 * backup when the backup copy is newer (by updatedAt/createdAt); mode 'replace' clears the
 * student tables first, then writes the backup.
 */
export async function restore(data, mode = 'merge') {
  const all = [...Object.keys(data.tables || {}), ...Object.keys(data.content || {})];
  const tables = [...new Set(all)].map(n => db.table(n));
  let written = 0;
  await db.transaction('rw', tables, async () => {
    if (mode === 'replace') for (const name of USER_TABLES) if (data.tables?.[name]) await db.table(name).clear();
    for (const group of ['tables', 'content']) {
      for (const [name, rows] of Object.entries(data[group] || {})) {
        const t = db.table(name);
        let toPut = rows;
        if (mode === 'merge' && !t.schema.primKey.auto) {
          const kp = t.schema.primKey.keyPath;
          const existing = await t.bulkGet(rows.map(r => r[kp]));
          const stamp = r => r?.updatedAt || r?.submittedAt || r?.createdAt || 0;
          toPut = rows.filter((r, i) => !existing[i] || stamp(r) >= stamp(existing[i]));
          // results are immutable: never replace an existing result
          if (name === 'examResults') toPut = rows.filter((r, i) => !existing[i]);
        }
        if (mode === 'merge' && t.schema.primKey.auto) {
          const have = new Set((await t.toArray()).map(r => `${r.at}|${r.type}`));
          toPut = rows.filter(r => !have.has(`${r.at}|${r.type}`)).map(({ seq, ...r }) => r);
        }
        if (toPut.length) { await t.bulkPut(toPut); written += toPut.length; }
      }
    }
  });
  await logActivity('restore', { mode, written });
  return written;
}

export async function markBackedUp() { await setSetting('lastBackupAt', Date.now()); }
