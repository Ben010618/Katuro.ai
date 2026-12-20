/**
 * tests.js — a "Test": one assessment with its own folder (4. Tests/Test BubbleSheets/<name>/, a test made
 * before 1.35 in 4. Tests/<Class>/<Title>/, or an
 * older Bubble Quizzes/<...>/ folder). The folder's KaTuro bubble quiz.json is the manifest; it
 * knows the class, the record file and column, so the phone and KaTuroDesk never ask twice.
 * Pure code: the caller gives the file paths and a way to read a text file.
 */

import { QUIZ_FILE, CHECK_FILE, PHOTOS_DIR, PHOTO_FILE, parseQuiz, keyProblem, reviewSheets, isPhoneSheet, PHONE_SHEET } from './quiz.js';
import { itemLetters } from './layout.js';
import { hardestItems } from '../generators/answerSheets.js';
import { classNameOfRecord, isClassRecordPath } from '../records/classRecords.js';
import { logPathFor, parseLog, withTestResult, skillTally } from '../agents/learnerLog.js';
import { isUnder } from '../katuroFolders.js';
import { movedPathOf, oldPathOf } from '../folderMoves.js';

export const folderOf = (path) => String(path || '').split('/').slice(0, -1).join('/');
export const isTestFile = (path) => String(path || '').split('/').pop() === QUIZ_FILE;
export const checkPathOf = (path) => `${folderOf(path)}/${CHECK_FILE}`;

/**
 * A photo named in a check file saved before 1.35 ("Tests/G7/Quiz 1/Photos/1.jpg") → the same photo
 * in the test's folder now: the check file's own folder ("4. Tests/G7/Quiz 1 (2)") + the photo's
 * place inside the test. So a test moved under a free name never points at the other test's photos.
 * Keys without a folder (a phone's scans) and keys already in the folder stay as they are.
 */
export function rebasedKey(key, testFolder) {
  const k = String(key);
  if (!k.includes('/')) return k;
  if (!testFolder) return movedPathOf(k);
  if (isUnder(k, testFolder)) return k;
  const moved = movedPathOf(k);
  if (isUnder(moved, testFolder)) return moved;
  // The test folder's older place, by the move log.
  const old = oldPathOf(testFolder);
  if (old && isUnder(k, old)) return testFolder + k.slice(old.length);
  // No log: the test folder by its name (the " (2)" a move added left out).
  const name = testFolder.split('/').pop();
  const plain = name.replace(/ \(\d+\)$/, '');
  const parts = k.split('/');
  for (let i = parts.length - 2; i >= 0; i -= 1) {
    if (parts[i] === name || parts[i] === plain) return [testFolder, ...parts.slice(i + 1)].join('/');
  }
  return moved;
}

const rebased = (o, testFolder) => (o && typeof o === 'object' && !Array.isArray(o)
  ? Object.fromEntries(Object.entries(o).map(([k, v]) => [rebasedKey(k, testFolder), v]))
  : o);

/** The saved check file (reads, decisions, answer key), or null. checkPath: where the check file is (its photos are beside it). */
export function parseCheck(text, checkPath = '') {
  if (typeof text !== 'string') return null;
  try {
    const c = JSON.parse(text);
    if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
    const folder = folderOf(checkPath);
    return { ...c, ...(c.sheets ? { sheets: rebased(c.sheets, folder) } : {}), ...(c.decisions ? { decisions: rebased(c.decisions, folder) } : {}) };
  } catch {
    return null;
  }
}

/** The test's answer key (letters), or null when none is saved or it does not fit the test. */
export function keyOf(quiz, check) {
  const k = check?.answerKey;
  return Array.isArray(k) && k.length === quiz.items ? k : null;
}

/** The photos in the test's Photos folder (any depth). */
export function photosOf(folder, paths = []) {
  const dir = `${folder}/${PHOTOS_DIR}/`.toLowerCase();
  return paths.filter((p) => String(p).toLowerCase().startsWith(dir) && PHOTO_FILE.test(p));
}

/**
 * Bubble sheets made from a class record in the KaTuro folder are a Test of that class
 * (4. Tests/Test BubbleSheets/<name>, and the phone knows where to record): → that record, or null.
 */
export const testClassRecord = (listPath, { home = false } = {}) => (home && isClassRecordPath(listPath) ? listPath : null);

/** recorded if the scores were recorded; checked if photos were read; photos if there are photos; else new. */
export function testStatus({ quiz, check, photos = 0 }) {
  if (quiz.recordedAt) return 'recorded';
  if (check?.sheets && typeof check.sheets === 'object' && Object.keys(check.sheets).length) return 'checked';
  if (photos > 0) return 'photos';
  return 'new';
}

