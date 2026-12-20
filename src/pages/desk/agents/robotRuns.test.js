import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createVirtualWorkspace } from '../../../services/localFileSystem';
import { useDeskStore, workspaceIdOf } from '../../../store/deskStore';
import { LIBRARY_FILE } from '../../../services/desk/teaching/competencyLibrary';
import { edited, newPlan, nextWeek, planTasks, planTitle } from '../../../services/desk/teaching/planList';
import { forRecord, lessonChoices, lessonOf, missingInTest, nextTitle, testTasks } from '../../../services/desk/teaching/testList';
import { resolveRules } from '../../../services/desk/agents/agentRules';
import { runChatTurn } from '../runChatTurn';
import { lessonPlanRun, testRun } from './robotRuns';
import { buildClassRecordWorkbook } from '../../../services/desk/generators/xlsxWriters';
import { WEIGHT_PRESETS } from '../../../services/desk/depedGrading';

vi.mock('../runChatTurn', () => ({ runChatTurn: vi.fn() }));

const GUIDE = '1. Learning Materials/Competency library/Science 10.docx';
const RECORD = '6. Score Sheets/Grade 10 - Dao - Science.xlsx';
const entry = (week, text) => ({ id: text, subject: 'Science', grade: '10', term: 'Quarter 2', weeks: [week], code: '', text });
const s = () => useDeskStore.getState();
const user = { uid: 'u1' };
const cls = { gradeLevel: 'Grade 10', section: 'Dao', subject: 'Science' };
const columns = [{ key: 'ww1', name: 'Written Work 1', filled: 30 }, { key: 'ww2', name: 'Written Work 2', filled: 0 }, { key: 'ww3', name: 'Written Work 3', filled: 0 }, { key: 'pt1', name: 'Performance Task 1', filled: 0 }].map((c) => ({ ...c, id: c.key, sheet: '', hps: null }));
const record = { path: RECORD, cls, ready: true, columns };
let ws;
let wsId;

const plan = (id, week) => ({ ...newPlan([], [], { id, workspaceId: wsId }), subject: 'Science', grade: 'Grade 10', term: 'Quarter 2', week: String(week) });
const test = (id, more = {}) => ({ id, workspaceId: wsId, recordPath: RECORD, lesson: '', title: 'Quiz 1', column: 'ww2', columnLabel: 'Written Work 2', parts: resolveRules('test-maker'), status: '', note: '', files: [], ...more });
/** A pretend turn: saves the files its robots would. */
const pretend = (skip = []) => runChatTurn.mockImplementation(async ({ confirmedPlan }) => {
  const files = confirmedPlan.tasks.filter((t) => !skip.includes(t.tool)).map((t) => ({
    make_lesson_plan: `2. Lesson Plans/Science 10/Lesson Plan - Grade 10 - Science - ${t.args.term} Week ${t.args.week}.docx`,
    make_slides: '3. Slides/Science 10/Slides.pptx',
    make_test: `4. Tests/Test BubbleSheets/Grade 10 Dao - ${t.args.title}/${t.args.title} - Bubble Sheets.pdf`,
  }[t.tool]));
  for (const f of files) ws.handle.saveVirtualFile(f, new Uint8Array([1]));
  useDeskStore.setState({ workspace: { ...s().workspace, files: ws.handle.getFiles() } });
  return { status: 'done', content: 'ok', files };
});

const sheet = await buildClassRecordWorkbook({ meta: { subject: 'Science' }, weights: WEIGHT_PRESETS.scienceMath, hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] }, learners: [{ name: 'Dela Cruz, Juan P.', gender: 'M' }, { name: 'Santos, Maria L.', gender: 'F' }] });

