/** A multigrade class (Grade 5 and 6 together): one lesson plan with the competencies of each grade, from each grade's own guide. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createVirtualWorkspace, readFileBytes } from '../../localFileSystem';
import { callGeminiProxy } from '../../geminiConfig';
import { runDeskAgentTurn } from '../agent/deskAgent';
import { shareOut } from '../agent/lessonPlanTools';
import { buildDocx } from '../generators/docxFromSpec';
import { readDocument } from '../readers/index';
import { applyAgentRules, classOf, folderInUse } from '../agents/agentRules';
import { lessonFromParsed, lessonOfGrade, skillLabel } from '../agents/lessonHandoff';
import { LIBRARY_FILE } from './competencyLibrary';
import { folderClass, gradeLabel, gradesOf } from './learningAreas';
import { classProblems, className } from './teachingDay';
import { classPlan, guideOf, paceFor, pickKey, planWeek, weekJob } from './weekPlans';

vi.mock('../../geminiConfig', () => ({ callGeminiProxy: vi.fn() }));

const all = [1, 2, 3, 4, 5];
const MG = { id: 'mg', subject: 'Science', grade: 'Grade 5 and 6', section: 'Rizal', days: all, start: '07:30', end: '08:20' };
const MON = '2026-07-13';
const GUIDE = '1. Learning Materials/Competency library/Guides.docx';
const entry = (grade, weeks, text, more = {}) => ({ id: text, subject: 'Science', grade, term: 'Term 1', weeks, code: '', text, ...more });
const FIVE = entry('5', [5], 'Describe how the planets move around the sun', { code: 'S5ES-Ia-1' });
const SIX = entry('6', [5], 'Describe the parts of the circulatory system');
const libOf = (entries, mtime = 1, size = 1) => ({ kind: 'katuro-competencies', version: 1, files: { [GUIDE]: { mtime, size, readId: 'r', status: 'confirmed', entries } } });
const files = [{ path: GUIDE, lastModified: 1, size: 1 }];
const ctx = (entries, more = {}) => ({ lib: libOf(entries), files, log: {}, sequences: {}, classPace: {}, prepared: {}, ...more });

describe('the rules', () => {
  it('the class, its folder and its names', () => {
    expect([gradesOf('Grade 5 and 6'), gradesOf('Grade 4, 5 and 6'), gradesOf('6 & 5'), gradesOf('Grade 7'), gradesOf('Grade 7 and 8'), gradesOf('Grade 1 to 6')]).toEqual([['5', '6'], ['4', '5', '6'], ['5', '6'], ['7'], [], []]);
    expect([gradeLabel(['6', '5']), gradeLabel('4, 5 and 6'), gradeLabel('7')]).toEqual(['Grade 5 and 6', 'Grade 4, 5 and 6', 'Grade 7']);
    expect(classProblems(MG)).toEqual([]);
    expect(className(MG)).toBe('Science 5 and 6 – Rizal');
    expect([folderClass('Science 5 and 6'), folderClass('Science 4, 5 and 6'), folderClass('Practical Research 1 11')]).toEqual([{ subject: 'science', grade: '5+6' }, { subject: 'science', grade: '4+5+6' }, { subject: 'practical research 1', grade: '11' }]);
    expect(folderInUse('2. Lesson Plans', 'Science 5 and 6', [{ path: '2. Lesson Plans/Science 6/a.docx' }, { path: '2. Lesson Plans/Science 5/a.docx' }])).toBe('Science 5 and 6');
    expect(classOf({ subject: 'Science', gradeLevel: 'Grade 5 and 6' }, [MG])).toEqual({ subject: 'Science', grade: '5 and 6', id: 'mg' });
    // One grade of it finds its lessons; a class of that grade alone comes first.
    expect(applyAgentRules('make_slides', { topic: 'x', subject: 'Science', gradeLevel: 'Grade 6' }, { classes: [MG], home: true }).findLessonIn).toBe('2. Lesson Plans/Science 5 and 6');
    expect(classOf({ subject: 'Science', gradeLevel: '6' }, [MG, { ...MG, id: 'six', grade: 'Grade 6' }])).toMatchObject({ grade: '6', id: 'six' });
  });

  it('one plan with every grade\'s competencies; while a grade has none, nothing is planned and it says which', () => {
    const p = classPlan(MG, MON, ctx([FIVE, SIX]));
    expect([p.status, p.term, p.week, p.items.map((c) => [c.forGrade, c.text])]).toEqual(['plan', 'Term 1', 5, [['5', FIVE.text], ['6', SIX.text]]]);
    expect(classPlan(MG, MON, ctx([FIVE]))).toMatchObject({ status: 'no_guide', forGrade: 'Grade 6' });
    expect(classPlan(MG, MON, ctx([FIVE, entry('6', [4], 'Name the parts of the heart')]))).toMatchObject({ status: 'past', forGrade: 'Grade 6' });
    expect(guideOf(libOf([FIVE]), MG, files, MON)).toEqual({ status: 'none', forGrade: 'Grade 6' });
    expect(guideOf(libOf([FIVE, SIX]), MG, files, MON)).toEqual({ status: 'ready', count: 2 });
    const job = weekJob(planWeek([MG, { ...MG, id: 'six', grade: 'Grade 6', section: 'Luna' }], MON, ctx([FIVE, SIX]))[0]);
    expect(job.args).toMatchObject({ gradeLevel: 'Grade 5 and 6', competencies: [`${FIVE.text} (S5ES-Ia-1) (Grade 5)`, `${SIX.text} (Grade 6)`] });
  });

  it('chosen competencies are kept for their grade; the teacher\'s own list is shared out by grade', () => {
    const other = entry('6', [6], 'Explain how the heart pumps blood');
    const lib = [FIVE, SIX, other];
    const classPace = { mg: { for: paceFor(MG), picks: { [pickKey(MON, MG, 'Grade 6')]: [other.text] } } };
    expect(classPlan(MG, MON, ctx(lib, { classPace }))).toMatchObject({ status: 'plan', from: 'pick', items: [{ text: FIVE.text }, { text: other.text, forGrade: '6' }] });
    const list = (texts) => ({ sequences: { mg: { startDate: MON, startIndex: 0, startSession: 0, items: texts.map((text) => ({ text, sessions: 1 })) } } });
    expect(classPlan(MG, MON, ctx(lib, list([other.text])))).toMatchObject({ status: 'plan', from: 'list', items: [{ text: FIVE.text }, { text: other.text }] });
    expect(classPlan(MG, MON, ctx(lib, list([other.text, 'Nothing of any guide'])))).toMatchObject({ status: 'choose', why: 'own_list' });
  });

  it('every session has every grade; a test of one grade takes that grade\'s competencies only', () => {
    const items = [{ text: 'a', forGrade: '5' }, { text: 'b', forGrade: '5' }, { text: 'c', forGrade: '6' }];
    expect(shareOut(items, [{ competency: 'C1, C3' }, { competency: 'C2' }, { competency: 'C2' }]).map((s) => s.map((c) => c.text).join(''))).toEqual(['ac', 'bc', 'bc']);
    const long = `${'Explain the very long competency of this grade '.repeat(4)}(S5ES-Ia-1) (Grade 5)`;
    expect(skillLabel(long)).toMatch(/ \(Grade 5\)$/);
    expect(skillLabel(long).length).toBeLessThanOrEqual(120);
    const lesson = { title: 'x', competencies: ['Describe planets (Grade 5)', 'Describe blood (Grade 6)'], objectives: ['Grade 5: Draw planets', 'Grade 6: Draw a heart'] };
    expect(lessonOfGrade(lesson, 'Grade 5')).toMatchObject({ only: 'Grade 5', competencies: ['Describe planets (Grade 5)'], objectives: ['Grade 5: Draw planets'] });
    expect(lessonOfGrade(lesson, 'Grade 7')).toBe(lesson);
  });
});

describe('the file', () => {
  const TEMPLATE = '2. Lesson Plans/Lessonplan templates/Ours.docx';
  const FILE = '2. Lesson Plans/Science 5 and 6/Lesson Plan - Grade 5 and 6 Rizal - Science - Term 1 Week 5.docx';
  let ws;
  beforeEach(async () => {
    callGeminiProxy.mockReset();
    ws = createVirtualWorkspace('KaTuro');
    ws.handle.katuroHome = true;
    ws.handle.saveVirtualFile(GUIDE, new Uint8Array([1]));
    ws.handle.saveVirtualFile(TEMPLATE, await buildDocx({ title: 'LESSON PLAN', blocks: [{ type: 'table', columns: ['Part', 'Content'], rows: [['Learning Competency', 'Old competency (S8ES-IIa-15)'], ['Objectives', 'Old objective']] }] }));
    const f = ws.handle.findEntry(GUIDE);
    ws.handle.saveVirtualFile(LIBRARY_FILE, JSON.stringify(libOf([FIVE, SIX], f.lastModified || 0, f.size || 0)));
    ws.files = ws.handle.getFiles();
  });
  const run = (args) => runDeskAgentTurn({
    prompt: 'lesson plan', workspace: ws, user: { uid: 'u1' }, profile: { fullName: 'Ana Reyes', school: 'Rizal ES' }, ruleCards: [], autoApprove: true,
    confirmedPlan: { reply: '', tasks: [{ id: 't1', tool: 'make_lesson_plan', label: 'Lesson plan', args: { subject: 'Science', gradeLevel: 'Grade 5 and 6', section: 'Rizal', term: 'Term 1', week: 5, sessions: 2, ...args } }] },
  });
  const read = async () => readDocument({ bytes: await readFileBytes(ws.handle, FILE), name: 'x.docx' });
  const session = { competency: 'C1', objective: 'Grade 5: Draw planets.\nGrade 6: Draw a heart.', prelesson: 'Sing.', flow: '1. Meet.', resources: 'Paper', integration: 'N/A', formativeAssessment: 'Exit ticket.', extendedLearning: 'Ask.' };

  it('ILAW: both grades in every session, labelled; the slides and the tests read them back', async () => {
    callGeminiProxy.mockResolvedValue({ text: JSON.stringify({ lessonName: 'Planets and Blood', sessions: [session, session] }), finishReason: 'STOP' });
    await run({});
    expect(JSON.stringify(callGeminiProxy.mock.calls[0])).toMatch(/C2 \(Grade 6\): Describe the parts[^]*MULTIGRADE class: Grade 5 and 6/);
    const doc = await read();
    const row = doc.tables.flatMap((t) => t.rows ?? t).find((r) => /Learning Competency/.test(r[0]));
    for (const cell of row.slice(1)) expect(cell).toMatch(/planets move around the sun \(S5ES-Ia-1\) \(Grade 5\)[^]*circulatory system \(Grade 6\)/);
    expect(lessonFromParsed(doc).competencies).toEqual([`${FIVE.text} (Grade 5)`, `${SIX.text} (Grade 6)`]);
  });

  it('the teacher\'s template: the same, in its own place', async () => {
    callGeminiProxy.mockResolvedValue({ text: JSON.stringify({ ops: [{ id: 't0.r1.c1', text: '{{COMPETENCIES}}' }, { id: 't0.r2.c1', text: 'Grade 5: Draw planets.' }] }), finishReason: 'STOP' });
    const out = await run({ templatePath: TEMPLATE });
    expect(out.content).toMatch(/a copy of your template/);
    const { text } = await read();
    expect(text).toContain(`${FIVE.text} (S5ES-Ia-1) (Grade 5)`);
    expect(text).toContain(`${SIX.text} (Grade 6)`);
    expect(text).not.toContain('Old competency');
  });

  it('a grade with no guide: named, the AI is not asked, nothing is saved', async () => {
    const f = ws.handle.findEntry(GUIDE);
    ws.handle.saveVirtualFile(LIBRARY_FILE, JSON.stringify(libOf([FIVE], f.lastModified || 0, f.size || 0)));
    const out = await run({});
    expect(out.content).toMatch(/Science 6/);
    expect(callGeminiProxy).not.toHaveBeenCalled();
    expect(ws.handle.findEntry(FILE)).toBeFalsy();
  });
});
