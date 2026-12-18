/**
 * classRecordTemplate.js — the Class Record Template in 6. Score Sheets › Class Record Template
 * (DepEd Order No. 015, s. 2026: three terms; Written/Oral Works, Performance Tasks and
 * Examinations; the Adjusted Transmutation Table for SY 2026-2027, zero-based after).
 *
 *   Term 1, Term 2, Term 3   one class record per term, as on the DepEd E-Class Record: the header
 *                            (Region, Division, School, School ID, School Year, Term, Grade & Section,
 *                            Teacher, Learning Area, Weights for, Grading), then No. | LRN | Learners'
 *                            Names | WW 1-10 | Total | PS | WS | PT 1-10 | Total | PS | WS | ST 1 | ST 2 |
 *                            TE | PS | WS | Initial Grade | Term Grade, the Highest Possible Score row,
 *                            and the MALE and FEMALE learners (40 rows each).
 *                            Terms 2 and 3 take their header and learners from Term 1.
 *   Summary                  each learner's three Term Grades, the Final Grade (their average, a whole
 *                            number) and its descriptor; the Current Term (where scores are recorded).
 *   Weights                  the weights by learning area (the "Weights for" list) and the Adjusted
 *                            Transmutation Table, with their sources.
 *
 * Working Excel formulas throughout; KaTuroDesk only types values (scores, HPS, learners, header).
 * A class's own record is a copy of the template with its details and learners filled in
 * (fillClassRecord); the template itself is never changed.
 */
import { toUint8, interop } from './shared.js';
import { ADJUSTED_TRANSMUTATION, WEIGHT_GROUPS, GRADING_MODES } from '../depedGrading.js';
import { RECORD_TEMPLATE_DIR } from '../katuroFolders.js';

export const CLASS_RECORD_TEMPLATE = `${RECORD_TEMPLATE_DIR}/Class Record Template.xlsx`;
export const TERM_SHEETS = Object.freeze(['Term 1', 'Term 2', 'Term 3']);
export const SOURCE = 'DepEd Order No. 015, s. 2026';

// The layout (Excel rows and columns, 1-based).
export const ROWS = Object.freeze({ group: 8, sub: 9, hps: 10, male: 11, female: 52, perGroup: 40 });
const C = Object.freeze({ no: 1, lrn: 2, name: 3, ww: 4, wwTotal: 14, wwPs: 15, wwWs: 16, pt: 17, ptTotal: 27, ptPs: 28, ptWs: 29, st1: 30, st2: 31, te: 32, exPs: 33, exWs: 34, ig: 35, tg: 36 });
export const LAST_COL = C.tg;
// Header: [row, label, key] in three pairs per row (label cells, value cells).
const PAIRS = [[1, 2, 3, 3], [4, 8, 9, 17], [18, 22, 23, LAST_COL]];
const HEADER = [
  [3, ['REGION', 'region'], ['DIVISION', 'division'], ['SCHOOL NAME', 'school']],
  [4, ['SCHOOL ID', 'schoolId'], ['SCHOOL YEAR', 'schoolYear'], ['TERM', 'term']],
  [5, ['GRADE & SECTION', 'gradeSection'], ['TEACHER', 'teacher'], ['LEARNING AREA', 'subject']],
];
// Row 6: Weights for (the list) and Grading (adjusted or zero-based), wider.
const WEIGHTS_CELL = 'C6';
const GRADING_CELL = 'W6';

const WEIGHT_KEYS = Object.keys(WEIGHT_GROUPS);
const W_FIRST = 2;
const W_LAST = W_FIRST + WEIGHT_KEYS.length - 1;
const T_FIRST = 2;
const T_LAST = T_FIRST + ADJUSTED_TRANSMUTATION.length - 1;
const WEIGHTS_RANGE = `Weights!$A$${W_FIRST}:$D$${W_LAST}`;

export const colLetter = (n) => {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
};
const L = colLetter;

const thin = { style: 'thin', color: { argb: 'FF9CA3AF' } };
const BOX = { top: thin, left: thin, bottom: thin, right: thin };
const GREEN = 'FF166534';
const solid = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