beforeEach(() => {
  runChatTurn.mockReset();
  ws = createVirtualWorkspace('KaTuro');
  ws.handle.katuroHome = true;
  ws.handle.saveVirtualFile(GUIDE, new Uint8Array([1]));
  ws.handle.saveVirtualFile(RECORD, sheet);
  const f = ws.handle.findEntry(GUIDE);
  ws.handle.saveVirtualFile(LIBRARY_FILE, JSON.stringify({ kind: 'katuro-competencies', version: 1, files: { [GUIDE]: { mtime: f.lastModified || 0, size: f.size || 0, readId: 'r', status: 'confirmed', entries: [entry(8, 'Explain the uses of EM waves'), entry(10, 'Describe images in mirrors')] } } }));
  ws.files = ws.handle.getFiles();
  wsId = workspaceIdOf(ws);
  useDeskStore.setState({ workspace: ws, lessonPlans: [], testList: [], lessonPlanSlides: true, myClasses: [], messages: [], isGenerating: false });
});

describe('the lesson plan list', () => {
  it('each + is the next grade, then the next week; a lesson plan never names a section', () => {
    const classes = [{ id: 'a', subject: 'Science', grade: 'Grade 10', section: 'Dao', days: [1, 2, 3] }, { id: 'b', subject: 'Science', grade: 'Grade 10', section: 'Narra', days: [1] }, { id: 'c', subject: 'Science', grade: 'Grade 9', section: 'Rizal', days: [1] }];
    const one = edited(newPlan([], classes, { id: '1' }), { term: 'Quarter 2', week: '8' });
    expect([one.grade, one.sessions]).toEqual(['Grade 10', '3']);
    const two = newPlan([one], classes, { id: '2' });
    expect([two.grade, two.term, two.week]).toEqual(['Grade 9', 'Quarter 2', '8']);
    const three = newPlan([one, two], classes, { id: '3' });
    expect([three.grade, three.week]).toEqual(['Grade 9', '9']);
    expect(JSON.stringify([one, planTasks(one, [entry(8, 'x')], { classes })])).not.toMatch(/Dao|Narra|section/i);
    expect(nextWeek({ ...one, status: 'made' })).toMatchObject({ week: '9', status: '' });
  });

  it('makes every one not made yet, each with its slides; what cannot be made says why, in the chat too', async () => {
    pretend();
    useDeskStore.setState({ lessonPlans: [plan('a', 8), plan('b', 9), { ...plan('c', 10), status: 'made' }, { ...plan('z', 8), workspaceId: 'other' }] });
    const out = await lessonPlanRun.run({ user });
    expect(runChatTurn).toHaveBeenCalledTimes(1);
    expect(runChatTurn.mock.calls[0][0].confirmedPlan.tasks.map((t) => [t.tool, t.dependsOn])).toEqual([['make_lesson_plan', undefined], ['make_slides', ['plan']]]);
    expect(s().lessonPlans.map((p) => p.status)).toEqual(['made', 'needs', 'made', '']);
    expect(s().lessonPlans[1].note).toMatch(/no competency for this week/);
    expect(out).toMatchObject({ status: 'needs_info' });
    expect(s().messages.at(-1).content).toMatch(/Lesson Plan Maker:\*\* 1 of 2 lesson plans made/);
  });

  it('its weekly time goes on to the next week; slides that failed are told', async () => {
    pretend(['make_slides']);
    useDeskStore.setState({ lessonPlans: [{ ...plan('a', 9), status: 'made' }] });
    await lessonPlanRun.run({ user, weekly: true });
    expect(s().lessonPlans[0]).toMatchObject({ week: '10', status: 'made', note: expect.stringMatching(/slides could not be made/) });
  });

  it('made again without success: the files made before stay', async () => {
    runChatTurn.mockResolvedValue({ status: 'error', content: '', files: [], error: 'The AI is busy.' });
    useDeskStore.setState({ lessonPlans: [{ ...plan('a', 8), status: 'made', files: ['old.docx'] }, plan('b', 10)] });
    await lessonPlanRun.run({ ids: ['a', 'b'], user });
    expect(s().lessonPlans[0]).toMatchObject({ status: 'made', files: ['old.docx'], note: expect.stringMatching(/Not made again: The AI is busy/) });
    expect(s().lessonPlans[1].status).toBe('failed');
  });

  it('another folder opened while a chat request runs: nothing is made there', async () => {
    pretend();
    useDeskStore.setState({ lessonPlans: [plan('a', 8)], isGenerating: true });
    const run = lessonPlanRun.run({ user });
    useDeskStore.setState({ isGenerating: false });
    // The teacher asks something else while the list is read, then opens another folder before the answer is done.
    useDeskStore.setState({ isGenerating: true });
    await new Promise((r) => { setTimeout(r, 50); });
    const home = s().workspace;
    useDeskStore.setState({ workspace: createVirtualWorkspace('Other') });
    useDeskStore.setState({ isGenerating: false });
    expect((await run).content).toMatch(/Another folder was opened/);
    expect(runChatTurn).not.toHaveBeenCalled();
    useDeskStore.setState({ workspace: home });
    expect(s().lessonPlans[0].status).toBe('');
  });

  it('only for a signed-in teacher in the KaTuro folder; one run at a time', async () => {
    expect((await lessonPlanRun.run({})).content).toMatch(/Sign in/);
    pretend();
    useDeskStore.setState({ lessonPlans: [plan('a', 8)] });
    const first = lessonPlanRun.run({ user });
    expect((await lessonPlanRun.run({ user })).content).toMatch(/already working/);
    expect((await first).status).toBe('done');
  });
});

