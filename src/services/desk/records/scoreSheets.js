/**
 * scoreSheets.js — the Test Encoder's Score Sheets: the ready template in 6. Score Sheets › Class Record
 * Template, and a copy of it for one class.
 */
import { SCORE_SHEET_TEMPLATE, buildScoreSheetWorkbook } from '../generators/scoreSheet.js';
import { fileExists, readFileBytes, writeFileToDirectory } from '../../localFileSystem.js';
import { interop } from '../generators/shared.js';
import { SCORES_DIR } from '../katuroFolders.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const safe = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
const made = new WeakSet(); // the folders whose template was made sure of in this session

/**
 * Puts the ready Score Sheet Template in 6. Score Sheets › Class Record Template, once per KaTuro folder on this computer
 * (never over one that is there; a template the teacher deleted on purpose stays deleted).
 */
export async function ensureScoreSheetTemplate(handle, { rootPath = '', storage = typeof localStorage !== 'undefined' ? localStorage : null } = {}) {
  if (!handle?.katuroHome || made.has(handle)) return false;
  made.add(handle);
  const key = rootPath ? `katuro.scoreTemplate:${String(rootPath).toLowerCase()}` : '';
  if (key && storage?.getItem(key)) return false;
  if (await fileExists(handle, SCORE_SHEET_TEMPLATE).catch(() => true)) {
    if (key) storage?.setItem(key, '1');
    return false;
  }
  await writeFileToDirectory(handle, SCORE_SHEET_TEMPLATE, await buildScoreSheetWorkbook(), XLSX, { overwrite: false });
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

/** A class's own Score Sheet (the template with its grade, section and learning area) → its path. */
export async function makeScoreSheetFor(handle, c, classes = []) {
  const path = scoreSheetPathFor(c, classes);
  if (await fileExists(handle, path)) return path; // made before: it is the class's sheet
  const meta = { gradeSection: gradeSection(c), subject: c.subject };
  const bytes = (await copyOfTemplate(handle, meta)) || await buildScoreSheetWorkbook({ meta });
  return (await writeFileToDirectory(handle, path, bytes, XLSX, { overwrite: false })).path;
}

/** The teacher's template (as they changed it) with the class's details filled in, or null. */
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
