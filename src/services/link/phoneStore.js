/**
 * phoneStore.js — small helpers the KaTuro App's scanner (scanBooks.js) and the App 2 leftovers
 * (legacyPhone.js) share: the phone's storage, "can't reach KaTuroDesk", and the wait before a
 * refused item is tried again.
 */
export function read(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return v ?? fallback;
  } catch {
    return fallback;
  }
}
/** → false when the phone's storage is full. */
export function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
export function remove(key) {
  try { localStorage.removeItem(key); } catch { /* storage blocked */ }
}

// Same Wi-Fi only: these mean KaTuroDesk is not reachable now (try again later, nothing is wrong).
const OFFLINE = new Set(['UNREACHABLE', 'DESK_STARTING', 'CLOSED']);
export const isOffline = (err) => OFFLINE.has(err?.code);

/** The wait before a refused item is tried again: 2 min, 4, 8… at most 6 hours. */
export const retryDelay = (tries) => Math.min(6 * 3600 * 1000, 2 * 60 * 1000 * 2 ** Math.max(0, tries - 1));
/** After one more refusal: → { tries, retryAt } */
export function backoff(tries = 0, now = Date.now()) {
  const next = (tries || 0) + 1;
  return { tries: next, retryAt: now + retryDelay(next) };
}