export const STATUS_LABEL = { new: 'New', photos: 'Photos in', checked: 'Checked', recorded: 'Recorded' };

/** The class a test is for: its class name, else its record's name, else the old section text. */
export function classNameOf(quiz) {
  if (quiz.className) return quiz.className;
  if (quiz.recordPath) return classNameOfRecord(quiz.recordPath);
  return quiz.section || '';
}

/** The Test as the phone sees it (the `tests` / `test` requests). */
export function testSummary({ path, quiz, check = null, photos = 0 }) {
  return {
    path,
    folder: folderOf(path),
    title: quiz.title,
    className: classNameOf(quiz),
    setId: quiz.setId,
    items: quiz.items,
    choices: quiz.choices,
    ...(quiz.parts ? { parts: quiz.parts } : {}),
    learners: quiz.learners.length,
    hasKey: Boolean(keyOf(quiz, check)),
    recordPath: quiz.recordPath || null,
    column: quiz.column || null,
    columnLabel: quiz.columnLabel || null,
    photos,
    status: testStatus({ quiz, check, photos }),
    createdAt: quiz.createdAt || null,
  };
}

/**
 * Every test in the folder, newest first.
 *   paths: every file path   readText(path) → Promise of the text, or null when unreadable
 * → [{ test, quiz, check }]
 */
export async function listTests({ paths = [], readText }) {
  const all = new Set(paths);
  const out = [];
  for (const path of paths.filter(isTestFile)) {
    const quiz = parseQuiz(await readText(path).catch(() => null));
    if (!quiz) continue;
    const checkPath = checkPathOf(path);
    const check = all.has(checkPath) ? parseCheck(await readText(checkPath).catch(() => null), checkPath) : null;
    out.push({ test: testSummary({ path, quiz, check, photos: photosOf(folderOf(path), paths).length }), quiz, check });
  }
  return out.sort((a, b) => String(b.test.createdAt || '').localeCompare(String(a.test.createdAt || '')));
}

/** A key from the phone (['A', 'C', …]) checked against the test (the same check as a typed key). → { key } or { error } */
export function validateKey(quiz, key) {
  if (!Array.isArray(key)) return { error: 'Send the answer key as a list of letters.' };
  const clean = key.map((k) => String(k ?? '').trim().toUpperCase());
  const problem = keyProblem(clean, quiz);
  return problem ? { error: problem } : { key: clean };
}

const fail = (message, code) => Object.assign(new Error(message), { code });

/**
 * One test (or older bubble quiz) by its manifest path.
 *   readText(path) → Promise of the text (rejects when the file is not there)
 * → { quiz, raw (the manifest as saved), check, answerKey }; throws { code: 'INVALID' | 'NOT_FOUND' }
 */
export async function loadTest({ path, readText }) {
  const p = String(path || '');
  if (!isTestFile(p)) throw fail('That is not a KaTuro test.', 'INVALID');
  let raw;
  try {
    raw = JSON.parse(await readText(p));
  } catch {
    throw fail('That test is not on KaTuroDesk any more. Refresh the list.', 'NOT_FOUND');
  }
  const quiz = parseQuiz(JSON.stringify(raw));
  if (!quiz) throw fail('That test could not be read by this version of KaTuroDesk.', 'NOT_FOUND');
  const check = parseCheck(await readText(checkPathOf(p)).catch(() => null), checkPathOf(p));
  return { quiz, raw, check, answerKey: keyOf(quiz, check) };
}

/**
 * Marks a test as recorded (manifest recordedAt), after its scores went into the class record,
 * from the phone or on KaTuroDesk. The rest of the manifest is kept. Then each learner's right and
 * wrong items go into the class's learner log (7. Intervention Plans/Learner Progress), for the Intervention Teacher and the
 * Dashboard; a log that cannot be written never undoes the recording.
 *   write(path, text) → Promise   hasPhoto(path) → is that photo still in the folder
 * → { logPath } (the learner log written), or { logPath: null }
 */
export async function markTestRecorded({ path, readText, write, now = new Date(), hasPhoto = () => true }) {
  const { raw } = await loadTest({ path, readText });
  await write(path, JSON.stringify({ ...raw, recordedAt: now.toISOString() }, null, 2));
  return updateProgress({ path, readText, write, hasPhoto });
}

/** A test's column in its class record: 'ww3', or 'Term 2!ww3' in a record with a sheet per term. */
export const columnIdOf = (quiz) => (quiz.column ? `${quiz.recordSheet ? `${quiz.recordSheet}!` : ''}${quiz.column}` : '');

/**
 * Writes a recorded test into its class's learner log again, from the check file as it is now
 * (sheets from a phone that arrive after the recording count too). The test replaces its own
 * entry. Nothing for a test that is not recorded. Never throws: → { logPath } or { logPath: null }
 */
