/**
 * phoneData.js — everything the KaTuro App keeps on the phone for the teacher, and how to
 * clear it all at once: when the phone is unlinked, when KaTuroDesk removes the phone, and
 * on sign-out (so the next person on this phone sees nothing of the last teacher's classes).
 */
import { forgetLink } from './linkStore.js';
import { forgetPin } from './appLock.js';
import { SCAN_DATA_KEYS, queuedBatches, unsentScans } from './scanBooks.js';
import { forgetLegacy, legacyWaiting } from './legacyPhone.js';

/** What would be lost (not yet sent to KaTuroDesk). → { batches, scans, older } */
export async function unsentOnPhone() {
  const old = await legacyWaiting().catch(() => ({ recordings: 0, checks: 0, files: 0 }));
  return { batches: queuedBatches().length, scans: unsentScans(), older: old.recordings + old.checks + old.files };
}

/** Clears the link, the Record Books (learner names, keys), the scans and batches not sent, and what the App 2 left. */
export async function forgetPhoneData() {
  forgetLink();
  forgetPin();
  for (const key of SCAN_DATA_KEYS) {
    try { localStorage.removeItem(key); } catch { /* storage blocked */ }
  }
  await forgetLegacy().catch(() => {});
}
