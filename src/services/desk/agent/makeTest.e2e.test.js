import { describe, it, expect, vi, beforeEach } from 'vitest';
import { callGeminiProxy } from '../../geminiConfig';
import { runDeskAgentTurn, clearAnswerMemory } from './deskAgent';
import { resetTaskActionSupport } from './llm';
import { useDeskStore } from '../../../store/deskStore';
import { createVirtualWorkspace, readFileBytes } from '../../localFileSystem';
import { buildClassRecordWorkbook } from '../generators/xlsxWriters';
import { WEIGHT_PRESETS } from '../depedGrading';
import { readDocument } from '../readers/index';
import { parseQuiz, QUIZ_FILE, CHECK_FILE } from '../bubble/quiz';
import { validateTestJson, columnKeyFrom } from './testTools';
import { buildClassRecordTemplate, fillClassRecord } from '../generators/classRecordTemplate';

vi.mock('../../geminiConfig', () => ({ callGeminiProxy: vi.fn() }));

const RECORD = '6. Score Sheets/Grade 7 - Rizal - Science.xlsx';
const LEARNERS = [
  { name: 'Dela Cruz, Juan P.', lrn: '136512340001', gender: 'M' },
  { name: 'Santos, Maria L.', lrn: '136512340003', gender: 'F' },
];
const item = (i, answer = 'B') => ({ question: `Question ${i}: which one is a mixture?`, choices: ['A. Water', 'Salt water', 'Gold', 'Oxygen'], answer });

async function home() {
  const ws = createVirtualWorkspace('KaTuro');
  ws.handle.katuroHome = true;
  ws.handle.saveVirtualFile(RECORD, await buildClassRecordWorkbook({
    meta: { subject: 'Science' }, weights: WEIGHT_PRESETS.scienceMath,
    hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] }, learners: LEARNERS, withLrn: true,
  }));
  ws.handle.saveVirtualFile('1. Learning Materials/Learning Materials/Read me.txt', 'Read me');
  ws.files = ws.handle.getFiles();
  return ws;
}

const run = (workspace, args) => runDeskAgentTurn({
  prompt: 'make a test', workspace, user: { uid: 'u1' }, profile: { fullName: 'Ana Reyes', school: 'Rizal NHS' }, autoApprove: true,
  confirmedPlan: { reply: '', tasks: [{ id: 't1', tool: 'make_test', args, label: 'Make a test' }] },
});

beforeEach(() => {
  // No TOS in these tests (Phase 6 tests it). No item count by rule: KaTuro asks.
  useDeskStore.setState({ agentRules: { 'test-maker': { values: { tos: false, mcItems: 0 }, saved: true } } });
  resetTaskActionSupport();
  clearAnswerMemory();
  callGeminiProxy.mockReset();
});

