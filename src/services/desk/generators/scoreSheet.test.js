import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { buildScoreSheetWorkbook, scoreSheetLayout } from './scoreSheet';
import { buildMap } from '../docmap/index.js';
import { recognizeMap } from '../understand/recognize.js';
import { extractData } from '../understand/extract.js';

const noAI = { masker: { addNames() {}, mask: (x) => x }, llm: () => { throw new Error('no AI for the Score Sheet'); } };

describe('the ready Score Sheet', () => {
  it('is read by code: learners, LRN and each test column with its highest possible score', async () => {
    const bytes = await buildScoreSheetWorkbook({ learners: [{ name: 'Dela Cruz, Juan P.', lrn: '136512340001', sex: 'M' }, { name: 'Santos, Maria L.', lrn: '136512340003', sex: 'F' }] });
    // The teacher renames Test 1 to "Quiz 1" and sets its highest possible score.
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes);
    const ws = wb.getWorksheet('Score Sheet');
    ws.getCell('E6').value = 'Quiz 1';
    ws.getCell('E7').value = 20;
    const map = await buildMap(new Uint8Array(await wb.xlsx.writeBuffer()), 'Grade 10 - Dao Record Sheet.xlsx');
    expect(scoreSheetLayout(map)).toBeTruthy();
    const { layout, source } = await recognizeMap(map, { name: 'x.xlsx', ctx: noAI, renderMapForAI: () => '' });
    expect(source).toBe('katuro');
    const table = extractData(map, layout).tables[0];
    expect(table.purpose).toBe('scores');
    expect(table.learners.map((l) => l.name)).toEqual(['Dela Cruz, Juan P.', 'Santos, Maria L.']);
    const scores = table.columns.filter((c) => c.meaning === 'score');
    expect(scores).toHaveLength(10);
    expect(scores[0]).toMatchObject({ header: 'Quiz 1', column: 'E', max: 20 });
    expect(scores[1]).toMatchObject({ header: 'Test 2', column: 'F' });
  });

  it('is not mistaken for another sheet', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Sheet1').addRow(['Learner', 'LRN', 'WW1']);
    const map = await buildMap(new Uint8Array(await wb.xlsx.writeBuffer()), 'Class Record.xlsx');
    expect(scoreSheetLayout(map)).toBeNull();
  });
});

describe('the Score Sheets folder', () => {
  it('gets the ready Class Record Template once (never over the teacher\'s), and a record per class', async () => {
    const { createVirtualWorkspace, fileExists, readFileBytes } = await import('../../localFileSystem');
    const { ensureClassRecordTemplate, makeScoreSheetFor, scoreSheetPathFor } = await import('../records/scoreSheets');
    const ws = createVirtualWorkspace('KaTuro');
    expect(await ensureClassRecordTemplate(ws.handle)).toBe(false); // not the KaTuro folder
    const home = createVirtualWorkspace('KaTuro');
    home.handle.katuroHome = true;
    expect(await ensureClassRecordTemplate(home.handle)).toBe(true);
    expect(await fileExists(home.handle, '6. Score Sheets/Class Record Template/Class Record Template.xlsx')).toBe(true);
    const mine = createVirtualWorkspace('KaTuro');
    mine.handle.katuroHome = true;
    mine.handle.saveVirtualFile('6. Score Sheets/Class Record Template/Class Record Template.xlsx', new Uint8Array([1, 2, 3]));
    expect(await ensureClassRecordTemplate(mine.handle)).toBe(false);
    expect(Array.from(await readFileBytes(mine.handle, '6. Score Sheets/Class Record Template/Class Record Template.xlsx'))).toEqual([1, 2, 3]);

    const dao = { id: 'c1', subject: 'Science', grade: 'Grade 10', section: 'Dao' };
    const daoMath = { id: 'c2', subject: 'Math', grade: 'Grade 10', section: 'Dao' };
    expect(scoreSheetPathFor(dao, [dao])).toBe('6. Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet.xlsx');
    expect(scoreSheetPathFor(dao, [dao, daoMath])).toBe('6. Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao - Science Record Sheet.xlsx');
    const p = await makeScoreSheetFor(home.handle, dao, [dao]);
    expect(p).toBe('6. Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet.xlsx');
    expect(await makeScoreSheetFor(home.handle, dao, [dao])).toBe(p); // made before: the same file
  });
});