/** The learner rows of the template: MALE then FEMALE. */
export const learnerRows = () => ({
  male: Array.from({ length: ROWS.perGroup }, (_, i) => ROWS.male + 1 + i),
  female: Array.from({ length: ROWS.perGroup }, (_, i) => ROWS.female + 1 + i),
});

function termSheet(wb, name, index) {
  const ws = wb.addWorksheet(name, {
    views: [{ state: 'frozen', xSplit: C.name, ySplit: ROWS.hps }],
    pageSetup: { paperSize: 14, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
  });
  const first = index === 0;
  const fromTerm1 = (addr) => ({ formula: `IF('Term 1'!${addr}="","",'Term 1'!${addr})` });
  const center = { horizontal: 'center', vertical: 'middle', wrapText: true };

  ws.mergeCells(1, 1, 1, LAST_COL);
  Object.assign(ws.getCell(1, 1), { value: 'CLASS RECORD' });
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.getCell(1, 1).alignment = { horizontal: 'center' };
  ws.mergeCells(2, 1, 2, LAST_COL);
  ws.getCell(2, 1).value = `(Pursuant to ${SOURCE})`;
  ws.getCell(2, 1).font = { italic: true, size: 9 };
  ws.getCell(2, 1).alignment = { horizontal: 'center' };

  const label = (r, c1, c2, text) => {
    if (c2 > c1) ws.mergeCells(r, c1, r, c2);
    const cell = ws.getCell(r, c1);
    cell.value = text;
    cell.font = { bold: true, size: 10 };
    cell.alignment = { horizontal: 'right', vertical: 'middle' };
  };
  const valueCell = (r, c1, c2) => {
    if (c2 > c1) ws.mergeCells(r, c1, r, c2);
    const cell = ws.getCell(r, c1);
    cell.border = { bottom: thin };
    cell.font = { size: 10 };
    cell.alignment = { horizontal: 'left', vertical: 'middle' };
    return cell;
  };
  for (const [r, ...pairs] of HEADER) {
    pairs.forEach(([text, key], j) => {
      const [l1, l2, v1, v2] = PAIRS[j];
      label(r, l1, l2, text);
      const cell = valueCell(r, v1, v2);
      if (key === 'term') cell.value = index + 1;
      else if (!first) cell.value = fromTerm1(`${L(v1)}${r}`);
    });
  }
  label(6, 1, 2, 'WEIGHTS FOR');
  const weights = valueCell(6, 3, 17);
  label(6, 18, 22, 'GRADING');
  const grading = valueCell(6, 23, LAST_COL);
  if (first) {
    weights.value = WEIGHT_GROUPS.core.label;
    weights.dataValidation = { type: 'list', allowBlank: false, formulae: [`Weights!$A$${W_FIRST}:$A$${W_LAST}`], showErrorMessage: true, errorTitle: 'Weights', error: 'Choose the learning area group from the list.' };
    grading.value = GRADING_MODES.adjusted;
    grading.dataValidation = { type: 'list', allowBlank: false, formulae: ['Weights!$I$2:$I$3'], showErrorMessage: true, errorTitle: 'Grading', error: 'Choose how the Term Grade is had from the list.' };
  } else {
    weights.value = fromTerm1(WEIGHTS_CELL);
    grading.value = fromTerm1(GRADING_CELL);
  }

  // Group and column headers.
  const G = ROWS.group;
  const S = ROWS.sub;
  const H = ROWS.hps;
  const group = (c1, c2, text) => {
    ws.mergeCells(G, c1, G, c2);
    ws.getCell(G, c1).value = text;
  };
  ws.mergeCells(G, 1, G, C.name);
  group(C.ww, C.wwWs, 'WRITTEN / ORAL WORKS');
  group(C.pt, C.ptWs, 'PERFORMANCE TASKS');
  group(C.st1, C.exWs, 'EXAMINATIONS (SUMMATIVE TESTS AND TERM EXAM)');
  ws.getCell(G, C.ig).value = 'INITIAL GRADE';
  ws.getCell(G, C.tg).value = 'TERM GRADE';
  ws.mergeCells(G, C.ig, S, C.ig);
  ws.mergeCells(G, C.tg, S, C.tg);
  const sub = ws.getRow(S);
  sub.getCell(C.no).value = 'No.';
  sub.getCell(C.lrn).value = 'LRN';
  sub.getCell(C.name).value = "LEARNERS' NAMES";
  for (let i = 0; i < 10; i++) {
    sub.getCell(C.ww + i).value = `WW ${i + 1}`;
    sub.getCell(C.pt + i).value = `PT ${i + 1}`;
  }
  for (const [c, t] of [[C.wwTotal, 'Total'], [C.wwPs, 'PS'], [C.wwWs, 'WS'], [C.ptTotal, 'Total'], [C.ptPs, 'PS'], [C.ptWs, 'WS'], [C.st1, 'ST 1'], [C.st2, 'ST 2'], [C.te, 'TE'], [C.exPs, 'PS'], [C.exWs, 'WS']]) sub.getCell(c).value = t;
  for (const r of [G, S]) {
    for (let c = 1; c <= LAST_COL; c++) {
      const cell = ws.getCell(r, c);
      cell.font = { bold: true, size: 9, color: { argb: 'FFFFFFFF' } };
      cell.fill = solid(GREEN);
      cell.border = BOX;
      cell.alignment = center;
    }
  }
  ws.getRow(S).height = 28;

  // The Highest Possible Score row: each task's HPS (typed), the totals, and each component's weight.
  const hps = ws.getRow(H);
  hps.getCell(C.name).value = 'HIGHEST POSSIBLE SCORE';
  hps.getCell(C.wwTotal).value = { formula: `SUM(${L(C.ww)}${H}:${L(C.ww + 9)}${H})`, result: 0 };
  hps.getCell(C.ptTotal).value = { formula: `SUM(${L(C.pt)}${H}:${L(C.pt + 9)}${H})`, result: 0 };
  for (const c of [C.wwPs, C.ptPs, C.exPs]) hps.getCell(c).value = 100;
  const weight = (n) => ({ formula: `IFERROR(VLOOKUP($${WEIGHTS_CELL.replace(/(\d+)$/, '$$$1')},${WEIGHTS_RANGE},${n},FALSE),0)` });
  hps.getCell(C.wwWs).value = weight(2);
  hps.getCell(C.ptWs).value = weight(3);
  hps.getCell(C.exWs).value = weight(4);
  for (let c = 1; c <= LAST_COL; c++) {
    const cell = hps.getCell(c);
    cell.font = { bold: true, size: 9 };
    cell.fill = solid('FFF3F4F6');
    cell.border = BOX;
    cell.alignment = { horizontal: c === C.name ? 'left' : 'center' };
  }
  for (const c of [C.wwWs, C.ptWs, C.exWs]) hps.getCell(c).numFmt = '0%';

  // The learners.
  const divider = (r, text) => {
    ws.mergeCells(r, 1, r, LAST_COL);
    const cell = ws.getCell(r, 1);
    cell.value = text;
    cell.font = { bold: true };
    cell.fill = solid('FFD8E8DD');
    cell.border = BOX;
  };
  divider(ROWS.male, 'MALE');
  divider(ROWS.female, 'FEMALE');
  const { male, female } = learnerRows();
  const $ = (c) => `$${L(c)}$${H}`;
  const exShare = `(IF(${$(C.st1)}>0,30,0)+IF(${$(C.st2)}>0,30,0)+IF(${$(C.te)}>0,40,0))`;
  for (const rows of [male, female]) {
    rows.forEach((r, i) => {
      const row = ws.getRow(r);
      const blank = (f) => ({ formula: `IF($${L(C.name)}${r}="","",${f})` });
      row.getCell(C.no).value = i + 1;
      if (first) {
        row.getCell(C.lrn).numFmt = '@'; // a 12-digit LRN stays text (never 1.37E+11)
      } else {
        row.getCell(C.lrn).value = fromTerm1(`${L(C.lrn)}${r}`);
        row.getCell(C.name).value = fromTerm1(`${L(C.name)}${r}`);
      }
      row.getCell(C.wwTotal).value = blank(`SUM(${L(C.ww)}${r}:${L(C.ww + 9)}${r})`);
      row.getCell(C.wwPs).value = blank(`IF(${$(C.wwTotal)}>0,ROUND(${L(C.wwTotal)}${r}/${$(C.wwTotal)}*100,2),0)`);
      row.getCell(C.wwWs).value = blank(`ROUND(${L(C.wwPs)}${r}*${$(C.wwWs)},2)`);
      row.getCell(C.ptTotal).value = blank(`SUM(${L(C.pt)}${r}:${L(C.pt + 9)}${r})`);
      row.getCell(C.ptPs).value = blank(`IF(${$(C.ptTotal)}>0,ROUND(${L(C.ptTotal)}${r}/${$(C.ptTotal)}*100,2),0)`);
      row.getCell(C.ptWs).value = blank(`ROUND(${L(C.ptPs)}${r}*${$(C.ptWs)},2)`);
      // The EXs: ST1 30%, ST2 30%, TE 40% of those with an HPS (DO 015 s.2026 Annex D par. 6).
      const part = (c, w) => `IF(${$(c)}>0,N(${L(c)}${r})/${$(c)}*${w},0)`;
      row.getCell(C.exPs).value = blank(`IF(${exShare}=0,0,ROUND((${part(C.st1, 30)}+${part(C.st2, 30)}+${part(C.te, 40)})/${exShare}*100,2))`);
      row.getCell(C.exWs).value = blank(`ROUND(${L(C.exPs)}${r}*${$(C.exWs)},2)`);
      row.getCell(C.ig).value = blank(`ROUND(${L(C.wwWs)}${r}+${L(C.ptWs)}${r}+${L(C.exWs)}${r},2)`);
      // The Term Grade: none before any HPS; zero-based = the IG as a whole number; else the adjusted table.
      row.getCell(C.tg).value = { formula: `IF(OR($${L(C.name)}${r}="",COUNT(${$(C.ww)}:$${L(C.ww + 9)}$${H},${$(C.pt)}:$${L(C.pt + 9)}$${H},${$(C.st1)}:${$(C.te)})=0),"",IF($${GRADING_CELL.replace(/(\d+)$/, '$$$1')}=Weights!$I$3,ROUND(${L(C.ig)}${r},0),LOOKUP(${L(C.ig)}${r},Weights!$F$${T_FIRST}:$F$${T_LAST},Weights!$G$${T_FIRST}:$G$${T_LAST})))` };
      for (let c = 1; c <= LAST_COL; c++) {
        const cell = row.getCell(c);
        cell.border = BOX;
        cell.font = { size: 10, bold: c === C.tg };
        if (c !== C.name) cell.alignment = { horizontal: 'center' };
      }
      for (const c of [C.wwPs, C.wwWs, C.ptPs, C.ptWs, C.exPs, C.exWs, C.ig]) row.getCell(c).numFmt = '0.00';
      row.getCell(C.tg).numFmt = '0';
    });
  }

  // A score typed under a task whose HPS is blank does not count: its cell turns red until the HPS is typed.
  for (const [c1, c2] of [[C.ww, C.ww + 9], [C.pt, C.pt + 9], [C.st1, C.te]]) {
    for (const rows of [male, female]) {
      const top = `${L(c1)}${rows[0]}`;
      ws.addConditionalFormatting({
        ref: `${top}:${L(c2)}${rows[rows.length - 1]}`,
        rules: [{ type: 'expression', priority: 1, formulae: [`AND(${L(c1)}$${H}="",${top}<>"")`], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFECACA' } }, font: { color: { argb: 'FF991B1B' } } } }],
      });
    }
  }
  if (first) {
    ws.getCell(H, C.no).note = 'Type each task\'s Highest Possible Score (HPS) in this row. A score under a task with no HPS turns red: it does not count until the HPS is typed.';
  }

  ws.getColumn(C.no).width = 5;
  ws.getColumn(C.lrn).width = 15;
  ws.getColumn(C.name).width = 32;
  for (let c = C.ww; c <= LAST_COL; c++) ws.getColumn(c).width = 6;
  for (const c of [C.wwPs, C.wwWs, C.ptPs, C.ptWs, C.exPs, C.exWs]) ws.getColumn(c).width = 7.5;
  ws.getColumn(C.ig).width = 9;
  ws.getColumn(C.tg).width = 9;
  ws.pageSetup.printTitlesRow = `${G}:${H}`;
  return ws;
}

function summarySheet(wb) {
  const ws = wb.addWorksheet('Summary', { views: [{ state: 'frozen', xSplit: C.name, ySplit: ROWS.sub }], pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const last = 8;
  ws.mergeCells(1, 1, 1, last);
  ws.getCell(1, 1).value = 'SUMMARY OF TERM GRADES';
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.getCell(1, 1).alignment = { horizontal: 'center' };
  ws.mergeCells(2, 1, 2, last);
  ws.getCell(2, 1).value = `Final Grade = the average of the three Term Grades, as a whole number (${SOURCE})`;
  ws.getCell(2, 1).font = { italic: true, size: 9 };
  ws.getCell(2, 1).alignment = { horizontal: 'center' };
  const pair = (r, text, value) => {
    ws.mergeCells(r, 1, r, 2);
    ws.getCell(r, 1).value = text;
    ws.getCell(r, 1).font = { bold: true, size: 10 };
    ws.getCell(r, 1).alignment = { horizontal: 'right' };
    ws.getCell(r, 3).value = value;
    ws.getCell(r, 3).border = { bottom: thin };
  };
  // Where KaTuroDesk records scores (the phone and the Test Encoder): change it when a new term starts.
  pair(3, 'CURRENT TERM', 1);
  ws.getCell(3, 3).dataValidation = { type: 'list', allowBlank: false, formulae: ['"1,2,3"'], showErrorMessage: true, errorTitle: 'Current term', error: 'Choose 1, 2 or 3.' };
  ws.getCell(3, 4).value = 'Scores are recorded in this term\'s sheet.';
  ws.getCell(3, 4).font = { italic: true, size: 9, color: { argb: 'FF6B7280' } };
  pair(4, 'GRADE & SECTION', { formula: 'IF(\'Term 1\'!C5="","",\'Term 1\'!C5)' });
  pair(5, 'LEARNING AREA', { formula: 'IF(\'Term 1\'!W5="","",\'Term 1\'!W5)' });

  const S = ROWS.sub;
  const heads = ['No.', 'LRN', "LEARNERS' NAMES", 'TERM 1', 'TERM 2', 'TERM 3', 'FINAL GRADE', 'DESCRIPTOR'];
  heads.forEach((h, i) => {
    const cell = ws.getCell(S, i + 1);
    cell.value = h;
    cell.font = { bold: true, size: 9, color: { argb: 'FFFFFFFF' } };
    cell.fill = solid(GREEN);
    cell.border = BOX;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  for (const [r, text] of [[ROWS.male, 'MALE'], [ROWS.female, 'FEMALE']]) {
    ws.mergeCells(r, 1, r, last);
    ws.getCell(r, 1).value = text;
    ws.getCell(r, 1).font = { bold: true };
    ws.getCell(r, 1).fill = solid('FFD8E8DD');
  }
  const { male, female } = learnerRows();
  for (const rows of [male, female]) {
    rows.forEach((r, i) => {
      const row = ws.getRow(r);
      const t1 = (addr) => ({ formula: `IF('Term 1'!${addr}="","",'Term 1'!${addr})` });
      row.getCell(1).value = i + 1;
      row.getCell(2).value = t1(`B${r}`);
      row.getCell(3).value = t1(`C${r}`);
      TERM_SHEETS.forEach((t, j) => { row.getCell(4 + j).value = { formula: `IF('${t}'!${L(C.tg)}${r}="","",'${t}'!${L(C.tg)}${r})` }; });
      row.getCell(7).value = { formula: `IF(COUNT(D${r}:F${r})=3,ROUND(AVERAGE(D${r}:F${r}),0),"")` };
      row.getCell(8).value = { formula: `IF(G${r}="","",IF(G${r}>=90,"Advancing",IF(G${r}>=80,"Benchmarking",IF(G${r}>=75,"Connecting",IF(G${r}>=65,"Developing","Emerging")))))` };
      for (let c = 1; c <= last; c++) {
        row.getCell(c).border = BOX;
        if (c !== 3) row.getCell(c).alignment = { horizontal: 'center' };
      }
      row.getCell(7).font = { bold: true };
    });
  }
  ws.getColumn(1).width = 5;
  ws.getColumn(2).width = 15;
  ws.getColumn(3).width = 32;
  for (let c = 4; c <= 7; c++) ws.getColumn(c).width = 9;
  ws.getColumn(8).width = 15;
}

function weightsSheet(wb) {
  const ws = wb.addWorksheet('Weights');
  const head = (r, c, text) => {
    const cell = ws.getCell(r, c);
    cell.value = text;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = solid(GREEN);
    cell.border = BOX;
  };
  ['Weights for (learning area)', 'WW', 'PT', 'EX'].forEach((t, i) => head(1, i + 1, t));
  WEIGHT_KEYS.forEach((k, i) => {
    const g = WEIGHT_GROUPS[k];
    const row = ws.getRow(W_FIRST + i);
    row.getCell(1).value = g.label;
    [g.ww, g.pt, g.ex].forEach((v, j) => {
      row.getCell(2 + j).value = v;
      row.getCell(2 + j).numFmt = '0%';
    });
    for (let c = 1; c <= 4; c++) row.getCell(c).border = BOX;
  });
  ['Initial Grade (from)', 'Term Grade'].forEach((t, i) => head(1, 6 + i, t));
  [...ADJUSTED_TRANSMUTATION].reverse().forEach(([low, grade], i) => {
    const row = ws.getRow(T_FIRST + i);
    row.getCell(6).value = low;
    row.getCell(6).numFmt = '0.00';
    row.getCell(7).value = grade;
    row.getCell(6).border = BOX;
    row.getCell(7).border = BOX;
  });
  head(1, 9, 'Grading');
  ws.getCell(2, 9).value = GRADING_MODES.adjusted;
  ws.getCell(3, 9).value = GRADING_MODES.zeroBased;
  const notes = [
    `Weights: ${SOURCE}, Tables 9 and 10 (Annex D Tables 1 and 2); Grades 2 and 3 in SY 2026-2027 by par. 56. Grade 12 in SY 2026-2027: DO 8, s. 2015 weights (par. 49), its Quarterly Assessment in the TE column.`,
    'EX = ST 1 (30%) + ST 2 (30%) + TE (40%) of the Examinations weight (Annex D par. 6). PS = total score / total HPS x 100; WS = PS x weight; Initial Grade = the sum of the WSs.',
    `Term Grade: the Adjusted Transmutation Table (${SOURCE} Annex D Table 4, SY 2026-2027 only); zero-based (no transmutation) from SY 2027-2028. Final Grade = the average of the three Term Grades, a whole number.`,
    'Source: https://www.deped.gov.ph/wp-content/uploads/DO_s2026_015r.pdf',
  ];
  notes.forEach((t, i) => {
    const cell = ws.getCell(W_LAST + 3 + i, 1);
    cell.value = t;
    cell.font = { italic: true, size: 9 };
  });
  ws.getColumn(1).width = 70;
  for (const c of [2, 3, 4]) ws.getColumn(c).width = 7;
  ws.getColumn(6).width = 18;
  ws.getColumn(7).width = 12;
  ws.getColumn(9).width = 46;
}

const mapText = (cell) => String(cell?.text ?? cell?.v ?? '').trim();

/**
 * The Class Record Template's term sheets, known by code (no AI, no remembered layout): each "Term N" sheet with
 * the template's column headers (No. | LRN | LEARNERS' NAMES, WW 1…, PT 1…, ST 1, ST 2, TE) is a learner table
 * with its score columns and their HPS. map = a docmap of the workbook → a layout for understand/recognize.js,
 * or null when it is not one. The table to work on is the CURRENT TERM's (understandTools.pickTable).
 */
export function classRecordTemplateLayout(map) {
  if (map?.kind !== 'xlsx') return null;
  const tables = [];
  for (const s of map.sheets || []) {
    if (!/^term\s*\d$/i.test(String(s.name || '').trim())) continue;
    const at = (c, r) => mapText(s.cells?.[`${L(c)}${r}`]);
    if (at(C.no, ROWS.sub) !== 'No.' || at(C.lrn, ROWS.sub) !== 'LRN' || !/^learners'? names?$/i.test(at(C.name, ROWS.sub))) continue;
    if (at(C.ww, ROWS.sub) !== 'WW 1' || at(C.st1, ROWS.sub) !== 'ST 1' || at(C.te, ROWS.sub) !== 'TE') continue;
    const columns = [
      { key: 'no', column: L(C.no), header: 'No.', meaning: 'number' },
      { key: 'lrn', column: L(C.lrn), header: 'LRN', meaning: 'lrn' },
      { key: 'name', column: L(C.name), header: at(C.name, ROWS.sub), meaning: 'learner_name' },
    ];
    const score = (key, c, component) => {
      const max = Number(s.cells?.[`${L(c)}${ROWS.hps}`]?.v);
      columns.push({ key, column: L(c), header: at(c, ROWS.sub) || key.toUpperCase(), meaning: 'score', component, ...(Number.isFinite(max) && max > 0 ? { max } : {}) });
    };
    for (let i = 0; i < 10; i++) score(`ww${i + 1}`, C.ww + i, 'ww');
    for (let i = 0; i < 10; i++) score(`pt${i + 1}`, C.pt + i, 'pt');
    score('qa1', C.st1, 'qa');
    score('qa2', C.st2, 'qa');
    score('qa3', C.te, 'qa');
    const { female } = learnerRows();
    tables.push({ id: `term${tables.length + 1}`, purpose: 'class_record', location: { sheet: s.name, firstRow: ROWS.male, lastRow: female[female.length - 1] }, nameColumn: L(C.name), columns });
  }
  return tables.length ? { docType: 'class_record', title: 'Class Record', confidence: 1, fields: [], tables } : null;
}

/** The Class Record Template → .xlsx bytes. */
export async function buildClassRecordTemplate() {
  const ExcelJS = interop(await import('exceljs'));
  const wb = new ExcelJS.Workbook();
  wb.creator = 'KaTuroDesk';
  wb.created = new Date(Date.UTC(2026, 5, 4)); // fixed, so the shipped file is the same every time it is made
  wb.modified = wb.created;
  wb.calcProperties = { fullCalcOnLoad: true };
  TERM_SHEETS.forEach((name, i) => termSheet(wb, name, i));
  summarySheet(wb);
  weightsSheet(wb);
  return toUint8(await wb.xlsx.writeBuffer());
}

const textOf = (cell) => String(cell?.text ?? '').replace(/\s+/g, ' ').trim();
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').replace(/[:.]$/, '').trim();
const LABELS = {
  region: /^region$/, division: /^division$/, school: /^school( name)?$/, schoolId: /^school id$/, schoolYear: /^school year$/,
  gradeSection: /^grade ?(&|and|\/) ?section$|^grade (level )?(&|and) section$/, teacher: /^(teacher|subject teacher|adviser)$/, subject: /^(learning area|subject)$/,
  weights: /^weights? for$/,
};

/** The value cell of a header label in `ws` (rows 1-8): the next cell to its right that is not merged into it. */
function valueCellOf(ws, re) {
  for (let r = 1; r <= 8; r++) {
    const row = ws.getRow(r);
    for (let c = 1; c <= Math.min(ws.columnCount || LAST_COL, 60); c++) {
      const cell = row.getCell(c);
      if (cell.isMerged && cell.master !== cell) continue;
      if (!re.test(norm(textOf(cell)))) continue;
      for (let k = c + 1; k <= c + 12; k++) {
        const next = row.getCell(k);
        if (next.isMerged && next.master === cell) continue;
        return next.isMerged ? next.master : next;
      }
    }
  }
  return null;
}

/**
 * A class's own record from the template's bytes (never the template file itself): the header
 * (region, division, school, schoolId, schoolYear, gradeSection, teacher, subject, weights = a
 * WEIGHT_GROUPS key) and the learners ([{ name, lrn, sex 'M' | 'F' }], MALE and FEMALE by name) on
 * Term 1; the other terms and the Summary show them by formula (their results are written too).
 * → .xlsx bytes; throws when there are more learners than rows.
 */
export async function fillClassRecord(templateBytes, { meta = {}, learners = [] } = {}) {
  const ExcelJS = interop(await import('exceljs'));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(templateBytes);
  const term1 = wb.getWorksheet(TERM_SHEETS[0]) || wb.worksheets[0];
  const values = { ...meta, ...(meta.weights && WEIGHT_GROUPS[meta.weights] ? { weights: WEIGHT_GROUPS[meta.weights].label } : { weights: undefined }) };
  for (const [key, re] of Object.entries(LABELS)) {
    const v = values[key];
    if (v === undefined || v === null || v === '') continue;
    const cell = valueCellOf(term1, re);
    if (cell) cell.value = String(v);
  }
  // The learners: after the MALE and FEMALE dividers (by name), as on the DepEd E-Class Record.
  const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'en', { sensitivity: 'base' });
  const isF = (l) => /^f/i.test(String(l.sex || l.gender || ''));
  const groups = [learners.filter((l) => !isF(l)).sort(byName), learners.filter(isF).sort(byName)];
  const divider = (text) => {
    for (let r = 1; r <= Math.min(term1.rowCount, 400); r++) if (norm(textOf(term1.getCell(r, 1))) === text) return r;
    return null;
  };
  const starts = [divider('male'), divider('female')];
  if (starts.some((s) => s === null)) throw new Error('This Class Record Template has no MALE and FEMALE rows. Make a new template: remove the one in 6. Score Sheets › Class Record Template and restart KaTuroDesk.');
  // A clean copy: a template that is itself a class record (chosen in the Test Encoder's panel) never brings
  // another class's learners or scores. Every typed learner name, LRN and score on the term sheets is
  // cleared (formulas, the header and the HPS row stay).
  const termSheets = wb.worksheets.filter((ws) => /^term\s*\d$/i.test(ws.name.trim()));
  for (const start of starts) {
    for (let r = start + 1; /^\d+$/.test(textOf(term1.getCell(r, C.no))); r++) {
      for (const ws of termSheets) {
        for (let c = C.lrn; c <= C.te; c++) {
          const cell = ws.getCell(r, c);
          const v = cell.value;
          if (v !== null && v !== undefined && !(typeof v === 'object' && ('formula' in v || 'sharedFormula' in v))) cell.value = null;
        }
      }
    }
  }
  const filled = new Map(); // row → { name, lrn }
  groups.forEach((list, gi) => {
    // Its rows: the numbered ones (No.) right after the divider.
    let room = 0;
    while (/^\d+$/.test(textOf(term1.getCell(starts[gi] + 1 + room, C.no)))) room += 1;
    if (list.length > room) throw new Error(`The class record has rows for ${room} ${gi ? 'female' : 'male'} learners; this class has ${list.length}. Add rows in the template first.`);
    list.forEach((l, i) => {
      const r = starts[gi] + 1 + i;
      const lrn = String(l.lrn ?? '').replace(/\s/g, '');
      term1.getCell(r, C.lrn).value = lrn || null;
      term1.getCell(r, C.lrn).numFmt = '@';
      term1.getCell(r, C.name).value = String(l.name || '');
      filled.set(r, { name: String(l.name || ''), lrn });
    });
  });
  // The formulas that show Term 1's header and learners elsewhere carry their results, so a reader
  // that does not calculate (and KaTuroDesk itself) sees them before Excel opens the file.
  const t1 = new Map();
  term1.eachRow((row) => row.eachCell((cell) => {
    const v = cell.value;
    if (v !== null && v !== undefined && typeof v !== 'object') t1.set(cell.address, v);
  }));
  for (const ws of wb.worksheets) {
    if (ws === term1) continue;
    ws.eachRow((row) => row.eachCell((cell) => {
      const f = cell.value?.formula;
      const m = typeof f === 'string' ? /^IF\('Term 1'!([A-Z]+\d+)="","",'Term 1'!\1\)$/.exec(f) : null;
      if (m) cell.value = { formula: f, result: t1.has(m[1]) ? t1.get(m[1]) : '' };
    }));
  }
  return toUint8(await wb.xlsx.writeBuffer());
}
