/**
 * deskRequests.js — what KaTuroDesk does when a linked phone asks (runs in the KaTuroDesk
 * window, which has the readers and writers; the main process only carries the encrypted
 * messages, see electron/linkService.cjs).
 *
 *   classes                 → the class records in 6. Score Sheets, each with its readiness
 *   class   { path }        → learners (by LRN), the WW/PT/QA columns, the scores already in
 *   record  { id, path, column, hps, scores, overwrite } → writes one task's scores
 *   quizzes                 → bubble quizzes in the KaTuro folder
 *   quiz    { path }        → one quiz and its answer key (the phone checks the sheets itself)
 *   tests                   → every Test (4. Tests/Test BubbleSheets/<name>, the older 4. Tests/<class>/<title> and Bubble Quizzes), newest first
 *   test    { path }        → one Test: { quiz, answerKey, test }
 *   testKey { path, key }   → saves the answer key in the test's KaTuro check.json
 *   testRecorded { path }   → marks the test as recorded (manifest recordedAt)
 *   testCreate { recordPath, title, column, items & choices | parts, paper, perPage, blanks } → a new test (bubble sheets) for a class
 *   testSheets { path, sheets, decisions } → keeps the sheets scanned on this phone with the test
 *   testResults { path }    → the test's report: scores, average, the items most learners missed
 *
 * The scanner (KaTuro App 3, KaTuroDesk 1.35):
 *   book { path }           → one Record Book: the class record's learners (names, LRNs, sex, in its order) and
 *                             its tests with their quiz, answer key and the learners already checked (done),
 *                             kept on the phone to scan with no Wi-Fi
 *   scanResults { path, uploadId, sheets, decisions, results, absent, notInRecord, unread, skipped, scannedAt }
 *                           → the sheets go into the test's KaTuro check.json (as testSheets); the reviewed batch
 *                             into 5. Checked Papers/<test name>/KaTuro scan results.json (bubble/scanResults.js),
 *                             once per uploadId, scored again with KaTuroDesk's key (keyChanged when that
 *                             differs). Nothing is recorded: onResults() is the hook for phase 6.
 *
 * Writing: a backup in KaTuro Backups first, every time, then the scores go straight into the
 * class record (one file per class; localFileSystem.saveWorkingCopy edits 6. Score Sheets in place).
 * If the file is open in Excel, nothing is changed and the teacher is told to close it. The
 * records rule: LRN matching only, ready class records only, no silent overwrite.
 * A recording sent twice (the phone's answer got lost on the Wi-Fi) is written once.
 */
import { readDocument } from '../desk/readers/index.js';
import { applyEdits } from '../desk/docmap/index.js';
import { readClassRecord, columnLabelOf, planRecord } from '../desk/records/recordSheet.js';
import { statedTermOf, termSheetsIn } from '../desk/records/currentTerm.js';
import { classNameOfRecord, parseClassRecordFileName } from '../desk/records/classRecords.js';
import { detectClassRecords, recordClassOf, sameClass } from '../desk/records/recordDetect.js';
import { QUIZ_FILE, CHECK_FILE, parseQuiz, newQuiz, claimQuizFolder, writeQuizFolder, testNameFor } from '../desk/bubble/quiz.js';
import { RESULTS_FILE, resultsPathOf, checkedFolderOf, checkedNameOf, otherFolderOf, resultsFileIsFor, parseScanResults, cleanUpload, rescoreUpload, mergeScanResults, learnersInResults, pendingByTest, pendingScanResults, pendingScores, pendingAbsent, markScanResultsRecorded } from '../desk/bubble/scanResults.js';
import { listTests, testSummary, checkPathOf, folderOf, photosOf, validateKey, withKey, withCheckFile, withPhoneSheets, liveSheets, testReport, loadTest, markTestRecorded, updateProgress, keyOf } from '../desk/bubble/tests.js';
import { logPathFor, parseLog, withoutColumn } from '../desk/agents/learnerLog.js';
import { flattenFileTree, readDirectoryRecursively, readFileBytes, saveWorkingCopy, workingCopyPath, isFileOpenError, writeFileToDirectory, fileExists, backupFile, sha256Hex } from '../localFileSystem.js';
import { SYSTEM_DIRS } from '../desk/systemFolders.js';
import { movedPathOf } from '../desk/folderMoves.js';
import { attendancePathFor, isAttendanceFile, newAttendanceWorkbook, readAttendance, writeAttendance, MARKS } from '../desk/records/attendance.js';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const SKIP_DIRS = SYSTEM_DIRS;
const KEEP_APPLIED = 300;

export class RequestError extends Error {
  constructor(message, code = 'ERROR', extra = {}) {
    super(message);
    this.code = code;
    Object.assign(this, extra);
  }
}

/** Remembers recordings already written (by the phone's id), so a resend is not written twice. */
function memoryAppliedStore() {
  const m = new Map();
  return { get: (id) => m.get(id), set: (id, v) => { m.set(id, v); if (m.size > KEEP_APPLIED) m.delete(m.keys().next().value); } };
}

export function localAppliedStore(key = 'katuro-phone-applied-v1') {
  const load = () => { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; } };
  return {
    get: (id) => load().find((x) => x.id === id)?.result,
    set: (id, result) => {
      try { localStorage.setItem(key, JSON.stringify([...load().filter((x) => x.id !== id), { id, result }].slice(-KEEP_APPLIED))); } catch { /* full */ }
    },
  };
}

/**
 * The history of recordings made from the phone (newest last), for "who changed what, when"
 * and Undo. Each entry: { id, at, device, path, class, column, columnLabel, cells: [{ lrn, name, before, after }],
 * hps: { before, after } | null, undoneAt }.
 */
const KEEP_HISTORY = 300;
function memoryHistoryStore() {
  let list = [];
  return { all: () => list, add: (e) => { list = [...list, e].slice(-KEEP_HISTORY); }, update: (id, patch) => { list = list.map((e) => (e.id === id ? { ...e, ...patch } : e)); } };
}
export function localHistoryStore(key = 'katuro-phone-history-v1') {
  // A recording made before 1.35 names its class record in the older Records folder: where it is now.
  const moved = (e) => (e && typeof e.path === 'string' ? { ...e, path: movedPathOf(e.path) } : e);
  const load = () => { try { return JSON.parse(localStorage.getItem(key) || '[]').map(moved); } catch { return []; } };
  const save = (l) => { try { localStorage.setItem(key, JSON.stringify(l.slice(-KEEP_HISTORY))); } catch { /* full */ } };
  return { all: load, add: (e) => save([...load(), e]), update: (id, patch) => save(load().map((e) => (e.id === id ? { ...e, ...patch } : e))) };
}

