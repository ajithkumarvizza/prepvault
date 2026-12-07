// Storage availability, quota monitoring and persistent-storage permission.
import { db, setSetting } from './database.js';

export async function storageEstimate() {
  if (!navigator.storage?.estimate) return { supported: false };
  const e = await navigator.storage.estimate();
  return { supported: true, usage: e.usage || 0, quota: e.quota || 0, details: e.usageDetails || null };
}

export async function isPersisted() {
  if (!navigator.storage?.persisted) return null;
  return navigator.storage.persisted();
}

/** Ask the browser to protect our data from automatic eviction. `silent` = do not surface errors. */
export async function requestPersistence(silent = false) {
  if (!navigator.storage?.persist) return null;
  try {
    const granted = await navigator.storage.persist();
    await setSetting('persistRequested', true);
    await setSetting('persistGranted', granted);
    return granted;
  } catch (e) {
    if (!silent) throw e;
    return null;
  }
}

/** Approximate per-table size (JSON length) — cheap enough for a few thousand records. */
export async function tableSizes() {
  const out = [];
  for (const t of db.tables) {
    let bytes = 0; let count = 0;
    await t.each(row => { count++; bytes += JSON.stringify(row).length * 2; });
    out.push({ name: t.name, count, bytes });
  }
  return out.sort((a, b) => b.bytes - a.bytes);
}
