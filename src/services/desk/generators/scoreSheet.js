/**
 * scoreSheet.js — the ready Score Sheet the Test Encoder records into (6. Score Sheets › Class Record Template).
 *
 * One sheet: the class's details on top, then No. | LRN | Learner's Name | Sex | Test 1…N | Total | %.
 * The "Highest Possible Score" row holds each test's items; Total and % fill themselves (formulas).
 * A class's own sheet is a copy of it (e.g. "Grade 10 - Dao Record Sheet.xlsx"); the teacher types the learners,
 * and the Test Encoder puts each checked test's scores into its column (asking first).
 */
import { toUint8, interop } from './shared.js';
import { RECORD_TEMPLATE_DIR } from '../katuroFolders.js';

export const SCORE_SHEET_TEMPLATE = `${RECORD_TEMPLATE_DIR}/Score Sheet Template.xlsx`;
const TESTS = 10;
const ROWS = 50;
const HEAD = 6; // the header row
const HPS = HEAD + 1;
const FIRST = HPS + 1;

const col = (n) => {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
};

/** → .xlsx bytes. meta: { school, teacher, gradeSection, subject, quarter }; learners: [{ name, lrn, sex }]. */
export async function buildScoreSheetWorkbook({ meta = {}, learners = [], tests = TESTS } = {}) {
  const ExcelJS = interop(await import('exceljs'));
  const wb = new ExcelJS.Workbook();
  wb.creator = 'KaTuroDesk';
  wb.created = new Date();
  const ws = wb.addWorksheet('Score Sheet', { views: [{ state: 'frozen', xSplit: 3, ySplit: HPS }], pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });

  const firstTest = 5;
  const lastTest = firstTest + tests - 1;
  const totalCol = lastTest + 1;
  const pctCol = lastTest + 2;
  const thin = { style: 'thin', color: { argb: 'FF9CA3AF' } };
  const box = { top: thin, left: thin, bottom: thin, right: thin };

  ws.mergeCells(1, 1, 1, pctCol);
  Object.assign(ws.getCell(1, 1), { value: 'SCORE SHEET' });
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.getCell(1, 1).alignment = { horizontal: 'center' };
  const details = [
    [2, 'School:', meta.school, 'Teacher:', meta.teacher],
    [3, 'Grade & Section:', meta.gradeSection, 'Learning Area:', meta.subject],
    [4, 'Quarter:', meta.quarter, 'School Year:', meta.schoolYear],
  ];
  for (const [r, a, av, b, bv] of details) {
    ws.getCell(r, 1).value = a;
    ws.getCell(r, 3).value = av || '';
    ws.getCell(r, firstTest + 2).value = b;
    ws.getCell(r, firstTest + 4).value = bv || '';
    for (const c of [1, firstTest + 2]) ws.getCell(r, c).font = { bold: true };
  }

  const header = ['No.', 'LRN', "Learner's Name (Last, First, M.I.)", 'Sex', ...Array.from({ length: tests }, (_, i) => `Test ${i + 1}`), 'Total', '%'];
  header.forEach((h, i) => {
    const c = ws.getCell(HEAD, i + 1);
    c.value = h;
    c.font = { bold: true };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7F3EC' } };
    c.border = box;
  });
  ws.getCell(HPS, 3).value = 'Highest Possible Score';
  ws.getCell(HPS, 3).font = { bold: true, italic: true };
  const T = col(totalCol);
  ws.getCell(HPS, totalCol).value = { formula: `IF(COUNT(${col(firstTest)}${HPS}:${col(lastTest)}${HPS})=0,"",SUM(${col(firstTest)}${HPS}:${col(lastTest)}${HPS}))` };
  for (let c = 1; c <= pctCol; c++) ws.getCell(HPS, c).border = box;

  for (let i = 0; i < Math.max(ROWS, learners.length); i++) {
    const r = FIRST + i;
    const l = learners[i] || {};
    ws.getCell(r, 1).value = i + 1;
    ws.getCell(r, 2).value = l.lrn ? String(l.lrn) : null;
    ws.getCell(r, 2).numFmt = '@';
    ws.getCell(r, 3).value = l.name || null;
    ws.getCell(r, 4).value = l.sex || null;
    ws.getCell(r, totalCol).value = { formula: `IF(C${r}="","",SUM(${col(firstTest)}${r}:${col(lastTest)}${r}))` };
    ws.getCell(r, pctCol).value = { formula: `IF(OR(C${r}="",N(${T}$${HPS})=0),"",ROUND(${T}${r}/${T}$${HPS}*100,2))` };
    for (let c = 1; c <= pctCol; c++) ws.getCell(r, c).border = box;
  }

  ws.getColumn(1).width = 5;
  ws.getColumn(2).width = 15;
  ws.getColumn(3).width = 34;
  ws.getColumn(4).width = 5;
  for (let c = firstTest; c <= lastTest; c++) ws.getColumn(c).width = 8;
  ws.getColumn(totalCol).width = 8;
  ws.getColumn(pctCol).width = 8;
  ws.getRow(HEAD).height = 30;

  return toUint8(await wb.xlsx.writeBuffer());
}