export async function updateProgress({ path, readText, write, hasPhoto = () => true }) {
  try {
    const { quiz, check, answerKey } = await loadTest({ path, readText });
    const logPath = logPathFor(classNameOf(quiz));
    if (!quiz.recordedAt || !logPath || !answerKey) return { logPath: null };
    const learners = testResults(quiz, answerKey, liveSheets(check, hasPhoto), check?.decisions || {});
    if (!learners.length) return { logPath: null };
    return await withCheckFile(null, logPath, async () => {
      const log = parseLog(await readText(logPath).catch(() => null), classNameOf(quiz));
      const res = withTestResult(log, {
        id: progressId(quiz, path),
        title: quiz.title,
        date: String(quiz.recordedAt).slice(0, 10),
        column: quiz.columnLabel || '',
        columnKey: columnIdOf(quiz),
        skills: Array.from({ length: quiz.items }, (_, i) => (Array.isArray(quiz.skills) ? String(quiz.skills[i] ?? '') : '')),
        learners,
      });
      if (res.error) throw new Error(res.error);
      await write(logPath, JSON.stringify(res.log, null, 2));
      return { logPath };
    });
  } catch (err) {
    console.warn('The learner log could not be written:', err);
    return { logPath: null };
  }
}

/** A test's id in the learner log: its set id and a short fingerprint of its folder (FNV-1a), always short. */
function progressId(quiz, path) {
  let h = 0x811c9dc5;
  for (const ch of folderOf(path).toLowerCase()) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0;
  return `${quiz.setId}:${h.toString(16).padStart(8, '0')}`;
}

/**
 * Before KaTuroDesk saves its copy of the check file: what is on the disk now is kept (photos read
 * and decisions made elsewhere), and a key saved elsewhere (the phone's testKey) since `seenKey`
 * was read wins over the panel's older one. What only KaTuroDesk's phone link writes (the column the
 * scans were given, recordTo, and the 5. Checked Papers folder) is always the disk's.
 */
export function mergeCheck(own, disk, seenKey = null) {
  if (!disk) return own;
  const keyFromElsewhere = JSON.stringify(disk.answerKey ?? null) !== JSON.stringify(seenKey ?? null);
  const mine = { ...(own || {}) };
  delete mine.recordTo;
  delete mine.checkedFolder;
  return {
    ...disk,
    ...mine,
    sheets: { ...(disk.sheets || {}), ...(own.sheets || {}) },
    decisions: Object.fromEntries([...new Set([...Object.keys(disk.decisions || {}), ...Object.keys(own.decisions || {})])].map((id) => [id, joinDecisions(own.decisions?.[id], disk.decisions?.[id])])),
    ...(keyFromElsewhere ? { answerKey: disk.answerKey ?? null, keyText: disk.keyText || '' } : {}),
  };
}

/**
 * A test's report: every learner's score, the class average, and the items most learners missed.
 *   sheets, decisions: as in the check file (quiz.js reviewSheets)
 * → { items, checked, open, average, percent, highest, lowest, learners: [{ n, name, score | null }], hard: [{ item, correct, percent, answer }] }
 */
export function testReport(quiz, key, sheets = {}, decisions = {}) {
  const { review, scored } = scoredSheets(quiz, key, sheets, decisions);
  const byLearner = new Map(scored.map((r) => [r.learner, r.score]));
  const scores = [...byLearner.values()];
  const average = scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null;
  return {
    items: quiz.items,
    checked: scores.length,
    open: review.open,
    average,
    percent: average === null ? null : Math.round((average / quiz.items) * 100),
    highest: scores.length ? Math.max(...scores) : null,
    lowest: scores.length ? Math.min(...scores) : null,
    learners: quiz.learners.map((l) => ({ n: l.n, name: l.name, score: byLearner.has(l.n) ? byLearner.get(l.n) : null })),
    hard: key && scored.length ? hardestItems(scored, key.length).map((h) => ({ ...h, answer: key[h.item - 1] })) : [],
    skills: skillGaps(quiz, scored),
  };
}

/** The sheets that count: one scored sheet per learner (the teacher settled the rest). */
function scoredSheets(quiz, key, sheets, decisions) {
  const review = reviewSheets(quiz, key, sheets, decisions);
  return { review, scored: review.rows.filter((r) => Number.isFinite(r.score) && review.byLearner.get(r.learner) === r) };
}

/** Each checked learner's right (true) and wrong (false) items. → [{ name, lrn, correct: [boolean, …] }] */
export function testResults(quiz, key, sheets = {}, decisions = {}) {
  const byN = new Map(quiz.learners.map((l) => [l.n, l]));
  return scoredSheets(quiz, key, sheets, decisions).scored
    .filter((r) => byN.has(r.learner) && Array.isArray(r.responses))
    .map((r) => ({ name: byN.get(r.learner).name, lrn: byN.get(r.learner).lrn || '', correct: r.responses.map((x) => x === 1) }));
}

