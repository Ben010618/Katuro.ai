/**
 * scanBooks.js — the KaTuro App 3 is the scanner (numbered-workflow phase 5). Pure code over the phone's
 * localStorage; nothing here goes to the cloud.
 *
 *   books    Record Books kept on the phone: a class record's learners (names, LRNs, sex, in its order) and
 *            its tests with their quiz and answer key (KaTuroDesk `book`), so scanning and checking work
 *            in the classroom with no Wi-Fi
 *   scans    per test: { sheets, decisions, absent, at }, saved at every sheet (closing the app loses nothing)
 *   outbox   reviewed batches waiting for KaTuroDesk on the same Wi-Fi (`scanResults`). Each one has the
 *            id it got when the teacher tapped Send, so a batch sent again is kept once on KaTuroDesk.
 *            A batch KaTuroDesk refused is tried again later and later (backoff), or removed by the teacher.
 *   accepted per test: the batches KaTuroDesk took since the book was last downloaded ({ uploadId, ns, at }).
 *            "Already sent" (never counted absent in a later batch) = the learners of the batches still in the
 *            outbox + of the accepted ones + the book's `done` (what KaTuroDesk has). A removed batch is in none
 *            of them, so its learners count again; a fresh book replaces the accepted list.
 *
 * Everything here is forgotten with the rest of the teacher's data (phoneData.js).
 */
import { parseSheetCode } from '../desk/bubble/layout.js';
import { reviewSheets, finalScores, parseQuiz } from '../desk/bubble/quiz.js';
import { keyTextOf } from '../desk/bubble/scanResults.js';
import { read, write, remove, isOffline, backoff } from './phoneStore.js';

export { isOffline, retryDelay } from './phoneStore.js';

const BOOKS_KEY = 'katuro-phone-books-v1';
const CHOSEN_KEY = 'katuro-phone-book-chosen-v1';
const SCANS_KEY = 'katuro-phone-scans-v1';
const OUTBOX_KEY = 'katuro-phone-scan-outbox-v1';
const ACCEPTED_KEY = 'katuro-phone-accepted-v1';
const OLD_SENT_KEY = 'katuro-phone-sent-v1'; // round 1 only (never shipped): removed
export const SCAN_DATA_KEYS = [BOOKS_KEY, CHOSEN_KEY, SCANS_KEY, OUTBOX_KEY, ACCEPTED_KEY, OLD_SENT_KEY];
const MAX_BOOKS = 20;
const MAX_ACCEPTED = 100; // per test, and tests kept

/** Storage the scanner no longer uses. */
export function migrateScanData() {
  remove(OLD_SENT_KEY);
}

// ── talking to KaTuroDesk ──
/** KaTuroDesk does not know the request (older than 1.35). */
export const isOldDesk = (err) => err?.code === 'UNKNOWN_OP';
export const UPDATE_DESK = 'Please update KaTuroDesk on your computer. Scanning with Record Books needs KaTuroDesk 1.35 or newer.';
export const STORAGE_FULL = 'This phone’s storage is full, so the Record Book could not be kept. Free some space on the phone (or send the waiting results), then choose it again.';
/** The hello of a KaTuroDesk older than 1.35 (it has no scanner): the phone asks for the update. */
export const deskTooOld = (hello) => Boolean(hello) && !hello.features?.scanner;
/** What to tell the teacher when KaTuroDesk refused (a phone level, an older KaTuroDesk, …). */
export function refusalText(err) {
  if (isOldDesk(err)) return UPDATE_DESK;
  return err?.message || 'KaTuroDesk could not do that.';
}

// ── Record Books ──
/** The Record Book from KaTuroDesk (`book`), kept on the phone. */
export function keepBook(path, data, now = Date.now()) {
  if (!path || !data?.book) return false;
  const all = { ...read(BOOKS_KEY, {}), [path]: { ...data, at: now } };
  const newest = Object.entries(all).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, MAX_BOOKS);
  return write(BOOKS_KEY, Object.fromEntries(newest));
}
/** A Record Book kept on the phone → { book, learners, tests: [{ test, quiz, answerKey }], at } or null. */
export function bookOf(path) {
  const b = read(BOOKS_KEY, {})[path];
  if (!b?.book) return null;
  const tests = (b.tests || []).map((t) => ({ ...t, quiz: parseQuiz(JSON.stringify(t.quiz)) })).filter((t) => t.quiz);
  return { ...b, tests };
}
export const keptBooks = () => Object.values(read(BOOKS_KEY, {})).filter((b) => b?.book).map((b) => b.book);
export const chosenBook = () => read(CHOSEN_KEY, '');
export const chooseBook = (path) => write(CHOSEN_KEY, path || '');

