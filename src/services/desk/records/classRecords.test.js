/**
 * Class records in the KaTuro folder's Records folder: naming, the readiness rule (full
 * name + 12-digit LRN for every learner), default save places, and the agent tools.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Buffer } from 'node:buffer';
import ExcelJS from 'exceljs';
import { callGeminiProxy } from '../../geminiConfig';
import { runDeskAgentTurn, clearAnswerMemory } from '../agent/deskAgent';
import { resetTaskActionSupport } from '../agent/llm';
import { createVirtualWorkspace, readFileBytes, editsInPlace } from '../../localFileSystem';
import { setFolderMoves } from '../folderMoves';
import { requireReadyClassRecord } from '../agent/understandTools';
import { buildClassRecordWorkbook } from '../generators/xlsxWriters.js';
import {
  mustBeReadyToRecord,
  classRecordFileName, parseClassRecordFileName, gradeLabel, isInRecords, isKaturoHome,
  unclearNameReason, checkClassList, readinessText, defaultOutputFolder, isClassRecordPath,
} from './classRecords.js';

vi.mock('../../geminiConfig', () => ({ callGeminiProxy: vi.fn() }));

beforeEach(() => {
  resetTaskActionSupport();
  clearAnswerMemory();
  callGeminiProxy.mockReset();
});

const GOOD = [
  { name: 'Dela Cruz, Juan P.', lrn: '136512340001', sex: 'M' },
  { name: 'Reyes, Pedro A.', lrn: '136512340002', sex: 'M' },
  { name: 'Santos, Maria L.', lrn: '136512340003', sex: 'F' },
];

describe('class record file names', () => {
  it('one file per class and subject: "Grade 7 - Rizal - Science.xlsx"', () => {
    expect(classRecordFileName({ gradeLevel: '7', section: 'Rizal', subject: 'Science' })).toBe('Grade 7 - Rizal - Science.xlsx');
    expect(classRecordFileName({ gradeLevel: 'grade 10', section: ' St. Paul ', subject: 'Araling Panlipunan' })).toBe('Grade 10 - St. Paul - Araling Panlipunan.xlsx');
    expect(classRecordFileName({ gradeLevel: 'G8', section: 'A/B', subject: 'TLE: ICT' })).toBe('Grade 8 - A B - TLE ICT.xlsx');
    expect(gradeLabel('Kinder')).toBe('Kinder');
    expect(() => classRecordFileName({ gradeLevel: '7', section: '', subject: 'Math' })).toThrow(/section/);
  });

  it('class records are in 6. Score Sheets: not its Class Record Template, not KaTuro\'s work elsewhere (no one records scores into an item analysis)', () => {
    expect(isClassRecordPath('6. Score Sheets/Grade 7 - Rizal - Science.xlsx')).toBe(true);
    expect(isClassRecordPath('6. Score Sheets/SY 2025-2026/Grade 7 - Rizal - Science.xlsx')).toBe(true);
    for (const p of [
      '5. Checked Papers/Grade 7 - Rizal - Science/Item_Analysis_Quiz_1.xlsx',
      '6. Score Sheets/Class Record Template/Score Sheet Template.xlsx',
      '6. score sheets/class record template/My copy.xlsx',
      '7. Intervention Plans/Grade 7 - Rizal - Science/Plan.xlsx',
      'Records/Grade 7 - Rizal - Science.xlsx', // the older folder: moved into 6. Score Sheets on start
      '6. Score Sheets/KaTuro Outputs/2026-01-05/Grade_Check.xlsx',
      '6. Score Sheets/Attendance/Grade 7 - Rizal - Science.xlsx',
      // The Test Encoder's other work in a class's folder is not a class record.
      '6. Score Sheets/Grade 7 - Rizal - Science/Consolidated Grades Q1.xlsx',
      '6. Score Sheets/Science 7/Item_Analysis_Quiz_1.xlsx',
    ]) expect(isClassRecordPath(p)).toBe(false);
    // Its score sheet of a class is.
    expect(isClassRecordPath('6. Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet.xlsx')).toBe(true);
  });

  it('writing into any Excel file in 6. Score Sheets is gated by the records rule (fails closed), unless it is known not to be a class record', async () => {
    const blank = { learners: [{ name: 'Cruz, Ana B.', lrn: '136512340001' }, { name: 'Reyes, Jose', lrn: '' }] };
    // An unnamed workbook in a sub-folder, and a file from Records before the move log is read.
    for (const p of ['6. Score Sheets/Grade 7/Science Q1.xlsx', '6. Score Sheets/My class files/Rizal scores.xlsx', '6. Score Sheets/Grade 7 - Rizal - Science/Consolidated.xlsx']) {
      expect(mustBeReadyToRecord(p)).toBe(true);
      await expect(requireReadyClassRecord(p, {}, blank)).rejects.toMatchObject({ code: 'NEEDS_INFO' });
    }
    for (const p of [
      '6. Score Sheets/Class Record Template/Score Sheet Template.xlsx',
      '6. Score Sheets/Grade 7/~$Science Q1.xlsx',
      '6. Score Sheets/KaTuro Outputs/2026-01-05/Grade_Check.xlsx',
      '6. Score Sheets/Attendance/Grade 7 - Rizal - Science.xlsx',
      '5. Checked Papers/Grade 7/Item_Analysis.xlsx',
      '6. Score Sheets/Grade 7/Notes.docx',
    ]) {
      expect(mustBeReadyToRecord(p)).toBe(false);
      expect(await requireReadyClassRecord(p, {}, blank)).toBeNull();
    }
    // The Test Encoder's older outputs (from Records/Test Encoder, by the move log) are not class records.
    setFolderMoves({ layout: 2, moves: [{ from: 'Records/Test Encoder/G7/Consolidated.xlsx', to: '6. Score Sheets/G7/Consolidated.xlsx' }] });
    try {
      expect(mustBeReadyToRecord('6. Score Sheets/G7/Consolidated.xlsx')).toBe(false);
      expect(mustBeReadyToRecord('6. Score Sheets/G7/Science Q1.xlsx')).toBe(true);
    } finally {
      setFolderMoves(null);
    }
    // A whole class folder moved from Records/Test Encoder: files put in it later are still checked,
    // and so is a class record listed there; only files the log names itself are the older outputs.
    setFolderMoves({ layout: 2, moves: [{ from: 'Records/Test Encoder/Grade 10 - Dao', to: '6. Score Sheets/Grade 10 - Dao' }] });
    try {
      expect(mustBeReadyToRecord('6. Score Sheets/Grade 10 - Dao/Grade 10 - Dao Record Sheet.xlsx')).toBe(true);
      expect(mustBeReadyToRecord('6. Score Sheets/Grade 10 - Dao/Science Q2.xlsx')).toBe(true);
      await expect(requireReadyClassRecord('6. Score Sheets/Grade 10 - Dao/Grade 10 - Dao Record Sheet.xlsx', {}, blank)).rejects.toMatchObject({ code: 'NEEDS_INFO' });
    } finally {
      setFolderMoves(null);
    }
  });

  it('a file moved in from the older Records folder is a class record wherever it is in 6. Score Sheets (the move log); the Test Encoder\'s older outputs are not', () => {
    const p = '6. Score Sheets/My class files/Rizal scores.xlsx';
    const out = '6. Score Sheets/Grade 7 - Rizal - Science/Consolidated.xlsx';
    expect(isClassRecordPath(p)).toBe(false);
    setFolderMoves({ layout: 2, moves: [
      { from: 'Records/My class files', to: '6. Score Sheets/My class files' },
      { from: 'Records/Test Encoder/Grade 7 - Rizal - Science/Consolidated.xlsx', to: out },
    ] });
    try {
      expect(isClassRecordPath(p)).toBe(true);
      expect(isClassRecordPath(out)).toBe(false);
    } finally {
      setFolderMoves(null);
    }
  });

  it('files in the numbered folders of the KaTuro folder are edited in place (after a backup); everything else gets a copy', () => {
    const home = { katuroHome: true };
    for (const p of [
      '6. Score Sheets/Grade 7 - Rizal - Science.xlsx',
      '6. Score Sheets/SY 2025-2026/Grade 7 - Rizal - Science.xlsx',
      '6. Score Sheets/SF2 October.xlsx',
      '6. Score Sheets/Attendance/Grade 7 - Rizal - Science.xlsx',
      '1. Learning Materials/Learning Materials/Week 2/Photosynthesis.docx',
      '1. Learning Materials/Learning Materials/Cells.pptx',
      '3. Slides/Science 7/Cells.pptx', // the robots' work too
      '1. Learning Materials/Learning Materials/Module 1.pdf',
      '1. Learning Materials/Memo 12.docx', // a new file waiting to be sorted
      '7. Intervention Plans/Grade 7 - Rizal - Science/Plan.docx',
    ]) expect(editsInPlace(p, home)).toBe(true);
    // Another folder the teacher opened (e.g. D:\School\Records\…): never in place.
    expect(editsInPlace('6. Score Sheets/Grade 7 - Rizal - Science.xlsx', { katuroHome: false })).toBe(false);
    expect(editsInPlace('6. Score Sheets/Grade 7 - Rizal - Science.xlsx', undefined)).toBe(false);
    // Macros, an earlier working copy, the templates (copied, never edited) and the teacher's other folders.
    expect(editsInPlace('6. Score Sheets/Grade 7 - Rizal - Science.xlsm', home)).toBe(false);
    expect(editsInPlace('6. Score Sheets/Grade 7 - Rizal - Science (KaTuro edit).xlsx', home)).toBe(false);
    expect(editsInPlace('2. Lesson Plans/Lessonplan templates/Lesson Plan.docx', home)).toBe(false);
    expect(editsInPlace('6. Score Sheets/Class Record Template/Score Sheet Template.xlsx', home)).toBe(false);
    expect(editsInPlace('6. score sheets/class record template/My Template.xlsx', home)).toBe(false);
    expect(editsInPlace('Seminars/Report.docx', home)).toBe(false);
  });

  it('reads a class back from its file name', () => {
    expect(parseClassRecordFileName('6. Score Sheets/Grade 7 - Rizal - Science.xlsx')).toEqual({ gradeLevel: 'Grade 7', section: 'Rizal', subject: 'Science' });
    expect(parseClassRecordFileName('6. Score Sheets/my grades.xlsx')).toBeNull();
  });

  it('knows 6. Score Sheets and the KaTuro folder', () => {
    expect(isInRecords('6. Score Sheets/Grade 7 - Rizal - Science.xlsx')).toBe(true);
    expect(isInRecords('6. score sheets/Old/x.xlsx')).toBe(true);
    expect(isInRecords('Records/x.xlsx')).toBe(false);
    expect(isInRecords('1. Learning Materials/Learning Materials/Records/x.xlsx')).toBe(false);
    const dir = (name) => ({ name, path: name, kind: 'directory', children: [] });
    expect(isKaturoHome([dir('6. Score Sheets'), dir('1. Learning Materials'), dir('Seminars')])).toBe(true);
    expect(isKaturoHome([dir('Records'), dir('Lessons')])).toBe(false);
    expect(isKaturoHome([dir('6. Score Sheets')])).toBe(false);
  });
});

describe('readiness: every learner needs a clear full name and a 12-digit LRN', () => {
  it('a complete list is ready', () => {
    const check = checkClassList(GOOD);
    expect(check.ready).toBe(true);
    expect(check.counts).toEqual({ learners: 3, male: 2, female: 1 });
    expect(readinessText('Grade 7 - Rizal - Science.xlsx', check)).toMatch(/is ready: 3 learners/);
  });

  it('unclear names are refused', () => {
    expect(unclearNameReason('Juan')).toMatch(/last name and the first name/);
    expect(unclearNameReason('Learner 01')).toBeTruthy();
    expect(unclearNameReason('Santos, M4ria')).toMatch(/numbers/);
    expect(unclearNameReason('Dela Cruz, ?')).toBeTruthy();
    expect(unclearNameReason('')).toMatch(/blank/);
    expect(unclearNameReason('Dela Cruz, Juan P.')).toBeNull();
    expect(unclearNameReason('Peñafrancia, Niño')).toBeNull();
  });

  it('missing, wrong-length and duplicate LRNs, and duplicate names, all block recording', () => {
    const check = checkClassList([
      ...GOOD,
      { name: 'Bautista, Ana', lrn: '' },
      { name: 'Garcia, Jose', lrn: '12345' },
      { name: 'Lim, Rosa', lrn: '136512340001' },
      { name: 'Santos, Maria L.', lrn: '136512340009' },
      { name: 'Cruz, Ben', lrn: '1365 1234 0010' },
    ]);
    expect(check.ready).toBe(false);
    const types = check.problems.map((p) => p.type).sort();
    expect(types).toEqual(['bad_lrn', 'duplicate_lrn', 'duplicate_name', 'missing_lrn']);
    // An LRN typed with spaces is fine once cleaned.
    expect(check.learners.find((l) => l.name === 'Cruz, Ben').lrn).toBe('136512340010');
    const text = readinessText('Grade 7 - Rizal - Science.xlsx', check);
    expect(text).toMatch(/not ready/);
    expect(text).toMatch(/Bautista, Ana has no LRN/);
    expect(text).toMatch(/"12345" is not 12 digits/);
  });

  it('an empty list is not ready', () => {
    expect(checkClassList([]).problems[0].type).toBe('no_learners');
  });
});

describe('default save places', () => {
  const date = '2026-11-16';
  it('in the KaTuro folder: the robot\'s own folder, by class', () => {
    expect(defaultOutputFolder('make_class_record', { home: true, date })).toBe('6. Score Sheets');
    expect(defaultOutputFolder('check_attendance', { home: true, date, className: 'Grade 7 - Rizal - Science' })).toBe('7. Intervention Plans/Grade 7 - Rizal - Science');
    expect(defaultOutputFolder('write_document', { home: true, date, className: 'Science 7' })).toBe('2. Lesson Plans/Science 7');
    expect(defaultOutputFolder('make_slides', { home: true, date, className: 'Sci/ence: 7' })).toBe('3. Slides/Sci-ence- 7');
    expect(defaultOutputFolder('analyze_scores', { home: true, date })).toBe('5. Checked Papers');
    // The assistant's own tools have no robot folder.
    expect(defaultOutputFolder('search_files', { home: true, date })).toBe('KaTuro Outputs/2026-11-16');
  });
  it('any other folder keeps "KaTuro Outputs"', () => {
    expect(defaultOutputFolder('make_class_record', { home: false, date })).toBe('KaTuro Outputs/2026-11-16');
  });
});

describe('E-Class Record with an LRN column', () => {
  it('puts the LRN (as text) before the names and shifts the score columns', async () => {
    const bytes = await buildClassRecordWorkbook({
      meta: { subject: 'Science' },
      hps: { ww: [null, null], pt: [null], qa: [null] },
      learners: GOOD.map((l) => ({ name: l.name, lrn: l.lrn, gender: l.sex })),
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes));
    const ws = wb.getWorksheet('Class Record');
    expect(ws.getCell('B8').value).toBe('LRN');
    expect(ws.getCell('C8').value).toBe("LEARNERS' NAMES");
    expect(ws.getCell('D8').value).toBe('WW 1');
    let juan = null;
    ws.eachRow((row, r) => { if (row.getCell(3).value === 'Dela Cruz, Juan P.') juan = r; });
    expect(ws.getCell(`B${juan}`).value).toBe('136512340001');
    expect(ws.getCell(`F${juan}`).value.formula).toBe(`SUM(D${juan}:E${juan})`);
    expect(ws.views[0]).toMatchObject({ xSplit: 3 });
  });

  it('without LRNs the layout is exactly as before', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await buildClassRecordWorkbook({ learners: [{ name: 'Dela Cruz, Juan', gender: 'M' }] })));
    expect(wb.getWorksheet('Class Record').getCell('B8').value).toBe("LEARNERS' NAMES");
  });
});

// ── agent tools ───────────────────────────────────────────────

async function xlsx(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  rows.forEach((r, i) => r.forEach((v, j) => { ws.getCell(i + 1, j + 1).value = v; }));
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

const LIST_ROWS = [
  ['LRN', "Learner's Name", 'Sex'],
  ['136512340001', 'Dela Cruz, Juan P.', 'M'],
  ['136512340002', 'Reyes, Pedro A.', 'M'],
  ['136512340003', 'Santos, Maria L.', 'F'],
];
// What the AI answers when KaTuroDesk asks what the file is (the layout of the paper).
const layout = (lastRow, purpose = 'masterlist') => ({
  docType: purpose, title: 'Class list', confidence: 0.9, fields: [],
  tables: [{
    id: 't', purpose, location: { sheet: 'Sheet1', firstRow: 2, lastRow }, nameColumn: 'B',
    columns: [{ key: 'lrn', column: 'A', header: 'LRN', meaning: 'lrn' }, { key: 'name', column: 'B', header: "Learner's Name", meaning: 'learner_name' }, { key: 'sex', column: 'C', header: 'Sex', meaning: 'sex' }],
  }],
});
const aiAnswers = (obj) => callGeminiProxy.mockImplementation(async () => ({ text: JSON.stringify(obj) }));

async function katuroHome(files = {}) {
  const ws = createVirtualWorkspace('KaTuro');
  ws.handle.saveVirtualFile('1. Learning Materials/Learning Materials/Week 1.docx', new Uint8Array([1]));
  ws.handle.saveVirtualFile('6. Score Sheets/.keep', new Uint8Array([1]));
  for (const [path, rows] of Object.entries(files)) ws.handle.saveVirtualFile(path, await xlsx(rows));
  ws.files = ws.handle.getFiles();
  return ws;
}

const run = (workspace, tool, args) => runDeskAgentTurn({
  prompt: tool, workspace, user: { uid: 'u1' }, autoApprove: true,
  confirmedPlan: { reply: '', tasks: [{ id: 't1', tool, args, label: tool }] },
});
const SETUP = { listPath: '1. Learning Materials/Learning Materials/SF1 Rizal.xlsx', gradeLevel: '7', section: 'Rizal', subject: 'Science' };

describe('setup_class_record / check_class_record', () => {
  it('makes "6. Score Sheets/Grade 7 - Rizal - Science.xlsx" from the class list, with names and LRNs', async () => {
    const workspace = await katuroHome({ '1. Learning Materials/Learning Materials/SF1 Rizal.xlsx': LIST_ROWS });
    aiAnswers(layout(4));
    const res = await run(workspace, 'setup_class_record', SETUP);

    const made = res.createdFiles.find((f) => f.name === 'Grade 7 - Rizal - Science.xlsx');
    expect(made?.path, res.content).toBe('6. Score Sheets/Grade 7 - Rizal - Science.xlsx');
    expect(res.content).toMatch(/3 learners \(2 male, 1 female\)/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await readFileBytes(workspace.handle, made.path)));
    // A copy of the Class Record Template (DO 015 s.2026): the class's header and learners on Term 1.
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Term 1', 'Term 2', 'Term 3', 'Summary', 'Weights']);
    const ws = wb.getWorksheet('Term 1');
    const rows = [];
    ws.eachRow((row) => { if (/^\d{12}$/.test(String(row.getCell(2).value))) rows.push([row.getCell(2).value, row.getCell(3).value]); });
    expect(rows).toEqual([
      ['136512340001', 'Dela Cruz, Juan P.'],
      ['136512340002', 'Reyes, Pedro A.'],
      ['136512340003', 'Santos, Maria L.'],
    ]);
    expect(ws.getCell('C5').value).toBe('Grade 7 - Rizal');
    expect(ws.getCell('W5').value).toBe('Science');
    expect(ws.getCell('C6').value).toMatch(/^Grades 2-10: English, Filipino, Mathematics, Science/);
    expect(res.content).toMatch(/WW 20% \/ PT 50% \/ EX 30%/);
    // The template itself is never changed.
    expect(res.createdFiles.some((f) => /Class Record Template/.test(f.path))).toBe(false);
  });

  it('refuses a class list with a missing LRN, and says what to fix', async () => {
    const workspace = await katuroHome({ '1. Learning Materials/Learning Materials/SF1 Rizal.xlsx': [...LIST_ROWS, ['', 'Bautista, Ana M.', 'F']] });
    aiAnswers(layout(5));
    const res = await run(workspace, 'setup_class_record', SETUP);
    expect(res.createdFiles.some((f) => f.path.startsWith('6. Score Sheets/'))).toBe(false);
    expect(res.content).toMatch(/Bautista, Ana M\. has no LRN/);
  });

  it('never replaces a class record that already exists', async () => {
    const workspace = await katuroHome({ '1. Learning Materials/Learning Materials/SF1 Rizal.xlsx': LIST_ROWS, '6. Score Sheets/Grade 7 - Rizal - Science.xlsx': LIST_ROWS });
    aiAnswers(layout(4));
    const res = await run(workspace, 'setup_class_record', SETUP);
    expect(res.content).toMatch(/already exists/);
    expect(res.createdFiles).toEqual([]);
  });

  it('asks for the grade, section and subject when they are missing', async () => {
    const workspace = await katuroHome({ '1. Learning Materials/Learning Materials/SF1 Rizal.xlsx': LIST_ROWS });
    const res = await run(workspace, 'setup_class_record', { listPath: '1. Learning Materials/Learning Materials/SF1 Rizal.xlsx', gradeLevel: '7' });
    expect(res.content).toMatch(/section, subject/);
    expect(res.createdFiles).toEqual([]);
  });

  it('recording into a class record in Records that is not ready is refused', async () => {
    const workspace = await katuroHome({
      '6. Score Sheets/Grade 7 - Rizal - Science.xlsx': [['LRN', "Learner's Name", 'Sex'], ['136512340001', 'Dela Cruz, Juan P.', 'M'], ['', 'Reyes, Pedro A.', 'M']],
      '1. Learning Materials/Learning Materials/Quiz 1 scores.xlsx': [['Name', 'Score'], ['Dela Cruz, Juan P.', 18], ['Reyes, Pedro A.', 15]],
    });
    aiAnswers(layout(3, 'class_record'));
    const res = await run(workspace, 'encode_scores', { sourcePath: '1. Learning Materials/Learning Materials/Quiz 1 scores.xlsx', targetPath: '6. Score Sheets/Grade 7 - Rizal - Science.xlsx', targetColumn: 'C' });
    expect(res.content).toMatch(/not ready for recording/);
    expect(res.content).toMatch(/Reyes, Pedro A\. has no LRN/);
    expect(res.createdFiles).toEqual([]);
  });

  it('check_class_record reports a ready record', async () => {
    const workspace = await katuroHome({ '6. Score Sheets/Grade 7 - Rizal - Science.xlsx': LIST_ROWS });
    aiAnswers(layout(4, 'class_record'));
    const res = await run(workspace, 'check_class_record', { path: '6. Score Sheets/Grade 7 - Rizal - Science.xlsx' });
    expect(res.content).toMatch(/is ready: 3 learners/);
  });

  it('in the KaTuro folder new files are saved in the robot\'s own folder', async () => {
    const workspace = await katuroHome();
    aiAnswers({ title: 'Seat Plan', sheets: [{ name: 'Seats', columns: [{ header: 'Row' }], rows: [['1']] }] });
    const res = await run(workspace, 'make_spreadsheet', { request: 'a seat plan' });
    expect(res.createdFiles.length, res.content).toBeGreaterThan(0);
    expect(res.createdFiles.every((f) => f.path.startsWith('1. Learning Materials/Learning Materials/'))).toBe(true);
  });
});

describe('a class record without LRNs', () => {
  it('goes by the full names: all clear and different, or it is not ready; one LRN asks for every one', () => {
    const two = [{ name: 'Cruz, Ana B.' }, { name: 'Reyes, Jose' }];
    expect(checkClassList(two)).toMatchObject({ ready: true, counts: { learners: 2 } });
    expect(checkClassList([...two, { name: 'REYES, JOSE' }]).problems.map((p) => p.type)).toEqual(['duplicate_name']);
    expect(checkClassList([...two, { name: 'Ana' }]).problems.map((p) => p.type)).toEqual(['unclear_name']);
    expect(checkClassList([{ ...two[0], lrn: '136512340001' }, two[1]]).problems.map((p) => p.type)).toEqual(['missing_lrn']);
  });
});
