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
// Why KaTuroDesk refused an item (id → { error, tries, retryAt }): shown to the teacher, tried again later.
const REFUSED_KEY = 'katuro-phone-legacy-refused-v1';
const RETRY_MS = (tries) => Math.min(6 * 3600 * 1000, 2 * 60 * 1000 * 2 ** Math.max(0, tries - 1));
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

// ── refused items (shown with their reason; the teacher may remove them) ──
const refusedAll = () => read(REFUSED_KEY, {});
function refuse(id, err, now) {
  const all = refusedAll();
  const tries = (all[id]?.tries || 0) + 1;
  write(REFUSED_KEY, { ...all, [id]: { error: err?.message || 'KaTuroDesk could not take it.', tries, retryAt: now + RETRY_MS(tries) } });
}
function settled(id) {
  const all = refusedAll();
  if (!(id in all)) return;
  delete all[id];
  write(REFUSED_KEY, all);
}
const waits = (id, now) => (refusedAll()[id]?.retryAt || 0) > now;

/** What the App 2 left that KaTuroDesk refused. → [{ id, kind: 'recording' | 'check' | 'file', label, error }] */
export async function legacyRefused() {
  const refused = refusedAll();
  const out = [];
  for (const q of read(QUEUE_KEY, [])) if (refused[`q:${q.id}`]) out.push({ id: `q:${q.id}`, kind: 'recording', label: `Scores for ${String(q.path || '').split('/').pop()}`, error: refused[`q:${q.id}`].error });
  for (const path of Object.keys(read(CHECKS_KEY, {}))) if (refused[`c:${path}`]) out.push({ id: `c:${path}`, kind: 'check', label: `Scanned sheets of ${String(path).split('/').slice(-2, -1)[0] || 'a test'}`, error: refused[`c:${path}`].error });
  const { db, files } = await waitingFiles();
  db?.close();
  for (const f of files) if (refused[`f:${f.id}`]) out.push({ id: `f:${f.id}`, kind: 'file', label: f.name || 'A file', error: refused[`f:${f.id}`].error });
  return out;
}

/** The teacher removes an older item KaTuroDesk refused (after a confirm on screen). */
export async function removeLegacy(id) {
  const [kind, ...rest] = String(id).split(':');
  const key = rest.join(':');
  if (kind === 'q') write(QUEUE_KEY, read(QUEUE_KEY, []).filter((x) => String(x.id) !== key));
  if (kind === 'c') {
    const all = read(CHECKS_KEY, {});
    delete all[key];
    write(CHECKS_KEY, all);
  }
  if (kind === 'f') {
    const { db, files } = await waitingFiles();
    try {
      const f = files.find((x) => String(x.id) === key);
      if (db && f) await inStore(db, 'outbox', 'readwrite', (st) => st.delete(f.id));
    } finally {
      db?.close();
    }
  }
  settled(id);
}

let draining = null;
/**
 * Sends what the App 2 left (recordings, scanned sheets, files), oldest first; stops at "can't reach".
 * A refused item keeps its reason (legacyRefused) and is tried again later and later. → { sent, unreachable }
 */
export function sendLegacy(client, { now = Date.now } = {}) {
  if (!draining) draining = drain(client, now()).finally(() => { draining = null; });
  return draining;
}
async function drain(client, now) {
  let sent = 0;
  const gone = (err) => OFFLINE.has(err?.code);
  for (const item of read(QUEUE_KEY, [])) {
    if (waits(`q:${item.id}`, now)) continue;
    try {
      if (item.op && item.args) await client.request(item.op, { ...item.args, id: item.id });
      else await client.request('record', { id: item.id, path: item.path, column: item.column, hps: item.hps, scores: item.scores, overwrite: Boolean(item.overwrite) });
      if (item.testPath) await client.request('testRecorded', { path: item.testPath }).catch(() => {});
      write(QUEUE_KEY, read(QUEUE_KEY, []).filter((x) => x.id !== item.id));
      settled(`q:${item.id}`);
      sent += 1;
    } catch (err) {
      if (gone(err)) return { sent, unreachable: true };
      refuse(`q:${item.id}`, err, now);
    }
  }
  for (const [path, c] of Object.entries(read(CHECKS_KEY, {}))) {
    if (!c?.unsent && !c?.keyWaiting) continue;
    if (waits(`c:${path}`, now)) continue;
    try {
      if (c.keyWaiting && Array.isArray(c.answerKey)) {
        const { answerKey: theirs } = await client.request('test', { path });
        if (!theirs) await client.request('testKey', { path, key: c.answerKey });
      }
      if (c.unsent) await client.request('testSheets', { path, sheets: c.sheets || {}, decisions: c.decisions || {} });
      const all = read(CHECKS_KEY, {});
      delete all[path];
      write(CHECKS_KEY, all);
      settled(`c:${path}`);
      sent += 1;
    } catch (err) {
      if (gone(err)) return { sent, unreachable: true };
      refuse(`c:${path}`, err, now);
    }
  }
  const { db, files } = await waitingFiles();
  try {
    for (const f of files) {
      if (waits(`f:${f.id}`, now)) continue;
      try {
        await client.upload(f.folder, f.name, f.bytes);
        await inStore(db, 'outbox', 'readwrite', (s) => s.delete(f.id));
        settled(`f:${f.id}`);
        sent += 1;
      } catch (err) {
        if (gone(err)) return { sent, unreachable: true };
        refuse(`f:${f.id}`, err, now);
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
    remove(REFUSED_KEY);
  }
  return { sent, unreachable: false };
}

/** Unlink or sign-out: everything the App 2 left is removed, sent or not (the teacher was warned). */
export async function forgetLegacy() {
  for (const key of [...LEGACY_KEYS, QUEUE_KEY, CHECKS_KEY, REFUSED_KEY]) remove(key);
  if (typeof indexedDB !== 'undefined') {
    try { indexedDB.deleteDatabase(FILES_DB); } catch { /* not there */ }
  }
  await cancelOldNotifications();
}
