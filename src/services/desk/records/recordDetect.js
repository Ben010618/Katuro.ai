/**
 * recordDetect.js — a class record told by its cells, not its file name.
 *
 * A workbook in 6. Score Sheets is a class record when its header has the Grade & Section and the
 * Learning Area (or Subject) cells, as on the DepEd E-Class Record and the Class Record Template, and
 * the record's table headings (Written Work and Performance Task), also before learners are typed.
 * The class it is for comes from those cells ("Grade 7 - Rizal" + "Science").
 *
 * isClassRecordPath (classRecords.js) stays the fast path: a file named as a class record is listed
 * without reading it. The lists (the phone's Record Books, Tests, make_test, the Test Encoder) add the
 * workbooks found here. Reading is cached by path and the file's date and size.
 * Writing into any of them is still gated by mustBeReadyToRecord (fails closed).
 */
import { isClassRecordPath, isRecordCandidate, gradeLabel, parseClassRecordFileName } from './classRecords.js';

const GRADE_SECTION = /^grade\s*(level)?\s*(&|and|\/|-)?\s*section$/i;
const LEARNING_AREA = /^(learning\s*area|subject(\s*area)?|subject\s*taught)$/i;
// Other header labels: never taken as a value.
const OTHER_LABEL = /^(region|division|district|school(\s*name|\s*id|\s*year)?|teacher|adviser|term|quarter|semester|track|strand|weights?\s*for|grading)$/i;

const text = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const labelOf = (v) => text(v).replace(/\s*:$/, '');
const isLabel = (v) => {
  const l = labelOf(v);
  return GRADE_SECTION.test(l) || LEARNING_AREA.test(l) || OTHER_LABEL.test(l);
};
const blankish = (v) => !text(v) || /^[_.\-\s]+$/.test(text(v));

/** The value of the label at rows[r][c]: "LABEL: value" in the cell, else the next cell to its right, else the one below. */
function valueAt(rows, r, c) {
  const own = /^[^:]+:\s*(.+)$/.exec(text(rows[r][c]));
  if (own && !blankish(own[1])) return own[1].trim();
  const row = rows[r] || [];
  for (let x = c + 1; x < Math.min(row.length, c + 12); x++) {
    if (blankish(row[x])) continue;
    if (isLabel(row[x])) break;
    return text(row[x]);
  }
  const below = rows[r + 1]?.[c];
  return !blankish(below) && !isLabel(below) ? text(below) : '';
}

/**
 * The record's header in a parsed workbook (readDocument of an .xlsx): { gradeSection, subject } (each ''
 * when its cell is blank), or null when the Grade & Section or the Learning Area label is not there.
 * Looks at the first 12 rows of the first 3 sheets.
 */
export function headerOf(parsed) {
  for (const sheet of (parsed?.sheets || []).slice(0, 3)) {
    const rows = (sheet.rows || []).slice(0, 12);
    let gradeSection = null;
    let subject = null;
    rows.forEach((row, r) => (row || []).forEach((v, c) => {
      const raw = text(v);
      if (!raw || raw.length > 60) return;
      const l = labelOf(raw.split(':')[0]);
      if (gradeSection === null && GRADE_SECTION.test(l)) gradeSection = valueAt(rows, r, c);
      else if (subject === null && LEARNING_AREA.test(l)) subject = valueAt(rows, r, c);
    }));
    if (gradeSection !== null && subject !== null) return { gradeSection, subject };
  }
  return null;
}

/** { gradeSection: 'Grade 7 - Rizal', subject: 'Science' } → { gradeLevel: 'Grade 7', section: 'Rizal', subject: 'Science' }. */
export function classOfHeader({ gradeSection = '', subject = '' } = {}) {
  const gs = text(gradeSection);
  const m = /^(grade\s*\d{1,2}|gr\.?\s*\d{1,2}|g\s*\d{1,2}|\d{1,2}|kinder(garten)?)\b\s*[-–—:/,|]?\s*(.*)$/i.exec(gs);
  const gradeLevel = m ? gradeLabel(m[1]) : '';
  return { gradeLevel, section: m ? text(m[3]) : gs, subject: text(subject) };
}

const cache = new Map(); // path → { stamp, found: { gradeLevel, section, subject } | null }
const stampOf = (f) => `${f?.lastModified || ''}:${f?.size ?? ''}`;

/**
 * True when a sheet has the record's table headings in its first 20 rows: Written Work and Performance Task
 * (group or column labels), also before any learner is typed. A report with the same header has none.
 */
const hasRecordTable = (parsed) => (parsed?.sheets || []).slice(0, 3).some((sheet) => (sheet.rows || []).slice(0, 20).some((row) => {
  const cells = (row || []).map(text);
  return cells.some((v) => /^written|^ww\s*\d/i.test(v)) && cells.some((v) => /^(product\s*\/\s*)?performance|^pt\s*\d/i.test(v));
}));