/** The class's result on each skill of a test with skill tags, weakest first (the learner log's tally). */
function skillGaps(quiz, scored) {
  if (!Array.isArray(quiz.skills) || !scored.length) return [];
  return skillTally(Array.from({ length: quiz.items }, (_, i) => String(quiz.skills[i] ?? '')), scored.map((r) => r.responses), quiz.title);
}

/** The sheets that count: scanned on a phone, or with their photo still there. */
export const liveSheets = (check, hasPhoto) => Object.fromEntries(Object.entries(check?.sheets || {}).filter(([id]) => isPhoneSheet(id) || hasPhoto(id)));

/** Two decisions about the same sheet (KaTuroDesk's, a phone's) as one: where they differ, the later counts. */
function joinDecisions(a, b) {
  if (!a || !b) return a || b;
  const [old, late] = (b.at || 0) > (a.at || 0) ? [a, b] : [b, a];
  return { ...old, ...late, ...(old.answers || late.answers ? { answers: { ...(old.answers || {}), ...(late.answers || {}) } } : {}) };
}

// One reader-then-writer of a check file at a time (the Check panel and a phone's request), so
// neither writes over what the other just saved.
const queues = new Map();
export function withCheckFile(handle, path, fn) { // also the learner log's queue (handle null)
  const key = `${handle?.rootPath || ''}/${path}`.replace(/[\\/]+/g, '/').toLowerCase();
  const run = (queues.get(key) || Promise.resolve()).then(fn);
  const settled = run.catch(() => {});
  queues.set(key, settled);
  settled.then(() => { if (queues.get(key) === settled) queues.delete(key); });
  return run;
}

const own = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.entries(o) : []);
/** One scanned sheet or decision from the phone, checked: only this quiz's items and letters. */
function cleanAnswers(quiz, raw, extra) {
  const out = {};
  for (const [item, a] of own(raw)) {
    const n = Number(item);
    if (Number.isInteger(n) && n >= 1 && n <= quiz.items && (a === '' || extra.includes(a) || itemLetters(quiz, n).includes(a))) out[n] = a;
  }
  return out;
}

const learnerNo = (n, most = 999) => (Number.isInteger(n) && n >= 0 && n <= most ? n : null);
/**
 * The check file with a phone's scanned sheets added. Nothing is ever taken away: every scan has its
 * own id, decisions made here and on the phone are joined (the later counts), and photos, the key and other phones stay.
 */
export function withPhoneSheets(quiz, check, deviceId, sheets, decisions) {
  const mine = `${PHONE_SHEET}${String(deviceId).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24)}:`;
  const next = { answerKey: null, keyText: '', ...(check || {}), sheets: { ...(check?.sheets || {}) }, decisions: { ...(check?.decisions || {}) } };
  for (const [id, s] of own(sheets).slice(0, 400)) {
    const name = String(id).replace(/[^A-Za-z0-9 -]/g, '').slice(0, 30);
    if (!name || s?.ok !== true) continue;
    const answers = cleanAnswers(quiz, s.answers, ['?']);
    for (let i = 1; i <= quiz.items; i += 1) if (!(i in answers)) answers[i] = '?'; // missing or odd: for the teacher to look at
    const notes = Object.fromEntries(own(s.notes).filter(([i, t]) => answers[i] === '?' && typeof t === 'string').map(([i, t]) => [i, t.slice(0, 40)]));
    next.sheets[mine + name] = { ok: true, number: learnerNo(s.number), ...(learnerNo(s.shaded, 9999) !== null || s.shaded === '?' ? { shaded: s.shaded } : {}), ...(learnerNo(s.clash) ? { clash: s.clash } : {}), answers, notes };
    const d = own(decisions).find(([x]) => x === id)?.[1];
    if (d && typeof d === 'object') {
      const decision = {
        ...(Number.isFinite(d.at) ? { at: d.at } : {}),
        ...(typeof d.skip === 'boolean' ? { skip: d.skip } : {}),
        ...(Number.isInteger(d.learner) ? { learner: d.learner } : {}),
        ...(own(d.answers).length ? { answers: cleanAnswers(quiz, d.answers, []) } : {}),
      };
      next.decisions[mine + name] = joinDecisions(next.decisions[mine + name], decision);
    }
  }
  return next;
}

/** The check file with this key saved in it (reads and decisions kept). */
export function withKey(check, key) {
  return { sheets: {}, decisions: {}, ...(check || {}), answerKey: key, keyText: key.join('') };
}
