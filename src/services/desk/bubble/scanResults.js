/**
 * scanResults.js — the results a phone scanned and reviewed (KaTuro App 3, numbered-workflow phase 5).
 * Pure code.
 *
 * The phone sends each reviewed batch once the teacher taps Send (request `scanResults`). Its sheets go
 * into the test's KaTuro check.json, as before, so the Test Checker sees them. The batch itself is kept in
 *   5. Checked Papers/<test name>/KaTuro scan results.json
 * with the test name of phase 4 ("Grade 10 Dao - Quiz 1"; a test made before 1.35: "<class> - <title>").
 *
 * Nothing is recorded into the class record here. Phase 6 (the Test Encoder) takes the batches whose
 * recordedAt is null (pendingScanResults) and sets recordedAt once it has recorded them.
 *
 * A batch has the id the phone gave it when the teacher tapped Send. The phone keeps it while it waits for
 * the same Wi-Fi and sends it again after a failed try. The same id twice is kept once, so a retry never
 * doubles a result.
 *
 * File: { version: 1, test: { path, title, className, recordPath, column, columnLabel, items },
 *         uploads: [{ uploadId, receivedAt, scannedAt, device, results: [{ n, name, lrn, score, sheet }],
 *                     absent: [{ n, name, lrn }], notInRecord: [{ n, name, lrn, score, sheet }],
 *                     unread, skipped, recordedAt: null }],
 *         updatedAt }
 */
import { CHECKED_DIR } from '../katuroFolders.js';
import { SHEETS_ROOT, testName } from './quiz.js';

export const RESULTS_FILE = 'KaTuro scan results.json';
const MAX_UPLOADS = 200;

const text = (x, max = 120) => [...String(x ?? '')].map((c) => (c.charCodeAt(0) < 32 ? ' ' : c)).join('').trim().slice(0, max);

/**
 * The test's name in 5. Checked Papers: its Test BubbleSheets folder's name (phase 4). For a test made
 * before 1.35 it is "<class> - <title>".
 */
export function checkedNameOf(quizPath, quiz = {}) {
  const parts = String(quizPath || '').replace(/\\/g, '/').split('/');
  const folder = parts.slice(0, -1).join('/');
  if (folder.toLowerCase().startsWith(`${SHEETS_ROOT.toLowerCase()}/`)) return parts[parts.length - 2];
  if (text(quiz.testName)) return testName({}, quiz.testName);
  return testName({}, [text(quiz.className || quiz.section), text(quiz.title) || 'Test'].filter(Boolean).join(' - '));
}

/** "5. Checked Papers/Grade 10 Dao - Quiz 1" */
export const checkedFolderOf = (quizPath, quiz) => `${CHECKED_DIR}/${checkedNameOf(quizPath, quiz)}`;
export const resultsPathOf = (quizPath, quiz) => `${checkedFolderOf(quizPath, quiz)}/${RESULTS_FILE}`;

/** A saved results file (text) → the file, or a new one for this test. */
export function parseScanResults(raw, quizPath = '', quiz = {}) {
  const file = (() => { try { return raw ? JSON.parse(raw) : null; } catch { return null; } })();
  const fresh = {
    version: 1,
    test: {
      path: quizPath,
      title: quiz.title || '',
      className: quiz.className || quiz.section || '',
      recordPath: quiz.recordPath || null,
      column: quiz.column || null,
      columnLabel: quiz.columnLabel || null,
      items: quiz.items || 0,
    },
    uploads: [],
    updatedAt: null,
  };
  if (!file || typeof file !== 'object' || !Array.isArray(file.uploads)) return fresh;
  return { ...fresh, ...file, test: { ...fresh.test, ...(file.test || {}) }, uploads: file.uploads.filter((u) => u && typeof u.uploadId === 'string') };
}

/**
 * A batch from the phone, checked against the test (learner numbers of its quiz, scores 0 to its items).
 * → { upload } or { error }
 */
