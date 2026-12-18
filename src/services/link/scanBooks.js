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
 *
 * Everything here is forgotten with the rest of the teacher's data (phoneData.js).
 */
import { parseSheetCode } from '../desk/bubble/layout.js';
import { reviewSheets, finalScores, parseQuiz } from '../desk/bubble/quiz.js';

const BOOKS_KEY = 'katuro-phone-books-v1';
const CHOSEN_KEY = 'katuro-phone-book-chosen-v1';
const SCANS_KEY = 'katuro-phone-scans-v1';
const OUTBOX_KEY = 'katuro-phone-scan-outbox-v1';
export const SCAN_DATA_KEYS = [BOOKS_KEY, CHOSEN_KEY, SCANS_KEY, OUTBOX_KEY];
const MAX_BOOKS = 20;

function read(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return v ?? fallback;
  } catch {
    return fallback;
  }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

// ── talking to KaTuroDesk ──
const OFFLINE = new Set(['UNREACHABLE', 'DESK_STARTING', 'CLOSED']);
export const isOffline = (err) => OFFLINE.has(err?.code);
/** KaTuroDesk does not know the request (older than 1.35). */
export const isOldDesk = (err) => err?.code === 'UNKNOWN_OP';
export const UPDATE_DESK = 'Please update KaTuroDesk on your computer. Scanning with Record Books needs KaTuroDesk 1.35 or newer.';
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
export async function loadBook(client, path) {
  try {
    const data = await client.request('book', { path });
    keepBook(path, data);
    return { ...bookOf(path), fromPhone: false };
  } catch (err) {
    const kept = bookOf(path);
    if (isOffline(err) && kept) return { ...kept, fromPhone: true };
    if (isOffline(err)) throw Object.assign(new Error('KaTuroDesk can’t be reached, and this Record Book is not on the phone yet. Choose it once on the same Wi-Fi as KaTuroDesk.'), { code: err.code });
    throw err;
  }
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
/** The class record's learner a test's learner is, by LRN, else by name. */
function inRecord(l, recordLearners) {
  if (/^\d{12}$/.test(String(l?.lrn || ''))) return recordLearners.find((r) => r.lrn === l.lrn) || null;
  return recordLearners.find((r) => norm(r.name) && norm(r.name) === norm(l?.name)) || null;
}
const learnerKey = (l) => (/^\d{12}$/.test(String(l?.lrn || '')) ? l.lrn : `name:${norm(l?.name)}`);

/**
 * The review before sending (quiz.js reviewSheets, and the class record now):
 *   unreadable sheets, a learner scanned twice, a sheet whose learner is not in the record (any more),
 *   absentees (learners in the record with no sheet).
 * decisions[photo].keep = true: keep a sheet of a learner not in the record. absent[key] = true: the teacher
 * marked that learner absent.
 * → { rows (each with issues), open, byLearner, notInRecord: [row], absentees: [{ key, name, lrn, sex, marked }], ready }
 */
export function scanReview(quiz, key, sheets = {}, decisions = {}, recordLearners = [], absent = {}) {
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
  const scanned = new Set([...review.byLearner.keys()].map((n) => learnerKey(byN.get(n))));
  const absentees = recordLearners
    .filter((l) => !scanned.has(learnerKey(l)) && !quiz.learners.some((q) => review.byLearner.has(q.n) && inRecord(q, [l])))
    .map((l) => ({ key: learnerKey(l), name: l.name, lrn: l.lrn || '', sex: l.sex || '', marked: Boolean(absent[learnerKey(l)]) }));
  const open = review.rows.reduce((n, r) => n + r.issues.length, 0) + absentees.filter((a) => !a.marked).length;
  const scoredRows = review.rows.filter((r) => !r.skipped && Number.isFinite(r.score));
  return { ...review, notInRecord, absentees, open, ready: open === 0 && Boolean(key) && scoredRows.length > 0 };
}

/**
 * The batch to send once the review is settled. → { results, absent, notInRecord, unread, skipped } or null while something is open.
 *   unread: sheets that could not be read (left out); skipped: every sheet left out.
 */
export function batchOf(quiz, review, sheets = {}) {
  if (!review || review.open) return null;
  const scores = finalScores(quiz, { ...review, open: 0 }) || [];
  const away = new Set(review.notInRecord.map((r) => r.learner));
  const sheetOf = (n) => String(review.byLearner.get(n)?.photo || '').split('-')[0];
  return {
    results: scores.filter((s) => s.score !== null && !away.has(s.n)).map((s) => ({ n: s.n, name: s.name, lrn: s.lrn, score: s.score, sheet: sheetOf(s.n) })),
    notInRecord: scores.filter((s) => s.score !== null && away.has(s.n)).map((s) => ({ n: s.n, name: s.name, lrn: s.lrn, score: s.score, sheet: sheetOf(s.n) })),
    absent: review.absentees.filter((a) => a.marked).map((a) => {
      const q = quiz.learners.find((l) => learnerKey(l) === a.key);
      return { n: q?.n ?? null, name: a.name, lrn: a.lrn };
    }),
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
function updateQueued(uploadId, patch) {
  write(OUTBOX_KEY, queuedBatches().map((x) => (x.uploadId === uploadId ? { ...x, ...patch } : x)));
}
const removeQueued = (uploadId) => write(OUTBOX_KEY, queuedBatches().filter((x) => x.uploadId !== uploadId));

let sending = null;
/**
 * Sends the waiting batches, oldest first; stops at the first "can't reach" (only the same Wi-Fi: the
 * link has no relay and no mobile data). One sender at a time. A batch KaTuroDesk refused stays with
 * its reason for the teacher and is tried again later (a phone level changed, KaTuroDesk updated).
 * → { sent: [{ item, result }], failed: [{ item, error }], unreachable }
 */
export function sendBatches(client) {
  if (!sending) sending = sendOnce(client).finally(() => { sending = null; });
  return sending;
}
async function sendOnce(client) {
  const sent = [];
  const failed = [];
  for (const item of queuedBatches()) {
    if (client.closed) return { sent, failed, unreachable: true };
    const args = {
      path: item.path, uploadId: item.uploadId, scannedAt: item.scannedAt, sheets: item.sheets, decisions: item.decisions,
      results: item.results, absent: item.absent, notInRecord: item.notInRecord, unread: item.unread, skipped: item.skipped,
    };
    try {
      const result = await client.request('scanResults', args);
      removeQueued(item.uploadId);
      sent.push({ item, result });
    } catch (err) {
      if (isOffline(err)) return { sent, failed, unreachable: true };
      updateQueued(item.uploadId, { error: refusalText(err), code: err.code || '' });
      failed.push({ item, error: refusalText(err) });
    }
  }
  return { sent, failed, unreachable: false };
}
