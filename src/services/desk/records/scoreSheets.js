/**
 * scoreSheets.js — the Test Encoder's Score Sheets: the ready template in the Score Sheets folder,
 * and a copy of it for one class.
 */
import { SCORE_SHEET_TEMPLATE, buildScoreSheetWorkbook } from '../generators/scoreSheet.js';
import { fileExists, writeFileToDirectory } from '../../localFileSystem.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const safe = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
const made = new WeakSet(); // the folders whose template was made sure of in this session

/** Puts the ready Score Sheet Template in Score Sheets (KaTuro folder only; never over one that is there). */
export async function ensureScoreSheetTemplate(handle) {
  if (!handle?.katuroHome || made.has(handle)) return false;
  made.add(handle);
  if (await fileExists(handle, SCORE_SHEET_TEMPLATE).catch(() => true)) return false;
  await writeFileToDirectory(handle, SCORE_SHEET_TEMPLATE, await buildScoreSheetWorkbook(), XLSX, { overwrite: false });
  return true;
}

/** "Grade 10 - Dao" (the grade and section, as on the sheet). */
const gradeSection = (c) => [c.grade, c.section].map((x) => String(x || '').trim()).filter(Boolean).join(' - ');

/**
 * Where a class's new Score Sheet goes: Score Sheets/<Grade 10 - Dao - Science>/<Grade 10 - Dao Record Sheet>.xlsx
 * (the subject in the file name too when the section has more than one class).
 */
export function scoreSheetPathFor(c, classes = []) {
  const folder = safe(`${gradeSection(c)} - ${c.subject}`);
  const shared = classes.filter((x) => x.id !== c.id && gradeSection(x) === gradeSection(c)).length > 0;
  return `Score Sheets/${folder}/${safe(`${shared ? `${gradeSection(c)} - ${c.subject}` : gradeSection(c)} Record Sheet`)}.xlsx`;
}

/** A class's own Score Sheet (the template with its grade, section and learning area) → its path. */
export async function makeScoreSheetFor(handle, c, classes = []) {
  const path = scoreSheetPathFor(c, classes);
  if (await fileExists(handle, path)) return path; // made before: it is the class's sheet
  const bytes = await buildScoreSheetWorkbook({ meta: { gradeSection: gradeSection(c), subject: c.subject } });
  return (await writeFileToDirectory(handle, path, bytes, XLSX, { overwrite: false })).path;
}