/**
 * Downloads a Record Book and keeps it. Away from the Wi-Fi: the copy on the phone.
 * → { book, learners, tests, fromPhone } ; throws when neither is there.
 */
export async function loadBook(client, path, now = Date.now) {
  let data;
  const asked = now();
  try {
    data = await client.request('book', { path });
  } catch (err) {
    const kept = bookOf(path);
    if (isOffline(err) && kept) return { ...kept, fromPhone: true };
    if (isOffline(err)) throw Object.assign(new Error('KaTuroDesk can’t be reached, and this Record Book is not on the phone yet. Choose it once on the same Wi-Fi as KaTuroDesk.'), { code: err.code });
    throw err;
  }
  if (!keepBook(path, data)) throw Object.assign(new Error(STORAGE_FULL), { code: 'STORAGE_FULL' });
  // The fresh book's `done` has what KaTuroDesk took before it was asked for.
  forgetAccepted((data.tests || []).map((t) => t.test?.path).filter(Boolean), asked);
  return { ...bookOf(path), fromPhone: false };
}

/** The test of a bubble sheet, from its QR code: → { test, number } | { unknown: true } (another test) | null (not a KaTuro sheet). */
export function matchTestByCode(code, tests = []) {
  const c = typeof code === 'string' ? parseSheetCode(code) : code;
  if (!c?.setId) return null;
  const hit = tests.find((t) => t.quiz?.setId === c.setId || t.test?.setId === c.setId);
  return hit ? { test: hit, number: c.number } : { unknown: true, setId: c.setId };
}

/** "Quiz 3 · key saved ✓" */
export const testChip = (t) => [t?.test?.title || t?.quiz?.title, t?.answerKey ? 'key saved ✓' : 'no answer key yet'].filter(Boolean).join(' · ');

// ── scans of a test ──
export const scanOf = (testPath) => read(SCANS_KEY, {})[testPath] || null;
/** Saves the scan of a test at once. → false when the phone is full (tell the teacher). */
export function saveScan(testPath, patch, now = Date.now()) {
  const all = read(SCANS_KEY, {});
  return write(SCANS_KEY, { ...all, [testPath]: { sheets: {}, decisions: {}, absent: {}, ...(all[testPath] || {}), ...patch, at: now } });
}
export function dropScan(testPath) {
  const all = read(SCANS_KEY, {});
  delete all[testPath];
  write(SCANS_KEY, all);
}
/** Scans not sent yet (asked about before the phone is cleared). */
export const unsentScans = () => Object.values(read(SCANS_KEY, {})).filter((s) => Object.keys(s?.sheets || {}).length).length;

/** The id of a newly scanned sheet: "Scan 003-k3f9" (the number to read; the rest so it is never used twice). */
export function newSheetId(sheets = {}, random = Math.random) {
  const last = Math.max(0, ...Object.keys(sheets).map((id) => Number(/^Scan (\d+)/.exec(id)?.[1]) || 0));
  return `Scan ${String(last + 1).padStart(3, '0')}-${Date.now().toString(36)}${Math.floor(random() * 1296).toString(36)}`;
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9ñ]+/g, '');
/** The class record's learner a test's learner is: by LRN, else by name (an LRN corrected in the record since). */
function inRecord(l, recordLearners) {
  const byLrn = /^\d{12}$/.test(String(l?.lrn || '')) ? recordLearners.find((r) => r.lrn === l.lrn) : null;
  return byLrn || recordLearners.find((r) => norm(r.name) && norm(r.name) === norm(l?.name)) || null;
}

/** The learners (numbers) in a batch: a result, a kept sheet of a learner not in the record, or absent. */
const learnersOf = (batch) => [...(batch?.results || []), ...(batch?.notInRecord || []), ...(batch?.absent || [])].map((r) => r.n).filter(Number.isInteger);

