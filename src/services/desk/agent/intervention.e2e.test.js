/**
 * Phase 2 of the KaTuro team: the Test Checker checks → the Test Encoder records → the learner log →
 * the Intervention Teacher plans the intervention → the Test Maker makes a re-test on the weak skill for those learners only.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { callGeminiProxy } from '../../geminiConfig';
import { runDeskAgentTurn, clearAnswerMemory } from './deskAgent';
import { resetTaskActionSupport } from './llm';
import { useDeskStore } from '../../../store/deskStore';
import { createVirtualWorkspace, readFileBytes } from '../../localFileSystem';
import { buildClassRecordWorkbook } from '../generators/xlsxWriters';
import { WEIGHT_PRESETS } from '../depedGrading';
import { readDocument } from '../readers/index';
import { QUIZ_FILE } from '../bubble/quiz';
import { emptyLog, withTestResult } from '../agents/learnerLog';
import { loggedClasses, chooseClass, cleanActivities, planFileName } from './interventionTools';

const PLAN_FILE = planFileName('Grade 7 - Rizal - Science');
import { pickLearners, cleanSkills } from './testTools';

vi.mock('../../geminiConfig', () => ({ callGeminiProxy: vi.fn() }));

const CLASS = 'Grade 7 - Rizal - Science';
const RECORD = `6. Score Sheets/${CLASS}.xlsx`;
const LOG = `7. Intervention Plans/Learner Progress/${CLASS}.json`;
const LEARNERS = [
  { name: 'Dela Cruz, Juan P.', lrn: '136512340001', gender: 'M' },
  { name: 'Reyes, Ben T.', lrn: '136512340002', gender: 'M' },
  { name: 'Santos, Maria L.', lrn: '136512340003', gender: 'F' },
];

async function home({ log = true } = {}) {
  const ws = createVirtualWorkspace('KaTuro');
  ws.handle.katuroHome = true;
  ws.handle.saveVirtualFile(RECORD, await buildClassRecordWorkbook({
    meta: { subject: 'Science' }, weights: WEIGHT_PRESETS.scienceMath,
    hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] }, learners: LEARNERS, withLrn: true,
  }));
  if (log) {
    const { log: l } = withTestResult(emptyLog(CLASS), {
      id: 'Q1', title: 'Mixtures Quiz', date: '2026-12-01', column: 'Written Work 1',
      skills: ['Identify mixtures', 'Identify mixtures', 'Separate mixtures', 'Separate mixtures'],
      learners: [
        { name: LEARNERS[0].name, lrn: LEARNERS[0].lrn, correct: [true, true, false, false] },
        { name: LEARNERS[1].name, lrn: LEARNERS[1].lrn, correct: [false, true, false, true] },
        { name: LEARNERS[2].name, lrn: LEARNERS[2].lrn, correct: [true, true, true, true] },
      ],
    });
    ws.handle.saveVirtualFile(LOG, JSON.stringify(l));
  }
  ws.files = ws.handle.getFiles();
  return ws;
}

const run = (workspace, tool, args) => runDeskAgentTurn({
  prompt: 'do it', workspace, user: { uid: 'u1' }, profile: { fullName: 'Ana Reyes', school: 'Rizal NHS' }, autoApprove: true,
  confirmedPlan: { reply: '', tasks: [{ id: 't1', tool, args, label: tool }] },
});

beforeEach(() => {
  // No TOS in these tests (Phase 6 tests it).
  useDeskStore.setState({ agentRules: { 'test-maker': { values: { tos: false, mcItems: 0 }, saved: true } } });
  resetTaskActionSupport();
  clearAnswerMemory();
  callGeminiProxy.mockReset();
});

describe('Intervention Teacher: plan_intervention', () => {
  it('lists the learners below 75% on a skill and writes the plan in Intervention Plans/<class>; names never go to the AI', async () => {
    const ws = await home();
    const prompts = [];
    callGeminiProxy.mockImplementation(async (req) => {
      prompts.push(JSON.stringify(req.contents));
      return { text: JSON.stringify({ skills: [{ skill: 'Separate mixtures', activity: 'Filter sand from water in pairs, then sort pictures of separation methods.' }, { skill: 'Made up', activity: 'x' }] }) };
    });
    const res = await run(ws, 'plan_intervention', { className: 'grade 7 - rizal - science' });
    expect(res.content, res.content).toMatch(/2 learners in Grade 7 - Rizal - Science need help, below 75% on: Separate mixtures \(2\), Identify mixtures \(1\)/);
    const path = `7. Intervention Plans/${CLASS}/Intervention Plan - ${CLASS}.docx`;
    expect(res.content).toContain(path);
    expect(prompts.join('')).toMatch(/Separate mixtures/);
    expect(prompts.join('')).not.toMatch(/Dela Cruz|Reyes, Ben|Santos/);

    const doc = await readDocument({ bytes: await readFileBytes(ws.handle, path), name: 'plan.docx' });
    const text = doc.text || JSON.stringify(doc);
    expect(text).toMatch(/Class mastery by skill/);
    expect(text).toMatch(/Separate mixtures/);
    expect(text).toMatch(/Filter sand from water/); // the AI's activity for that skill
    expect(text).toMatch(/Dela Cruz, Juan P\./);
    expect(text).toMatch(/Reyes, Ben T\./);
    expect(text).not.toMatch(/Santos, Maria L\./); // she mastered every skill

    // Beside it: the plan's skills and learners, for a re-test from the plan.
    const plan = JSON.parse(new TextDecoder().decode(await readFileBytes(ws.handle, `7. Intervention Plans/${CLASS}/${PLAN_FILE}`)));
    expect(plan).toMatchObject({ className: CLASS, threshold: 75, skills: [{ skill: 'Separate mixtures', learners: ['Dela Cruz, Juan P.', 'Reyes, Ben T.'] }, { skill: 'Identify mixtures', learners: ['Reyes, Ben T.'] }] });
  });

  it('good news when nobody is below 75%, without a file', async () => {
    const ws = await home({ log: false });
    const { log } = withTestResult(emptyLog(CLASS), { id: 'Q', title: 'Q', skills: ['A', 'A'], learners: [{ ...LEARNERS[0], correct: [true, true] }] });
    ws.handle.saveVirtualFile(LOG, JSON.stringify(log));
    ws.files = ws.handle.getFiles();
    const res = await run(ws, 'plan_intervention', {});
    expect(res.content).toMatch(/Good news: no learner in Grade 7 - Rizal - Science is below 75% on a skill \(1 recorded test\)/);
    expect(callGeminiProxy).not.toHaveBeenCalled();
  });

  it('asks instead of guessing: no recorded tests, or which class', async () => {
    const ws = await home({ log: false });
    const res = await run(ws, 'plan_intervention', {});
    expect(res.content).toMatch(/No test scores are recorded/);
    const paths = [LOG, '7. Intervention Plans/Learner Progress/Grade 8 - Luna - Math.json', '7. Intervention Plans/Learner Progress/old/x.json', '6. Score Sheets/G7.xlsx'];
    expect(loggedClasses(paths).map((c) => c.className)).toEqual(['Grade 7 - Rizal - Science', 'Grade 8 - Luna - Math']);
    expect(chooseClass({ paths, className: 'rizal' }).className).toBe(CLASS);
    expect(chooseClass({ paths, recordPath: '6. Score Sheets/Grade 8 - Luna - Math.xlsx' }).className).toBe('Grade 8 - Luna - Math');
    expect(() => chooseClass({ paths })).toThrow(/Which class\? Classes with recorded tests: Grade 7 - Rizal - Science; Grade 8 - Luna - Math/);
    expect(() => chooseClass({ paths, className: 'Grade' })).toThrow(/could not tell which class "Grade"/);
  });

  it('keeps only one activity per asked skill', () => {
    const a = cleanActivities({ skills: [{ skill: 'Separate MIXTURES', activity: ' Do  it ' }, { skill: 'separate mixtures', activity: 'again' }, { skill: 'Other', activity: 'x' }, { skill: 'Identify mixtures' }] }, ['Separate mixtures', 'Identify mixtures']);
    expect([...a]).toEqual([['separate mixtures', 'Do it']]);
    expect(cleanActivities(null, ['x']).size).toBe(0);
  });
});

describe('Test Maker: a re-test on the weak skill, for the learners in the plan', () => {
  it('makes sheets only for those learners, every item tagged with the re-test skill', async () => {
    const ws = await home();
    const prompts = [];
    const item = (i, skill) => ({ question: `Question ${i}: how do you separate sand from water?`, choices: ['Filtering', 'Melting', 'Freezing', 'Burning'], answer: 'A', skill });
    callGeminiProxy.mockImplementation(async (req) => {
      prompts.push(JSON.stringify(req.contents));
      return { text: JSON.stringify({ title: 'Separating mixtures', items: [item(1, 'separate mixtures'), item(2, 'Separate Mixtures'), item(3, 'Separate mixtures')] }) };
    });
    const res = await run(ws, 'make_test', { recordPath: RECORD, items: 3, column: 'WW 2', skills: ['Separate mixtures'], learners: ['Juan Dela Cruz', 'Reyes, Ben T.'] });
    expect(res.content, res.content).toMatch(/Made "Re-test - Separate mixtures" for Grade 7 - Rizal - Science/);
    expect(prompts.join('')).toMatch(/RE-TEST/);
    const manifest = JSON.parse(new TextDecoder().decode(await readFileBytes(ws.handle, `4. Tests/Test BubbleSheets/Grade 7 Rizal - Re-test - Separate mixtures/${QUIZ_FILE}`)));
    expect(manifest.learners.map((l) => l.name)).toEqual(['Dela Cruz, Juan P.', 'Reyes, Ben T.']);
    expect(manifest.skills).toEqual(['Separate mixtures', 'Separate mixtures', 'Separate mixtures']);
  });

  it('a re-test from the intervention plan: its skill and just its learners', async () => {
    const ws = await home();
    ws.handle.saveVirtualFile(`7. Intervention Plans/${CLASS}/${PLAN_FILE}`, JSON.stringify({ className: CLASS, madeAt: '2026-12-02T00:00:00Z', skills: [{ skill: 'Separate mixtures', learners: ['Dela Cruz, Juan P.', 'Reyes, Ben T.'] }, { skill: 'Identify mixtures', learners: ['Reyes, Ben T.'] }] }));
    ws.handle.saveVirtualFile(`KaTuro Outputs/old/${PLAN_FILE}`, JSON.stringify({ className: CLASS, madeAt: '2026-11-01T00:00:00Z', skills: [{ skill: 'Old skill', learners: ['Santos, Maria L.'] }] }));
    ws.files = ws.handle.getFiles();
    const item = (i) => ({ question: `Question ${i}: which method separates sand from water?`, choices: ['Filtering', 'Melting', 'Freezing', 'Burning'], answer: 'A', skill: 'Identify mixtures' });
    callGeminiProxy.mockImplementation(async () => ({ text: JSON.stringify({ title: 'R', items: [item(1), item(2)] }) }));
    const res = await run(ws, 'make_test', { recordPath: RECORD, items: 2, column: 'WW 3', fromPlan: true, skills: ['identify mixtures'] });
    expect(res.content, res.content).toMatch(/Made "Re-test - Identify mixtures"/);
    const manifest = JSON.parse(new TextDecoder().decode(await readFileBytes(ws.handle, `4. Tests/Test BubbleSheets/Grade 7 Rizal - Re-test - Identify mixtures/${QUIZ_FILE}`)));
    expect(manifest.learners.map((l) => l.name)).toEqual(['Reyes, Ben T.']);

    // No plan yet, or a skill that is not in it: asked, never guessed.
    const fresh = await home();
    expect((await run(fresh, 'make_test', { recordPath: RECORD, items: 2, column: 'WW 3', fromPlan: true })).content).toMatch(/no intervention plan for Grade 7 - Rizal - Science yet/);
    expect((await run(ws, 'make_test', { recordPath: RECORD, items: 2, column: 'WW 3', fromPlan: true, skills: ['Fractions'] })).content).toMatch(/has these skills: Separate mixtures; Identify mixtures/);
  });

  it('a name that is not in the class record is asked about, never guessed', async () => {
    const ws = await home();
    callGeminiProxy.mockImplementation(async () => ({ text: '{}' }));
    const res = await run(ws, 'make_test', { recordPath: RECORD, items: 3, column: 'WW 2', skills: ['Separate mixtures'], learners: ['Pedro Penduko'] });
    expect(res.content).toMatch(/could not find "Pedro Penduko"/);
    expect(callGeminiProxy).not.toHaveBeenCalled();
    expect(pickLearners(['Maria Santos', 'santos, maria l.'], LEARNERS)).toEqual({ picked: [LEARNERS[2]] });
    expect(pickLearners(['Reyes'], LEARNERS)).toEqual({ unknown: ['Reyes'] });
    expect(cleanSkills([' A ', 'a', '', 'B'])).toEqual(['a', 'B']);
  });
});
