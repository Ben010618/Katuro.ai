/**
 * legacyPhone.js — what the KaTuro App 2 left on a phone that was updated to the scanner (App 3).
 *
 * The App 3 has no chat, schedule, files or typed scores, but nothing the teacher made before is lost:
 *   - recordings typed and not sent yet (KaTuroDesk writes a repeat of the same id once)
 *   - bubble sheets scanned and not sent yet (KaTuroDesk's `testSheets`, merged by sheet id)
 *   - photos and files waiting in the outbox (sent with `upload`)
 * are sent to KaTuroDesk on the same Wi-Fi as before. Each is removed only once it was sent. The rest
 * of the App 2 data (cached classes, schedule, chat, kept files) is removed, and its class alerts and
 * reminders are cancelled.
 */
const QUEUE_KEY = 'katuro-score-queue-v1';
const CHECKS_KEY = 'katuro-phone-checks-v1';
const FILES_DB = 'katuro-phone-files';
const DONE_KEY = 'katuro-phone-legacy-cleared-v1';
// The App 2's other keys (learner names, schedule, chat): nothing to send, removed.
export const LEGACY_KEYS = [
  'katuro-class-cache-v1',
  'katuro-phone-schedule-v1',
  'katuro-phone-chat-v1',
  'katuro-phone-assistant-v1',
  'katuro-phone-tests-v1',
  'katuro-phone-test-copies-v1',
  'katuro-phone-calendar-v1',
  'katuro-phone-reminders-v1',
  'katuro-class-alert-v1',
];
const OFFLINE = new Set(['UNREACHABLE', 'DESK_STARTING', 'CLOSED']);

const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* full */ } };
const remove = (key) => { try { localStorage.removeItem(key); } catch { /* blocked */ } };

// ── the App 2's outbox (IndexedDB) ──
function openFiles() {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    const req = indexedDB.open(FILES_DB, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('kept')) d.createObjectStore('kept', { keyPath: 'path' });
      if (!d.objectStoreNames.contains('outbox')) d.createObjectStore('outbox', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}
function inStore(db, store, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const out = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(out?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = tx.onerror;
  });
}
async function waitingFiles() {
  const db = await openFiles();
  if (!db) return { db: null, files: [] };
  try {
    return { db, files: (await inStore(db, 'outbox', 'readonly', (s) => s.getAll())) || [] };
  } catch {
    return { db, files: [] };
  }
}

/** What the App 2 left that was not sent yet. → { recordings, checks, files } */
export async function legacyWaiting() {
  const checks = Object.values(read(CHECKS_KEY, {})).filter((c) => c && (c.unsent || c.keyWaiting)).length;
  const { db, files } = await waitingFiles();
  db?.close();
  return { recordings: read(QUEUE_KEY, []).length, checks, files: files.length };
}

/** Class alerts and reminders of the App 2 (Android notifications): cancelled once. */
async function cancelOldNotifications() {
  const cap = typeof window !== 'undefined' ? window.Capacitor : undefined;
  if (!cap?.isNativePlatform?.() || typeof cap.nativePromise !== 'function') return;
  if (cap.isPluginAvailable && !cap.isPluginAvailable('LocalNotifications')) return;
  try {
    const pending = await cap.nativePromise('LocalNotifications', 'getPending', {});
    const ids = (pending?.notifications || []).map((n) => ({ id: n.id }));
    if (ids.length) await cap.nativePromise('LocalNotifications', 'cancel', { notifications: ids });
  } catch { /* nothing to cancel */ }
}

/** Removes the App 2 data that has nothing to send (once), and cancels its notifications. */
export async function clearLegacyExtras() {
  if (read(DONE_KEY, false)) return;
  for (const key of LEGACY_KEYS) remove(key);
  await cancelOldNotifications();
  const { db } = await waitingFiles();
  if (db) {
    try { await inStore(db, 'kept', 'readwrite', (s) => s.clear()); } catch { /* nothing kept */ }
    db.close();
  }
  write(DONE_KEY, true);
}

let draining = null;
/**
 * Sends what the App 2 left (recordings, scanned sheets, files), oldest first; stops at "can't reach".
 * A refused item stays for the next try. → { sent, unreachable }
 */
export function sendLegacy(client) {
  if (!draining) draining = drain(client).finally(() => { draining = null; });
  return draining;
}
async function drain(client) {
  let sent = 0;
  const gone = (err) => OFFLINE.has(err?.code);
  for (const item of read(QUEUE_KEY, [])) {
    try {
      if (item.op && item.args) await client.request(item.op, { ...item.args, id: item.id });
      else await client.request('record', { id: item.id, path: item.path, column: item.column, hps: item.hps, scores: item.scores, overwrite: Boolean(item.overwrite) });
      if (item.testPath) await client.request('testRecorded', { path: item.testPath }).catch(() => {});
      write(QUEUE_KEY, read(QUEUE_KEY, []).filter((x) => x.id !== item.id));
      sent += 1;
    } catch (err) {
      if (gone(err)) return { sent, unreachable: true };
    }
  }
  for (const [path, c] of Object.entries(read(CHECKS_KEY, {}))) {
    if (!c?.unsent && !c?.keyWaiting) continue;
    try {
      if (c.keyWaiting && Array.isArray(c.answerKey)) {
        const { answerKey: theirs } = await client.request('test', { path });
        if (!theirs) await client.request('testKey', { path, key: c.answerKey });
      }
      if (c.unsent) await client.request('testSheets', { path, sheets: c.sheets || {}, decisions: c.decisions || {} });
      const all = read(CHECKS_KEY, {});
      delete all[path];
      write(CHECKS_KEY, all);
      sent += 1;
    } catch (err) {
      if (gone(err)) return { sent, unreachable: true };
    }
  }
  const { db, files } = await waitingFiles();
  try {
    for (const f of files) {
      try {
        await client.upload(f.folder, f.name, f.bytes);
        await inStore(db, 'outbox', 'readwrite', (s) => s.delete(f.id));
        sent += 1;
      } catch (err) {
        if (gone(err)) return { sent, unreachable: true };
      }
    }
  } finally {
    db?.close();
  }
  // All sent: the App 2's own stores go too.
  const left = await legacyWaiting();
  if (!left.recordings && !left.checks && !left.files) {
    remove(QUEUE_KEY);
    remove(CHECKS_KEY);
  }
  return { sent, unreachable: false };
}

/** Unlink or sign-out: everything the App 2 left is removed, sent or not (the teacher was warned). */
export async function forgetLegacy() {
  for (const key of [...LEGACY_KEYS, QUEUE_KEY, CHECKS_KEY]) remove(key);
  if (typeof indexedDB !== 'undefined') {
    try { indexedDB.deleteDatabase(FILES_DB); } catch { /* not there */ }
  }
  await cancelOldNotifications();
}
