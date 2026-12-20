/**
 * classRecords.js — the teacher's class records in the KaTuro folder's 6. Score Sheets folder.
 *
 * The rule (decided with the teacher, 2026-11-16):
 *   - one DepEd E-Class Record per class and subject: "6. Score Sheets/Grade 7 - Rizal - Science.xlsx"
 *   - a class record is PREPARED FIRST (the teacher types the learners, or KaTuroDesk fills
 *     them in from the teacher's class list), and only then is anything recorded in it
 *   - READY = every learner has a clear full name, all different. A record with LRNs needs a
 *     12-digit one for every learner, none twice; a record with no LRN at all goes by the names. Recording into a class record that is not ready is refused, with
 *     the exact things to fix. KaTuro never guesses which learner a score belongs to.
 *
 * Pure functions only; the agent tools (understandTools.js) read the file and call these.
 */
import { robotFolderOf } from '../agents/roster.js';
import { normalizeLearnerName } from '../generators/fillTemplates.js';
import { LEARNING_DIR, SCORES_DIR, RECORD_TEMPLATE_DIR, isUnder } from '../katuroFolders.js';
import { cameFrom, fileCameFrom } from '../folderMoves.js';

/** Where the class records are (the ready Class Record Template inside is copied, never recorded into). */
export const RECORDS_DIR = SCORES_DIR;
const MAIN_DIRS = Object.freeze([LEARNING_DIR, SCORES_DIR]);

