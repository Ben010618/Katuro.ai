/**
 * scoreSheets.js — the Test Encoder's class records: the ready Class Record Template in 6. Score Sheets ›
 * Class Record Template (DO 015 s.2026), and a copy of it for one class. An older Score Sheet Template
 * there (made by KaTuroDesk 1.34 and before) is still copied for a class when it is the only template.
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
 * Puts the ready Class Record Template in 6. Score Sheets › Class Record Template, once per KaTuro folder on this
 * computer (never over one that is there; a template the teacher deleted on purpose stays deleted). The desktop
 * app puts it there too when it makes the KaTuro folder (electron/defaultFolders.cjs).
 */
export async function ensureClassRecordTemplate(handle, { rootPath = '', storage = typeof localStorage !== 'undefined' ? localStorage : null } = {}) {
  if (!handle?.katuroHome || made.has(handle)) return false;
  made.add(handle);
  const key = rootPath ? `katuro.classRecordTemplate:${String(rootPath).toLowerCase()}` : '';
  if (key && storage?.getItem(key)) return false;
  if (await fileExists(handle, CLASS_RECORD_TEMPLATE).catch(() => true)) {
    if (key) storage?.setItem(key, '1');
    return false;
  }
  await writeFileToDirectory(handle, CLASS_RECORD_TEMPLATE, await buildClassRecordTemplate(), XLSX, { overwrite: false });
  if (key) storage?.setItem(key, '1');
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
 * A class's own class record → its path: a copy of the Class Record Template (never the template itself) with
 * the class's grade and section, learning area and weights, the teacher's details (about = { teacher, region,
 * division, school, schoolId }, from About you) and the learners ([{ name, lrn, sex }], when known) filled in. With only an older Score Sheet Template in the folder, a copy of
 * that (as before).
 */
export async function makeScoreSheetFor(handle, c, classes = [], { about = {}, learners = [] } = {}) {
  const path = scoreSheetPathFor(c, classes);
  if (await fileExists(handle, path)) return path; // made before: it is the class's record
  const meta = { ...about, gradeSection: gradeSection(c), subject: c.subject, weights: weightGroupFor(c.subject, c.grade) };
  const bytes = (await copyOfClassRecordTemplate(handle, meta, learners))
    || (await copyOfTemplate(handle, meta))
    || await fillClassRecord(await buildClassRecordTemplate(), { meta, learners });
  return (await writeFileToDirectory(handle, path, bytes, XLSX, { overwrite: false })).path;
}

/** The teacher's Class Record Template (as they changed it) filled in for a class, or null when there is none. */
async function copyOfClassRecordTemplate(handle, meta, learners) {
  if (!(await fileExists(handle, CLASS_RECORD_TEMPLATE).catch(() => false))) return null;
  try {
    return await fillClassRecord(await readFileBytes(handle, CLASS_RECORD_TEMPLATE), { meta, learners });
  } catch (e) {
    if (/rows for \d+/.test(e.message || '')) throw e; // more learners than rows: the teacher is told
    return null; // a template changed past reading: a fresh one instead
  }
}

/** The teacher's older Score Sheet Template (as they changed it) with the class's details filled in, or null. */
async function copyOfTemplate(handle, meta) {
  try {
    if (!(await fileExists(handle, SCORE_SHEET_TEMPLATE))) return null;
    const ExcelJS = interop(await import('exceljs'));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await readFileBytes(handle, SCORE_SHEET_TEMPLATE));
    const ws = wb.worksheets[0];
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