/** The learners (numbers) of a test this phone sent: in batches waiting, or taken by KaTuroDesk since the book came. */
export function sentOf(testPath) {
  const waiting = queuedBatches().filter((b) => b.path === testPath).flatMap(learnersOf);
  const taken = (read(ACCEPTED_KEY, {})[testPath] || []).flatMap((a) => a.ns || []);
  return [...new Set([...waiting, ...taken])].sort((a, b) => a - b);
}
function markAccepted(testPath, uploadId, ns, at) {
  const all = read(ACCEPTED_KEY, {});
  const list = [...(all[testPath] || []).filter((a) => a.uploadId !== uploadId), { uploadId, ns, at }].slice(-MAX_ACCEPTED);
  const next = Object.entries({ ...all, [testPath]: list })
    .sort((a, b) => Math.max(0, ...b[1].map((x) => x.at || 0)) - Math.max(0, ...a[1].map((x) => x.at || 0)))
    .slice(0, MAX_ACCEPTED);
  write(ACCEPTED_KEY, Object.fromEntries(next));
}
/** A book came from KaTuroDesk: the batches it took before it was asked are in the book's `done` now. */
function forgetAccepted(testPaths, before) {
  const all = read(ACCEPTED_KEY, {});
  let changed = false;
  for (const p of testPaths) {
    if (!all[p]) continue;
    const left = all[p].filter((a) => (a.at || 0) >= before);
    changed = true;
    if (left.length) all[p] = left;
    else delete all[p];
  }
  if (changed) write(ACCEPTED_KEY, all);
}
const learnerKey = (l) => (/^\d{12}$/.test(String(l?.lrn || '')) ? l.lrn : `name:${norm(l?.name)}`);

/**
 * The review before sending (quiz.js reviewSheets, and the class record now):
 *   unreadable sheets, a learner scanned twice, a sheet whose learner is not in the record (any more),
 *   absentees (learners in the record with no sheet).
 * decisions[photo].keep = true: keep a sheet of a learner not in the record. absent[key] = true: the teacher
 * marked that learner absent. done: the test's learners (numbers) already sent or checked on KaTuroDesk:
 * never absentees, shown as already sent.
 * absentOptional: the book is the copy on the phone (not downloaded this time), so `done` may be old: a
 * learner with no sheet need not be marked (sent as not marked, i.e. not absent).
 * → { rows (each with issues), open, byLearner, notInRecord: [row], absentees: [{ key, name, lrn, sex, marked }],
 *     alreadySent: [{ n, name }], absentOptional, ready }
 */
export function scanReview(quiz, key, sheets = {}, decisions = {}, recordLearners = [], absent = {}, done = [], { absentOptional = false } = {}) {
  const review = reviewSheets(quiz, key, sheets, decisions);
  const byN = new Map(quiz.learners.map((l) => [l.n, l]));
  const notInRecord = [];
  for (const r of review.rows) {
    if (r.skipped || r.learner === null || r.learner === undefined) continue;
    const l = byN.get(r.learner);
    if (recordLearners.length && !inRecord(l, recordLearners)) {
      notInRecord.push(r);
      if (!decisions[r.photo]?.keep) r.issues.push({ kind: 'notInRecord', note: `${l.name} is not in the class record now. Leave the sheet out, or keep it (KaTuroDesk will ask before recording).` });
    }
  }
  const doneSet = new Set(done);
  const alreadySent = quiz.learners.filter((q) => doneSet.has(q.n) && !review.byLearner.has(q.n)).map((q) => ({ n: q.n, name: q.name }));
  const covered = (l) => quiz.learners.some((q) => (review.byLearner.has(q.n) || doneSet.has(q.n)) && inRecord(q, [l]));
  const absentees = recordLearners
    .filter((l) => !covered(l))
    .map((l) => ({ key: learnerKey(l), name: l.name, lrn: l.lrn || '', sex: l.sex || '', marked: Boolean(absent[learnerKey(l)]) }));
  const open = review.rows.reduce((n, r) => n + r.issues.length, 0) + (absentOptional ? 0 : absentees.filter((a) => !a.marked).length);
  const scoredRows = review.rows.filter((r) => !r.skipped && Number.isFinite(r.score));
  return { ...review, notInRecord, absentees, alreadySent, absentOptional, open, ready: open === 0 && Boolean(key) && scoredRows.length > 0 };
}

/**
 * The batch to send once the review is settled. → { results, absent, notInRecord, unread, skipped, keyText } or null
 * while something is open.
 *   unread: sheets that could not be read (left out); skipped: every sheet left out; keyText: the key it was scored with.
 *   absent: only learners of the test (a learner new in the record since has no sheet of this test).
 */
