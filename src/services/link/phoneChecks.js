/**
 * phoneChecks.js — the checking kept on the phone (the Check screens of the KaTuro App). Pure
 * code over localStorage: every sheet scanned is saved at once, so closing the app, a call or an
 * empty battery never loses it, and tests opened before can be checked away from the Wi-Fi.
 *
 *   copies    the tests' questions side (learners, layout, key), to check without KaTuroDesk
 *   checks    per test: { sheets, decisions, answerKey, unsent, recordedAt, at, and
 *               keyWaiting    a key given here that KaTuroDesk does not have yet
 *               keyConflict   KaTuroDesk's other key: the teacher says which one counts
 *               queued        its recording waits on this phone (scoreEntry.js) }
 *
 * KaTuroDesk gets the same sheets (`testSheets`) when it is reachable, for its Check panel.
 * Everything here is forgotten with the rest of the teacher's data (phoneData.js).
 */
import { reviewSheets, parseQuiz } from '../desk/bubble/quiz.js';
import { testReport } from '../desk/bubble/tests.js';
import { bubbleScored, isOffline, isOldDesk } from './phoneTests.js';
import { queuedRecordings } from './scoreEntry.js';

const COPIES_KEY = 'katuro-phone-test-copies-v1';
const CHECKS_KEY = 'katuro-phone-checks-v1';
export const CHECK_DATA_KEYS = [COPIES_KEY, CHECKS_KEY];
const MAX_COPIES = 40;
const MAX_CHECKS = 60;

function read(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
/** The newest `max` entries ({ at }); ones that must stay (keep(entry)) are never dropped. */
function newest(map, max, keep = () => false) {
  const list = Object.entries(map).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
  return Object.fromEntries(list.filter(([, e], i) => i < max || keep(e)));
}

// ── copies of tests ──
export function keepCopy({ test, quiz, answerKey = null }, now = Date.now()) {
  if (!test?.path || !quiz) return;
  // A test with sheets scanned on this phone keeps its copy: without it they could not be shown.
  const checks = read(CHECKS_KEY);
  const all = { ...read(COPIES_KEY), [test.path]: { test, quiz, answerKey, at: now } };
  write(COPIES_KEY, newest(all, MAX_COPIES, (c) => hasSheets(checks[c.test?.path])));
}
/** A test opened before → { test, quiz, answerKey }, or null. */
export function copyOf(path) {
  const c = read(COPIES_KEY)[path];
  const quiz = c && parseQuiz(JSON.stringify(c.quiz));
  return quiz ? { test: c.test, quiz, answerKey: c.answerKey || null } : null;
}
export const hasCopies = () => Object.keys(read(COPIES_KEY)).length > 0;

const FRESH_MS = 10 * 60000;
let refreshing = false;
/** Copies of the tests not yet recorded, made while KaTuroDesk is reachable (one by one, newest first; not ones just copied). */
export async function refreshCopies(client, tests = [], now = Date.now()) {
  if (refreshing) return;
  refreshing = true;
  try {
    await copyTests(client, tests.filter((x) => x.status !== 'recorded').slice(0, MAX_COPIES), now);
  } finally {
    refreshing = false;
  }
}
async function copyTests(client, tests, now) {
  const have = read(COPIES_KEY);
  for (const t of tests) {
    if (now - (have[t.path]?.at || 0) < FRESH_MS) continue;
    if (client.closed) return;
    try {
      const r = await client.request('test', { path: t.path });
      keepCopy({ test: { ...t, ...(r.test || {}) }, quiz: r.quiz, answerKey: r.answerKey });
    } catch (err) {
      if (isOffline(err) || isOldDesk(err)) return;
    }
  }
}

// ── checks ──
export const allChecks = () => read(CHECKS_KEY);
export const checkOf = (path) => read(CHECKS_KEY)[path] || null;

/** Saves a change to a test's check. → true, or false when the phone is full (nothing was lost yet: tell the teacher). */
export function saveCheck(path, patch, now = Date.now()) {
  const all = read(CHECKS_KEY);
  const next = { sheets: {}, decisions: {}, answerKey: null, recordedAt: null, ...(all[path] || {}), ...patch, at: now };
  return write(CHECKS_KEY, newest({ ...all, [path]: next }, MAX_CHECKS, (c) => !c.recordedAt || c.unsent));
}
export function dropCheck(path) {
  const all = read(CHECKS_KEY);
  delete all[path];
  write(CHECKS_KEY, all);
}

/**
 * The key that counts on this phone: KaTuroDesk's, unless one given here is still waiting to be sent.
 *   check: the saved check (or null)   deskKey: KaTuroDesk's key as last known
 */
export const keyInUse = (check, deskKey) => (check?.keyWaiting ? check.answerKey : deskKey || check?.answerKey || null);

/** The id of a newly scanned sheet: "Scan 003-k3f9" (the number to read, the rest so it is never used twice). */
export function newSheetId(sheets = {}, random = Math.random) {
  const last = Math.max(0, ...Object.keys(sheets).map((id) => Number(/^Scan (\d+)/.exec(id)?.[1]) || 0));
  return `Scan ${String(last + 1).padStart(3, '0')}-${Date.now().toString(36)}${Math.floor(random() * 1296).toString(36)}`;
}

const hasSheets = (c) => Object.keys(c?.sheets || {}).length > 0;
const entryOf = (path, check) => {
  const copy = copyOf(path);
  if (!copy || !hasSheets(check)) return null;
  const key = keyInUse(check, copy.answerKey);
  return { path, test: copy.test, quiz: copy.quiz, key, check, review: reviewSheets(copy.quiz, key, check.sheets, check.decisions) };
};

/** Every test with sheets scanned on this phone, newest first. → [{ path, test, quiz, key, check, review, state, scored, report }] */
export function checkedTests() {
  const waiting = new Set(queuedRecordings().map((x) => x.testPath).filter(Boolean));
  return Object.entries(read(CHECKS_KEY))
    .sort((a, b) => (b[1].at || 0) - (a[1].at || 0))
    .map(([path, c]) => entryOf(path, c))
    .filter(Boolean)
    .map((e) => {
      const report = testReport(e.quiz, e.key, e.check.sheets, e.check.decisions);
      const scored = e.key ? bubbleScored(e.quiz, e.review) : null;
      const state = e.check.keyConflict ? 'needs' : e.check.recordedAt ? (e.check.queued && waiting.has(e.path) ? 'waiting' : 'recorded') : !e.key || e.review.open ? 'needs' : 'ready';
      return { ...e, report, scored, state };
    });
}

/** A checked test's state in a word or two (a small badge), or null. */
export const stateBadge = (e) => (!e ? null : e.state === 'recorded' ? { text: 'recorded ✓' } : e.state === 'waiting' ? { text: 'waiting to send', warn: true } : e.state === 'ready' ? { text: `${e.scored?.length || 0} ready to save` } : { text: 'needs you', warn: true });

/** The three numbers on the Check home: sheets checked, scores ready to save, things that need the teacher. */
export function checkStats(list = checkedTests()) {
  const out = { checked: 0, ready: 0, needs: 0 };
  for (const e of list) {
    out.checked += e.review.rows.filter((r) => !r.skipped).length;
    if (e.state === 'ready') out.ready += e.scored?.length || 0;
    if (e.state === 'needs') out.needs += e.review.open + (e.key ? 0 : 1) + (e.check.keyConflict ? 1 : 0);
  }
  return out;
}

let sending = null;
let again = false;
/**
 * Sends what KaTuroDesk does not have yet (a key given offline, scanned sheets). One sender at a time,
 * so an older list never arrives after a newer one; asked again while sending, it goes round once more.
 * → { sent, unreachable }
 */
export function sendChecks(client) {
  if (sending) {
    again = true;
    return sending;
  }
  sending = (async () => {
    let out;
    do {
      again = false;
      out = await sendAll(client);
    } while (again && !out.unreachable && !client.closed);
    return out;
  })().finally(() => { sending = null; });
  return sending;
}

const sameKey = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);