describe('the test list', () => {
  it('a section gives its subject, the next quiz and a free score column; the lesson plan stays for a section of the same grade', () => {
    const narra = { ...record, path: '6. Score Sheets/Grade 10 - Narra - Science.xlsx', cls: { ...cls, section: 'Narra' } };
    const grade9 = { ...narra, path: 'x', cls: { ...cls, gradeLevel: 'Grade 9' } };
    const all = [record, narra, grade9];
    const first = { ...test('t1'), ...forRecord(record, { ...test('t1'), recordPath: '' }, all) };
    expect(first).toMatchObject({ recordPath: RECORD, title: 'Quiz 1', column: 'ww2', columnLabel: 'Written Work 2' });
    expect(forRecord(record, test('t2'), all, { tests: [first] })).toMatchObject({ title: 'Quiz 2', column: 'ww3' });
    expect(forRecord(record, test('t2'), all, { usedColumns: { [RECORD]: ['ww2', 'ww3'] }, paths: ['4. Tests/Test BubbleSheets/Grade 10 Dao - Quiz 4/x.pdf', '4. Tests/Test BubbleSheets/Grade 10 Dao 2 - Quiz 9/x.pdf'] })).toMatchObject({ title: 'Quiz 5', column: '' });
    expect(forRecord(narra, { ...first, lesson: 'L' }, all).lesson).toBe('L');
    expect(forRecord(grade9, { ...first, lesson: 'L' }, all).lesson).toBe('');
    expect(nextTitle(null)).toBe('Quiz 1');
  });

  it('the lesson plans to choose from: the same grade and subject first, those not made yet, and no template or PDF copy', () => {
    const L = '2. Lesson Plans/Science 10/Lesson Plan - Grade 10 - Science - Quarter 2 Week';
    const files = [{ path: `${L} 7.docx`, lastModified: 1 }, { path: `${L} 8.docx`, lastModified: 2 }, { path: `${L} 8.pdf`, lastModified: 3 }, { path: '2. Lesson Plans/Math 9/DLL_Math_9_Week_1.docx' }, { path: '2. Lesson Plans/Lessonplan templates/DLL.docx' }];
    const out = lessonChoices(files, [plan('p9', 9), { ...plan('p8', 8), status: 'made' }, { ...plan('m', 1), subject: 'Math' }], cls);
    expect(out.mine.map((x) => x.value)).toEqual([`${L} 8.docx`, `${L} 7.docx`]);
    expect(out.others.map((x) => x.label)).toEqual(['DLL Math 9 Week 1']);
    expect(out.waiting).toEqual([{ value: 'plan:p9', label: planTitle(plan('p9', 9)) }]);
    expect(lessonOf({ lesson: 'gone.docx' }, files)).toMatchObject({ why: expect.stringMatching(/no longer in your folder/) });
  });

  it('says what is still missing', () => {
    expect(missingInTest(test('t', { recordPath: '' }))).toMatch(/section/);
    expect(missingInTest(test('t'))).toMatch(/lesson plan/);
    expect(missingInTest(test('t', { lesson: 'x', column: '' }))).toMatch(/scores/);
    expect(missingInTest(test('t', { lesson: 'x', parts: { mcItems: 0, essayItems: 3 } }))).toMatch(/at least one/);
    expect(missingInTest(test('t', { lesson: 'x', parts: { mcItems: 90, tfItems: 11 } }))).toMatch(/up to 100/);
    expect(missingInTest(test('t', { lesson: 'x' }), { ...record, ready: false, why: 'Two learners have one name.' })).toBe('Two learners have one name.');
    expect(missingInTest(test('t', { lesson: 'x' }), record)).toBe('');
    // A highest score typed ahead is fine while its column is empty; with scores under it, it is not.
    const outOf10 = (filled) => ({ ...record, columns: [{ id: 'Term 2!ww2', key: 'ww2', sheet: 'Term 2', name: 'Written Work 2', hps: 10, filled }] });
    const there = test('t', { lesson: 'x', column: 'Term 2!ww2' });
    expect(missingInTest(there, outOf10(0))).toBe('');
    expect(missingInTest(there, outOf10(2))).toMatch(/Written Work 2 \(Term 2\) already has scores out of 10, but this test has 20 items/);
    expect(missingInTest(test('t', { lesson: 'x', column: 'ww9' }), record)).toMatch(/no longer in the score sheet/);
  });

  it('the chosen lesson plan is the one the test is made from, whatever its title says', () => {
    const [job] = testTasks(test('t', { title: 'Week 5 Quiz' }), 'L.docx', cls);
    expect(job.label).toBe('Test for Grade 10 Dao, Science');
    expect(job.args).toMatchObject({ recordPath: RECORD, lessonPath: 'L.docx', title: 'Week 5 Quiz', column: 'Written Work 2', items: 20, choices: 4 });
  });

  it('a test on a lesson plan still being made waits for it, then follows its file', async () => {
    pretend();
    useDeskStore.setState({ lessonPlans: [plan('a', 8)], testList: [test('t1', { lesson: 'plan:a' })] });
    const plans = lessonPlanRun.run({ user });
    const tests = testRun.run({ user });
    expect(s().testList[0].status).toBe('queued');
    await plans;
    expect((await tests).status).toBe('done');
    expect(runChatTurn.mock.calls[1][0].confirmedPlan.tasks[0].args.lessonPath).toBe('2. Lesson Plans/Science 10/Lesson Plan - Grade 10 - Science - Quarter 2 Week 8.docx');
    expect(s().testList[0]).toMatchObject({ status: 'made', files: [expect.stringContaining('Test BubbleSheets')] });
    // It stays on that file when the list goes on to the next week.
    expect(s().testList[0].lesson).toMatch(/Quarter 2 Week 8\.docx$/);
  });

  it('its lesson plan not made, or its score sheet gone: told, and no AI is asked', async () => {
    useDeskStore.setState({ lessonPlans: [plan('a', 8)], testList: [test('t1', { lesson: 'plan:a' }), test('t2', { lesson: 'x', recordPath: '6. Score Sheets/gone.xlsx' })] });
    await testRun.run({ user });
    expect(s().testList.map((t) => [t.status, /not made yet|no longer in 6/.test(t.note)])).toEqual([['needs', true], ['needs', true]]);
    expect(runChatTurn).not.toHaveBeenCalled();
  });
});
