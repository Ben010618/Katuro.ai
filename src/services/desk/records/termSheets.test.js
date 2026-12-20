/** A school's own class record, as teachers really have it: a sheet per term, highest scores typed ahead, names only, copied from another section. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import ExcelJS from 'exceljs';
import { createVirtualWorkspace, readFileBytes } from '../../localFileSystem';
import { readDocument } from '../readers/index';
import { detectClassRecord, recordClassOf, sectionByName } from './recordDetect';
import { planRecord, readClassRecord, recordOfTest, scoreColumns } from './recordSheet';
import { currentTermOf } from './currentTerm';
import { recordOf, columnOf, forRecord } from '../teaching/testList';
import { newQuiz, CHECK_FILE, QUIZ_FILE } from '../bubble/quiz';
import { createDeskRequestHandler } from '../../link/deskRequests';
import { UNDERSTAND_TOOLS } from '../agent/understandTools';

const PATH = '6. Score Sheets/Grade 10 DAO_SCIENCE_2026-2027.xlsx';
const NAMES = ['MALE', 'Cruz, Juan A.', 'Reyes, Pedro B.', 'FEMALE', 'Santos, Maria C.', 'Tan, Ana D.'];
/** Term 1 is full, Term 2 has one score in WW 1, Term 3 is empty. */
async function schoolRecord() {
  const wb = new ExcelJS.Workbook();
  for (const name of ['INPUT', 'TERM1', 'TERM2', 'TERM3']) {
    const ws = wb.addWorksheet(name);
    for (const [c, v] of [['F7', 'GRADE & SECTION: '], ['J7', '10 TRONO'], ['X7', 'SUBJECT:'], ['Z7', 'SCIENCE'], ['B8', "LEARNERS' NAMES"], ['B10', 'HIGHEST POSSIBLE SCORE']]) ws.getCell(c).value = v;
    if (name !== 'INPUT') {
      for (const [c, v] of [['F8', 'WRITTEN / ORAL WORKS (20%)'], ['J8', 'PRODUCT / PERFORMANCE TASKS (50%)'], ['L8', 'SUMMATIVE TESTS AND TERM EXAMINATIONS (30%)'], ['F9', 1], ['G9', 2], ['H9', 3], ['I9', 'Total'], ['J9', 1], ['K9', 2], ['L9', 'ST1'], ['M9', 'ST2'], ['N9', 'TE'], ['F10', 10], ['G10', 10], ['H10', 10], ['I10', 30], ['J10', 25], ['K10', 25], ['L10', 25], ['M10', 25], ['N10', 50]]) ws.getCell(c).value = v;
    }
    NAMES.forEach((n, i) => {
      const r = 11 + i;
      ws.getCell(`B${r}`).value = n;
      if (!n.includes(',')) return;
      ws.getCell(`A${r}`).value = i > 3 ? i - 3 : i;
      if (name === 'TERM1') for (const c of 'FGHJKLMN') ws.getCell(`${c}${r}`).value = 8;
    });
    if (name === 'TERM2') ws.getCell('F12').value = 1;
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
const parse = (bytes) => readDocument({ bytes, name: PATH.split('/').pop() });
const at = (iso) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(iso)); };
afterEach(() => vi.useRealTimers());

