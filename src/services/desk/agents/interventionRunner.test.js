/**
 * Phase 7: the Intervention Teacher runs by itself after a test's scores are recorded
 * (interventionRunner.js, testIntervention.js, interventionAuto.js).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createVirtualWorkspace, readFileBytes } from '../../localFileSystem.js';
import { buildClassRecordWorkbook } from '../generators/xlsxWriters.js';
import { buildDocx } from '../generators/docxFromSpec.js';
import { WEIGHT_PRESETS } from '../depedGrading.js';
import { readDocument } from '../readers/index.js';
import { createDeskRequestHandler } from '../../link/deskRequests.js';
import { loadTest, liveSheets } from '../bubble/tests.js';
import { createInterventionRunner, STATE_FILE } from './interventionRunner.js';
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

  it('with no lesson plan for a competency: says so, and the AI hears of no lesson', async () => {
    const { ws, T } = await home();
    const { runner, llm } = runnerFor(ws);
    await runner.runTest(T);
    expect(JSON.stringify(llm.mock.calls)).not.toMatch(/\(lesson:/);
    expect(await docText(ws, PLAN)).toMatch(/no lesson plan in 2\. Lesson Plans names this competency/);
  });

  it('the AI offline: the code part is saved with a note; the plan is written later', async () => {
    const { ws, T } = await home();
    const offline = vi.fn(async () => { throw new Error('The KaTuro AI service could not be reached.'); });
    const { runner, done } = runnerFor(ws, { llm: offline });
    const r = await runner.runTest(T);
    expect(r).toMatchObject({ status: 'done', aiPending: true, files: [ANALYSIS, PLAN] });
    expect(await docText(ws, PLAN)).toMatch(/will be written when the AI is available/);
    expect(interventionNote(done[0]).content).toMatch(/will be written when the AI is available/);
    // Still offline: tried, nothing new.
    expect((await runner.retryPending())[0]).toMatchObject({ aiPending: true });
    // Back online (a restart, too).
    const later = runnerFor(ws);
    expect(await later.runner.retryPending()).toEqual([expect.objectContaining({ status: 'done', aiPending: false, files: [ANALYSIS, PLAN, MATERIALS] })]);
    expect(await docText(ws, PLAN)).not.toMatch(/will be written when the AI is available/);
    expect(await later.runner.retryPending()).toEqual([]);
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
});