describe('make_test', () => {
  it("checks the AI's test: N items, the right number of choices, answers within the choices", () => {
    const good = validateTestJson({ title: 'T', directions: 'D', items: [item(1), { ...item(2), answer: 'c.' }, { ...item(3), answer: 'Gold' }] }, { items: 3, choices: 4 });
    expect(good.ok).toBe(true);
    expect(good.test.items.map((i) => i.answer)).toEqual(['B', 'C', 'C']);
    expect(good.test.items[0].choices).toEqual(['Water', 'Salt water', 'Gold', 'Oxygen']); // "A. " taken off
    // More items than asked: the first N are kept.
    expect(validateTestJson({ items: [item(1), item(2), item(3)] }, { items: 2, choices: 4 }).test.items).toHaveLength(2);
    const bad = validateTestJson({ items: [item(1, 'E'), { ...item(2), choices: ['a', 'b', 'c'] }, { ...item(3), question: '' }, { ...item(4), choices: ['x', 'X', 'y', 'z'] }] }, { items: 5, choices: 4 });
    expect(bad.ok).toBe(false);
    expect(bad.problems).toEqual([
      'There are 4 items, but 5 were asked for.',
      'Item 1: the answer must be one of A, B, C, D.',
      'Item 2 needs exactly 4 choices.',
      'Item 3 has no question.',
      'Item 4 has the same choice twice.',
    ]);
    expect(validateTestJson({ items: [{ ...item(1), choices: ['a', 'b', 'c', 'd', 'e'], answer: 'E' }] }, { items: 1, choices: 5 }).ok).toBe(true);
    expect(validateTestJson(null, { items: 1, choices: 4 }).ok).toBe(false);
  });

  it('record columns the way teachers say them', () => {
    expect(['ww3', 'WW 3', 'Written Work 3', 'written works 3', 'PT1', 'Performance Task 2', 'QA', 'Quarterly Assessment', 'quarterly exam', 'Periodical Test'].map(columnKeyFrom))
      .toEqual(['ww3', 'ww3', 'ww3', 'ww3', 'pt1', 'pt2', 'qa1', 'qa1', 'qa1', 'qa1']);
    expect(columnKeyFrom('')).toBe('');
    expect(columnKeyFrom('Quiz 3')).toBe('');
  });

  it('makes the test paper, the answer key and bubble sheets for the class in Tests, with the manifest and the key', async () => {
    const ws = await home();
    const prompts = [];
    let calls = 0;
    callGeminiProxy.mockImplementation(async (req) => {
      prompts.push(JSON.stringify(req.contents));
      calls += 1;
      // First answer: one item short and a bad answer; the retry is right.
      if (calls === 1) return { text: JSON.stringify({ title: 'Mixtures Quiz', directions: 'Choose the best answer.', items: [item(1, 'F'), item(2)] }) };
      return { text: JSON.stringify({ title: 'Mixtures Quiz', directions: 'Choose the best answer.', items: [{ ...item(1, 'A'), skill: '  Identify   mixtures ' }, { ...item(2, 'B'), skill: 'Identify mixtures' }, item(3, 'C')] }) };
    });
    const res = await run(ws, { recordPath: RECORD, topic: 'Mixtures', items: 3, choices: 4, column: 'Written Work 3' });
    expect(res.content, res.content).toMatch(/Made "Mixtures Quiz" for Grade 7 - Rizal - Science: 3 items \(A to D\), counts as Written Work 3\./);
    expect(res.content).toMatch(/Print the bubble sheets; then scan them with the KaTuro App \(Camera → Test papers\)\./);
    expect(calls).toBe(2);
    expect(prompts[1]).toMatch(/fix them/);
    expect(prompts.join('')).not.toMatch(/Dela Cruz|Santos/); // the learners never go to the AI

    // Four folders, one name (one subject in Grade 7 Rizal, so no subject in it).
    const folder = '4. Tests/Test BubbleSheets/Grade 7 Rizal - Mixtures Quiz';
    const questions = '4. Tests/Test Questions/Grade 7 Rizal - Mixtures Quiz';
    const keys = '4. Tests/Answer Keys/Grade 7 Rizal - Mixtures Quiz';
    const tos = '4. Tests/TOS/Grade 7 Rizal - Mixtures Quiz/Mixtures Quiz - TOS.docx';
    const art = res.artifacts.find((a) => a.type === 'files');
    expect(art.files.map((f) => f.path)).toEqual([`${questions}/Mixtures Quiz - Test.docx`, `${keys}/Mixtures Quiz - Answer Key.docx`, tos, `${folder}/Mixtures Quiz - Bubble Sheets.pdf`]);
    expect(res.content).toMatch(/Answer Keys, the Table of Specifications in TOS/);
    expect(res.content).toMatch(/Test Questions/);
    expect(res.content).toMatch(/Test BubbleSheets/);
    const manifest = JSON.parse(new TextDecoder().decode(await readFileBytes(ws.handle, `${folder}/${QUIZ_FILE}`)));
    expect(parseQuiz(JSON.stringify(manifest))).toBeTruthy();
    expect(manifest).toMatchObject({
      title: 'Mixtures Quiz', items: 3, choices: 4, paper: 'a4', perPage: 2, layout: 3, section: 'Grade 7 Rizal - Science', className: 'Grade 7 - Rizal - Science', recordPath: RECORD, column: 'ww3', columnLabel: 'Written Work 3',
      testPaper: `${questions}/Mixtures Quiz - Test.docx`, tosDoc: tos, answerKeyDoc: `${keys}/Mixtures Quiz - Answer Key.docx`, pdfPath: `${folder}/Mixtures Quiz - Bubble Sheets.pdf`,
      skills: ['Identify mixtures', 'Identify mixtures', ''], // one per item, for the learner log
    });
    expect(manifest.learners).toEqual([{ n: 1, name: 'Dela Cruz, Juan P.', lrn: '136512340001' }, { n: 101, name: 'Santos, Maria L.', lrn: '136512340003' }]);
    const check = JSON.parse(new TextDecoder().decode(await readFileBytes(ws.handle, `${folder}/${CHECK_FILE}`)));
    expect(check).toEqual({ answerKey: ['A', 'B', 'C'], keyText: 'ABC', sheets: {}, decisions: {} });
    expect(await readFileBytes(ws.handle, `${folder}/Photos/About this folder.txt`)).toBeTruthy();
    const paper = await readDocument({ bytes: await readFileBytes(ws.handle, `${questions}/Mixtures Quiz - Test.docx`), name: 'x.docx' });
    expect(paper.text).toMatch(/Question 3: which one is a mixture\?/);
    expect(paper.text).toMatch(/Salt water/);
    const key = await readDocument({ bytes: await readFileBytes(ws.handle, `${keys}/Mixtures Quiz - Answer Key.docx`), name: 'x.docx' });
    expect(key.text).toMatch(/ABC/);
    expect(key.text).toMatch(/0001[^]*Dela Cruz, Juan P\.[^]*Santos, Maria L\./); // the student numbers
    // A4, whatever the teacher's own paper is.
    const { default: JSZip } = await import('jszip');
    for (const f of [`${questions}/Mixtures Quiz - Test.docx`, `${keys}/Mixtures Quiz - Answer Key.docx`, tos]) {
      expect(await (await JSZip.loadAsync(await readFileBytes(ws.handle, f))).file('word/document.xml').async('string'), f).toMatch(/w:pgSz w:w="1190\d" w:h="1683\d"/);
    }
    const pdf = await readFileBytes(ws.handle, `${folder}/Mixtures Quiz - Bubble Sheets.pdf`);
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
  });

  it('two tests with the same title in one turn get their own folders (nothing overwritten)', async () => {
    const ws = await home();
    callGeminiProxy.mockImplementation(async (req) => {
      const second = JSON.stringify(req.contents).includes('Cells');
      return { text: JSON.stringify({ title: 'Quiz', items: [item(1, second ? 'D' : 'A')] }) };
    });
    const args = (topic) => ({ recordPath: RECORD, topic, items: 1, column: 'ww1', title: 'Quiz' });
    const res = await runDeskAgentTurn({
      prompt: 'two tests', workspace: ws, user: { uid: 'u1' }, profile: {}, autoApprove: true,
      confirmedPlan: { reply: '', tasks: [{ id: 't1', tool: 'make_test', args: args('Mixtures'), label: 'a' }, { id: 't2', tool: 'make_test', args: args('Cells'), label: 'b' }] },
    });
    const folders = res.artifacts.filter((a) => a.type === 'files').map((a) => a.files.at(-1).path.split('/').slice(0, -1).join('/')).sort();
    expect(folders).toEqual(['4. Tests/Test BubbleSheets/Grade 7 Rizal - Quiz', '4. Tests/Test BubbleSheets/Grade 7 Rizal - Quiz (2)']);
    // Each paper in the Test Questions folder of the same name.
    expect(res.artifacts.filter((a) => a.type === 'files').map((a) => a.files[0].path.split('/').slice(0, -1).join('/')).sort())
      .toEqual(['4. Tests/Test Questions/Grade 7 Rizal - Quiz', '4. Tests/Test Questions/Grade 7 Rizal - Quiz (2)']);
    const keys = [];
    for (const f of folders) keys.push(JSON.parse(new TextDecoder().decode(await readFileBytes(ws.handle, `${f}/${CHECK_FILE}`))).keyText);
    expect(keys.sort()).toEqual(['A', 'D']);
  });

  it("the test's own folder wins over a save folder the plan names", async () => {
    const ws = await home();
    callGeminiProxy.mockImplementation(async () => ({ text: JSON.stringify({ title: 'Q', items: [item(1)] }) }));
    const res = await run(ws, { recordPath: RECORD, topic: 'Mixtures', items: 1, column: 'ww1', title: 'Q', outputFolder: '1. Learning Materials/Learning Materials/Week 3' });
    expect(res.artifacts.find((a) => a.type === 'files').files.map((f) => f.path.split('/').slice(0, -1).join('/'))).toEqual(['4. Tests/Test Questions/Grade 7 Rizal - Q', '4. Tests/Answer Keys/Grade 7 Rizal - Q', '4. Tests/TOS/Grade 7 Rizal - Q', '4. Tests/Test BubbleSheets/Grade 7 Rizal - Q']);
  });

  it('the subject is in the name when the teacher has that section in two subjects', async () => {
    const ws = await home();
    ws.handle.saveVirtualFile('6. Score Sheets/Grade 7 - Rizal - Math.xlsx', await buildClassRecordWorkbook({
      meta: { subject: 'Math' }, weights: WEIGHT_PRESETS.scienceMath,
      hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] }, learners: LEARNERS, withLrn: true,
    }));
    ws.files = ws.handle.getFiles();
    callGeminiProxy.mockImplementation(async () => ({ text: JSON.stringify({ title: 'Quiz 1', items: [item(1)] }) }));
    const res = await run(ws, { recordPath: RECORD, topic: 'Mixtures', items: 1, column: 'ww1', title: 'Quiz 1' });
    expect(res.artifacts.find((a) => a.type === 'files').files.map((f) => f.path.split('/').slice(0, -1).join('/')))
      .toEqual(['4. Tests/Test Questions/Grade 7 Rizal - Science - Quiz 1', '4. Tests/Answer Keys/Grade 7 Rizal - Science - Quiz 1', '4. Tests/TOS/Grade 7 Rizal - Science - Quiz 1', '4. Tests/Test BubbleSheets/Grade 7 Rizal - Science - Quiz 1']);
    // The sheets carry the record's learners in its order (its sheet codes), never invented.
    const quiz = JSON.parse(new TextDecoder().decode(await readFileBytes(ws.handle, `4. Tests/Test BubbleSheets/Grade 7 Rizal - Science - Quiz 1/${QUIZ_FILE}`)));
    expect(quiz.learners.map((l) => l.name)).toEqual(LEARNERS.map((l) => l.name));
  });

  it('a class record with no learners yet is asked back; blank sheets only when the teacher says so', async () => {
    const ws = createVirtualWorkspace('KaTuro');
    ws.handle.katuroHome = true;
    const meta = { school: 'Rizal NHS', gradeSection: 'Grade 7 - Rizal', subject: 'Science', weights: 'core' };
    ws.handle.saveVirtualFile(RECORD, await fillClassRecord(await buildClassRecordTemplate(), { meta, learners: [] }));
    ws.files = ws.handle.getFiles();
    callGeminiProxy.mockImplementation(async () => ({ text: JSON.stringify({ title: 'Quiz 1', items: [item(1)] }) }));
    const asked = await run(ws, { recordPath: RECORD, topic: 'Mixtures', items: 1, column: 'Written Work 1', title: 'Quiz 1' });
    expect(asked.content).toMatch(/has no learners yet/);
    expect(asked.content).toMatch(/blank sheets/);
    expect(callGeminiProxy).not.toHaveBeenCalled();
    expect(ws.handle.getFiles().some((f) => f.path.startsWith('4. Tests/Test BubbleSheets/'))).toBe(false);
    const res = await run(ws, { recordPath: RECORD, topic: 'Mixtures', items: 1, column: 'Written Work 1', title: 'Quiz 1', blankSheets: 3 });
    expect(res.content, res.content).toMatch(/3 blank bubble sheets/);
    const quiz = JSON.parse(new TextDecoder().decode(await readFileBytes(ws.handle, `4. Tests/Test BubbleSheets/Grade 7 Rizal - Quiz 1/${QUIZ_FILE}`)));
    expect(quiz).toMatchObject({ learners: [], blanks: 3 });
  });

  it('outside the KaTuro folder the test goes in Bubble Quizzes', async () => {
    const record = await readFileBytes((await home()).handle, RECORD);
    const plain = createVirtualWorkspace('Plain'); // a folder with Records but no Lessons: not the KaTuro folder
    plain.handle.saveVirtualFile(RECORD, record);
    plain.files = plain.handle.getFiles();
    callGeminiProxy.mockImplementation(async () => ({ text: JSON.stringify({ title: 'Q', items: [item(1)] }) }));
    const res = await run(plain, { recordPath: RECORD, topic: 'Mixtures', items: 1, column: 'ww1', title: 'Q' });
    expect(res.artifacts.find((a) => a.type === 'files').files[0].path).toBe('Bubble Quizzes/Q - Grade 7 Rizal - Science/Q - Test.docx');
  });

  it('asks, never guesses: the class, the topic, the items, the column', async () => {
    const ws = await home();
    callGeminiProxy.mockImplementation(async () => { throw new Error('the AI should not be asked'); });
    expect((await run(ws, { topic: 'Mixtures', items: 10, column: 'ww1' })).content).toMatch(/Which class is this test for\? Your class records: Grade 7 - Rizal - Science/);
    clearAnswerMemory();
    expect((await run(ws, { recordPath: RECORD, items: 10, column: 'ww1' })).content).toMatch(/What topic or lesson/);
    clearAnswerMemory();
    expect((await run(ws, { recordPath: RECORD, topic: 'Mixtures', column: 'ww1' })).content).toMatch(/How many items/);
    clearAnswerMemory();
    expect((await run(ws, { recordPath: RECORD, topic: 'Mixtures', items: 10 })).content).toMatch(/Which column should this test's scores go to\?/);
    clearAnswerMemory();
    expect((await run(ws, { recordPath: RECORD, topic: 'Mixtures', items: 10, column: 'Quiz 3' })).content).toMatch(/I could not find "Quiz 3"/);
    expect(callGeminiProxy).not.toHaveBeenCalled();
  });
});