const text = (cell) => String(cell?.text ?? cell?.v ?? '').trim();

/**
 * KaTuro's own Score Sheet, known by its header row (no AI needed): its learner table, with each
 * test column (the teacher may rename "Test 1" to "Quiz 1") and its highest possible score.
 * → a layout for understand/recognize.js, or null when the map is not one.
 */
export function scoreSheetLayout(map) {
  if (map?.kind !== 'xlsx') return null;
  for (const s of map.sheets || []) {
    const at = (addr) => text(s.cells?.[addr]);
    if (at(`A${HEAD}`) !== 'No.' || at(`B${HEAD}`) !== 'LRN' || !/^learner'?s name/i.test(at(`C${HEAD}`))) continue;
    // The columns by their headers (the teacher may delete Sex or add a test): the tests are the
    // columns between the name and Total; nothing after % is offered for scores.
    const columns = [
      { key: 'no', column: 'A', header: 'No.', meaning: 'number' },
      { key: 'lrn', column: 'B', header: 'LRN', meaning: 'lrn' },
      { key: 'name', column: 'C', header: at(`C${HEAD}`), meaning: 'learner_name' },
    ];
    let tests = 0;
    for (let c = 4; c <= (s.maxCol || 0); c++) {
      const letter = col(c);
      const header = at(`${letter}${HEAD}`);
      if (!header) continue;
      if (/^sex$/i.test(header)) { columns.push({ key: 'sex', column: letter, header, meaning: 'sex' }); continue; }
      if (/^total$/i.test(header)) { columns.push({ key: 'total', column: letter, header, meaning: 'total' }); continue; }
      if (header === '%') { columns.push({ key: 'pct', column: letter, header, meaning: 'average' }); break; }
      if (columns.some((x) => x.meaning === 'total')) continue; // after Total: not a test
      const max = Number(s.cells?.[`${letter}${HPS}`]?.v);
      tests += 1;
      columns.push({ key: `t${tests}`, column: letter, header, meaning: 'score', ...(Number.isFinite(max) && max > 0 ? { max } : {}) });
    }
    // The learners' rows: numbered (No.) from the first; a line typed below (a signature) is not one.
    let lastRow = FIRST;
    while (lastRow < (s.maxRow || FIRST) && /^\d+\.?$/.test(at(`A${lastRow + 1}`))) lastRow += 1;
    return {
      docType: 'class_record', title: 'Score Sheet', confidence: 1, fields: [],
      tables: [{ id: 'scores', purpose: 'scores', location: { sheet: s.name, firstRow: FIRST, lastRow }, nameColumn: 'C', columns }],
    };
  }
  return null;
}
