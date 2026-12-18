/**
 * scanResults.js — the results a phone scanned and reviewed (KaTuro App 3, numbered-workflow phase 5).
 * Pure code.
 *
 * The phone sends each reviewed batch once the teacher taps Send (request `scanResults`). Its sheets go
 * into the test's KaTuro check.json, as before, so the Test Checker sees them. The batch itself is kept in
 *   5. Checked Papers/<test name>/KaTuro scan results.json
 * with the test name of phase 4 ("Grade 10 Dao - Quiz 1"; a test made before 1.35: "<class> - <title>").
 * Two tests never share a file: when the folder already holds another test's results, the test gets
 * "<name> (2)", "(3)"… and the folder chosen is kept in the test's check.json (checkedFolder), so the
 * test always goes to the same folder.
 *
 * KaTuroDesk's answer key is the truth: the scores are worked out again on KaTuroDesk from the sheets
 * (rescoreUpload). A batch scored on the phone with another key is marked keyChanged.
 *
 * Nothing is recorded into the class record here. Phase 6 (the Test Encoder) takes the batches whose
 * recordedAt is null (pendingByTest / pendingScanResults) and sets recordedAt once it has recorded them.
 * The phase 6 rule for absent marks: a learner with a result in any batch of the same test is not absent
 * (a phone that worked from an older copy of the book may mark someone absent whose sheet was sent from
 * another phone or earlier); pendingAbsent / pendingByTest leave such marks out.
 *
 * A batch has the id the phone gave it when the teacher tapped Send. The phone keeps it while it waits for
 * the same Wi-Fi and sends it again after a failed try. The same id twice is kept once (also after the
 * batch itself was dropped from a full file: its id stays in `seen`), so a retry never doubles a result.
 *
 * File: { version: 1, test: { path, title, className, recordPath, column, columnLabel, items },
 *         uploads: [{ uploadId, testPath, receivedAt, scannedAt, device, keyText, keyChanged,
 *                     results: [{ n, name, lrn, score, sheet, photo, phoneScore? }],
 *                     absent: [{ n, name, lrn }], notInRecord: [{ n, name, lrn, score, sheet, photo }],
 *                     unread, skipped, recordedAt: null }],
 *         seen: [uploadId], updatedAt }
 */
import { CHECKED_DIR } from '../katuroFolders.js';
import { SHEETS_ROOT, testName, reviewSheets } from './quiz.js';

export const RESULTS_FILE = 'KaTuro scan results.json';
const MAX_UPLOADS = 200;
const MAX_SEEN = 5000;

const text = (x, max = 120) => [...String(x ?? '')].map((c) => (c.charCodeAt(0) < 32 ? ' ' : c)).join('').trim().slice(0, max);
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9ñ]+/g, '');
const isLrn = (x) => /^\d{12}$/.test(String(x || ''));
/** The key as text ("ABCD"), to tell which key a batch was scored with. */
export const keyTextOf = (key) => (Array.isArray(key) ? key.map((k) => String(k || '-')).join('') : '');

/**
 * The test's name in 5. Checked Papers: its Test BubbleSheets folder's name (phase 4). For a test made
 * before 1.35 it is "<class> - <title>".
 */
export function checkedNameOf(quizPath, quiz = {}) {
  const parts = String(quizPath || '').replace(/\\/g, '/').split('/');
  const folder = parts.slice(0, -1).join('/');
  const own = parts[parts.length - 2] || '';
  if (folder.toLowerCase().startsWith(`${SHEETS_ROOT.toLowerCase()}/`) && own.trim() && !/^\.+$/.test(own.trim())) return own;
  if (text(quiz.testName)) return testName({}, quiz.testName);
  return testName({}, [text(quiz.className || quiz.section), text(quiz.title) || 'Test'].filter(Boolean).join(' - '));
}

/** "5. Checked Papers/Grade 10 Dao - Quiz 1" (the one kept in the test's check.json first). */
export function checkedFolderOf(quizPath, quiz, check = null) {
  const kept = typeof check?.checkedFolder === 'string' && safeFolder(check.checkedFolder) ? check.checkedFolder : '';
  return kept || `${CHECKED_DIR}/${checkedNameOf(quizPath, quiz)}`;
}
/** "5. Checked Papers/<one name>": no empty part, no "." or "..", no other folder. */
function safeFolder(folder) {
  const parts = String(folder).split(/[\\/]/);
  return parts.length === 2 && parts[0] === CHECKED_DIR && Boolean(parts[1].trim()) && !/^\.+$/.test(parts[1].trim());
}
export const resultsPathOf = (quizPath, quiz, check = null) => `${checkedFolderOf(quizPath, quiz, check)}/${RESULTS_FILE}`;
/** The n-th folder to try when the first is another test's: "<name> (2)", "(3)"… */
export const otherFolderOf = (quizPath, quiz, n) => `${CHECKED_DIR}/${checkedNameOf(quizPath, quiz)} (${n})`;

