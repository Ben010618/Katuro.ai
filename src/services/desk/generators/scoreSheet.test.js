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
  it('gets the ready template once (never over the teacher\'s), and a sheet per class', async () => {
    const { createVirtualWorkspace, fileExists, readFileBytes } = await import('../../localFileSystem');
    const { ensureScoreSheetTemplate, makeScoreSheetFor, scoreSheetPathFor } = await import('../records/scoreSheets');
    const ws = createVirtualWorkspace('KaTuro');
    expect(await ensureScoreSheetTemplate(ws.handle)).toBe(false); // not the KaTuro folder
    const home = createVirtualWorkspace('KaTuro');
    home.handle.katuroHome = true;
    expect(await ensureScoreSheetTemplate(home.handle)).toBe(true);
    expect(await fileExists(home.handle, 'Score Sheets/Score Sheet Template.xlsx')).toBe(true);
    const mine = createVirtualWorkspace('KaTuro');
    mine.handle.katuroHome = true;
    mine.handle.saveVirtualFile('Score Sheets/Score Sheet Template.xlsx', new Uint8Array([1, 2, 3]));
    expect(await ensureScoreSheetTemplate(mine.handle)).toBe(false);
    expect(Array.from(await readFileBytes(mine.handle, 'Score Sheets/Score Sheet Template.xlsx'))).toEqual([1, 2, 3]);

    const dao = { id: 'c1', subject: 'Science', grade: 'Grade 10', section: 'Dao' };
    const daoMath = { id: 'c2', subject: 'Math', grade: 'Grade 10', section: 'Dao' };
    expect(scoreSheetPathFor(dao, [dao])).toBe('Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet.xlsx');
    expect(scoreSheetPathFor(dao, [dao, daoMath])).toBe('Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao - Science Record Sheet.xlsx');
    const p = await makeScoreSheetFor(home.handle, dao, [dao]);
    expect(p).toBe('Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet.xlsx');
    expect(await makeScoreSheetFor(home.handle, dao, [dao])).toBe(p); // made before: the same file
  });
});