/** What reading a parsed workbook tells: its class ({ gradeLevel, section, subject }) when it is a class record, else null. */
export function classRecordOfParsed(parsed) {
  const header = headerOf(parsed);
  return header && hasRecordTable(parsed) ? classOfHeader(header) : null;
}

/**
 * A file the teacher named for a section ("Grade 10 DAO_SCIENCE_2026-2027.xlsx") whose cells say the same grade and
 * subject but another section (often a class record copied from another class): the file's name is the one the
 * teacher sees and chose. → { …found, section: 'DAO', inside: 'TRONO' }, else found as it is.
 */
export function sectionByName(path, found) {
  const grade = gradeLabel(found?.gradeLevel).replace(/^grade /i, '');
  const subject = text(found?.subject).replace(/[^\p{L}\p{N}]+/gu, ' ');
  if (!/^\d+$/.test(grade) || !found.section || !subject) return found;
  const name = String(path).split('/').pop().replace(/\.\w+$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const m = new RegExp(`^(?:grade|gr|g) ?${grade} (.+?) ${subject}( \\d{4}( \\d{4})?)?$`, 'i').exec(name);
  // Words around the same section ("Class Record Rizal", "Rizal Q1"), or no section at all, change nothing.
  const words = (x) => ` ${text(x).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  const other = m && !words(m[1]).includes(words(found.section)) && words(m[1]).replace(/ /g, '') !== words(found.section).replace(/ /g, '')
    && !/ (class|record|score|scores|sheet|section|grades?|quarter|q\d|term|term\d|final|copy|new|old|ecr|sy) /.test(words(m[1]));
  return other ? { ...found, section: m[1], inside: found.section } : found;
}

/**
 * Reads one file (cached by path, date and size) → its class when its cells say it is a class record, else null.
 * file = { path, lastModified?, size? } or a path; readParsed(path) → readDocument(...) of it.
 */
export async function detectClassRecord(file, readParsed) {
  const f = typeof file === 'string' ? { path: file } : file;
  if (!isRecordCandidate(f?.path)) return null;
  const stamp = stampOf(f);
  const hit = cache.get(f.path);
  if (hit && hit.stamp === stamp && stamp !== ':') return hit.found;
  let found;
  try {
    found = sectionByName(f.path, classRecordOfParsed(await readParsed(f.path)));
  } catch {
    found = null; // unreadable (open in Excel, damaged): not listed by its cells
  }
  cache.set(f.path, { stamp, found });
  return found;
}

/**
 * The class records among files ([{ path, lastModified?, size? }] or paths): the ones named as class records
 * (isClassRecordPath: listed whatever their cells) and those whose cells say so. Every one is read (cached),
 * so its class is the one its cells name (recordClassOf). → paths, in the files' order.
 */
export async function detectClassRecords(files, readParsed) {
  const out = [];
  for (const file of files || []) {
    const path = typeof file === 'string' ? file : file?.path;
    const named = isClassRecordPath(path);
    const byCells = readParsed && isRecordCandidate(path) ? await detectClassRecord(file, readParsed) : null;
    if (named || byCells) out.push(path);
  }
  return out;
}

/** A class record (a listed path) → true; reads the file when its name does not tell. */
export const isClassRecord = async (file, readParsed) => {
  const path = typeof file === 'string' ? file : file?.path;
  return isClassRecordPath(path) || Boolean(readParsed && await detectClassRecord(file, readParsed));
};

/**
 * The class a record is for: { gradeLevel, section, subject } from its cells when they were read (and filled
 * in), else from its file name ("Grade 7 - Rizal - Science.xlsx"), else null.
 */
export const recordClassOf = (path) => recordInfoOf(path) || parseClassRecordFileName(path);

/** The class a record's cells name ({ gradeLevel, section, subject }, all filled in) when they were read, else null. */
export function recordInfoOf(path) {
  const found = cache.get(String(path || ''))?.found;
  return found && found.gradeLevel && found.section && found.subject ? found : null;
}

/**
 * Matches a record to a class by its cells: the same grade, section and learning area (any letter case or
 * spacing). cls = { gradeLevel|grade, section, subject }.
 */
export function sameClass(a, b) {
  const k = (x) => text(x).toLowerCase().replace(/[^a-z0-9ñ]+/g, '');
  const ga = gradeLabel(a?.gradeLevel ?? a?.grade);
  const gb = gradeLabel(b?.gradeLevel ?? b?.grade);
  return Boolean(a && b && k(ga) && k(ga) === k(gb) && k(a.section) === k(b.section) && k(a.subject) === k(b.subject));
}

/** For tests: forget what was read. */
export const clearRecordDetection = () => cache.clear();