describe("a school's own class record", () => {
  it('is known by its cells; the section is the one the teacher named the file for, and the difference is told', async () => {
    const parsed = await parse(await schoolRecord());
    expect(await detectClassRecord(PATH, async () => parsed)).toEqual({ gradeLevel: 'Grade 10', section: 'DAO', subject: 'SCIENCE', inside: 'TRONO' });
    expect(recordClassOf(PATH).section).toBe('DAO');
    const cls = { gradeLevel: 'Grade 10', section: 'TRONO', subject: 'Science' };
    for (const n of ['Grade 10 - Trono - Science.xlsx', 'Grade 9 DAO_SCIENCE.xlsx', 'Grade 10 DAO_MATH.xlsx', 'Class record.xlsx']) expect(sectionByName(`6. Score Sheets/${n}`, cls), n).toEqual(cls);
    const rizal = { gradeLevel: 'Grade 7', section: 'Rizal', subject: 'Science' };
    for (const n of ['Grade 7 Class Record Rizal Science', 'Grade 7 E-Class Record - Rizal - Science', 'Grade 7 Section Rizal Science 2026-2027', 'G7_Rizal_Q1_Science', 'Grade 7 Class Record Science']) expect(sectionByName(`6. Score Sheets/${n}.xlsx`, rizal), n).toEqual(rizal);
    expect(sectionByName('x', null)).toBeNull();
    expect(recordOf(PATH, parsed)).toMatchObject({ ready: true, learners: 4, note: expect.stringMatching(/"DAO".*"TRONO"/) });
  });

  it('scores go to the term of today; every term can be chosen', async () => {
    const parsed = await parse(await schoolRecord());
    at('2026-12-21T02:00:00Z');
    expect(currentTermOf(parsed)).toBe(2);
    expect(currentTermOf({ sheets: parsed.sheets.slice(0, 2) })).toBe(0);
    expect(readClassRecord(parsed).sheet).toBe('TERM2');
    const cols = scoreColumns(parsed);
    expect([...new Set(cols.map((c) => c.sheet))]).toEqual(['TERM2', 'TERM1', 'TERM3']);
    expect(cols.slice(0, 2)).toEqual([{ id: 'TERM2!ww1', key: 'ww1', sheet: 'TERM2', name: 'Written Work 1', hps: 10, filled: 1 }, { id: 'TERM2!ww2', key: 'ww2', sheet: 'TERM2', name: 'Written Work 2', hps: 10, filled: 0 }]);
    expect(cols.filter((c) => c.sheet === 'TERM3').map((c) => c.name)).toEqual(['Written Work 1', 'Written Work 2', 'Written Work 3', 'Performance Task 1', 'Performance Task 2', 'Summative Test 1', 'Summative Test 2', 'Term Exam']);
    expect(columnOf({ columns: cols }, 'TERM3!ww1')).toEqual({ column: 'TERM3!ww1', columnLabel: 'Written Work 1', sheet: 'TERM3' });
  });

  it('a term whose sheet has no names yet is told; the terms with names can be chosen', async () => {
    const parsed = await parse(await schoolRecord());
    const t2 = parsed.sheets.find((s) => s.name === 'TERM2');
    t2.rows = t2.rows.map((r, i) => (i >= 10 ? [] : r));
    at('2026-11-10T02:00:00Z');
    expect(readClassRecord(parsed).error).toMatch(/TERM2 has no names yet \(TERM1 has them\)/);
    const rec = recordOf(PATH, parsed);
    expect(rec).toMatchObject({ ready: true, learners: 4, askTerm: true, note: expect.stringMatching(/TERM2 has no names yet/) });
    expect([...new Set(rec.columns.map((c) => c.sheet))]).toEqual(['TERM1', 'TERM3']);
    expect(forRecord(rec, { id: 't' }, [rec]).column).toBe('');
  });

  it("the phone opens the Record Book of a class whose names are only on another term's sheet", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await schoolRecord());
    for (let r = 11; r <= 16; r += 1) wb.getWorksheet('TERM2').getCell(`B${r}`).value = null;
    const ws = createVirtualWorkspace('KaTuro');
    ws.handle.katuroHome = true;
    ws.handle.saveVirtualFile(PATH, new Uint8Array(await wb.xlsx.writeBuffer()));
    at('2026-12-21T02:00:00Z');
    const ask = createDeskRequestHandler({ handle: ws.handle });
    expect((await ask('classes', {})).classes[0]).toMatchObject({ ready: true, learnerCount: 4 });
    expect((await ask('book', { path: PATH })).learners).toHaveLength(4);
    await expect(ask('class', { path: PATH })).rejects.toThrow(/TERM2 has no names yet/);
  });

  it('a test is recorded on the term it was made for; one made before 1.36 on the sheet its column was read on', async () => {
    const parsed = await parse(await schoolRecord());
    at('2026-12-21T02:00:00Z');
    expect(recordOfTest(parsed, { recordSheet: 'TERM3', column: 'ww1' }).sheet).toBe('TERM3');
    expect(recordOfTest(parsed, { column: 'ww2' }).sheet).toBe('TERM1');
    expect(recordOfTest(parsed, {}).sheet).toBe('TERM2');
  });

  it('on the computer: the same term as the phone, named in the columns; a term without names any more is told', async () => {
    const ws = createVirtualWorkspace('KaTuro');
    ws.handle.katuroHome = true;
    const bytes = await schoolRecord();
    ws.handle.saveVirtualFile(PATH, bytes);
    at('2026-12-21T02:00:00Z');
    const folder = '4. Tests/Test BubbleSheets/Grade 10 DAO - Quiz 1';
    const photo = `${folder}/Photos/p.jpg`;
    const on = async (made, record = bytes) => {
      const { quiz } = newQuiz({ title: 'Quiz 1', items: 5, choices: 4, layout: 3, paper: 'a4', perPage: 2, learners: [{ name: 'Cruz, Juan A.', number: 1 }], className: 'Grade 10 DAO', recordPath: PATH, ...made });
      const read = { [`${folder}/${QUIZ_FILE}`]: JSON.stringify(quiz), [`${folder}/${CHECK_FILE}`]: JSON.stringify({ answerKey: [...'ABCDA'], sheets: { [photo]: { ok: true, number: 1, answers: { 1: 'A', 2: 'B', 3: 'C', 4: 'D', 5: 'B' }, notes: {} } }, decisions: {} }) };
      const ctx = { readBytes: async (p) => new TextEncoder().encode(read[p]), readParsed: () => parse(record), hasFile: (p) => p === photo };
      const { data } = (await UNDERSTAND_TOOLS.record_quiz_scores.run({ quizPath: `${folder}/${QUIZ_FILE}`, targetPath: PATH }, ctx, () => {})).artifacts[0];
      const col = data.columns.find((c) => c.key === data.columnKey);
      return col && [col.header, col.hps.sheet, data.learners[0].cells[col.key]];
    };
    expect(await on({ column: 'ww2', recordSheet: 'TERM3' })).toEqual(['Written Work 2 (TERM3)', 'TERM3', { sheet: 'TERM3', cell: 'G12' }]);
    expect(await on({ column: 'ww2' })).toEqual(['Written Work 2 (TERM1)', 'TERM1', { sheet: 'TERM1', cell: 'G12' }]);
    expect(await on({})).toBeUndefined();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes);
    for (let r = 11; r <= 16; r += 1) wb.getWorksheet('TERM3').getCell(`B${r}`).value = null;
    await expect(on({ column: 'ww2', recordSheet: 'TERM3' }, new Uint8Array(await wb.xlsx.writeBuffer()))).rejects.toThrow(/TERM3 has no names/);
  });

  it('a highest score typed ahead changes only for a test, and only while the column is empty', async () => {
    const r = readClassRecord(await parse(await schoolRecord()), { sheet: 'TERM2' });
    const scores = [{ name: 'Cruz, Juan A.', score: 18 }];
    expect(planRecord(r, { column: 'ww2', hps: 20, scores })).toMatchObject({ ok: false, reason: 'hps_differs' });
    expect(planRecord(r, { column: 'ww1', hps: 20, scores, newHps: true })).toMatchObject({ ok: false, reason: 'hps_differs' });
    expect(planRecord(r, { column: 'ww2', hps: 20, scores, newHps: true }).edits).toEqual([{ sheet: 'TERM2', cell: 'G10', value: 20 }, { sheet: 'TERM2', cell: 'G12', value: 18 }]);
  });

  it("a test's scores go to its own term and row, also in the next term; Undo puts everything back", async () => {
    const ws = createVirtualWorkspace('KaTuro');
    ws.handle.katuroHome = true;
    ws.handle.saveVirtualFile(PATH, await schoolRecord());
    const T = `4. Tests/Test BubbleSheets/Grade 10 DAO - Quiz 1/${QUIZ_FILE}`;
    const { quiz } = newQuiz({ title: 'Quiz 1', items: 20, choices: 4, layout: 3, paper: 'a4', perPage: 2, learners: [{ name: 'Cruz, Juan A.', number: 1 }, { name: 'Santos, Maria C.', number: 101 }], className: 'Grade 10 DAO_SCIENCE_2026-2027', recordPath: PATH, recordSheet: 'TERM2', column: 'ww2', columnLabel: 'Written Work 2 (TERM2)' });
    ws.handle.saveVirtualFile(T, JSON.stringify(quiz));
    at('2027-02-10T02:00:00Z'); // Term 3 now
    const ask = createDeskRequestHandler({ handle: ws.handle });
    const key = 'ABCD'.repeat(5);
    await ask('testKey', { path: T, key: [...key] });
    const answers = Object.fromEntries([...key].map((k, i) => [i + 1, i ? k : 'B']));
    await ask('scanResults', { path: T, uploadId: 'batch-0001', keyText: key, sheets: { a: { ok: true, number: 101, answers } }, decisions: {}, results: [{ n: 101, score: 19, photo: 'a', sheet: 'a' }], absent: [], notInRecord: [] }, { id: 'p1', name: 'Phone' });
    const out = await ask.recordScans({ testPath: T });
    expect(out).toMatchObject({ status: 'recorded', sheet: 'TERM2', written: 1, notInRecord: [] });
    const now = async (sheet) => readClassRecord(await parse(await readFileBytes(ws.handle, PATH)), { sheet });
    const t2 = await now('TERM2');
    expect(Object.entries(t2.scores.ww2)).toHaveLength(1);
    expect(t2.scores.ww2[t2.learners.find((l) => l.name.startsWith('Santos')).id]).toBe(19);
    expect(t2.columns.find((c) => c.key === 'ww2').hps).toBe(20);
    expect((await now('TERM3')).scores.ww2).toEqual({});
    await ask('undo', { id: out.historyId }, { id: 'p1', name: 'Phone' });
    const back = await now('TERM2');
    expect([back.scores.ww2, back.columns.find((c) => c.key === 'ww2').hps]).toEqual([{}, 10]);
  });
});
