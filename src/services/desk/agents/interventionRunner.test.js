/**
 * Phase 7: the Intervention Teacher runs by itself after a test's scores are recorded
 * (interventionRunner.js, testIntervention.js, interventionAuto.js).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createVirtualWorkspace, readFileBytes, readDirectoryRecursively, flattenFileTree } from '../../localFileSystem.js';
import { buildClassRecordWorkbook } from '../generators/xlsxWriters.js';
import { buildDocx } from '../generators/docxFromSpec.js';
import { WEIGHT_PRESETS } from '../depedGrading.js';
import { readDocument } from '../readers/index.js';
import { createDeskRequestHandler } from '../../link/deskRequests.js';
import { loadTest, liveSheets } from '../bubble/tests.js';
import { createInterventionRunner, STATE_FILE, START_FILE } from './interventionRunner.js';
import { analyzeTest, lessonsFor } from './testIntervention.js';
import { emitScoresRecorded } from './scoresRecorded.js';
import { useDeskStore } from '../../../store/deskStore';
import { startInterventionAuto, interventionNote } from '../../../pages/desk/interventionAuto.js';

const RECORD = '6. Score Sheets/Grade 7 - Rizal - Science.xlsx';
const FOLDER = '7. Intervention Plans/Grade 7 Rizal - Quiz 1';
const PLAN = `${FOLDER}/Grade 7 Rizal - Quiz 1 - Intervention Plan.docx`;
const MATERIALS = `${FOLDER}/Grade 7 Rizal - Quiz 1 - Learning Materials.docx`;
const ANALYSIS = `${FOLDER}/Grade 7 Rizal - Quiz 1 - Item Analysis.xlsx`;
const learners = [
  { name: 'Dela Cruz, Juan P.', lrn: '136512340001' }, // n 1
  { name: 'Santos, Maria L.', lrn: '136512340003' }, // n 3
  { name: 'Reyes, Ana M.', lrn: '136512340005' }, // n 2
];
const SKILLS = ['Identify mixtures', 'Identify mixtures', 'Separate mixtures', 'Separate mixtures'];
const phone = { id: 'p1', name: 'Phone' };
const text = async (ws, p) => new TextDecoder().decode(await readFileBytes(ws.handle, p));
const docText = async (ws, p) => (await readDocument({ bytes: await readFileBytes(ws.handle, p), name: p.split('/').pop() })).text;
const sheet = (number, answers) => ({ ok: true, number, answers });
const flatFiles = async (ws) => flattenFileTree(await readDirectoryRecursively(ws.handle)).filter((f) => f.kind !== 'directory');
const AI_REPLY = { skills: [{ skill: 'Separate mixtures', strategies: ['Show filtering with sand and water.'], groupActivity: 'Pairs sort pictures of separation methods.', worksheet: { title: 'Separating Mixtures', instructions: 'Answer each item.', items: ['What separates sand from water?', 'Name a mixture you can filter.'] } }, { skill: 'Made up', strategies: ['x'] }] };

async function home({ lesson = false } = {}) {
  const ws = createVirtualWorkspace('KaTuro');
  ws.handle.katuroHome = true;
  ws.handle.saveVirtualFile(RECORD, await buildClassRecordWorkbook({
    meta: { subject: 'Science', school: 'Rizal NHS' }, weights: WEIGHT_PRESETS.scienceMath,
    hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] },
    learners: learners.map((l, i) => ({ ...l, gender: i ? 'F' : 'M' })), withLrn: true,
  }));
  const ask = createDeskRequestHandler({ handle: ws.handle });
  const T = (await ask('testCreate', { recordPath: RECORD, title: 'Quiz 1', column: 'ww1', items: 4, choices: 4, paper: 'a4', perPage: 4 })).test.path;
  // The Test Maker's skill per item.
  const manifest = JSON.parse(await text(ws, T));
  ws.handle.saveVirtualFile(T, JSON.stringify({ ...manifest, skills: SKILLS }));
  await ask('testKey', { path: T, key: ['A', 'B', 'C', 'D'] });
  // Juan: Separate 1/2. Ana: all right. Maria: Identify 1/2, Separate 0/2.
  await ask('scanResults', {
    path: T, uploadId: 'batch-0001', decisions: {},
    sheets: { 'Scan 001-a': sheet(1, { 1: 'A', 2: 'B', 3: 'C', 4: 'A' }), 'Scan 001-b': sheet(2, { 1: 'A', 2: 'B', 3: 'C', 4: 'D' }), 'Scan 001-c': sheet(3, { 1: 'A', 2: 'C', 3: 'B', 4: 'B' }) },
    results: [{ n: 1, score: 3 }, { n: 2, score: 4 }, { n: 3, score: 1 }], absent: [], notInRecord: [],
  }, phone);
  if (lesson) {
    ws.handle.saveVirtualFile('2. Lesson Plans/Grade 7 - Rizal - Science/DLP - Mixtures.docx', await buildDocx({
      title: 'DLP - Mixtures',
      blocks: [{ type: 'table', columns: ['', 'Monday'], rows: [['C. Learning Competencies/Objectives', 'Separate mixtures (S7MT-Ia-1)']] }],
    }));
  }
  return { ws, ask, T };
}

function runnerFor(ws, opts = {}) {
  const llm = opts.llm || vi.fn(async () => AI_REPLY);
  const done = [];
  const runner = createInterventionRunner({
    handle: ws.handle,
    llm,
    doc: async () => ({ header: { deped: true, school: 'Rizal NHS' }, meta: [{ label: 'Teacher', value: 'Ana Reyes' }], signatures: [], fullName: '', eSignature: null }),
    onDone: (r) => done.push(r),
    ...opts,
  });
  return { runner, llm, done };
}

describe('the code part (exact, no AI)', () => {
  it('item analysis, class mastery per competency and the learners below 75%', async () => {
    const { ws, T } = await home();
    const readText = (p) => text(ws, p);
    const { quiz, check, answerKey } = await loadTest({ path: T, readText });
    const r = analyzeTest({ quiz, key: answerKey, sheets: liveSheets(check, () => true), decisions: check.decisions || {} });
    expect(r.checked).toBe(3);
    expect(r.analysis.items.map((it) => it.percentCorrect)).toEqual([100, 66.67, 66.67, 33.33]);
    expect(r.analysis.items.map((it) => it.competency)).toEqual(SKILLS);
    expect(r.mastery).toEqual([
      { skill: 'Separate mixtures', correct: 3, total: 6, percent: 50 },
      { skill: 'Identify mixtures', correct: 5, total: 6, percent: 83 },
    ]);
    expect(r.weak.map((s) => s.skill)).toEqual(['Separate mixtures']);
    expect(r.help.map((h) => h.name).sort()).toEqual(['Dela Cruz, Juan P.', 'Santos, Maria L.']);
    expect(r.groups).toEqual([{ skill: 'Separate mixtures', percent: 50, learners: [
      { name: 'Santos, Maria L.', lrn: '136512340003', percent: 0, correct: 0, total: 2 },
      { name: 'Dela Cruz, Juan P.', lrn: '136512340001', percent: 50, correct: 1, total: 2 },
    ] }]);
  });

  it('a lesson is one whose competency is the skill; with none, nothing is invented', () => {
    const weak = [{ skill: 'Separate mixtures' }, { skill: 'Identify mixtures' }];
    const lessons = [{ path: '2. Lesson Plans/DLP.docx', parsed: { tables: [[['C. Learning Competencies/Objectives', 'Separate mixtures (S7MT-Ia-1)']]] } }];
    const found = lessonsFor(weak, lessons);
    expect(found.get('separate mixtures')).toEqual([{ path: '2. Lesson Plans/DLP.docx', title: 'DLP' }]);
    expect(found.has('identify mixtures')).toBe(false);
    expect(lessonsFor(weak, []).size).toBe(0);
  });
});

describe('the Intervention Teacher runs by itself', () => {
  it('saves the analysis, the plan and the materials in 7. Intervention Plans/<test name>; no learner name goes to the AI', async () => {
    const { ws, T } = await home({ lesson: true });
    const { runner, llm, done } = runnerFor(ws);
    const r = await runner.runTest(T);
    expect(r).toMatchObject({ status: 'done', testName: 'Grade 7 Rizal - Quiz 1', folder: FOLDER, needHelp: 2, checked: 3, reteach: ['Separate mixtures'], aiPending: false });
    expect(r.files).toEqual([ANALYSIS, PLAN, MATERIALS]);
    expect(done).toHaveLength(1);
    const sent = JSON.stringify(llm.mock.calls);
    expect(sent).toMatch(/Separate mixtures: class mastery 50%, 2 learners below 75% \(lesson: DLP - Mixtures\)/);
    for (const l of learners) expect(sent).not.toContain(l.name.split(',')[0]);
    const plan = await docText(ws, PLAN);
    expect(plan).toMatch(/Re-teach: Separate mixtures \(class 50%\)/);
    expect(plan).toMatch(/DLP - Mixtures/);
    expect(plan).toMatch(/Show filtering with sand and water/);
    expect(plan).toMatch(/Santos, Maria L\./);
    expect(plan).not.toMatch(/Made up/);
    expect(await docText(ws, MATERIALS)).toMatch(/What separates sand from water/);
    const state = JSON.parse(await text(ws, `${FOLDER}/${STATE_FILE}`));
    expect(state).toMatchObject({ testPath: T, aiPending: false, needHelp: 2 });
  });

  it('never twice for the same results, also after a restart; new results run again', async () => {
    const { ws, ask, T } = await home();
    const first = runnerFor(ws);
    await first.runner.runTest(T);
    const again = runnerFor(ws); // a restart
    expect((await again.runner.runTest(T)).status).toBe('unchanged');
    expect(again.llm).not.toHaveBeenCalled();
    expect(again.done).toEqual([]);
    // A late sheet changes the results.
    await ask('scanResults', { path: T, uploadId: 'batch-0002', decisions: {}, sheets: { 'Scan 002-a': sheet(1, { 1: 'A', 2: 'B', 3: 'C', 4: 'D' }) }, results: [{ n: 1, score: 4 }], absent: [], notInRecord: [] }, phone);
    expect(await again.runner.runTest(T)).toMatchObject({ status: 'done', needHelp: 1, files: [ANALYSIS, PLAN, MATERIALS] });
  });

  it('six classes\' plans, over the limit of files read: the plan of the test\'s own class is still found', async () => {
    const { ws, T } = await home();
    ws.handle.saveVirtualFile('2. Lesson Plans/Science 7/DLP - Mixtures.docx', await buildDocx({
      title: 'DLP - Mixtures',
      blocks: [{ type: 'table', columns: ['', 'Monday'], rows: [['C. Learning Competencies/Objectives', 'Separate mixtures (S7MT-Ia-1)']] }],
    }));
    const other = await buildDocx({ title: 'DLP', blocks: [{ type: 'paragraph', text: 'Other lesson' }] });
    for (let i = 0; i < 85; i += 1) ws.handle.saveVirtualFile(`2. Lesson Plans/Araling Panlipunan 7/DLP - Week ${i}.docx`, other);
    const { runner, llm } = runnerFor(ws);
    await runner.runTest(T);
    expect(JSON.stringify(llm.mock.calls)).toMatch(/\(lesson: DLP - Mixtures\)/);
  });

  it('with no lesson plan for a competency: says so, and the AI hears of no lesson', async () => {
    const { ws, T } = await home();
    const { runner, llm } = runnerFor(ws);
    await runner.runTest(T);
    expect(JSON.stringify(llm.mock.calls)).not.toMatch(/\(lesson:/);
    expect(await docText(ws, PLAN)).toMatch(/no lesson plan in 2\. Lesson Plans names this competency/);
  });

  it('the AI offline: the code part is saved with a note; retries back off, stay silent, and the plan comes later', async () => {
    const { ws, T } = await home();
    let t = Date.parse('2026-12-19T08:00:00Z');
    const offline = vi.fn(async () => { throw new Error('The KaTuro AI service could not be reached.'); });
    const { runner, done } = runnerFor(ws, { llm: offline, now: () => t });
    const r = await runner.runTest(T);
    expect(r).toMatchObject({ status: 'done', aiPending: true, files: [ANALYSIS, PLAN] });
    expect(await docText(ws, PLAN)).toMatch(/will be written when the AI is available/);
    expect(interventionNote(done[0]).content).toMatch(/will be written when the AI is available/);
    const state = async () => JSON.parse(await text(ws, `${FOLDER}/${STATE_FILE}`));
    expect(await state()).toMatchObject({ tries: 1, retryAt: '2026-12-19T08:10:00.000Z' });
    // Not yet time: not tried.
    expect(await runner.retryPending()).toEqual([]);
    // Its time: tried, still offline: no note, no files written again, the next try 20 minutes later.
    const planBefore = await readFileBytes(ws.handle, PLAN);
    t += 10 * 60 * 1000;
    expect(await runner.retryPending()).toEqual([expect.objectContaining({ status: 'waiting', aiPending: true })]);
    expect(done).toHaveLength(1);
    expect(await readFileBytes(ws.handle, PLAN)).toEqual(planBefore);
    expect(await state()).toMatchObject({ tries: 2, retryAt: '2026-12-19T08:30:00.000Z' });
    // Back online (a restart, too): the plan and the materials, told once.
    t += 20 * 60 * 1000;
    const later = runnerFor(ws, { now: () => t });
    expect(await later.runner.retryPending()).toEqual([expect.objectContaining({ status: 'done', aiPending: false, files: [ANALYSIS, PLAN, MATERIALS] })]);
    expect(later.done).toHaveLength(1);
    expect(await docText(ws, PLAN)).not.toMatch(/will be written when the AI is available/);
    expect(await state()).toMatchObject({ tries: 0, retryAt: null, aiPending: false });
    expect(await later.runner.retryPending()).toEqual([]);
  });

  it('after 5 tries the AI is given up on: told once, with Try again; new results start over', async () => {
    const { ws, ask, T } = await home();
    let t = Date.parse('2026-12-19T08:00:00Z');
    const offline = vi.fn(async () => { throw new Error('offline'); });
    const { runner, done } = runnerFor(ws, { llm: offline, now: () => t });
    await runner.runTest(T);
    const state = async () => JSON.parse(await text(ws, `${FOLDER}/${STATE_FILE}`));
    const gaps = [];
    for (let i = 0; i < 6; i += 1) {
      const s0 = await state();
      if (!s0.retryAt) break;
      gaps.push((Date.parse(s0.retryAt) - t) / 60000);
      t = Date.parse(s0.retryAt);
      await runner.retryPending();
    }
    expect(gaps).toEqual([10, 20, 40, 80]);
    expect(await state()).toMatchObject({ tries: 5, gaveUp: true, retryAt: null });
    const gaveUp = done.filter((r) => r.status === 'gave_up');
    expect(gaveUp).toHaveLength(1);
    const note = interventionNote(gaveUp[0]);
    expect(note.content).toMatch(/the AI couldn't write the plan for \*\*Grade 7 Rizal - Quiz 1\*\*.*write the intervention plan for Grade 7 - Rizal - Science/);
    expect(note.deskActions).toEqual([{ kind: 'interventionRetry', testPath: T, label: 'Try again' }]);
    // Given up: no more automatic tries.
    t += 48 * 3600 * 1000;
    expect(await runner.retryPending()).toEqual([]);
    expect(offline).toHaveBeenCalledTimes(5);
    // The teacher's Try again: tried even now (and works when the AI is back).
    const back = runnerFor(ws, { now: () => t });
    expect(await back.runner.runTest(T, { force: true })).toMatchObject({ status: 'done', aiPending: false });
    // New results with the AI offline again: the tries start over.
    const many = runnerFor(ws, { llm: offline, now: () => t });
    await ask('scanResults', { path: T, uploadId: 'batch-0002', decisions: {}, sheets: { 'Scan 002-a': sheet(1, { 1: 'A', 2: 'B', 3: 'A', 4: 'A' }) }, results: [{ n: 1, score: 2 }], absent: [], notInRecord: [] }, phone);
    expect(await many.runner.runTest(T)).toMatchObject({ status: 'done', aiPending: true }); // new results: tries start over
    expect(await state()).toMatchObject({ tries: 1, gaveUp: false });
  });

  it('the AI answers by id (S1…): its text of the competency may differ; an answer with no competency is a try', async () => {
    const { ws, T } = await home();
    const byId = vi.fn(async () => ({ skills: [{ id: 'S1', skill: 'separating mixtures (rephrased)', strategies: ['Filter it.'], worksheet: { items: ['Q'] } }] }));
    const { runner, llm } = runnerFor(ws, { llm: byId });
    expect(await runner.runTest(T)).toMatchObject({ status: 'done', aiPending: false });
    expect(JSON.stringify(llm.mock.calls[0][0])).toMatch(/S1\. Separate mixtures: class mastery 50%/);
    expect(await docText(ws, PLAN)).toMatch(/Filter it\./);
    const { ws: ws2, T: T2 } = await home();
    const none = runnerFor(ws2, { llm: vi.fn(async () => ({ skills: [{ id: 'S9', strategies: ['x'] }] })) });
    expect(await none.runner.runTest(T2)).toMatchObject({ status: 'done', aiPending: true });
    expect(JSON.parse(await text(ws2, `${FOLDER}/${STATE_FILE}`))).toMatchObject({ tries: 1 });
  });

  it('Names protected: a learner\'s name in the title never reaches the AI; the reply is unmasked', async () => {
    const { ws, T } = await home();
    const manifest = JSON.parse(await text(ws, T));
    ws.handle.saveVirtualFile(T, JSON.stringify({ ...manifest, title: 'Re-test - Maria Santos' }));
    const llm = vi.fn(async () => ({ skills: [{ id: 'S1', strategies: ['Pair LearnerQX001 with a buddy.'], worksheet: { items: ['Q'] } }] }));
    const { runner } = runnerFor(ws, { llm, privacy: () => true });
    ws.handle.saveVirtualFile('6. Score Sheets/Grade 9 - Mabini - English.xlsx', new TextEncoder().encode('not a workbook'));
    const done = await runner.runTest(T);
    expect(interventionNote(done).content).toContain('Please check:** I could not read Grade 9 - Mabini - English.xlsx');
    expect(interventionNote({ ...done, lost: 1 }).content).toContain('the plan says "a learner" there');
    const sent = JSON.stringify(llm.mock.calls[0][0]);
    expect(sent).not.toMatch(/Maria|Santos/);
    expect(sent).toMatch(/Re-test - LearnerQX\d{3}/);
    // Also a learner of another class record, and an LRN.
    const { ws: ws3, T: T3 } = await home();
    const { buildClassRecordWorkbook } = await import('../generators/xlsxWriters');
    ws3.handle.saveVirtualFile('6. Score Sheets/Grade 8 - Luna - Science.xlsx', await buildClassRecordWorkbook({ meta: { subject: 'Science' }, weights: { ww: 0.4, pt: 0.4, qa: 0.2 }, hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] }, learners: [{ name: 'Abad, Lea M.', lrn: '136512340010', gender: 'F' }, { name: 'Uy, Ben', lrn: '136512340011', gender: 'M' }], withLrn: true }));
    ws3.handle.saveVirtualFile(T3, JSON.stringify({ ...JSON.parse(await text(ws3, T3)), title: 'For LEA ABAD 136512340010' }));
    const llm3 = vi.fn(async () => AI_REPLY);
    await runnerFor(ws3, { llm: llm3 }).runner.runTest(T3);
    expect(JSON.stringify(llm3.mock.calls[0][0])).not.toMatch(/Abad|1365/i);
    expect(await docText(ws, PLAN)).not.toMatch(/LearnerQX\d{3} with a buddy/);
    // Off: sent as it is (the teacher's choice).
    const { ws: ws2, T: T2 } = await home();
    const m2 = JSON.parse(await text(ws2, T2));
    ws2.handle.saveVirtualFile(T2, JSON.stringify({ ...m2, title: 'Re-test - Maria Santos' }));
    const llm2 = vi.fn(async () => AI_REPLY);
    await runnerFor(ws2, { llm: llm2, privacy: () => false }).runner.runTest(T2);
    expect(JSON.stringify(llm2.mock.calls[0][0])).toMatch(/Maria Santos/);
  });

  it('the plan is also kept for "a re-test from the intervention plan" (plan_intervention\'s data)', async () => {
    const { ws, T } = await home();
    await runnerFor(ws).runner.runTest(T);
    const { readPlan } = await import('../agent/interventionTools.js');
    const files = await flatFiles(ws);
    const ctx = { allFiles: () => files, readBytes: (p) => readFileBytes(ws.handle, p) };
    const plan = await readPlan('Grade 7 - Rizal - Science', ctx);
    expect(plan).toMatchObject({ className: 'Grade 7 - Rizal - Science', skills: [{ skill: 'Separate mixtures', learners: ['Santos, Maria L.', 'Dela Cruz, Juan P.'] }] });
  });

  it('a folder of that name with other files: "<test name> (2)"', async () => {
    const { ws, T } = await home();
    ws.handle.saveVirtualFile(`${FOLDER}/My notes.docx`, new Uint8Array([1, 2, 3]));
    const { runner } = runnerFor(ws);
    const r = await runner.runTest(T);
    expect(r.folder).toBe(`${FOLDER} (2)`);
    expect(await text(ws, `${FOLDER}/My notes.docx`)).toBe('\u0001\u0002\u0003');
  });

  it('a plan the teacher changed is never overwritten: the new one is saved beside it', async () => {
    const { ws, ask, T } = await home();
    const { runner } = runnerFor(ws);
    await runner.runTest(T);
    const edited = await buildDocx({ title: 'My own plan', blocks: [{ type: 'paragraph', text: 'Edited by the teacher.' }] });
    ws.handle.saveVirtualFile(PLAN, edited);
    await ask('scanResults', { path: T, uploadId: 'batch-0002', decisions: {}, sheets: { 'Scan 002-a': sheet(1, { 1: 'A', 2: 'B', 3: 'C', 4: 'D' }) }, results: [{ n: 1, score: 4 }], absent: [], notInRecord: [] }, phone);
    const r = await runner.runTest(T);
    const beside = `${FOLDER}/Grade 7 Rizal - Quiz 1 - Intervention Plan (2).docx`;
    expect(r.files).toEqual([ANALYSIS, beside, MATERIALS]);
    expect(await docText(ws, PLAN)).toMatch(/Edited by the teacher/);
    expect(await docText(ws, beside)).toMatch(/Re-teach: Separate mixtures/);
  });
});

describe('the trigger', () => {
  it('several recordings of a test in a row give one run, after the wait', async () => {
    const { ws, T } = await home();
    const pending = [];
    const timers = { set: (fn) => { pending.push({ fn, live: true }); return pending.length - 1; }, clear: (i) => { pending[i].live = false; } };
    const { runner, llm, done } = runnerFor(ws, { timers, debounceMs: 1000 });
    runner.onScoresRecorded({ testPath: T });
    runner.onScoresRecorded({ testPath: T });
    expect(pending.filter((p) => p.live)).toHaveLength(1);
    pending.find((p) => p.live).fn();
    await runner.runTest(T); // waits for the queued run; the second finds nothing new
    expect(llm).toHaveBeenCalledTimes(1);
    expect(done).toHaveLength(1);
  });

  it('off in the robot panel: nothing runs', async () => {
    const { ws, T } = await home();
    const { runner, llm } = runnerFor(ws, { enabled: () => false });
    runner.onScoresRecorded({ testPath: T });
    expect(await runner.flush()).toEqual([]);
    expect(await runner.runTest(T)).toMatchObject({ status: 'off' });
    expect(llm).not.toHaveBeenCalled();
  });

  beforeEach(() => useDeskStore.setState({ messages: [], agentRules: {}, agentActivity: [] }));

  it('on KaTuroDesk: hears the Test Encoder, on by default, one note per test in the chat', async () => {
    const { ws, T } = await home();
    const stop = startInterventionAuto({ handle: ws.handle, llm: vi.fn(async () => AI_REPLY), debounceMs: 60000 });
    emitScoresRecorded({ testPath: T, recordPath: RECORD, sheet: '', column: 'ww1' });
    emitScoresRecorded({ testPath: T, recordPath: RECORD, sheet: '', column: 'ww1' });
    const [r] = await stop.runner.flush();
    stop();
    expect(r).toMatchObject({ status: 'done', needHelp: 2 });
    const notes = useDeskStore.getState().messages.filter((m) => /Intervention Teacher:/.test(m.content));
    expect(notes).toHaveLength(1);
    expect(notes[0].content).toMatch(/\*\*2 learners\*\* need help\. Re-teach: Separate mixtures\. Saved in \*\*7\. Intervention Plans\/Grade 7 Rizal - Quiz 1\*\*/);
    expect(notes[0].artifacts[0].files.map((f) => f.path)).toEqual([ANALYSIS, PLAN, MATERIALS]);
    // Turned off: no run.
    useDeskStore.setState({ agentRules: { intervention: { values: { autoRun: false }, saved: true } } });
    const stop2 = startInterventionAuto({ handle: ws.handle, llm: vi.fn(), debounceMs: 60000 });
    emitScoresRecorded({ testPath: T });
    expect(await stop2.runner.flush()).toEqual([]);
    stop2();
  });

  it('signed out: the waiting run is dropped, and a run still going posts no note into the next account\'s chat', async () => {
    const { ws, T } = await home();
    let release;
    const slow = vi.fn(() => new Promise((resolve) => { release = () => resolve(AI_REPLY); }));
    const stop = startInterventionAuto({ handle: ws.handle, llm: slow, debounceMs: 60000 });
    emitScoresRecorded({ testPath: T });
    const going = stop.runner.runTest(T);
    await vi.waitFor(() => expect(slow).toHaveBeenCalled());
    stop(); // sign-out
    release();
    expect(await going).toMatchObject({ status: 'done' }); // its files are saved
    expect(await stop.runner.flush()).toEqual([]); // the waiting run was dropped
    expect(useDeskStore.getState().messages.filter((m) => /Intervention Teacher:/.test(m.content))).toEqual([]);
    // After it: no more recordings heard.
    emitScoresRecorded({ testPath: T });
    expect(await stop.runner.flush()).toEqual([]);
  });
});