describe('the Score Sheet as the teacher changes it', () => {
  const load = async (edit) => {
    const bytes = await buildScoreSheetWorkbook({ learners: [{ name: 'Dela Cruz, Juan P.', lrn: '136512340001' }, { name: 'Santos, Maria L.', lrn: '136512340003' }] });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes);
    const ws = wb.getWorksheet('Score Sheet');
    edit(ws);
    const map = await buildMap(new Uint8Array(await wb.xlsx.writeBuffer()), 'x.xlsx');
    const { layout } = await recognizeMap(map, { name: 'x.xlsx', ctx: noAI, renderMapForAI: () => '' });
    return extractData(map, layout).tables[0];
  };

  it('finds the tests by their headers when Sex is deleted, and offers nothing after %', async () => {
    const t = await load((ws) => {
      ws.spliceColumns(4, 1); // no Sex column: Test 1 is now in D
      ws.getCell(6, ws.columnCount + 1).value = 'Remarks';
    });
    const scores = t.columns.filter((c) => c.meaning === 'score');
    expect(scores[0]).toMatchObject({ header: 'Test 1', column: 'D' });
    expect(scores).toHaveLength(10);
    expect(t.columns.some((c) => c.header === 'Remarks')).toBe(false);
    expect(t.columns.some((c) => c.meaning === 'sex')).toBe(false);
  });

  it('stops at the numbered rows: a name typed below (a signature) is not a learner', async () => {
    const t = await load((ws) => {
      ws.getCell('C60').value = 'ANA REYES'; // under the 50 numbered rows (8 to 57)
    });
    expect(t.learners.map((l) => l.name)).toEqual(['Dela Cruz, Juan P.', 'Santos, Maria L.']);
  });

  it('is never a class\'s sheet itself (it is copied), and a copy of an older Score Sheet Template keeps the teacher\'s changes', async () => {
    const { AGENT_RULES: R, cleanValue: clean } = await import('../agents/agentRules.js');
    const rule = R['test-encoder'].saves.find((r) => r.key === 'sheets');
    expect(clean(rule, { c1: '6. Score Sheets/Class Record Template/Score Sheet Template.xlsx', c2: '6. Score Sheets/A/A Record Sheet.xlsx' })).toEqual({ c2: '6. Score Sheets/A/A Record Sheet.xlsx' });
    const { createVirtualWorkspace, readFileBytes } = await import('../../localFileSystem');
    const { makeScoreSheetFor } = await import('../records/scoreSheets');
    const home = createVirtualWorkspace('KaTuro');
    home.handle.katuroHome = true;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildScoreSheetWorkbook());
    wb.getWorksheet('Score Sheet').getCell('C2').value = 'Rizal National High School';
    home.handle.saveVirtualFile('6. Score Sheets/Class Record Template/Score Sheet Template.xlsx', new Uint8Array(await wb.xlsx.writeBuffer()));
    const dao = { id: 'c1', subject: 'Science', grade: 'Grade 10', section: 'Dao' };
    const p = await makeScoreSheetFor(home.handle, dao, [dao]);
    const copy = new ExcelJS.Workbook();
    await copy.xlsx.load(await readFileBytes(home.handle, p));
    const ws = copy.getWorksheet('Score Sheet');
    expect(ws.getCell('C2').value).toBe('Rizal National High School');
    expect(ws.getCell('C3').value).toBe('Grade 10 - Dao');
    expect(ws.getCell('I3').value).toBe('Science');
  });

  it('comes back at the next start when the teacher deleted it (as on the desktop app)', async () => {
    const { createVirtualWorkspace } = await import('../../localFileSystem');
    const { ensureClassRecordTemplate } = await import('../records/scoreSheets');
    const a = createVirtualWorkspace('KaTuro');
    a.handle.katuroHome = true;
    expect(await ensureClassRecordTemplate(a.handle)).toBe(true);
    expect(await ensureClassRecordTemplate(a.handle)).toBe(false); // once per session
    const b = createVirtualWorkspace('KaTuro'); // the same folder, next start, template deleted
    b.handle.katuroHome = true;
    expect(await ensureClassRecordTemplate(b.handle)).toBe(true);
  });

  it('"Make one" copies the template the teacher chose, else the ready Class Record Template over an older Score Sheet Template', async () => {
    const { createVirtualWorkspace, readFileBytes } = await import('../../localFileSystem');
    const { makeScoreSheetFor } = await import('../records/scoreSheets');
    const { buildClassRecordTemplate } = await import('./classRecordTemplate.js');
    const OLD = '6. Score Sheets/Class Record Template/Score Sheet Template.xlsx';
    const NEW = '6. Score Sheets/Class Record Template/Class Record Template.xlsx';
    const sheetsOf = async (bytes) => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(bytes);
      return wb.worksheets.map((w) => w.name);
    };
    const dao = { id: 'c1', subject: 'Science', grade: 'Grade 10', section: 'Dao' };
    const both = async () => {
      const home = createVirtualWorkspace('KaTuro');
      home.handle.katuroHome = true;
      home.handle.saveVirtualFile(OLD, await buildScoreSheetWorkbook());
      home.handle.saveVirtualFile(NEW, await buildClassRecordTemplate());
      return home;
    };
    let home = await both();
    expect(await sheetsOf(await readFileBytes(home.handle, await makeScoreSheetFor(home.handle, dao, [dao])))).toEqual(['Term 1', 'Term 2', 'Term 3', 'Summary', 'Weights']);
    home = await both();
    const before = [Array.from(await readFileBytes(home.handle, OLD)), Array.from(await readFileBytes(home.handle, NEW))];
    expect(await sheetsOf(await readFileBytes(home.handle, await makeScoreSheetFor(home.handle, dao, [dao], { template: OLD })))).toEqual(['Score Sheet']);
    // The templates themselves are never changed.
    expect([Array.from(await readFileBytes(home.handle, OLD)), Array.from(await readFileBytes(home.handle, NEW))]).toEqual(before);
  });
});