export function cleanUpload(given = {}, quiz) {
  const uploadId = text(given.uploadId, 80);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(uploadId)) return { error: 'This batch has no id. Update the KaTuro App.' };
  const byN = new Map((quiz?.learners || []).map((l) => [l.n, l]));
  const learnerOf = (r) => (Number.isInteger(r?.n) ? byN.get(r.n) : null);
  const scoreOf = (r) => (Number.isFinite(r?.score) && r.score >= 0 && r.score <= quiz.items ? r.score : null);
  const list = (x) => (Array.isArray(x) ? x.slice(0, 999) : []);
  const results = [];
  for (const r of list(given.results)) {
    const l = learnerOf(r);
    const score = scoreOf(r);
    if (!l) return { error: `A result is for a learner who is not in this test (number ${r?.n}).` };
    if (score === null) return { error: `The score of ${l.name} is not a number from 0 to ${quiz.items}.` };
    if (results.some((x) => x.n === l.n)) return { error: `${l.name} has two results. Settle it on the phone.` };
    results.push({ n: l.n, name: l.name, lrn: l.lrn || '', score, sheet: text(r.sheet, 40) });
  }
  const absent = list(given.absent).map((a) => ({ n: Number.isInteger(a?.n) ? a.n : null, name: text(a?.name), lrn: /^\d{12}$/.test(String(a?.lrn || '')) ? String(a.lrn) : '' })).filter((a) => a.name || a.lrn);
  const notInRecord = [];
  for (const r of list(given.notInRecord)) {
    const l = learnerOf(r);
    if (l) notInRecord.push({ n: l.n, name: l.name, lrn: l.lrn || '', score: scoreOf(r), sheet: text(r.sheet, 40) });
  }
  const count = (x) => (Number.isInteger(x) && x >= 0 ? Math.min(x, 9999) : 0);
  return {
    upload: {
      uploadId,
      scannedAt: text(given.scannedAt, 40),
      results,
      absent,
      notInRecord,
      unread: count(given.unread),
      skipped: count(given.skipped),
    },
  };
}

/**
 * The file with one more batch. The same uploadId again changes nothing.
 * → { file, repeated }
 */
export function mergeScanResults(file, upload, { device = '', now = new Date() } = {}) {
  if (file.uploads.some((u) => u.uploadId === upload.uploadId)) return { file, repeated: true };
  const at = now.toISOString();
  const uploads = [...file.uploads, { ...upload, device: text(device, 60), receivedAt: at, recordedAt: null }];
  // Recorded batches go first when the file is full; one waiting to be recorded is never dropped.
  const keep = uploads.length <= MAX_UPLOADS ? uploads : uploads.filter((u, i) => !u.recordedAt || i >= uploads.length - MAX_UPLOADS);
  return { file: { ...file, uploads: keep, updatedAt: at }, repeated: false };
}

/**
 * The hook for phase 6: the batches not recorded yet, oldest first. When one learner is in several, the
 * later batch's score counts.
 */
export const pendingScanResults = (file) => (file?.uploads || []).filter((u) => !u.recordedAt);

/** Each learner's latest score in the batches not recorded yet. → [{ n, name, lrn, score, uploadId }] */
export function pendingScores(file) {
  const byLearner = new Map();
  for (const u of pendingScanResults(file)) for (const r of u.results || []) byLearner.set(r.n, { ...r, uploadId: u.uploadId });
  return [...byLearner.values()].sort((a, b) => a.n - b.n);
}

/** Marks batches as recorded (phase 6). ids: the uploadIds recorded. */
export function markScanResultsRecorded(file, ids = [], now = new Date()) {
  const done = new Set(ids);
  return { ...file, uploads: file.uploads.map((u) => (done.has(u.uploadId) && !u.recordedAt ? { ...u, recordedAt: now.toISOString() } : u)), updatedAt: now.toISOString() };
}
