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
    expect(await again.pendingScanTests()).toEqual([]);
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
    expect(said[0].deskActions).toEqual([{ kind: 'recordScans', testPath: T, label: 'Record now' }]);
    expect((await r.recordNow(T)).status).toBe('recorded');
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
    expect(await ask.pendingScanTests()).toEqual([T]);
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
    expect(await ask.pendingScanTests()).toEqual([T]);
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
    expect(await ask.pendingScanTests()).toEqual([T]);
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