describe('a run lost when KaTuroDesk closed or the teacher signed out', () => {
  it('quitting runs the waiting run; the start after it finds nothing to do: analysed exactly once', async () => {
    const { ws, ask, T } = await home();
    const llm = vi.fn(async () => AI_REPLY);
    const timers = { set: () => 1, clear: () => {} };
    const first = runnerFor(ws, { llm, timers });
    await first.runner.startFrom();
    await ask('testRecorded', { path: T });
    first.runner.onScoresRecorded({ testPath: T });
    await first.runner.flush();
    expect(llm).toHaveBeenCalledTimes(1);
    const next = runnerFor(ws, { llm });
    expect(await next.runner.catchUp()).toEqual([]);
    expect(llm).toHaveBeenCalledTimes(1);
  });

  it('signed out before the wait ended: nothing runs and no note; 14 days later the start makes the plan once', async () => {
    const { ws, ask, T } = await home();
    const t0 = Date.now();
    const llm = vi.fn(async () => AI_REPLY);
    const timers = { set: () => 1, clear: () => {} };
    const first = runnerFor(ws, { llm, timers, now: () => t0 });
    await first.runner.startFrom();
    expect(JSON.parse(await text(ws, START_FILE)).startedAt).toBe(new Date(t0).toISOString());
    await ask('testRecorded', { path: T });
    first.runner.onScoresRecorded({ testPath: T });
    first.runner.cancel();
    expect(await first.runner.flush()).toEqual([]);
    expect(llm).not.toHaveBeenCalled();
    expect(first.done).toEqual([]);
    const later = runnerFor(ws, { llm, now: () => t0 + 14 * 24 * 3600 * 1000 });
    expect(await later.runner.catchUp()).toEqual([expect.objectContaining({ status: 'done', testPath: T })]);
    expect(await later.runner.catchUp()).toEqual([]);
    expect(llm).toHaveBeenCalledTimes(1);
  });

  it('tests recorded before the start-from time are never sent', async () => {
    const { ws, ask, T } = await home();
    await ask('testRecorded', { path: T });
    ws.handle.saveVirtualFile(START_FILE, JSON.stringify({ startedAt: new Date(Date.now() + 60000).toISOString() }));
    const { runner, llm } = runnerFor(ws);
    expect(await runner.catchUp()).toEqual([]);
    expect(llm).not.toHaveBeenCalled();
  });

  it('the start-from time is written only while it is on; switched back on, it becomes now', async () => {
    const { ws, ask, T } = await home();
    let on = false;
    let t = Date.now();
    const { runner, llm } = runnerFor(ws, { enabled: () => on, now: () => t });
    await runner.startFrom();
    await runner.catchUp();
    expect((await flatFiles(ws)).some((f) => f.path === START_FILE)).toBe(false);
    await ask('testRecorded', { path: T }); // recorded while off
    t += 60000;
    on = true;
    expect(await runner.startFrom()).toBe(t);
    expect(JSON.parse(await text(ws, START_FILE)).startedAt).toBe(new Date(t).toISOString());
    expect(await runner.catchUp()).toEqual([]); // the test recorded while off is not sent
    expect(llm).not.toHaveBeenCalled();
    // On again from the start of the next session: the time stays.
    t += 60000;
    expect(await runnerFor(ws, { now: () => t }).runner.startFrom()).toBe(t - 60000);
  });

  it('the state file is written before the files: a run that stopped between them leaves no "(2)"', async () => {
    const { ws, T } = await home();
    const { runner } = runnerFor(ws);
    await runner.runTest(T);
    const state = JSON.parse(await text(ws, `${FOLDER}/${STATE_FILE}`));
    // As a quit right after the state was written: the new hash saved, the old file still on the disk.
    const files = Object.fromEntries(Object.entries(state.files).map(([k, f]) => [k, { path: f.path, sha: `new-${k}`, was: f.sha }]));
    ws.handle.saveVirtualFile(`${FOLDER}/${STATE_FILE}`, JSON.stringify({ ...state, writing: true, files }));
    const [r] = await runner.retryPending(); // the same results, but its files were never all saved
    expect(r.files).toEqual([ANALYSIS, PLAN, MATERIALS]);
    expect(JSON.parse(await text(ws, `${FOLDER}/${STATE_FILE}`)).writing).toBeUndefined();
    expect((await runner.runTest(T)).status).toBe('unchanged');
    expect((await flatFiles(ws)).filter((f) => / \(2\)/.test(f.path))).toEqual([]);
  });

  it('files that cannot be saved: the AI part is kept and not asked again, backing off, then the teacher is told', async () => {
    const { ws, T } = await home();
    const t = { now: Date.now() };
    const notes = [];
    const { runner, llm } = runnerFor(ws, { now: () => t.now, onDone: (r) => notes.push(r) });
    const save = ws.handle.saveVirtualFile;
    ws.handle.saveVirtualFile = (p, ...rest) => { if (p === PLAN) throw new Error('open in Word'); return save.call(ws.handle, p, ...rest); };
    expect((await runner.runTest(T)).status).toBe('error');
    expect(await runner.retryPending()).toEqual([]); // not its time yet
    for (let i = 0; i < 6; i += 1) { t.now += 13 * 3600 * 1000; await runner.retryPending(); }
    expect(llm).toHaveBeenCalledTimes(1);
    expect(notes.map((n) => [n.status, n.unsaved])).toEqual([['gave_up', true]]);
    ws.handle.saveVirtualFile = save;
    expect(await runner.retryPending()).toEqual([]); // given up: only when the teacher asks
    const r = await runner.runTest(T, { force: true });
    expect([r.status, r.aiPending]).toEqual(['done', false]);
    expect(llm).toHaveBeenCalledTimes(1);
    expect(JSON.parse(await text(ws, `${FOLDER}/${STATE_FILE}`)).ai).toBeUndefined();
  });

  it('a plan whose AI part waits keeps its own time: catchUp does not try it early', async () => {
    const { ws, ask, T } = await home();
    const offline = vi.fn(async () => { throw new Error('offline'); });
    const { runner } = runnerFor(ws, { llm: offline });
    await runner.startFrom();
    await ask('testRecorded', { path: T });
    await runner.runTest(T);
    expect(offline).toHaveBeenCalledTimes(1);
    expect(await runnerFor(ws, { llm: offline }).runner.catchUp()).toEqual([]);
    expect(offline).toHaveBeenCalledTimes(1);
    // Given up: also left alone.
    const state = JSON.parse(await text(ws, `${FOLDER}/${STATE_FILE}`));
    ws.handle.saveVirtualFile(`${FOLDER}/${STATE_FILE}`, JSON.stringify({ ...state, retryAt: null, gaveUp: true }));
    expect(await runnerFor(ws, { llm: offline }).runner.catchUp()).toEqual([]);
    expect(offline).toHaveBeenCalledTimes(1);
  });
});