const isWorkingCopy = (p) => workingCopyPath(p) === p;

/**
 * handle   — the KaTuro folder (localFileSystem handle: 'electron' in the app, virtual in tests)
 * applied  — memoryAppliedStore() / localAppliedStore()
 * history  — memoryHistoryStore() / localHistoryStore(): recordings from the phone, for Undo
 * onWrote(path) — after a class record was written (KaTuroDesk refreshes its file list)
 * onResults({ testPath, resultsPath, uploadId, keyChanged }) — after a phone's scanned batch was kept (phase 6 records it)
 * onRecorded({ testPath, recordPath, sheet, column }) — after scanned results were recorded (the hook for phase 7)
 *
 * Not requests a phone can make (KaTuroDesk itself calls them, scanRecorder.js):
 *   handler.recordScans({ testPath, targetFor, run, onlyApproved, approve })  records a test's scanned batches not recorded yet
 *   handler.pendingScans(testPath?)                the tests with scanned batches not recorded yet (or that
 *                                                  test's only, from its own results file), [{ testPath, approved, unapproved }]
 *   handler.undoRecording(id)                      takes back one recording (as the phone's Undo)
 */
export function createDeskRequestHandler({ handle, applied = memoryAppliedStore(), history = memoryHistoryStore(), onWrote = () => {}, onResults = () => {}, onRecorded = () => {}, now = () => Date.now() }) {
  let queue = Promise.resolve(); // one write at a time

  const allFiles = async () => flattenFileTree(await readDirectoryRecursively(handle)).filter((f) => f.kind !== 'directory' && !SKIP_DIRS.test(f.path));

  // A class record's cells are read once (cached by path, date and size).
  const readParsed = async (p) => readDocument({ bytes: await readFileBytes(handle, p), name: p.split('/').pop() });

  async function recordFiles() {
    const files = await allFiles();
    const paths = new Set(files.map((f) => f.path));
    // The class records: named so, or told by their Grade & Section and Learning Area cells.
    const records = new Set(await detectClassRecords(files.filter((f) => !isWorkingCopy(f.path) && !isAttendanceFile(f.path)), readParsed));
    return files
      .filter((f) => records.has(f.path))
      .map((f) => {
        // A record is edited in place (backup first). A "(KaTuro edit)" copy made by an earlier
        // version, or for a file outside the KaTuro folder, holds the latest scores: work goes on there.
        const copy = workingCopyPath(f.path);
        const source = paths.has(copy) ? copy : f.path;
        return { path: f.path, name: f.name, source };
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }

  // sheet: read that sheet (an undo, on the sheet its recording wrote); else the record's current term.
  // asMade: a test made before 1.36 kept no term; its column was read on the stated term, else the first sheet.
  async function load(path, { sheet = '', asMade = false } = {}) {
    const files = await recordFiles();
    const f = files.find((x) => x.path === path);
    if (!f) throw new RequestError('That class record is not in your 6. Score Sheets folder any more. Refresh the list.', 'NOT_FOUND');
    const bytes = await readFileBytes(handle, f.source);
    const parsed = await readDocument({ bytes, name: f.source.split('/').pop() });
    const record = readClassRecord(parsed, sheet ? { sheet } : asMade ? { term: statedTermOf(parsed) } : undefined);
    return { file: f, bytes, record };
  }

  const summary = (f, record) => {
    const cls = recordClassOf(f.path); // its cells' Grade & Section and Learning Area, else its name
    if (record.error) return { path: f.path, name: classNameOfRecord(f.name), ...(cls || {}), ready: false, problems: [record.error], learnerCount: 0 };
    return {
      path: f.path,
      name: classNameOfRecord(f.name),
      ...(cls || {}),
      ready: record.ready,
      problems: record.problems.slice(0, 5).map((p) => p.detail),
      learnerCount: record.learners.length,
    };
  };

  async function classes() {
    const out = [];
    for (const f of await recordFiles()) {
      try {
        const bytes = await readFileBytes(handle, f.source);
        out.push(summary(f, readClassRecord(await readDocument({ bytes, name: f.source.split('/').pop() }))));
      } catch {
        out.push({ path: f.path, name: classNameOfRecord(f.name), ready: false, problems: ['This file could not be read. It may be open in Excel or damaged.'], learnerCount: 0 });
      }
    }
    return { classes: out };
  }

  async function oneClass({ path }) {
    const { file, record } = await load(path);
    if (record.error) throw new RequestError(record.error, 'NOT_A_RECORD');
    return { ...summary(file, record), learners: record.learners, columns: record.columns, scores: record.scores };
  }

  /** Writes edits into the class record (backup first). → saveWorkingCopy's result */
  async function writeRecord(file, bytes, edits) {
    const out = await applyEdits(bytes, file.source.split('/').pop(), edits);
    const skipped = out.skipped || [];
    if (skipped.length === edits.length) throw new RequestError('None of the scores could be written: those cells hold formulas or are protected. Check the class record on KaTuroDesk.', 'NOT_WRITTEN');
    let saved;
    try {
      // Refused if the record changed after it was read (e.g. a KaTuroDesk task saved it).
      saved = await saveWorkingCopy(handle, file.source, out.bytes, XLSX_MIME, new Date(now()), { baseHash: await sha256Hex(bytes) });
    } catch (err) {
      if (err.code === 'FILE_OPEN' || isFileOpenError(err)) throw new RequestError(`${file.name} is open in Excel on the computer. Close it there, then send again.`, 'FILE_OPEN');
      if (err.code === 'FILE_CHANGED') throw new RequestError(`${file.name} changed on KaTuroDesk just now. Send again.`, 'FILE_CHANGED');
      throw err;
    }
    onWrote(saved.path);
    return { saved, skipped };
  }

  // sheet: KaTuroDesk's own recordings only (a test's scans stay in the term they started in).
  // newHps: a test's own column with no scores yet takes the test's number of items.
  async function record(args, device, { sheet = '', newHps = false } = {}) {
    const id = String(args.id || '');
    if (id && applied.get(id)) return { ...applied.get(id), repeated: true };
    const { file, bytes, record: rec } = await load(String(args.path || ''), { sheet });
    const plan = planRecord(rec, { column: args.column, hps: args.hps, scores: args.scores || [], overwrite: Boolean(args.overwrite), newHps });
    if (!plan.ok) throw new RequestError(plan.message, plan.reason.toUpperCase(), { details: { conflicts: plan.conflicts, invalid: plan.invalid, unknown: plan.unknown, hpsInFile: plan.hpsInFile } });
    let saved = null;
    let skipped = [];
    if (plan.edits.length) {
      ({ saved, skipped } = await writeRecord(file, bytes, plan.edits));
      const skippedCells = new Set(skipped.map((s) => s.cell));
      const col = plan.column;
      history.add({
        id: id || `h-${now()}`,
        at: now(),
        device: device?.name || 'Phone',
        path: file.path,
        sheet: rec.sheet, // the sheet written (a term's sheet): the undo goes back to it
        class: classNameOfRecord(file.name),
        column: col.key,
        columnLabel: col.label,
        hps: plan.hpsSet ? { before: col.hps, after: plan.hps } : null,
        cells: plan.written
          .filter((w) => !skippedCells.has(`${col.cell}${rec.learners.find((l) => l.id === w.id)?.row}`))
          .map((w) => ({ id: w.id, lrn: w.lrn, name: w.name, before: w.before ?? null, after: w.score })),
        undoneAt: null,
      });
    }
    const result = {
      ok: true,
      class: classNameOfRecord(file.name),
      column: plan.column.label,
      hps: plan.hps,
      written: plan.written.length,
      unchanged: plan.unchanged,
      skipped: skipped.map((s) => s.cell),
      missing: plan.missing,
      savedTo: saved?.path || null,
      backup: saved?.backups?.[0] || null,
    };
    if (id) applied.set(id, result);
    return result;
  }

  /** Recordings made from the phone, newest first (one class, or all). */
  function recordings({ path } = {}) {
    return {
      history: history.all()
        .filter((e) => !path || e.path === path)
        .slice(-30)
        .reverse()
        .map(({ id, at, device, class: cls, columnLabel, cells, hps, undoneAt }) => ({ id, at, device, class: cls, columnLabel, count: cells.length, hps: hps?.after ?? null, undoneAt, cells: cells.slice(0, 60) })),
    };
  }

  /**
   * Puts back what a phone recording replaced. Only when the cells still hold what that
   * recording wrote: a score changed since then is never overwritten (the teacher is told).
   */
  async function undo({ id } = {}, device) {
    const entry = history.all().find((e) => e.id === id);
    if (!entry) throw new RequestError('That recording is not in the history any more.', 'NOT_FOUND');
    if (entry.undoneAt) return { ok: true, already: true };
    // On the sheet the recording wrote (an older entry has none: the record's current sheet, as before).
    const { file, bytes, record: rec } = await load(entry.path, { sheet: entry.sheet || '' });
    if (rec.error) throw new RequestError(rec.error, 'NOT_A_RECORD');
    const col = rec.columns.find((c) => c.key === entry.column);
    if (!col) throw new RequestError(`${entry.columnLabel} is no longer in ${file.name}.`, 'NO_COLUMN');
    const now0 = rec.scores[entry.column] || {};
    const changedSince = entry.cells.filter((c) => (now0[c.id || c.lrn] ?? null) !== c.after);
    if (changedSince.length) {
      throw new RequestError(`Not undone: ${changedSince.length} score(s) in ${entry.columnLabel} were changed after this recording (${changedSince.slice(0, 3).map((c) => c.name).join(', ')}). Fix them on KaTuroDesk.`, 'CHANGED_SINCE');
    }
    const rows = new Map(rec.learners.map((l) => [l.id, l.row]));
    const edits = entry.cells.filter((c) => rows.has(c.id || c.lrn)).map((c) => ({ sheet: rec.sheet, cell: `${col.cell}${rows.get(c.id || c.lrn)}`, value: c.before }));
    if (entry.hps && col.hpsCell && col.hps === entry.hps.after) edits.push({ sheet: rec.sheet, cell: col.hpsCell, value: entry.hps.before });
    if (edits.length) await writeRecord(file, bytes, edits);
    history.update(id, { undoneAt: now(), undoneBy: device?.name || 'Phone' });
    // Every score of the column taken back: its test no longer counts in the learner log.
    await forgetColumnProgress(file.path, entry.column, entry.sheet || '');
    return { ok: true, restored: edits.length, class: entry.class, column: entry.columnLabel };
  }

  /**
   * After an undo that left the column empty: the tests recorded into it are not recorded any more
   * (so sheets a phone sends later do not put them back), and they leave the class's learner log.
   * Best effort: the undo itself is done.
   */
  const sameSheet = (a, b) => !a || !b || a === b; // none named: any sheet
  async function forgetColumnProgress(recordPath, columnKey, sheet = '') {
    try {
      const left = (await load(recordPath, { sheet })).record.scores?.[columnKey] || {};
      if (Object.keys(left).length) return;
      for (const { test, quiz } of await listTests({ paths: (await allFiles()).map((f) => f.path), readText })) {
        if (quiz.recordedAt && quiz.recordPath === recordPath && quiz.column === columnKey && sameSheet(quiz.recordSheet, sheet)) {
          // (Phone writes run one at a time, so no recording of this test is in between.)
          const raw = JSON.parse(await readText(test.path));
          delete raw.recordedAt;
          await writeFileToDirectory(handle, test.path, JSON.stringify(raw, null, 2), 'application/json');
          onWrote(test.path);
        }
      }
      const logPath = logPathFor(classNameOfRecord(recordPath));
      if (!logPath || !(await fileExists(handle, logPath))) return;
      await withCheckFile(null, logPath, async () => {
        const log = parseLog(await readText(logPath));
        const next = withoutColumn(sheet ? withoutColumn(log, `${sheet}!${columnKey}`) : log, columnKey);
        if (next.tests.length !== log.tests.length) await writeFileToDirectory(handle, logPath, JSON.stringify(next, null, 2), 'application/json');
      });
      onWrote(logPath);
    } catch (err) {
      console.warn('The learner log could not be updated after the undo:', err);
    }
  }

  // ── attendance (6. Score Sheets/Attendance/<class>.xlsx) ──
  async function attendanceFor(path) {
    const { file, record: rec } = await load(String(path || ''));
    if (rec.error) throw new RequestError(rec.error, 'NOT_A_RECORD');
    if (!rec.ready || !rec.learners.some((l) => l.lrn)) throw new RequestError('Attendance needs a class record with a clear full name and a 12-digit LRN for every learner. Fix it on KaTuroDesk first.', 'NOT_READY');
    const attPath = attendancePathFor(file.path);
    const exists = await fileExists(handle, attPath);
    return { file, rec, attPath, exists };
  }

  async function attendanceGet({ path, date } = {}) {
    const { rec, attPath, exists } = await attendanceFor(path);
    const marks = exists ? await readAttendance(await readFileBytes(handle, attPath), String(date || '')) : {};
    return { learners: rec.learners.map(({ lrn, name, sex }) => ({ lrn, name, sex })), marks, file: attPath };
  }

  async function attendance({ id, path, date, marks = {} } = {}) {
    if (id && applied.get(id)) return { ...applied.get(id), repeated: true };
    const { file, rec, attPath, exists } = await attendanceFor(path);
    const known = new Set(rec.learners.map((l) => l.lrn));
    const clean = Object.fromEntries(Object.entries(marks || {}).filter(([lrn, m]) => known.has(lrn) && MARKS.includes(String(m).toUpperCase())));
    if (!Object.keys(clean).length) throw new RequestError('Mark at least one learner.', 'INVALID');
    const learners = rec.learners.map(({ lrn, name }) => ({ lrn, name }));
    const start = exists ? await readFileBytes(handle, attPath) : await newAttendanceWorkbook({ title: classNameOfRecord(file.name), learners });
    const out = await writeAttendance(start, { date, marks: clean, learners });
    try {
      // KaTuro's own attendance file: backed up, then updated in place (never a copy).
      if (exists) await backupFile(handle, attPath, new Date(now()));
      await writeFileToDirectory(handle, attPath, out.bytes, XLSX_MIME, { overwrite: exists });
    } catch (err) {
      if (err.code === 'FILE_OPEN' || isFileOpenError(err)) throw new RequestError(`${attPath.split('/').pop()} is open in Excel on the computer. Close it there, then send again.`, 'FILE_OPEN');
      throw err;
    }
    onWrote(attPath);
    const counts = Object.values(clean).reduce((m, x) => ({ ...m, [x.toUpperCase()]: (m[x.toUpperCase()] || 0) + 1 }), {});
    const result = { ok: true, file: attPath, date, counts, absentStreaks: out.absentStreaks };
    if (id) applied.set(id, result);
    return result;
  }

  async function quizzes() {
    const files = await allFiles();
    const out = [];
    for (const f of files.filter((x) => x.name === QUIZ_FILE)) {
      try {
        const quiz = parseQuiz(new TextDecoder().decode(await readFileBytes(handle, f.path)));
        if (!quiz) continue;
        const folder = f.path.split('/').slice(0, -1).join('/');
        const hasKey = files.some((x) => x.path === `${folder}/${CHECK_FILE}`);
        out.push({ path: f.path, title: quiz.title, section: quiz.section, items: quiz.items, learners: quiz.learners.length, createdAt: quiz.createdAt, hasKey });
      } catch { /* unreadable quiz file: left out */ }
    }
    return { quizzes: out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))) };
  }

  // ── Tests (a quiz folder that knows its class, key, record file and column) ──
  const readText = async (p) => new TextDecoder().decode(await readFileBytes(handle, p));
  const loadOne = async (path) => {
    try {
      return await loadTest({ path, readText });
    } catch (err) {
      throw new RequestError(err.message, err.code || 'NOT_FOUND');
    }
  };

  /** The older request (older phones): the quiz and its key. */
  async function oneQuiz({ path } = {}) {
    const { quiz, answerKey } = await loadOne(path);
    return { quiz, answerKey };
  }

  async function tests() {
    const files = await allFiles();
    return { tests: (await listTests({ paths: files.map((f) => f.path), readText })).map((x) => x.test) };
  }

  async function oneTest({ path } = {}) {
    const { quiz, check, answerKey } = await loadOne(path);
    const paths = (await allFiles()).map((f) => f.path);
    return { quiz, answerKey, test: testSummary({ path, quiz, check, photos: photosOf(folderOf(path), paths).length }) };
  }

  async function testKey({ path, key } = {}) {
    await withCheckFile(handle, checkPathOf(path), async () => {
      const { quiz, check } = await loadOne(path);
      const res = validateKey(quiz, key);
      if (res.error) throw new RequestError(res.error, 'INVALID');
      await writeFileToDirectory(handle, checkPathOf(path), JSON.stringify(withKey(check, res.key), null, 2), 'application/json');
    });
    onWrote(checkPathOf(path));
    return { ok: true };
  }

  async function testRecorded({ path } = {}) {
    let logPath;
    try {
      // The photos still in the folder (as the report counts them), for the learner log.
      const paths = new Set((await allFiles()).map((f) => f.path));
      ({ logPath } = await markTestRecorded({ path, readText, write: (p, text) => writeFileToDirectory(handle, p, text, 'application/json'), now: new Date(now()), hasPhoto: (p) => paths.has(p) }));
    } catch (err) {
      throw err.code ? new RequestError(err.message, err.code) : err;
    }
    onWrote(path);
    if (logPath) onWrote(logPath);
    return { ok: true };
  }

  /** A new test for one ready class: its sheets (PDF), manifest and Photos folder, as KaTuroDesk makes them. */
  async function testCreate(args = {}) {
    const { file, record } = await load(args.recordPath);
    if (record.error) throw new RequestError(record.error, 'NOT_A_RECORD');
    if (!record.ready) throw new RequestError(`${file.name} is not ready: ${record.problems[0]?.detail || 'check its class list on KaTuroDesk.'}`, 'NOT_READY');
    const col = args.column ? record.columns.find((c) => c.key === args.column) : null;
    if (args.column && !col) throw new RequestError('That column is not in the class record any more. Choose it again.', 'INVALID');
    const res = newQuiz({
      title: String(args.title || '').slice(0, 80),
      className: classNameOfRecord(file.path),
      section: classNameOfRecord(file.path),
      items: args.items,
      choices: args.choices,
      parts: Array.isArray(args.parts) ? args.parts : null,
      paper: String(args.paper || 'a4'),
      perPage: Number(args.perPage) || 1,
      blanks: args.blanks,
      learners: record.learners.map((l) => ({ name: l.name, lrn: l.lrn })),
      recordPath: file.path,
      column: col?.key,
      columnLabel: col ? columnLabelOf(col) : null,
      recordSheet: col && termSheetsIn([record.sheet]).length ? record.sheet : '',
    }, { now: new Date(now()) });
    if (!res.ok) throw new RequestError(res.problems.join(' '), 'INVALID');
    // Its name as on KaTuroDesk: "Grade 10 Dao - Quiz 1", the subject only when that section has several.
    const cls = recordClassOf(file.path);
    if (cls?.gradeLevel && cls.section) res.quiz.testName = testNameFor(cls, res.quiz.title, (await recordFiles()).map((r) => recordClassOf(r.path)));
    const folder = await claimQuizFolder(res.quiz, { home: true, exists: (p) => fileExists(handle, p) });
    const { quiz } = await writeQuizFolder({ quiz: res.quiz, folder, write: (p, content, mime, opts) => writeFileToDirectory(handle, p, content, mime, opts) });
    const path = `${folder}/${QUIZ_FILE}`;
    onWrote(path);
    return { quiz, answerKey: null, test: testSummary({ path, quiz }) };
  }

  async function testSheets({ path, sheets, decisions } = {}, device) {
    if (!device?.id) throw new RequestError('This phone is not known.', 'INVALID');
    let recorded = false;
    await withCheckFile(handle, checkPathOf(path), async () => {
      const { quiz, check } = await loadOne(path);
      recorded = Boolean(quiz.recordedAt);
      await writeFileToDirectory(handle, checkPathOf(path), JSON.stringify(withPhoneSheets(quiz, check, device.id, sheets, decisions), null, 2), 'application/json');
    });
    onWrote(checkPathOf(path));
    // Sheets that reach KaTuroDesk after the test was recorded still count in the learner log.
    if (recorded) {
      const paths = new Set((await allFiles()).map((f) => f.path));
      const { logPath } = await updateProgress({ path, readText, write: (p, text) => writeFileToDirectory(handle, p, text, 'application/json'), hasPhoto: (p) => paths.has(p) });
      if (logPath) onWrote(logPath);
    }
    return { ok: true };
  }

  async function testResults({ path } = {}) {
    const { quiz, check, answerKey } = await loadOne(path);
    const paths = new Set((await allFiles()).map((f) => f.path));
    return { report: testReport(quiz, answerKey, liveSheets(check, (p) => paths.has(p)), check?.decisions || {}), hasKey: Boolean(answerKey), recordedAt: quiz.recordedAt || null };
  }

  // ── the scanner (KaTuro App 3) ──
  const MAX_BOOK_TESTS = 30;
  const readIf = async (p) => ((await fileExists(handle, p)) ? readText(p) : '');
  /** The learners already checked in a test: its sheets on KaTuroDesk and the batches in 5. Checked Papers. */
  async function learnersDone(path, quiz, check) {
    const known = new Set(quiz.learners.map((l) => l.n));
    const done = new Set();
    for (const [id, s] of Object.entries(check?.sheets || {})) {
      const d = check?.decisions?.[id] || {};
      const n = Number.isInteger(d.learner) ? d.learner : s?.number;
      if (!d.skip && s?.ok && known.has(n)) done.add(n);
    }
    const raw = await readIf(resultsPathOf(path, quiz, check)).catch(() => '');
    if (raw && resultsFileIsFor(raw, path)) for (const n of learnersInResults(parseScanResults(raw, path, quiz), path)) done.add(n);
    return [...done].sort((x, y) => x - y);
  }

  /** One Record Book: what the phone keeps to scan this class with no Wi-Fi. */
  async function book({ path } = {}) {
    const { file, record: rec } = await load(String(path || ''));
    if (rec.error) throw new RequestError(rec.error, 'NOT_A_RECORD');
    const cls = recordClassOf(file.path);
    const files = await allFiles();
    // Its tests: made from this record, or for its class (a test made before its record was told by its cells).
    const ofThis = (quiz) => quiz.recordPath === file.path || (cls && sameClass(parseClassRecordFileName(quiz.className || ''), cls));
    const tests = [];
    for (const { test, quiz, check } of await listTests({ paths: files.map((f) => f.path), readText })) {
      if (tests.length >= MAX_BOOK_TESTS || !ofThis(quiz)) continue;
      // done: learners already checked (the phone does not count them absent).
      tests.push({ test, quiz, answerKey: keyOf(quiz, check), done: await learnersDone(test.path, quiz, check) });
    }
    return {
      book: summary(file, rec),
      learners: rec.learners.map(({ name, lrn, sex }) => ({ name, lrn, sex })),
      tests,
    };
  }

  /**
   * The test's folder in 5. Checked Papers: the one kept in its check.json, else its name, else "<name> (2)"…
   * when another test's results are there (two older tests can have one name).
   */
  async function checkedFolderFor(path, quiz, check) {
    // The folder kept in check.json, when it is a safe one (checkedFolderOf refuses ".." and empty parts).
    if (check?.checkedFolder && checkedFolderOf(path, quiz, check) === check.checkedFolder) return check.checkedFolder;
    for (let n = 1; n <= 50; n += 1) {
      const folder = n === 1 ? checkedFolderOf(path, quiz) : otherFolderOf(path, quiz, n);
      if (resultsFileIsFor(await readIf(`${folder}/${RESULTS_FILE}`), path)) return folder;
    }
    throw new RequestError('5. Checked Papers has too many tests with this name. Rename one of them on KaTuroDesk.', 'INVALID');
  }

  /**
   * A batch the phone scanned and reviewed: its sheets with the test, the batch in 5. Checked Papers. Once per
   * uploadId. The scores are worked out again with KaTuroDesk's key (the phone's may be older).
   */
  async function scanResults(args = {}, device) {
    if (!device?.id) throw new RequestError('This phone is not known.', 'INVALID');
    const path = String(args.path || '');
    const { quiz, check } = await loadOne(path);
    const clean = cleanUpload(args, quiz);
    if (clean.error) throw new RequestError(clean.error, 'INVALID');
    const folder = await checkedFolderFor(path, quiz, check);
    const resultsPath = `${folder}/${RESULTS_FILE}`;
    let repeated = false;
    let keyChanged = false;
    await withCheckFile(handle, resultsPath, async () => {
      const upload = rescoreUpload(clean.upload, quiz, keyOf(quiz, check), args.sheets, args.decisions);
      const out = mergeScanResults(parseScanResults(await readIf(resultsPath), path, quiz), upload, { device: device.name || 'Phone', now: new Date(now()), testPath: path });
      repeated = out.repeated;
      if (repeated) return;
      keyChanged = upload.keyChanged;
      // The sheets first (the Test Checker's place), with the folder chosen for the test.
      await withCheckFile(handle, checkPathOf(path), async () => {
        const { check: latest } = await loadOne(path);
        const next = { ...withPhoneSheets(quiz, latest, device.id, args.sheets, args.decisions), checkedFolder: folder };
        await writeFileToDirectory(handle, checkPathOf(path), JSON.stringify(next, null, 2), 'application/json');
      });
      onWrote(checkPathOf(path));
      await writeFileToDirectory(handle, resultsPath, JSON.stringify(out.file, null, 2), 'application/json');
      onWrote(resultsPath);
    });
    if (!repeated) {
      try { onResults({ testPath: path, resultsPath, uploadId: clean.upload.uploadId, keyChanged }); } catch { /* the batch is kept */ }
    }
    return { ok: true, repeated, keyChanged, folder, resultsPath };
  }

  // ── recording scanned results (phase 6) ──
  const normName = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9ñ]+/g, '');
  const round2 = (n) => Math.round(n * 100) / 100;

  /**
   * The tests with scanned batches not recorded yet (every results file in 5. Checked Papers).
   * approved: some waiting batch was said yes to (Record now, or its recording time came; approvedAt in
   * the file) · unapproved: the uploadIds of the waiting batches not said yes to yet.
   * → [{ testPath, approved, unapproved }]
   */
  async function pendingScans(testPath = '') {
    const out = new Map();
    let raws;
    if (testPath) {
      const { quiz, check } = await loadOne(String(testPath));
      raws = [await readIf(resultsPathOf(testPath, quiz, check))];
    } else {
      raws = [];
      for (const f of await allFiles()) if (f.name === RESULTS_FILE) raws.push(await readText(f.path).catch(() => ''));
    }
    for (const raw of raws) {
      for (const t of pendingByTest(parseScanResults(raw))) {
        if (testPath && t.testPath !== testPath) continue;
        const was = out.get(t.testPath) || { testPath: t.testPath, approved: false, unapproved: [] };
        out.set(t.testPath, {
          testPath: t.testPath,
          approved: was.approved || t.uploads.some((u) => u.approvedAt),
          unapproved: [...was.unapproved, ...t.uploads.filter((u) => !u.approvedAt).map((u) => u.uploadId)],
        });
      }
    }
    return [...out.values()];
  }

  /**
   * The teacher said yes (or the recording time came): those waiting batches are marked approvedAt, so a
   * restart keeps it. ids: the uploadIds the question was about; 'all': every waiting batch (the recording time).
   */
  async function approveScans({ testPath, ids = [] } = {}) {
    const { quiz, check } = await loadOne(String(testPath || ''));
    const resultsPath = resultsPathOf(testPath, quiz, check);
    let changed = false;
    await withCheckFile(handle, resultsPath, async () => {
      const file = parseScanResults(await readIf(resultsPath), testPath, quiz);
      const asked = (u) => ids === 'all' || (Array.isArray(ids) && ids.includes(u.uploadId));
      const waiting = new Set(pendingScanResults(file, testPath).filter((u) => !u.approvedAt && asked(u)).map((u) => u.uploadId));
      if (!waiting.size) return;
      changed = true;
      const at = new Date(now()).toISOString();
      const next = { ...file, uploads: file.uploads.map((u) => (waiting.has(u.uploadId) ? { ...u, approvedAt: at } : u)) };
      await writeFileToDirectory(handle, resultsPath, JSON.stringify(next, null, 2), 'application/json');
    });
    if (changed) onWrote(resultsPath);
    return { ok: true };
  }

  /**
   * Every test's claim on a class record's column: its own column (manifest, for its record; any sheet) or
   * the one its scans were given (check.json / results file recordTo, that sheet). Read once per run
   * (run.claims: a recording run of several tests lists the folder once; its own claims are added).
   * → [{ testPath, path, column, sheet }]
   */
  async function claimsOf(run) {
    if (run?.claims) return run.claims;
    const claims = [];
    const files = await allFiles();
    for (const { test, quiz, check } of await listTests({ paths: files.map((f) => f.path), readText })) {
      if (quiz.column && quiz.recordPath) claims.push({ testPath: test.path, path: quiz.recordPath, column: quiz.column, sheet: quiz.recordSheet || '' });
      const to = check?.recordTo;
      if (to?.path && to.column) claims.push({ testPath: test.path, path: to.path, column: to.column, sheet: to.sheet || '' });
    }
    for (const f of files) {
      if (f.name !== RESULTS_FILE) continue;
      const t = parseScanResults(await readText(f.path).catch(() => '')).test;
      const to = t?.recordTo;
      if (t?.path && to?.path && to.column) claims.push({ testPath: t.path, path: to.path, column: to.column, sheet: to.sheet || '' });
    }
    if (run) run.claims = claims;
    return claims;
  }
  /** The columns of a class record other tests have (on this sheet). */
  const claimedColumns = (claims, recordPath, sheet, testPath) => new Set(claims
    .filter((c) => c.testPath !== testPath && c.path === recordPath && sameSheet(c.sheet, sheet))
    .map((c) => c.column));

  /** Keeps a test's column as its own (check.json and its results file): no other test takes it, the term stays. */
  async function claimColumn(testPath, resultsPath, quiz, recordTo) {
    const checkPath = checkPathOf(testPath);
    await withCheckFile(handle, checkPath, async () => {
      const text = await readIf(checkPath);
      let raw;
      try { raw = text ? JSON.parse(text) : {}; } catch { return; } // a damaged check.json is left as it is
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
      await writeFileToDirectory(handle, checkPath, JSON.stringify({ ...raw, recordTo }, null, 2), 'application/json');
    });
    onWrote(checkPath);
    await withCheckFile(handle, resultsPath, async () => {
      const latest = parseScanResults(await readIf(resultsPath), testPath, quiz);
      await writeFileToDirectory(handle, resultsPath, JSON.stringify({ ...latest, test: { ...latest.test, recordTo } }, null, 2), 'application/json');
    });
    onWrote(resultsPath);
  }

  /**
   * Records a test's scanned batches not recorded yet into its class record (the Test Encoder, phase 6).
   * Where (the rule of BubbleCheck and the chat's record_quiz_scores): the record this test's scans were
   * given before, else targetFor(testPath, quiz, { record, targets }) = testSheetOf (the class's chosen
   * score sheet, else the test's own detected class record); without targetFor its own record. Never a guess.
   * The sheet: the one given before (a late batch stays in its term), else the test's own term, else the current one. The column: the
   * one given before, the test's own (for its own record), else the next empty Written Work column no other
   * test has (HPS = items); it is kept as the test's own at once (with its HPS, even if all were absent).
   * Backup first (writeRecord). A cell holding another score is never replaced: a conflict, told. Absent
   * learners stay blank (the record's formulas treat blank as no score). Learners not in the record are
   * never written. The batches are marked recorded after the write, so nothing is recorded twice.
   * → { status: 'recorded' | 'nothing' | 'no_record' | 'not_ready' | 'not_a_record' | 'no_column' | 'hps_differs'
   *     | 'locked' | 'error', … } (only 'recorded' marks the batches)
   */
  async function recordScans({ testPath, targetFor = null, run = null, onlyApproved = false, approve = null } = {}) {
    // Said yes and recorded in one step (nothing can arrive in between: the phone's batches wait their turn).
    if (approve) await approveScans({ testPath, ids: approve });
    const { quiz, check } = await loadOne(String(testPath || ''));
    const resultsPath = resultsPathOf(testPath, quiz, check);
    const whole = parseScanResults(await readIf(resultsPath), testPath, quiz);
    // Ask me first / At a set time: only the batches said yes to; the others wait for their own question.
    const file = onlyApproved ? { ...whole, uploads: whole.uploads.filter((u) => u.recordedAt || u.approvedAt || (u.testPath || whole.test.path) !== testPath) } : whole;
    const uploads = pendingScanResults(file, testPath);
    const base = { testPath, title: quiz.title, testName: checkedNameOf(testPath, quiz), keyChanged: uploads.some((u) => u.keyChanged), batches: uploads.length };
    if (!uploads.length) return { ...base, status: 'nothing' };

    const records = (await recordFiles()).map((f) => f.path);
    const given = [file.test.recordTo, check?.recordTo].find((to) => to?.path && to.column && records.includes(to.path)) || null;
    let target = given?.path || '';
    if (!target) {
      const own = quiz.recordPath && records.includes(quiz.recordPath) ? quiz.recordPath : '';
      const chosen = targetFor ? await targetFor(testPath, quiz, { record: own, targets: records }) : own;
      if (chosen && records.includes(chosen)) target = chosen;
    }
    if (!target) return { ...base, status: 'no_record', message: `No class record found for ${base.testName}. Choose its class's score sheet in Test Encoder → Each class's score sheet, or make the test from its class record. The results wait in 5. Checked Papers.` };

    // The test's own term (chosen when it was made), also when its papers are checked in the next one.
    const ownSheet = target === quiz.recordPath ? quiz.recordSheet || '' : '';
    const wantedSheet = given ? given.sheet || '' : ownSheet;
    let loaded;
    try {
      loaded = await load(target, { sheet: wantedSheet, asMade: !given && target === quiz.recordPath && Boolean(quiz.column) });
    } catch (err) {
      return { ...base, status: 'error', recordPath: target, message: err.message };
    }
    const { file: recFile, record: rec } = loaded;
    if (rec.error) return { ...base, status: 'not_a_record', recordPath: target, message: rec.error };
    if (ownSheet && wantedSheet && rec.sheet !== wantedSheet) return { ...base, status: 'no_column', recordPath: target, recordName: recFile.name, message: `${recFile.name} has no ${wantedSheet} sheet any more, where the scores of ${base.testName} go. The results wait until it is there again.` };
    if (!rec.ready) return { ...base, status: 'not_ready', recordPath: target, recordName: recFile.name, message: `${recFile.name} is not ready: ${rec.problems[0]?.detail || 'check its class list'}. Fix it on KaTuroDesk; the results wait until then.` };

    // The column: the one given before, the test's own (for its own record), else the next free Written Work.
    const wanted = given ? given.column : target === quiz.recordPath ? quiz.column : null;
    let col = wanted ? rec.columns.find((c) => c.key === wanted) : null;
    if (!col) {
      const pick = (taken) => rec.columns.find((c) => c.component === 'ww' && !taken.has(c.key) && !Object.keys(rec.scores[c.key] || {}).length && (c.hps === null || c.hps === quiz.items));
      const listedBefore = Boolean(run?.claims);
      col = pick(claimedColumns(await claimsOf(run), target, rec.sheet, testPath));
      // Just before claiming: the tests' own files again (a test made or saved since the run listed them).
      if (col && listedBefore) {
        const now0 = await listTests({ paths: (await allFiles()).map((f) => f.path), readText });
        const fresh = now0.some(({ test, quiz: q, check: c }) => test.path !== testPath
          && ((q.recordPath === target && q.column === col.key && sameSheet(q.recordSheet, rec.sheet)) || (c?.recordTo?.path === target && c.recordTo.column === col.key && (!c.recordTo.sheet || c.recordTo.sheet === rec.sheet))));
        if (fresh) {
          run.claims = null;
          col = pick(claimedColumns(await claimsOf(run), target, rec.sheet, testPath));
        }
      }
    }
    if (!col) return { ...base, status: 'no_column', recordPath: target, recordName: recFile.name, message: `${recFile.name} has no free Written Work column for ${base.testName} (each column belongs to one test). Add a column, or record it with the Test Encoder; the results wait until then.` };
    const label = columnLabelOf(col);
    // A highest score typed ahead (e.g. 10) with no scores under it yet takes the test's; with scores it is never changed.
    const ownHps = col.hps === quiz.items ? undefined : quiz.items;
    if (col.hps !== null && ownHps && (col.filled || !col.hpsCell)) return { ...base, status: 'hps_differs', recordPath: target, recordName: recFile.name, column: label, message: `${label} in ${recFile.name} has ${col.hps} as its highest possible score, but ${base.testName} has ${quiz.items} items. Check it on KaTuroDesk.` };
    const recordTo = { path: target, column: col.key, sheet: rec.sheet };
    if (!given || given.path !== target || given.column !== col.key || given.sheet !== rec.sheet) {
      await claimColumn(testPath, resultsPath, quiz, recordTo);
      run?.claims?.push({ testPath, ...recordTo });
    }

    // The learners: by LRN, else by one clear name (an LRN corrected in the record since).
    const byLrn = new Map(rec.learners.filter((l) => l.lrn).map((l) => [l.lrn, l]));
    const learnerOf = (r) => byLrn.get(r.lrn) || (() => { const same = rec.learners.filter((l) => normName(l.name) && normName(l.name) === normName(r.name)); return same.length === 1 ? same[0] : null; })();
    const existing = rec.scores[col.key] || {};
    const scores = [];
    const conflicts = [];
    const notInRecord = uploads.flatMap((u) => u.notInRecord || []).map((r) => ({ name: r.name, lrn: r.lrn, score: r.score }));
    for (const r of pendingScores(file, testPath)) {
      const l = learnerOf(r);
      if (!l) { notInRecord.push({ name: r.name, lrn: r.lrn, score: r.score }); continue; }
      const value = round2(r.score);
      const was = existing[l.id];
      if (was !== undefined && was !== value) { conflicts.push({ name: l.name, lrn: l.lrn, before: was, after: value }); continue; }
      scores.push({ lrn: l.lrn, name: l.name, score: value });
    }
    const absent = pendingAbsent(file, testPath).map((a) => ({ name: a.name, lrn: a.lrn }));

    const ids = uploads.map((u) => u.uploadId);
    const historyId = `scan:${await sha256Hex(new TextEncoder().encode(`${testPath}\n${[...ids].sort().join('\n')}`))}`;
    let res = { written: 0, unchanged: 0 };
    // Its HPS goes in with the first batch, even when every learner was absent.
    if (scores.length || ownHps) {
      try {
        res = await record({ id: historyId, path: target, column: col.key, hps: ownHps, scores }, { name: 'Test Encoder' }, { sheet: rec.sheet, newHps: true });
      } catch (err) {
        const status = err.code === 'FILE_OPEN' || err.code === 'FILE_CHANGED' ? 'locked' : 'error';
        const message = status === 'locked' ? `${recFile.name} is open in Excel (or was just changed). Close it: KaTuroDesk tries again every 5 minutes (after a restart too), or tap Try again now.` : err.message;
        return { ...base, status, recordPath: target, recordName: recFile.name, column: label, message };
      }
    }

    // Recorded: the batches are marked (never recorded twice), with where they went.
    await withCheckFile(handle, resultsPath, async () => {
      const latest = parseScanResults(await readIf(resultsPath), testPath, quiz);
      const marked = markScanResultsRecorded(latest, ids, new Date(now()));
      const next = {
        ...marked,
        test: { ...marked.test, recordTo },
        uploads: marked.uploads.map((u) => (ids.includes(u.uploadId) ? { ...u, recordedTo: { ...recordTo, historyId: res.written ? historyId : null }, conflicts: conflicts.length ? conflicts : undefined } : u)),
      };
      await writeFileToDirectory(handle, resultsPath, JSON.stringify(next, null, 2), 'application/json');
    });
    onWrote(resultsPath);
    try { await testRecorded({ path: testPath }); } catch { /* the learner log is a convenience; the scores are in */ }
    try { onRecorded({ testPath, recordPath: target, sheet: rec.sheet, column: col.key }); } catch { /* phase 7's own */ }
    return {
      ...base,
      status: 'recorded',
      recordPath: target,
      recordName: recFile.name,
      sheet: rec.sheet,
      column: label,
      written: res.written || 0,
      unchanged: res.unchanged || 0,
      conflicts,
      absent,
      notInRecord,
      historyId: res.written ? historyId : null,
    };
  }

  // Writes go one at a time (two phones, or a recording and an undo, never mix).
  const serial = (fn) => {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  };

  const handleRequest = async function handleRequest(op, args = {}, device = null) {
    switch (op) {
      case 'classes': return classes();
      case 'class': return oneClass(args);
      case 'record': return serial(() => record(args, device));
      case 'history': return recordings(args);
      case 'undo': return serial(() => undo(args, device));
      case 'attendanceGet': return attendanceGet(args);
      case 'attendance': return serial(() => attendance(args));
      case 'quizzes': return quizzes();
      case 'quiz': return oneQuiz(args);
      case 'tests': return tests();
      case 'test': return oneTest(args);
      case 'testKey': return serial(() => testKey(args));
      case 'testRecorded': return serial(() => testRecorded(args));
      case 'testCreate': return serial(() => testCreate(args));
      case 'testSheets': return serial(() => testSheets(args, device));
      case 'testResults': return testResults(args);
      case 'book': return book(args);
      case 'scanResults': return serial(() => scanResults(args, device));
      default: throw new RequestError('KaTuroDesk does not know that request. Update KaTuroDesk.', 'UNKNOWN_OP');
    }
  };
  // KaTuroDesk's own (scanRecorder.js), not requests a phone can make.
  handleRequest.recordScans = (args) => serial(() => recordScans(args));
  handleRequest.pendingScans = (testPath = '') => pendingScans(testPath);
  handleRequest.undoRecording = (id) => serial(() => undo({ id }, { name: 'KaTuroDesk' }));
  return handleRequest;
}