export function batchOf(quiz, review, sheets = {}, key = null) {
  if (!review || review.open) return null;
  const scores = finalScores(quiz, { ...review, open: 0 }) || [];
  const away = new Set(review.notInRecord.map((r) => r.learner));
  const photoOf = (n) => String(review.byLearner.get(n)?.photo || '');
  const entry = (s) => ({ n: s.n, name: s.name, lrn: s.lrn, score: s.score, sheet: photoOf(s.n).split('-')[0], photo: photoOf(s.n) });
  return {
    results: scores.filter((s) => s.score !== null && !away.has(s.n)).map(entry),
    notInRecord: scores.filter((s) => s.score !== null && away.has(s.n)).map(entry),
    absent: review.absentees.filter((a) => a.marked).map((a) => {
      const q = quiz.learners.find((l) => inRecord(l, [a]));
      return q ? { n: q.n, name: q.name, lrn: q.lrn || '' } : null;
    }).filter(Boolean),
    keyText: keyTextOf(key),
    unread: review.rows.filter((r) => r.skipped && sheets[r.photo] && !sheets[r.photo].ok).length,
    skipped: review.rows.filter((r) => r.skipped).length,
  };
}

// ── the outbox (reviewed batches) ──
export function newUploadId(random = Math.random) {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID().replace(/-/g, '');
  } catch { /* older WebView */ }
  return `${Date.now().toString(36)}${Math.floor(random() * 2 ** 40).toString(36)}`.padEnd(12, '0');
}
export const queuedBatches = () => read(OUTBOX_KEY, []);
/** Keeps a reviewed batch to send (the scan of its test is cleared: it is in the batch now). → false when the phone is full. */
export function queueBatch({ path, title, testName = '', sheets, decisions, batch }, now = Date.now()) {
  const item = { uploadId: newUploadId(), path, title, testName, sheets, decisions, ...batch, scannedAt: new Date(now).toISOString(), queuedAt: now, error: '' };
  if (!write(OUTBOX_KEY, [...queuedBatches(), item])) return false;
  dropScan(path);
  return item;
}
/** The teacher removes a batch KaTuroDesk refused (after a confirm on screen): its learners are not sent. */
export const removeBatch = (uploadId) => removeQueued(uploadId);
/** "Try again now": the batch is sent at the next try, not after its wait. */
export const retryBatch = (uploadId) => updateQueued(uploadId, { retryAt: 0 });
function updateQueued(uploadId, patch) {
  write(OUTBOX_KEY, queuedBatches().map((x) => (x.uploadId === uploadId ? { ...x, ...patch } : x)));
}
function removeQueued(uploadId) { return write(OUTBOX_KEY, queuedBatches().filter((x) => x.uploadId !== uploadId)); }

let sending = null;
/**
 * Sends the waiting batches, oldest first; stops at the first "can't reach" (only the same Wi-Fi: the
 * link has no relay and no mobile data). One sender at a time. A batch KaTuroDesk refused stays with
 * its reason for the teacher and is tried again later (a phone level changed, KaTuroDesk updated).
 * → { sent: [{ item, result }], failed: [{ item, error }], unreachable }
 */
export function sendBatches(client, { now = Date.now } = {}) {
  if (!sending) sending = sendOnce(client, now).finally(() => { sending = null; });
  return sending;
}
async function sendOnce(client, now) {
  const sent = [];
  const failed = [];
  for (const item of queuedBatches()) {
    if (client.closed) return { sent, failed, unreachable: true };
    if (item.retryAt && item.retryAt > now()) continue; // refused before: waits its turn
    const args = {
      path: item.path, uploadId: item.uploadId, scannedAt: item.scannedAt, sheets: item.sheets, decisions: item.decisions,
      results: item.results, absent: item.absent, notInRecord: item.notInRecord, unread: item.unread, skipped: item.skipped, keyText: item.keyText || '',
    };
    try {
      const result = await client.request('scanResults', args);
      markAccepted(item.path, item.uploadId, learnersOf(item), now());
      removeQueued(item.uploadId);
      sent.push({ item, result });
    } catch (err) {
      if (isOffline(err)) return { sent, failed, unreachable: true };
      updateQueued(item.uploadId, { error: refusalText(err), code: err.code || '', ...backoff(item.tries, now()) });
      failed.push({ item, error: refusalText(err) });
    }
  }
  return { sent, failed, unreachable: false };
}