/** Whether a results file (text, or none) may hold this test's batches. */
export function resultsFileIsFor(raw, quizPath) {
  if (!raw) return true;
  try {
    const file = JSON.parse(raw);
    return !file?.test?.path || file.test.path === quizPath;
  } catch {
    return false;
  }
}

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
    seen: [],
    updatedAt: null,
  };
  if (!file || typeof file !== 'object' || !Array.isArray(file.uploads)) return fresh;
  return {
    ...fresh,
    ...file,
    test: { ...fresh.test, ...(file.test || {}) },
    uploads: file.uploads.filter((u) => u && typeof u.uploadId === 'string').map((u) => ({ ...u, testPath: u.testPath || file.test?.path || quizPath })),
    seen: Array.isArray(file.seen) ? file.seen.filter((x) => typeof x === 'string') : [],
  };
}

/** The quiz's learner an entry from the phone is: by its number, with its LRN or name agreeing; or by LRN, else name. */
function quizLearner(quiz, r) {
  const learners = quiz?.learners || [];
  if (Number.isInteger(r?.n)) {
    const l = learners.find((x) => x.n === r.n);
    if (!l) return null;
    const lrnOk = !isLrn(r.lrn) || !isLrn(l.lrn) || r.lrn === l.lrn;
    const nameOk = !text(r.name) || norm(r.name) === norm(l.name);
    return lrnOk || nameOk ? l : null;
  }
  if (isLrn(r?.lrn)) return learners.find((x) => x.lrn === r.lrn) || null;
  return norm(r?.name) ? learners.find((x) => norm(x.name) === norm(r.name)) || null : null;
}

/**
 * A batch from the phone, checked against the test (its learners by number, LRN and name; scores 0 to
 * its items). → { upload } or { error }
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
    results.push({ n: l.n, name: l.name, lrn: l.lrn || '', score, sheet: text(r.sheet, 40), photo: text(r.photo, 80) });
  }
  const absent = [];
  for (const a of list(given.absent)) {
    const l = quizLearner(quiz, a);
    if (!l) return { error: `${text(a?.name) || 'A learner'} marked absent is not in this test.` };
    if (results.some((x) => x.n === l.n)) return { error: `${l.name} is marked absent and has a result. Settle it on the phone.` };
    if (!absent.some((x) => x.n === l.n)) absent.push({ n: l.n, name: l.name, lrn: l.lrn || '' });
  }
  const notInRecord = [];
  for (const r of list(given.notInRecord)) {
    const l = learnerOf(r);
    if (l) notInRecord.push({ n: l.n, name: l.name, lrn: l.lrn || '', score: scoreOf(r), sheet: text(r.sheet, 40), photo: text(r.photo, 80) });
  }
  const count = (x) => (Number.isInteger(x) && x >= 0 ? Math.min(x, 9999) : 0);
  return {
    upload: {
      uploadId,
      scannedAt: text(given.scannedAt, 40),
      keyText: text(given.keyText, 400),
      results,
      absent,
      notInRecord,
      unread: count(given.unread),
      skipped: count(given.skipped),
    },
  };
}

/**
 * The scores again with KaTuroDesk's key, from the sheets the phone sent (its photo ids and the
 * teacher's decisions). → the upload, with keyChanged and each changed result's phoneScore.
 */
export function rescoreUpload(upload, quiz, key, sheets = {}, decisions = {}) {
  if (!Array.isArray(key)) return { ...upload, keyChanged: false };
  const own = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  const valid = Object.fromEntries(Object.entries(own(sheets)).filter(([, s]) => s && typeof s === 'object'));
  const rows = new Map(reviewSheets(quiz, key, valid, own(decisions)).rows.map((r) => [r.photo, r]));
  let changed = Boolean(upload.keyText) && upload.keyText !== keyTextOf(key);
  const again = (r) => {
    const row = rows.get(r.photo);
    if (!row || !Number.isFinite(row.score) || row.score === r.score) return r;
    changed = true;
    return { ...r, score: row.score, phoneScore: r.score };
  };
  const results = upload.results.map(again);
  const notInRecord = upload.notInRecord.map((r) => (Number.isFinite(r.score) ? again(r) : r));
  return { ...upload, results, notInRecord, keyChanged: changed };
}