/** The key given here goes to KaTuroDesk only when it has none; a different one there is never written over. */
async function sendKey(client, path, key) {
  const { answerKey: theirs } = await client.request('test', { path });
  if (theirs && !sameKey(theirs, key)) {
    saveCheck(path, { keyWaiting: false, keyConflict: theirs, recordedAt: null });
    return;
  }
  if (!theirs) await client.request('testKey', { path, key });
  if (sameKey(checkOf(path)?.answerKey, key)) saveCheck(path, { keyWaiting: false });
}

/** The teacher said which key counts (theirs = KaTuroDesk's). Throws when KaTuroDesk can't be reached. */
export async function settleKey(client, path, useTheirs) {
  const c = checkOf(path);
  if (!c?.keyConflict) return;
  const key = useTheirs ? c.keyConflict : c.answerKey;
  if (!useTheirs) await client.request('testKey', { path, key });
  saveCheck(path, { answerKey: key, keyConflict: null, recordedAt: null });
  const copy = copyOf(path);
  if (copy) keepCopy({ ...copy, answerKey: key });
}

async function sendAll(client) {
  let sent = 0;
  for (const [path, c] of Object.entries(read(CHECKS_KEY))) {
    if (!c.unsent && !c.keyWaiting) continue;
    if (client.closed) break;
    try {
      if (c.keyWaiting) await sendKey(client, path, c.answerKey);
      if (c.unsent) await client.request('testSheets', { path, sheets: c.sheets, decisions: c.decisions });
      sent += 1;
    } catch (err) {
      if (isOffline(err)) return { sent, unreachable: true };
      if (err.code !== 'INVALID') continue; // kept and tried again (an older KaTuroDesk, a file open elsewhere…)
    }
    // Sent (or refused for good): only if nothing was scanned or decided meanwhile.
    const now = checkOf(path);
    if (now && sameKey(now.sheets, c.sheets) && sameKey(now.decisions, c.decisions)) saveCheck(path, { unsent: false }, now.at);
  }
  return { sent, unreachable: false };
}

/** Scanned work that KaTuroDesk does not have or that was not recorded (asked about before the phone is cleared). */
export const unrecordedChecks = () => Object.values(read(CHECKS_KEY)).filter((c) => hasSheets(c) && !c.recordedAt).length;