const BAD_FILE_CHARS = /[\\/:*?"<>|]+/g;
const tidy = (s) => String(s ?? '').replace(BAD_FILE_CHARS, ' ').replace(/\s+/g, ' ').trim();

/** "7" / "Grade 7" / "grade 7" → "Grade 7"; "Kinder" stays "Kinder". */
export function gradeLabel(gradeLevel) {
  const g = tidy(gradeLevel).replace(/^(grade|gr\.?|g)\s*/i, '');
  return /^\d{1,2}$/.test(g) ? `Grade ${Number(g)}` : tidy(gradeLevel);
}

/** { gradeLevel: '7', section: 'Rizal', subject: 'Science' } → "Grade 7 - Rizal - Science.xlsx" */
export function classRecordFileName({ gradeLevel, section, subject } = {}) {
  const parts = [gradeLabel(gradeLevel), tidy(section), tidy(subject)];
  if (parts.some((p) => !p)) throw new Error('A class record needs the grade level, the section and the subject.');
  return `${parts.join(' - ')}.xlsx`;
}

/** "6. Score Sheets/Grade 7 - Rizal - Science.xlsx" → "Grade 7 - Rizal - Science" (the class's name). */
export const classNameOfRecord = (pathOrName) => String(pathOrName || '').split('/').pop().replace(/\.(xlsx|xlsm)$/i, '');

/**
 * A class record the teacher records into, in 6. Score Sheets: an Excel file right in it (where class
 * records are made), one named as a class record anywhere in it ("SY 2025-2026/Grade 7 - Rizal -
 * Science.xlsx"), the Test Encoder's score sheet of a class ("… Record Sheet.xlsx"), or a file that
 * came from the older Records folder (by the move log; not the Test Encoder's older outputs). Not the
 * robots' other work in a class's folder (a consolidation, an item analysis). Never
 * the Class Record Template, an Excel lock file, KaTuro's own outputs or an attendance file.
 * The fast path of the lists (the phone's Record Books, Tests, make_test, the Test Encoder): a file named
 * so is listed without reading it. Any other workbook there is a class record when its cells say so (its
 * Grade & Section and Learning Area: recordDetect.js). Writing into one is gated by mustBeReadyToRecord,
 * which checks more.
 */
export function isClassRecordPath(path) {
  const p = String(path || '').replace(/\\/g, '/');
  if (!isInRecords(p) || isUnder(p, RECORD_TEMPLATE_DIR) || !/\.(xlsx|xlsm)$/i.test(p)) return false;
  const name = p.split('/').pop();
  if (name.startsWith('~$') || /\/KaTuro Outputs\//i.test(p) || /\/Attendance\//i.test(p)) return false;
  const inside = p.replace(/^\/+/, '').slice(RECORDS_DIR.length + 1);
  if (!inside.includes('/') || / Record Sheet\.(xlsx|xlsm)$/i.test(name) || parseClassRecordFileName(name)) return true;
  return cameFrom(p, 'Records') && !cameFrom(p, 'Records/Test Encoder');
}

/**
 * The records rule's gate (understandTools.requireReadyClassRecord): every Excel file in 6. Score
 * Sheets is checked before anything is written into it, unless it is known not to be a class record:
 * the Class Record Template, an Excel lock file, KaTuro's own outputs, an attendance file, or the Test
 * Encoder's older outputs moved in from Records (by the move log). Fails closed: a file of unknown kind,
 * any name, any sub-folder, also before the move log is read. (isClassRecordPath is narrower: the
 * lists of class records to choose from.)
 */
export function mustBeReadyToRecord(path) {
  const p = String(path || '').replace(/\\/g, '/');
  // A listed class record is always checked. The older-output exception holds only for a file the log
  // names itself: a file put later into a class folder that moved whole is not one of those outputs.
  return isRecordCandidate(p, { excludeOldOutputs: false }) && (isClassRecordPath(p) || isRecordCandidate(p));
}

/**
 * An Excel file in 6. Score Sheets that may be a class record: not the Class Record Template (or any file
 * in its folder), an Excel lock file, KaTuro's own outputs, an attendance file, nor (excludeOldOutputs)
 * one of the Test Encoder's older outputs the move log names. The records rule's gate checks every one;
 * recordDetect.js reads them to tell a class record by its cells.
 */
export function isRecordCandidate(path, { excludeOldOutputs = true } = {}) {
  const p = String(path || '').replace(/\\/g, '/');
  if (!isInRecords(p) || isUnder(p, RECORD_TEMPLATE_DIR) || !/\.(xlsx|xlsm)$/i.test(p)) return false;
  if (p.split('/').pop().startsWith('~$') || /\/KaTuro Outputs\//i.test(p) || /\/Attendance\//i.test(p)) return false;
  return !excludeOldOutputs || !fileCameFrom(p, 'Records/Test Encoder');
}

/** "6. Score Sheets/Grade 7 - Rizal - Science.xlsx" → { gradeLevel: 'Grade 7', section: 'Rizal', subject: 'Science' }, else null. */
export function parseClassRecordFileName(pathOrName) {
  const name = classNameOfRecord(pathOrName);
  const parts = name.split(' - ').map((p) => p.trim());
  if (parts.length !== 3 || parts.some((p) => !p)) return null;
  return { gradeLevel: parts[0], section: parts[1], subject: parts[2] };
}

/** True for a file directly or deeper inside 6. Score Sheets/ (any letter case). */
export const isInRecords = (path) => String(path || '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase().startsWith(`${RECORDS_DIR.toLowerCase()}/`);

/** True when the folder tree is the KaTuro home: 1. Learning Materials and 6. Score Sheets at its top. */
export function isKaturoHome(tree = []) {
  const dirs = new Set(tree.filter((e) => e?.kind === 'directory').map((e) => String(e.name).toLowerCase()));
  return MAIN_DIRS.every((d) => dirs.has(d.toLowerCase()));
}

/**
 * Where a tool's new files go by default (the teacher can still name another folder).
 * In the KaTuro folder: the robot's own folder, by class ("3. Slides/Science 7",
 * "5. Checked Papers/Grade 7 - Rizal - Science"). Anywhere else: "KaTuro Outputs/<date>".
 */
export function defaultOutputFolder(toolName, { home = false, outputRoot = 'KaTuro Outputs', date, className = '' } = {}) {
  const robot = home ? robotFolderOf(toolName, className) : '';
  return robot || `${outputRoot}/${date}`;
}

const PLACEHOLDER = /^(learner|student|pupil|name|names|pangalan|sample|test|tbd|n\/?a|none|x+|-+|\?+)(\s*\d+)?$/i;

/** Why a name is not clear enough to record against, or null when it is. */
export function unclearNameReason(name) {
  const s = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return 'the name is blank';
  if (/\d/.test(s)) return 'the name has numbers in it';
  if (/[?*_#@]/.test(s)) return 'the name has unclear marks in it';
  if (PLACEHOLDER.test(s)) return 'it is a placeholder, not a real name';
  const words = normalizeLearnerName(s).split(' ').filter((w) => w.replace(/[^a-zñ]/gi, '').length >= 2);
  if (words.length < 2) return 'it needs both the last name and the first name';
  return null;
}

/** "1234 5678 9012" / 123456789012 → "123456789012"; anything else → as typed (trimmed). */
export const cleanLrn = (lrn) => {
  const s = String(lrn ?? '').trim();
  return /^[\d\s-]+$/.test(s) ? s.replace(/[\s-]/g, '') : s;
};

/**
 * Checks a class list: learners = [{ name, lrn?, sex?|gender?, row? }].
 * → { ready, learners: [{ name, lrn, sex, row }], problems: [{ type, learner, row, detail }], counts }
 * Every problem blocks recording. LRNs are needed only when the list has any (the teacher's own score sheets may
 * have names only): then every learner needs one.
 */
export function checkClassList(learners = []) {
  const list = (learners || []).map((l) => ({
    name: String(l?.name ?? '').replace(/\s+/g, ' ').trim(),
    lrn: cleanLrn(l?.lrn),
    sex: /^m/i.test(String(l?.sex || l?.gender || '')) ? 'M' : /^f/i.test(String(l?.sex || l?.gender || '')) ? 'F' : '',
    ...(l?.row !== undefined ? { row: l.row } : {}),
  }));
  const problems = [];
  const add = (type, l, detail) => problems.push({ type, learner: l.name, ...(l.row !== undefined ? { row: l.row } : {}), detail });

  if (!list.length) problems.push({ type: 'no_learners', learner: '', detail: 'No learner names were found.' });

  const withLrns = list.some((l) => l.lrn);
  const byName = new Map();
  const byLrn = new Map();
  for (const l of list) {
    const why = unclearNameReason(l.name);
    if (why) add('unclear_name', l, `"${l.name || '(blank)'}": ${why}.`);
    if (!withLrns) { /* names only */ } else if (!l.lrn) add('missing_lrn', l, `${l.name || 'A learner'} has no LRN.`);
    else if (!/^\d{12}$/.test(l.lrn)) add('bad_lrn', l, `${l.name || 'A learner'}: the LRN "${l.lrn}" is not 12 digits.`);

    const key = normalizeLearnerName(l.name);
    if (key) byName.set(key, [...(byName.get(key) || []), l]);
    if (/^\d{12}$/.test(l.lrn)) byLrn.set(l.lrn, [...(byLrn.get(l.lrn) || []), l]);
  }
  for (const same of byName.values()) {
    if (same.length > 1) add('duplicate_name', same[1], `"${same[0].name}" appears ${same.length} times. Add the middle name or initial so each learner is clear.`);
  }
  for (const [lrn, same] of byLrn) {
    if (same.length > 1) add('duplicate_lrn', same[1], `The LRN ${lrn} is used by ${same.map((s) => s.name).join(' and ')}.`);
  }

  return {
    ready: problems.length === 0,
    learners: list,
    problems,
    counts: { learners: list.length, male: list.filter((l) => l.sex === 'M').length, female: list.filter((l) => l.sex === 'F').length },
  };
}

/** Who a learner of a record is: the LRN, or the full name in a record without LRNs. */
export const learnerId = (l) => cleanLrn(l?.lrn) || normalizeLearnerName(String(l?.name ?? ''));

/** Short teacher-facing text: what to fix in `fileName` (at most `max` items listed). */
export function readinessText(fileName, check, { max = 8 } = {}) {
  if (check.ready) return `${fileName} is ready: ${check.counts.learners} learners, each with a full name${check.learners.some((l) => l.lrn) ? ' and an LRN' : ''}.`;
  const lines = check.problems.slice(0, max).map((p) => `- ${p.detail}`);
  const more = check.problems.length > max ? `\n- …and ${check.problems.length - max} more.` : '';
  return `${fileName} is not ready for recording yet. Every learner needs a clear full name of their own (and a 12-digit LRN, when the record has LRNs), so no score lands on the wrong learner. Please fix:\n${lines.join('\n')}${more}`;
}