/** The learners with a result or marked absent in this test's batches (the phone leaves them out of its absentees). */
export function learnersInResults(file, testPath) {
  const ns = new Set();
  for (const u of file?.uploads || []) {
    if (testPath && u.testPath && u.testPath !== testPath) continue;
    for (const r of [...(u.results || []), ...(u.notInRecord || []), ...(u.absent || [])]) if (Number.isInteger(r.n)) ns.add(r.n);
  }
  return ns;
}

/**
 * The file with one more batch. The same uploadId again (also one dropped from a full file) changes nothing.
 * → { file, repeated }
 */
export function mergeScanResults(file, upload, { device = '', now = new Date(), testPath = file?.test?.path || '' } = {}) {
  const seen = Array.isArray(file.seen) ? file.seen : [];
  if (file.uploads.some((u) => u.uploadId === upload.uploadId) || seen.includes(upload.uploadId)) return { file, repeated: true };
  const at = now.toISOString();
  const uploads = [...file.uploads, { ...upload, testPath, device: text(device, 60), receivedAt: at, recordedAt: null }];
  // Over MAX_UPLOADS: the oldest recorded batches are dropped; a batch waiting to be recorded is never dropped.
  let over = uploads.length - MAX_UPLOADS;
  const keep = over <= 0 ? uploads : uploads.filter((u) => {
    if (over > 0 && u.recordedAt) { over -= 1; return false; }
    return true;
  });
  // Every id stays in `seen` (the newest MAX_SEEN), so a batch dropped above is still known.
  const nextSeen = [...seen, upload.uploadId].slice(-MAX_SEEN);
  return { file: { ...file, uploads: keep, seen: nextSeen, updatedAt: at }, repeated: false };
}

/** The hook for phase 6: the batches not recorded yet, oldest first (only this test's when testPath is given). */
export const pendingScanResults = (file, testPath = '') => (file?.uploads || []).filter((u) => !u.recordedAt && (!testPath || (u.testPath || file?.test?.path) === testPath));

/** Each learner's latest score in the batches not recorded yet, of one test. → [{ n, name, lrn, score, uploadId, keyChanged }] */
export function pendingScores(file, testPath = file?.test?.path || '') {
  const byLearner = new Map();
  for (const u of pendingScanResults(file, testPath)) for (const r of u.results || []) byLearner.set(r.n, { ...r, uploadId: u.uploadId, keyChanged: Boolean(u.keyChanged) });
  return [...byLearner.values()].sort((a, b) => a.n - b.n);
}

/**
 * The learners marked absent in the batches not recorded yet, of one test, except those with a result in
 * any batch of that test (the phase 6 rule). → [{ n, name, lrn, uploadId }]
 */
export function pendingAbsent(file, testPath = file?.test?.path || '') {
  const ofTest = (file?.uploads || []).filter((u) => (u.testPath || file.test.path) === testPath);
  const scored = new Set(ofTest.flatMap((u) => [...(u.results || []), ...(u.notInRecord || [])]).map((r) => r.n));
  const byLearner = new Map();
  for (const u of pendingScanResults(file, testPath)) for (const a of u.absent || []) if (!scored.has(a.n)) byLearner.set(a.n, { ...a, uploadId: u.uploadId });
  return [...byLearner.values()].sort((a, b) => a.n - b.n);
}

/** The batches not recorded yet, by test. → [{ testPath, uploads, scores, absent }] */
export function pendingByTest(file) {
  const paths = [...new Set(pendingScanResults(file).map((u) => u.testPath || file.test.path))];
  return paths.map((testPath) => ({ testPath, uploads: pendingScanResults(file, testPath), scores: pendingScores(file, testPath), absent: pendingAbsent(file, testPath) }));
}

/** Marks batches as recorded (phase 6). ids: the uploadIds recorded. */
export function markScanResultsRecorded(file, ids = [], now = new Date()) {
  const done = new Set(ids);
  return { ...file, uploads: file.uploads.map((u) => (done.has(u.uploadId) && !u.recordedAt ? { ...u, recordedAt: now.toISOString() } : u)), updatedAt: now.toISOString() };
}
