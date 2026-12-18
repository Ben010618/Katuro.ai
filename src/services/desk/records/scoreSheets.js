/**
 * scoreSheets.js — the Test Encoder's class records: the ready Class Record Template in 6. Score Sheets ›
 * Class Record Template (DO 015 s.2026), and a copy of it for one class. An older Score Sheet Template
 * there (made by KaTuroDesk 1.34 and before) is copied when the teacher chose it, or when it is the only one.
 */
import { SCORE_SHEET_TEMPLATE } from '../generators/scoreSheet.js';
import { CLASS_RECORD_TEMPLATE, buildClassRecordTemplate, fillClassRecord } from '../generators/classRecordTemplate.js';
import { weightGroupFor } from '../depedGrading.js';
import { fileExists, readFileBytes, writeFileToDirectory } from '../../localFileSystem.js';
import { interop } from '../generators/shared.js';
import { SCORES_DIR } from '../katuroFolders.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const safe = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
const made = new WeakSet(); // the folders whose template was made sure of in this session

/**
 * Puts the ready Class Record Template in 6. Score Sheets › Class Record Template when it is not there: once per
 * session for each folder, never over a file. A template the teacher deleted comes back at the next start, as
 * the desktop app does (electron/defaultFolders.cjs): the teacher always has the ready template to copy.
 */
export async function ensureClassRecordTemplate(handle) {
  if (!handle?.katuroHome || made.has(handle)) return false;
  made.add(handle);
  if (await fileExists(handle, CLASS_RECORD_TEMPLATE).catch(() => true)) return false;
  await writeFileToDirectory(handle, CLASS_RECORD_TEMPLATE, await buildClassRecordTemplate(), XLSX, { overwrite: false });
  return true;
}

/** "Grade 10 - Dao" (the grade and section, as on the sheet). */
const gradeSection = (c) => [c.grade, c.section].map((x) => String(x || '').trim()).filter(Boolean).join(' - ');

/**
 * Where a class's new Score Sheet goes: 6. Score Sheets/<Grade 10 - Dao - Science>/<Grade 10 - Dao Record Sheet>.xlsx
 * (the subject in the file name too when the section has more than one class).
 */
export function scoreSheetPathFor(c, classes = []) {
  const folder = safe(`${gradeSection(c)} - ${c.subject}`);
  const shared = classes.filter((x) => x.id !== c.id && gradeSection(x) === gradeSection(c)).length > 0;
  return `${SCORES_DIR}/${folder}/${safe(`${shared ? `${gradeSection(c)} - ${c.subject}` : gradeSection(c)} Record Sheet`)}.xlsx`;
}

/**
 * A class's own class record → its path: a copy of a template (never the template itself) with the class's grade
 * and section, learning area and weights, the teacher's details (about = { teacher, region, division, school,
 * schoolId }, from About you) and the learners ([{ name, lrn, sex }], when known) filled in.
 * The template: the one the teacher chose (template, Test Encoder › Your class record template), else the
 * Class Record Template (DO 015 s.2026), else an older Score Sheet Template left in its folder, else a fresh
 * Class Record Template.
 */
export async function makeScoreSheetFor(handle, c, classes = [], { about = {}, learners = [], template = '' } = {}) {
  const path = scoreSheetPathFor(c, classes);
  if (await fileExists(handle, path)) return path; // made before: it is the class's record
  const meta = { ...about, gradeSection: gradeSection(c), subject: c.subject, weights: weightGroupFor(c.subject, c.grade) };
  let bytes = null;
  for (const from of [...new Set([template, CLASS_RECORD_TEMPLATE, SCORE_SHEET_TEMPLATE].filter(Boolean))]) {
    bytes = (await copyOfClassRecordTemplate(handle, from, meta, learners)) || (await copyOfTemplate(handle, from, meta));
    if (bytes) break;
  }
  bytes ||= await fillClassRecord(await buildClassRecordTemplate(), { meta, learners });
  return (await writeFileToDirectory(handle, path, bytes, XLSX, { overwrite: false })).path;
}

/** A Class Record Template (as the teacher changed it) at `from`, filled in for a class; null when it is not there or not one. */
async function copyOfClassRecordTemplate(handle, from, meta, learners) {
  if (!(await fileExists(handle, from).catch(() => false))) return null;
  try {
    return await fillClassRecord(await readFileBytes(handle, from), { meta, learners });
  } catch (e) {
    if (/rows for \d+/.test(e.message || '')) throw e; // more learners than rows: the teacher is told
    return null; // not this layout (an older Score Sheet Template), or changed past reading
  }
}

/** Another template at `from` (an older Score Sheet Template, as the teacher changed it) with the class's details filled in, or null. */
async function copyOfTemplate(handle, from, meta) {
  try {
    if (!(await fileExists(handle, from))) return null;
    const ExcelJS = interop(await import('exceljs'));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await readFileBytes(handle, from));
    const ws = wb.worksheets[0];
    // A clean copy: below the "No." heading, each numbered learner row's typed values (name, LRN, sex, scores)
    // are cleared, so a class's sheet chosen as the template never brings its learners (formulas stay).
    let head = 0;
    for (let r = 1; r <= Math.min(15, ws.rowCount) && !head; r++) if (String(ws.getCell(r, 1).text || '').trim() === 'No.') head = r;
    for (let r = head + 1; head && r <= ws.rowCount; r++) {
      if (!/^\d+\.?$/.test(String(ws.getCell(r, 1).text || '').trim())) continue;
      ws.getRow(r).eachCell((cell, c) => {
        const v = cell.value;
        if (c > 1 && v !== null && !(typeof v === 'object' && ('formula' in v || 'sharedFormula' in v))) cell.value = null;
      });
    }
    // Next to its label (rows 2 to 6): two cells to the right as made, or the very next one when the
    // teacher moved the value there.
    const fill = (r, col, value) => {
      const near = ws.getCell(r, col + 1);
      const far = ws.getCell(r, col + 2);
      const nearUsed = String(near.text || '').trim() && !near.isMerged;
      (nearUsed && !String(far.text || '').trim() ? near : far).value = value;
    };
    for (let r = 2; r <= 6; r++) {
      ws.getRow(r).eachCell((cell, col) => {
        const label = String(cell.text || '').trim().toLowerCase().replace(/\s+/g, ' ');
        if (/^grade ?(&|and|\/) ?section:?$/.test(label)) fill(r, col, meta.gradeSection);
        if (/^(learning area|subject):?$/.test(label)) fill(r, col, meta.subject);
      });
    }
    return new Uint8Array(await wb.xlsx.writeBuffer());
  } catch {
    return null; // an unreadable template: a fresh sheet instead
  }
}
