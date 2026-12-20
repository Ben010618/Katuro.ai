/**
 * Phase 6: the Test Encoder records the KaTuro App's scanned results by itself (deskRequests.recordScans,
 * scanRecorder.js, the recording time in deskScheduler.js).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createVirtualWorkspace, readFileBytes } from '../localFileSystem.js';
import { buildClassRecordWorkbook } from '../desk/generators/xlsxWriters.js';
import { WEIGHT_PRESETS } from '../desk/depedGrading.js';
import { createDeskRequestHandler } from './deskRequests.js';
import { createScanRecorder, scanNotice } from '../desk/agents/scanRecorder.js';
import { createTask, dueTasks } from '../desk/schedule/schedule.js';
import { useDeskStore } from '../../store/deskStore';
import { runScheduledTask } from '../../pages/desk/deskScheduler.js';
import { startScanRecorder, onScoresRecorded, emitScoresRecorded } from '../../pages/desk/scanRecording.js';
import { applyAgentRules, testSheetOf } from '../desk/agents/agentRules.js';
import { readDocument } from '../desk/readers/index.js';
import { readClassRecord } from '../desk/records/recordSheet.js';
import { buildClassRecordTemplate, fillClassRecord } from '../desk/generators/classRecordTemplate.js';
import ExcelJS from 'exceljs';
import { Buffer } from 'node:buffer';

const RECORD = '6. Score Sheets/Grade 7 - Rizal - Science.xlsx';
const learners = [
  { name: 'Dela Cruz, Juan P.', lrn: '136512340001' },
  { name: 'Santos, Maria L.', lrn: '136512340003' },
  { name: 'Reyes, Ana M.', lrn: '136512340005' },
];
const phone = { id: 'p1', name: 'Phone' };
const text = async (ws, p) => JSON.parse(new TextDecoder().decode(await readFileBytes(ws.handle, p)));

async function home({ ready = true, column = 'ww1', onRecorded } = {}) {
  const ws = createVirtualWorkspace('KaTuro');
  ws.handle.katuroHome = true;
  ws.handle.saveVirtualFile(RECORD, await buildClassRecordWorkbook({
    meta: { subject: 'Science', school: 'Rizal NHS' },
    weights: WEIGHT_PRESETS.scienceMath,
    hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] },
    learners: learners.map((l, i) => ({ ...l, gender: i ? 'F' : 'M' })),
    withLrn: true,
  }));
  const events = [];
  const ask = createDeskRequestHandler({ handle: ws.handle, onResults: (e) => events.push(e), onRecorded, now: () => Date.parse('2026-12-19T08:00:00Z') });
  const T = (await ask('testCreate', { recordPath: RECORD, title: 'Quiz 1', ...(column ? { column } : {}), items: 4, choices: 4, paper: 'a4', perPage: 4 })).test.path;
  await ask('testKey', { path: T, key: ['A', 'B', 'C', 'D'] });
  if (!ready) {
    // Learner 2 loses the LRN: the record is not ready.
    ws.handle.saveVirtualFile(RECORD, await buildClassRecordWorkbook({
      meta: { subject: 'Science', school: 'Rizal NHS' }, weights: WEIGHT_PRESETS.scienceMath, hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] },
      learners: learners.map((l, i) => ({ ...l, lrn: i === 1 ? '' : l.lrn, gender: i ? 'F' : 'M' })), withLrn: true,
    }));
  }
  return { ws, ask, T, events };
}
const sheet = (number, answers) => ({ ok: true, number, answers });
const batch = (T, uploadId, extra = {}) => ({
  path: T, uploadId, keyText: 'ABCD',
  sheets: { 'Scan 001-a': sheet(1, { 1: 'A', 2: 'B', 3: 'C', 4: 'A' }) }, decisions: {},
  results: [{ n: 1, score: 3, photo: 'Scan 001-a', sheet: 'Scan 001' }], absent: [{ n: 3, name: 'Santos, Maria L.', lrn: '136512340003' }], notInRecord: [],
  ...extra,
});
const scoresIn = async (ask, col = 'ww1') => (await ask('class', { path: RECORD })).scores[col] || {};
function recorderFor(ask, when = 'now') {
  const said = [];
  const r = createScanRecorder({ desk: ask, whenRecord: () => when, say: (m) => said.push(m), notify: vi.fn() });
  return { r, said };
}

describe('the Test Encoder records scanned results (phase 6)', () => {
  it('right away: the scores go into the test\'s column, absent learners stay blank, told once with Undo', async () => {
    const recorded = [];
    const { ask, T, events } = await home({ onRecorded: (e) => recorded.push(e) });
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    const { r, said } = recorderFor(ask, 'now');
    const out = await r.onResults(events[0]);
    expect(out).toMatchObject({ status: 'recorded', written: 1, column: 'Written Work 1', absent: [{ name: 'Santos, Maria L.' }] });
    expect(await scoresIn(ask)).toEqual({ 136512340001: 3 });
    expect((await ask('class', { path: RECORD })).columns.find((c) => c.key === 'ww1').hps).toBe(4);
    expect(said).toHaveLength(1);
    expect(said[0].content).toMatch(/recorded 1 score of \*\*Grade 7 Rizal - Quiz 1\*\*.*Absent \(left blank\): Santos, Maria L\./);
    expect(said[0].deskActions).toEqual([{ kind: 'undoRecording', historyId: out.historyId, label: 'Undo' }]);
    // Phase 7's hook.
    expect(recorded).toEqual([{ testPath: T, recordPath: RECORD, sheet: out.sheet, column: 'ww1' }]);
    // Undo puts the cell back.
    await r.undo(out.historyId);
    expect(await scoresIn(ask)).toEqual({});
  });

  it('never twice: the batch is marked recorded, also for a KaTuroDesk started again', async () => {
    const { ws, ask, T } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    expect((await ask.recordScans({ testPath: T })).status).toBe('recorded');
    const again = createDeskRequestHandler({ handle: ws.handle }); // a restart: nothing in memory
    expect((await again.recordScans({ testPath: T })).status).toBe('nothing');
    expect(await again.pendingScans()).toEqual([]);
    const file = await text(ws, '5. Checked Papers/Grade 7 Rizal - Quiz 1/KaTuro scan results.json');
    expect(file.uploads[0].recordedAt).toBeTruthy();
    expect(file.test.recordTo).toMatchObject({ path: RECORD, column: 'ww1' });
    // A second batch of the same test goes into the same column.
    await ask('scanResults', batch(T, 'batch-0002', { sheets: { 'Scan 001-b': sheet(2, { 1: 'A', 2: 'B', 3: 'C', 4: 'D' }) }, results: [{ n: 2, score: 4, photo: 'Scan 001-b' }], absent: [] }), phone);
    expect(await again.recordScans({ testPath: T })).toMatchObject({ status: 'recorded', written: 1 });
    expect(await scoresIn(ask)).toEqual({ 136512340001: 3, 136512340005: 4 });
  });

  it('ask me first: nothing is written until the teacher taps Record now', async () => {
    const { ask, T, events } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    const { r, said } = recorderFor(ask, 'ask');
    expect((await r.onResults(events[0])).status).toBe('asked');
    expect(await scoresIn(ask)).toEqual({});
    expect(said[0].deskActions).toEqual([{ kind: 'recordScans', testPath: T, ids: ['batch-0001'], label: 'Record now' }]);
    expect((await r.recordNow(T, said[0].deskActions[0].ids)).status).toBe('recorded');
    expect(await scoresIn(ask)).toEqual({ 136512340001: 3 });
  });

  it('a score already in the record is never replaced: a conflict, told; the rest is recorded', async () => {
    const { ask, T } = await home();
    await ask('record', { id: 'typed', path: RECORD, column: 'ww1', hps: 4, scores: [{ lrn: '136512340001', score: 2 }] });
    await ask('scanResults', batch(T, 'batch-0001', {
      sheets: { 'Scan 001-a': sheet(1, { 1: 'A', 2: 'B', 3: 'C', 4: 'A' }), 'Scan 002-b': sheet(2, { 1: 'A', 2: 'B', 3: 'C', 4: 'D' }) },
      results: [{ n: 1, score: 3, photo: 'Scan 001-a' }, { n: 2, score: 4, photo: 'Scan 002-b' }],
    }), phone);
    const out = await ask.recordScans({ testPath: T });
    expect(out).toMatchObject({ status: 'recorded', written: 1, conflicts: [{ name: 'Dela Cruz, Juan P.', before: 2, after: 3 }] });
    expect(await scoresIn(ask)).toEqual({ 136512340001: 2, 136512340005: 4 });
    expect(scanNotice(out).content).toMatch(/already had another score: Dela Cruz, Juan P\. \(2, scanned 3\)/);
  });

  it('the record open in Excel: nothing changes, the batch waits, and it is recorded on the next try', async () => {
    const { ws, ask, T } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    const save = ws.handle.saveVirtualFile.bind(ws.handle);
    ws.handle.saveVirtualFile = (path, ...rest) => {
      if (path === RECORD) throw new Error('EBUSY: resource busy or locked');
      return save(path, ...rest);
    };
    const { r, said } = recorderFor(ask, 'now');
    expect((await r.recordNow(T)).status).toBe('locked');
    expect(said[0].content).toMatch(/open in Excel/);
    expect((await ask.pendingScans()).map((t) => t.testPath)).toEqual([T]);
    // Told once, not at every retry.
    await r.retryPending();
    expect(said).toHaveLength(1);
    ws.handle.saveVirtualFile = save;
    expect((await r.retryPending())[0].status).toBe('recorded');
    expect(await scoresIn(ask)).toEqual({ 136512340001: 3 });
  });

  it('a record that is not ready is not written; the batch waits', async () => {
    const { ask, T } = await home({ ready: false });
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    const out = await ask.recordScans({ testPath: T });
    expect(out).toMatchObject({ status: 'not_ready', message: expect.stringMatching(/not ready/) });
    expect((await ask.pendingScans()).map((t) => t.testPath)).toEqual([T]);
  });

  it('learners not in the record are never written; a changed key is told', async () => {
    const { ask, T } = await home();
    await ask('scanResults', batch(T, 'batch-0001', {
      keyText: 'ABCC', // the phone's key was older
      sheets: { 'Scan 001-a': sheet(1, { 1: 'A', 2: 'B', 3: 'C', 4: 'D' }), 'Scan 002-b': sheet(3, { 1: 'A', 2: 'B', 3: 'C', 4: 'D' }) },
      results: [{ n: 1, score: 3, photo: 'Scan 001-a' }], absent: [],
      notInRecord: [{ n: 3, score: 4, photo: 'Scan 002-b' }],
    }), phone);
    const out = await ask.recordScans({ testPath: T });
    expect(out).toMatchObject({ status: 'recorded', keyChanged: true, notInRecord: [{ name: 'Santos, Maria L.' }] });
    expect(await scoresIn(ask)).toEqual({ 136512340001: 4 }); // KaTuroDesk's key: 4, not the phone's 3
    const n = scanNotice(out).content;
    expect(n).toMatch(/Not in the class record, not written: Santos, Maria L\./);
    expect(n).toMatch(/answer key on KaTuroDesk differs/);
  });

  it('a test with no column takes the next empty Written Work column, its HPS the items', async () => {
    const { ask, T } = await home({ column: '' });
    await ask('record', { id: 'typed', path: RECORD, column: 'ww1', hps: 10, scores: [{ lrn: '136512340005', score: 9 }] });
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    expect(await ask.recordScans({ testPath: T })).toMatchObject({ status: 'recorded', column: 'Written Work 2' });
    expect(await scoresIn(ask, 'ww2')).toEqual({ 136512340001: 3 });
  });

  it('no class record found: never a guess, the batch waits and the teacher is told', async () => {
    const { ws, ask, T } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    const manifest = await text(ws, T);
    ws.handle.saveVirtualFile(T, JSON.stringify({ ...manifest, recordPath: '6. Score Sheets/Gone.xlsx' }));
    expect(await ask.recordScans({ testPath: T, targetFor: () => '' })).toMatchObject({ status: 'no_record' });
    expect((await ask.pendingScans()).map((t) => t.testPath)).toEqual([T]);
    // The class's chosen score sheet is used when the test's own record is not there.
    expect(await ask.recordScans({ testPath: T, targetFor: () => RECORD })).toMatchObject({ status: 'recorded' });
  });
});

describe('at a set time: the Test Encoder\'s recording time runs it', () => {
  beforeEach(() => {
    useDeskStore.setState({ scheduledTasks: [], messages: [], isGenerating: false, agentRules: { 'test-encoder': { values: { whenRecord: 'time' }, saved: true } } });
  });

  it('waits for the time, then the schedule fires and records (any folder open)', async () => {
    const { ask, T, events } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    const recorder = startScanRecorder(ask);
    expect((await recorder.onResults(events[0])).status).toBe('waiting');
    expect(await scoresIn(ask)).toEqual({});

    const now = Date.parse('2026-12-19T08:00:00');
    const task = createTask({ name: 'Record the scanned scores', prompt: 'Record the scanned scores.', schedule: { repeat: 'daily', date: '2026-12-19', time: '15:00' }, workspaceId: 'some-folder', agentId: 'test-encoder', action: 'recordScans' }, now);
    expect(task.action).toBe('recordScans');
    const at = Date.parse('2026-12-19T15:00:30');
    expect(dueTasks([task], at, 'another-folder')).toEqual([task]);
    useDeskStore.setState({ scheduledTasks: [task] });
    const done = await runScheduledTask(task.id, { user: { uid: 'u' } });
    expect(done.lastStatus).toBe('done');
    expect(await scoresIn(ask)).toEqual({ 136512340001: 3 });
    expect(useDeskStore.getState().messages.some((m) => /Test Encoder:\*\* recorded 1 score/.test(m.content) && m.deskActions?.[0]?.kind === 'undoRecording')).toBe(true);
  });
});

describe('the hook for phase 7', () => {
  it('emitScoresRecorded reaches every listener until it stops listening', () => {
    const heard = [];
    const off = onScoresRecorded((e) => heard.push(e));
    const event = { testPath: 'T', recordPath: 'R', sheet: 'Q1', column: 'ww1' };
    emitScoresRecorded(event);
    off();
    emitScoresRecorded(event);
    expect(heard).toEqual([event]);
  });
});

const allAbsent = (T, uploadId) => batch(T, uploadId, {
  sheets: {}, results: [],
  absent: [{ n: 1, name: 'Dela Cruz, Juan P.', lrn: '136512340001' }, { n: 2, name: 'Reyes, Ana M.', lrn: '136512340005' }, { n: 3, name: 'Santos, Maria L.', lrn: '136512340003' }],
});
const newTest = async (ask, title, column = '') => (await ask('testCreate', { recordPath: RECORD, title, ...(column ? { column } : {}), items: 4, choices: 4, paper: 'a4', perPage: 4 })).test.path;
const columnOf = async (ask, key) => (await ask('class', { path: RECORD })).columns.find((c) => c.key === key);

describe('a column belongs to one test', () => {
  it("never takes another test's column, even while it is still empty", async () => {
    const { ask } = await home();
    // WW1 and WW2 have scores; test A was made for WW3 (nothing in it yet).
    await ask('record', { id: 'w1', path: RECORD, column: 'ww1', hps: 4, scores: [{ lrn: '136512340001', score: 2 }] });
    await ask('record', { id: 'w2', path: RECORD, column: 'ww2', hps: 4, scores: [{ lrn: '136512340001', score: 2 }] });
    await newTest(ask, 'Quiz A', 'ww3');
    const B = await newTest(ask, 'Quiz B');
    await ask('testKey', { path: B, key: ['A', 'B', 'C', 'D'] });
    await ask('scanResults', batch(B, 'batch-000B'), phone);
    expect(await ask.recordScans({ testPath: B })).toMatchObject({ status: 'recorded', column: 'Written Work 4' });
    expect(await scoresIn(ask, 'ww3')).toEqual({});
  });

  it('a batch with everyone absent still takes its column and writes its HPS; the next test skips it', async () => {
    const { ws, ask, T } = await home({ column: '' });
    await ask('scanResults', allAbsent(T, 'batch-0001'), phone);
    const out = await ask.recordScans({ testPath: T });
    expect(out).toMatchObject({ status: 'recorded', written: 0, column: 'Written Work 1', historyId: null });
    expect((await columnOf(ask, 'ww1')).hps).toBe(4);
    expect(await scoresIn(ask)).toEqual({});
    // Kept as the test's own in its check.json too.
    expect((await text(ws, T.replace('KaTuro bubble quiz.json', 'KaTuro check.json'))).recordTo).toMatchObject({ path: RECORD, column: 'ww1' });
    const C = await newTest(ask, 'Quiz C');
    await ask('testKey', { path: C, key: ['A', 'B', 'C', 'D'] });
    await ask('scanResults', batch(C, 'batch-000C'), phone);
    expect(await ask.recordScans({ testPath: C })).toMatchObject({ status: 'recorded', column: 'Written Work 2' });
  });

  it('after Undo the column stays the test\'s own: another test takes the next, its own next batch goes back there', async () => {
    const { ask, T } = await home({ column: '' });
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    const first = await ask.recordScans({ testPath: T });
    expect(first).toMatchObject({ column: 'Written Work 1', historyId: expect.stringMatching(/^scan:[0-9a-f]{64}$/) });
    await ask.undoRecording(first.historyId);
    expect(await scoresIn(ask)).toEqual({});
    expect((await columnOf(ask, 'ww1')).hps).toBeNull();
    const C = await newTest(ask, 'Quiz C');
    await ask('testKey', { path: C, key: ['A', 'B', 'C', 'D'] });
    await ask('scanResults', batch(C, 'batch-000C'), phone);
    expect(await ask.recordScans({ testPath: C })).toMatchObject({ column: 'Written Work 2' });
    await ask('scanResults', batch(T, 'batch-0002', { sheets: { 'Scan 009-a': sheet(2, { 1: 'A', 2: 'B', 3: 'C', 4: 'D' }) }, results: [{ n: 2, score: 4, photo: 'Scan 009-a' }], absent: [] }), phone);
    expect(await ask.recordScans({ testPath: T })).toMatchObject({ status: 'recorded', column: 'Written Work 1' });
  });

  it('no free Written Work column: waits and tells, never shares one', async () => {
    const { ask, T } = await home({ column: '' });
    for (let i = 1; i <= 10; i += 1) await ask('record', { id: `w${i}`, path: RECORD, column: `ww${i}`, hps: 4, scores: [{ lrn: '136512340001', score: 1 }] });
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    expect(await ask.recordScans({ testPath: T })).toMatchObject({ status: 'no_column', message: expect.stringMatching(/no free Written Work column/) });
    expect((await ask.pendingScans()).map((t) => t.testPath)).toEqual([T]);
  });
});

describe('a late batch stays in its term', () => {
  it('after the record moves on to Term 2, a later batch of the test still goes to Term 1', async () => {
    const path = '6. Score Sheets/Grade 6 - Rizal - Science.xlsx';
    const ws = createVirtualWorkspace('KaTuro');
    ws.handle.katuroHome = true;
    ws.handle.saveVirtualFile(path, await fillClassRecord(await buildClassRecordTemplate(), { meta: { gradeSection: 'Grade 6 - Rizal', subject: 'Science' }, learners: learners.map((l, i) => ({ ...l, sex: i ? 'F' : 'M' })) }));
    const ask = createDeskRequestHandler({ handle: ws.handle });
    const T = (await ask('testCreate', { recordPath: path, title: 'Quiz 1', column: 'ww1', items: 4, choices: 4, paper: 'a4', perPage: 4 })).test.path;
    await ask('testKey', { path: T, key: ['A', 'B', 'C', 'D'] });
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    expect(await ask.recordScans({ testPath: T })).toMatchObject({ status: 'recorded', sheet: 'Term 1' });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await readFileBytes(ws.handle, path)));
    wb.getWorksheet('Summary').getCell('C3').value = 2;
    ws.handle.saveVirtualFile(path, new Uint8Array(await wb.xlsx.writeBuffer()));
    await ask('scanResults', batch(T, 'batch-0002', { sheets: { 'Scan 009-a': sheet(2, { 1: 'A', 2: 'B', 3: 'C', 4: 'D' }) }, results: [{ n: 2, score: 4, photo: 'Scan 009-a' }], absent: [] }), phone);
    expect(await ask.recordScans({ testPath: T })).toMatchObject({ status: 'recorded', sheet: 'Term 1' });
    const read = async (sheetName) => readClassRecord(await readDocument({ bytes: await readFileBytes(ws.handle, path), name: 'r.xlsx' }), { sheet: sheetName }).scores.ww1 || {};
    expect(await read('Term 1')).toEqual({ 136512340001: 3, 136512340005: 4 });
    expect(await read('Term 2')).toEqual({});
  });
});

describe('one rule for where a test is recorded (the phone, BubbleCheck and the chat)', () => {
  it("a test made before 1.36: the class's chosen score sheet first; a new sheet: the record and column it was made for, for all three", async () => {
    const { ws, ask, T } = await home();
    const chosen = '6. Score Sheets/Grade 7 - Rizal - Science/Grade 7 - Rizal - Science.xlsx';
    ws.handle.saveVirtualFile(chosen, await buildClassRecordWorkbook({
      meta: { subject: 'Science', school: 'Rizal NHS' }, weights: WEIGHT_PRESETS.scienceMath, hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] },
      learners: learners.map((l, i) => ({ ...l, gender: i ? 'F' : 'M' })), withLrn: true,
    }));
    const targets = (await ask('classes')).classes.map((c) => c.path);
    expect(targets).toContain(chosen);
    const classes = [{ id: 'c1', subject: 'Science', grade: 'Grade 7', section: 'Rizal' }];
    const stored = { 'test-encoder': { values: { sheets: { c1: chosen } } } };
    const quiz = await text(ws, T);
    useDeskStore.setState({ myClasses: classes, agentRules: stored, scheduledTasks: [], messages: [] });
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    const phoneSide = await startScanRecorder(ask).recordNow(T);
    expect(phoneSide).toMatchObject({ status: 'recorded', recordPath: chosen });
    // BubbleCheck (chosenSheet) and the chat's record_quiz_scores pick the same file.
    expect(testSheetOf({ quizPath: T, quiz, record: RECORD, targets, classes, stored })).toBe(chosen);
    expect(applyAgentRules('record_quiz_scores', { quizPath: T }, { stored, classes, testManifest: { quiz, record: RECORD } }).args.targetPath).toBe(chosen);
    const newer = { ...quiz, layout: 3 };
    expect(testSheetOf({ quizPath: T, quiz: newer, record: RECORD, targets, classes, stored })).toBe(RECORD);
    expect(applyAgentRules('record_quiz_scores', { quizPath: T }, { stored, classes, testManifest: { quiz: newer, record: RECORD } }).args.targetPath).toBe(RECORD);
  });
});

describe('a record open in Excel when the teacher said yes, or at the recording time', () => {
  const lock = (ws) => {
    const save = ws.handle.saveVirtualFile.bind(ws.handle);
    ws.handle.saveVirtualFile = (path, ...rest) => {
      if (path === RECORD) throw new Error('EBUSY: resource busy or locked');
      return save(path, ...rest);
    };
    return () => { ws.handle.saveVirtualFile = save; };
  };

  it('ask me first: the note has Try again now, and the timer tries again what the teacher approved', async () => {
    const { ws, ask, T, events } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    const { r, said } = recorderFor(ask, 'ask');
    await r.onResults(events[0]);
    const unlock = lock(ws);
    expect((await r.recordNow(T, ['batch-0001'])).status).toBe('locked');
    const note = said.at(-1);
    expect(note.deskActions).toEqual([{ kind: 'recordScans', testPath: T, label: 'Try again now' }]);
    expect(note.content).toMatch(/tries again every 5 minutes \(after a restart too\), or tap Try again now/);
    unlock();
    expect((await r.retryPending()).map((x) => x.status)).toEqual(['recorded']);
    expect(await scoresIn(ask)).toEqual({ 136512340001: 3 });
  });

  it('ask me first: a test the teacher has not said yes to is not recorded by the timer', async () => {
    const { ask, T, events } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    const { r } = recorderFor(ask, 'ask');
    await r.onResults(events[0]);
    expect(await r.retryPending()).toEqual([]);
    expect(await scoresIn(ask)).toEqual({});
  });

  it('at a set time: a recording time that met a locked file is tried again by the timer', async () => {
    const { ws, ask, T } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    const { r } = recorderFor(ask, 'time');
    const unlock = lock(ws);
    expect((await r.runAll()).map((x) => x.status)).toEqual(['locked']);
    unlock();
    expect((await r.retryPending()).map((x) => x.status)).toEqual(['recorded']);
  });
});

describe('the Test Encoder\'s notes', () => {
  it('ask me first: one Record now message per test, a later batch replaces it', async () => {
    useDeskStore.setState({ scheduledTasks: [], messages: [], agentRules: { 'test-encoder': { values: { whenRecord: 'ask' }, saved: true } } });
    const { ask, T, events } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    await ask('scanResults', batch(T, 'batch-0002', { sheets: { 'Scan 009-a': sheet(2, { 1: 'A', 2: 'B', 3: 'C', 4: 'D' }) }, results: [{ n: 2, score: 4, photo: 'Scan 009-a' }], absent: [] }), phone);
    const recorder = startScanRecorder(ask);
    for (const e of events) await recorder.onResults(e);
    const asks = useDeskStore.getState().messages.filter((m) => m.deskActions?.some((a) => a.label === 'Record now'));
    expect(asks).toHaveLength(1);
    expect(asks[0].deskActions[0]).toMatchObject({ kind: 'recordScans', testPath: T });
  });

  it('at a set time with no recording time: told once how to fix it', async () => {
    const { ask, T, events } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    const said = [];
    const r = createScanRecorder({ desk: ask, whenRecord: () => 'time', hasRecordingTime: () => false, say: (m) => said.push(m) });
    await r.onResults(events[0]);
    await r.onResults(events[0]);
    expect(said).toHaveLength(1);
    expect(said[0].content).toMatch(/Add a recording time in the Test Encoder's panel, or switch to Right away/);
  });

  it('a button is never added busy', () => {
    useDeskStore.setState({ messages: [] });
    useDeskStore.getState().addMessage({ role: 'assistant', content: 'x', deskActions: [{ kind: 'undoRecording', historyId: 'h', label: 'Undo', busy: true }] });
    expect(useDeskStore.getState().messages[0].deskActions[0].busy).toBe(false);
  });
});

describe('after KaTuroDesk starts again (chat messages are not kept)', () => {
  const lockRecord = (ws) => {
    const save = ws.handle.saveVirtualFile.bind(ws.handle);
    ws.handle.saveVirtualFile = (path, ...rest) => {
      if (path === RECORD) throw new Error('EBUSY: resource busy or locked');
      return save(path, ...rest);
    };
    return () => { ws.handle.saveVirtualFile = save; };
  };

  it('ask me first: an unanswered question is asked again', async () => {
    const { ws, ask, T, events } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    await recorderFor(ask, 'ask').r.onResults(events[0]);
    // A restart: a new handler and recorder, nothing in memory.
    const again = createDeskRequestHandler({ handle: ws.handle });
    const { r, said } = recorderFor(again, 'ask');
    expect(await r.start()).toEqual([]); // not said yes to: not recorded
    expect(said).toEqual([expect.objectContaining({ key: `ask:${T}`, deskActions: [{ kind: 'recordScans', testPath: T, ids: ['batch-0001'], label: 'Record now' }] })]);
    expect(await scoresIn(again)).toEqual({});
  });

  it('a yes given before the restart is kept: the locked test is tried again and recorded once the file is closed', async () => {
    const { ws, ask, T, events } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    const first = recorderFor(ask, 'ask').r;
    await first.onResults(events[0]);
    const unlock = lockRecord(ws);
    expect((await first.recordNow(T, ['batch-0001'])).status).toBe('locked');
    const again = createDeskRequestHandler({ handle: ws.handle });
    expect(await again.pendingScans()).toEqual([{ testPath: T, approved: true, unapproved: [] }]);
    const { r, said } = recorderFor(again, 'ask');
    expect((await r.start()).map((x) => x.status)).toEqual(['locked']);
    expect(said).toHaveLength(1); // no new question: its Try again now note instead
    expect(said[0].deskActions).toEqual([{ kind: 'recordScans', testPath: T, label: 'Try again now' }]);
    expect(said[0].content).toMatch(/every 5 minutes \(after a restart too\)/);
    unlock();
    expect((await r.retryPending()).map((x) => x.status)).toEqual(['recorded']);
    expect(await scoresIn(again)).toEqual({ 136512340001: 3 });
    expect(await r.retryPending()).toEqual([]);
  });

  it('a new batch after a yes waits for its own yes', async () => {
    const { ask, T, events } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    // Said yes to (Record now) and recorded.
    expect(await ask.recordScans({ testPath: T, approve: ['batch-0001'], onlyApproved: true })).toMatchObject({ status: 'recorded', batches: 1 });
    await ask('scanResults', batch(T, 'batch-0002', { sheets: { 'Scan 009-a': sheet(2, { 1: 'A', 2: 'B', 3: 'C', 4: 'D' }) }, results: [{ n: 2, score: 4, photo: 'Scan 009-a' }], absent: [] }), phone);
    expect(events).toHaveLength(2);
    expect(await ask.pendingScans()).toEqual([{ testPath: T, approved: false, unapproved: ['batch-0002'] }]);
    expect(await ask.pendingScans(T)).toEqual([{ testPath: T, approved: false, unapproved: ['batch-0002'] }]);
  });

  it('one recording run lists the folder once and two new tests still get two columns', async () => {
    const { ask, T } = await home({ column: '' });
    const C = await newTest(ask, 'Quiz C');
    await ask('testKey', { path: C, key: ['A', 'B', 'C', 'D'] });
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    await ask('scanResults', batch(C, 'batch-000C'), phone);
    const { r } = recorderFor(ask, 'time');
    const out = await r.runAll();
    expect(out.map((x) => x.column).sort()).toEqual(['Written Work 1', 'Written Work 2']);
  });
});

describe('ask me first and at a set time record only what was said yes to', () => {
  const second = (T) => batch(T, 'batch-0002', { sheets: { 'Scan 009-a': sheet(2, { 1: 'A', 2: 'B', 3: 'C', 4: 'D' }) }, results: [{ n: 2, score: 4, photo: 'Scan 009-a' }], absent: [] });

  it('a batch that arrives after the question is not recorded by its Record now, and is asked about', async () => {
    const { ask, T, events } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    const { r, said } = recorderFor(ask, 'ask');
    await r.onResults(events[0]);
    const question = said[0].deskActions[0];
    expect(question.ids).toEqual(['batch-0001']);
    // Batch 2 comes in before the teacher taps: the question (one per test) now asks about both.
    await ask('scanResults', second(T), phone);
    await r.onResults(events[1]);
    expect(said.at(-1).deskActions[0]).toMatchObject({ kind: 'recordScans', ids: ['batch-0001', 'batch-0002'], label: 'Record now' });
    expect(said.at(-1).key).toBe(`ask:${T}`);
    // The old question's Record now: batch 1 only.
    expect(await r.recordNow(T, question.ids)).toMatchObject({ status: 'recorded', written: 1, batches: 1 });
    expect(await scoresIn(ask)).toEqual({ 136512340001: 3 });
    expect(await ask.pendingScans()).toEqual([{ testPath: T, approved: false, unapproved: ['batch-0002'] }]);
    expect(await r.retryPending()).toEqual([]); // the timer leaves it for its own question
  });

  it('Try again now on an old note never records a newer, unanswered batch', async () => {
    const { ws, ask, T, events } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    const { r } = recorderFor(ask, 'ask');
    await r.onResults(events[0]);
    const save = ws.handle.saveVirtualFile.bind(ws.handle);
    ws.handle.saveVirtualFile = (path, ...rest) => {
      if (path === RECORD) throw new Error('EBUSY: resource busy or locked');
      return save(path, ...rest);
    };
    expect((await r.recordNow(T, ['batch-0001'])).status).toBe('locked');
    ws.handle.saveVirtualFile = save;
    await ask('scanResults', second(T), phone);
    await r.onResults(events[1]);
    // "Try again now" (no ids).
    expect(await r.recordNow(T)).toMatchObject({ status: 'recorded', batches: 1 });
    expect(await scoresIn(ask)).toEqual({ 136512340001: 3 });
    expect(await ask.pendingScans()).toEqual([{ testPath: T, approved: false, unapproved: ['batch-0002'] }]);
  });

  it('a recording time says yes to every waiting batch and records them in one step', async () => {
    const { ask, T } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    await ask('scanResults', second(T), phone);
    const { r } = recorderFor(ask, 'time');
    expect(await r.runAll()).toEqual([expect.objectContaining({ status: 'recorded', batches: 2, written: 2 })]);
    expect(await ask.pendingScans()).toEqual([]);
  });

  it('Right away records every waiting batch, said yes to or not', async () => {
    const { ask, T } = await home();
    await ask('scanResults', batch(T, 'batch-0001'), phone);
    await ask('scanResults', second(T), phone);
    const { r } = recorderFor(ask, 'now');
    expect(await r.recordNow(T)).toMatchObject({ status: 'recorded', batches: 2 });
  });
});