describe('a class sheet from a template the teacher rearranged', () => {
  it('fills the cell next to a label the teacher moved, and a "Subject:" label', async () => {
    const { createVirtualWorkspace, readFileBytes } = await import('../../localFileSystem');
    const { makeScoreSheetFor } = await import('../records/scoreSheets');
    const home = createVirtualWorkspace('KaTuro');
    home.handle.katuroHome = true;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildScoreSheetWorkbook());
    const ws = wb.getWorksheet('Score Sheet');
    Object.assign(ws.getCell('A3'), { value: 'Grade/Section' });
    ws.getCell('B3').value = '____';
    ws.getCell('C3').value = null;
    ws.getCell('G3').value = 'Subject:';
    home.handle.saveVirtualFile('6. Score Sheets/Class Record Template/Score Sheet Template.xlsx', new Uint8Array(await wb.xlsx.writeBuffer()));
    const dao = { id: 'c1', subject: 'Science', grade: 'Grade 10', section: 'Dao' };
    const copy = new ExcelJS.Workbook();
    await copy.xlsx.load(await readFileBytes(home.handle, await makeScoreSheetFor(home.handle, dao, [dao])));
    const out = copy.getWorksheet('Score Sheet');
    expect(out.getCell('B3').value).toBe('Grade 10 - Dao');
    expect(out.getCell('I3').value).toBe('Science');
  });
});
