/**
 * scoresRecorded.js — "a test's scores are in its class record": the Test Encoder says it (the KaTuro
 * App's scanned results, scanRecording.js; a Test Checker check applied on KaTuroDesk, deskStore
 * applyPendingChanges) and the Intervention Teacher listens (phase 7, interventionAuto.js).
 *   event: { testPath, recordPath, sheet, column } (paths in the KaTuro folder; sheet/column '' when not known)
 */
const listeners = new Set();

/** Called after a test's scores were recorded. → unsubscribe */
export function onScoresRecorded(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emitScoresRecorded(event) {
  for (const fn of listeners) {
    try { fn(event); } catch (err) { console.warn('A listener of recorded scores failed:', err); }
  }
}
