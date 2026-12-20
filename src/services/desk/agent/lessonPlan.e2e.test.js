/**
 * Phase 8: the Lesson Plan Maker's week lesson plan (lessonPlanTools.js): confirmed competencies from the
 * Competency library, ILAW or a copy of the teacher's template, About you and the e-signature.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { callGeminiProxy } from '../../geminiConfig';
import { runDeskAgentTurn, clearAnswerMemory } from './deskAgent';
import { resetTaskActionSupport } from './llm';
import { useDeskStore } from '../../../store/deskStore';
import { createVirtualWorkspace, readFileBytes } from '../../localFileSystem';
import { Document, Packer, Paragraph } from 'docx';
import { buildDocx } from '../generators/docxFromSpec';
import { buildClassRecordWorkbook } from '../generators/xlsxWriters';
import { buildMap } from '../docmap/index';
import { readDocument } from '../readers/index';
import { lessonFromParsed, lessonSkills } from '../agents/lessonHandoff';
import { applyAgentRules, latestLessonPath, rulesBrief } from '../agents/agentRules';
import { LIBRARY_FILE, confirmFile } from '../teaching/competencyLibrary';
import { missingDetails } from './requiredDetails';
import { shareOut } from './lessonPlanTools';

vi.mock('../../geminiConfig', () => ({ callGeminiProxy: vi.fn() }));

const SIG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAYAAAB/qH1jAAAAEUlEQVR42mNkYPhfz4AGGIEAHnUCAcJGgKUAAAAASUVORK5CYII=';
const BOW = '1. Learning Materials/Competency library/BOW Science Grade 7.docx';
const TEMPLATE = '2. Lesson Plans/Lessonplan templates/School format.docx';
const SATURATED = 'Investigate properties of unsaturated or saturated solutions';
const EXPRESS = 'Express concentrations of solutions quantitatively';
const ILAW = '2. Lesson Plans/Science 7/Lesson Plan - Grade 7 Rizal - Science - Quarter 1 Week 3.docx';
const ARGS = { subject: 'Science', gradeLevel: 'Grade 7', section: 'Rizal', term: 'Quarter 1', week: 3, sessions: 2 };
const profile = { fullName: 'Ana Reyes', designation: 'Teacher III', school: 'Rizal NHS', division: 'Laguna' };

async function home({ confirmed = true, weeks = true, guide = true } = {}) {
  const ws = createVirtualWorkspace('KaTuro');
  ws.handle.katuroHome = true;
  if (guide) {
    ws.handle.saveVirtualFile(BOW, await buildDocx({
      title: 'Budget of Work',
      blocks: [{ type: 'table', columns: ['Quarter', ...(weeks ? ['Week'] : []), 'Learning Competencies', 'Code'], rows: [
        ['Quarter 1', 'Week 3', SATURATED, weeks ? 'S7MT-Ic-2' : ''], ['', '', EXPRESS, weeks ? 'S7MT-Id-3' : ''], ['', 'Week 4', 'Distinguish mixtures from substances', weeks ? 'S7MT-Ie-4' : ''],
      ].map((r) => (weeks ? r : [r[0], r[2], r[3]])) }],
    }));
  }
  ws.handle.saveVirtualFile(TEMPLATE, await buildDocx({
    title: 'RIZAL NHS LESSON PLAN',
    blocks: [{ type: 'table', columns: ['Part', 'Content'], rows: [['Learning Competency', 'Old competency (S8ES-IIa-15)'], ['Objectives', 'Old objective'], ['Activity', 'Old activity']] }, { type: 'paragraph', text: 'Prepared by:' }, { type: 'paragraph', text: 'NAME OF TEACHER' }],
  }));
  ws.files = ws.handle.getFiles();
  if (guide && confirmed) {
    callGeminiProxy.mockRejectedValue(new Error('no AI needed to read this guide'));
    await run(ws, ARGS); // reads the guide, and stops: nothing is confirmed yet
    const lib = JSON.parse(await textOf(ws, LIBRARY_FILE));
    ws.handle.saveVirtualFile(LIBRARY_FILE, JSON.stringify(confirmFile(lib, BOW)));
    ws.files = ws.handle.getFiles();
    callGeminiProxy.mockReset();
  }
  return ws;
}
const textOf = async (ws, p) => new TextDecoder().decode(await readFileBytes(ws.handle, p));
const read = async (ws, p) => readDocument({ bytes: await readFileBytes(ws.handle, p), name: p.split('/').pop() });
const run = (workspace, args, extra = {}) => runDeskAgentTurn({
  prompt: 'do it', workspace, user: { uid: 'u1' }, profile, autoApprove: true, eSignature: SIG,
  confirmedPlan: { reply: '', tasks: [{ id: 't1', tool: 'make_lesson_plan', args, label: 'Lesson plan' }, ...(extra.tasks || [])] },
});
const answer = (json) => ({ text: JSON.stringify(json), finishReason: 'STOP' });
const session = (n, more = {}) => ({ competency: `C${n}`, objective: `Explain idea ${n}`, prelesson: 'Review.', flow: '1. Meeting Time 1: Ask.\n2. Work Period 1: Try.', resources: 'Salt, water', integration: 'N/A', formativeAssessment: 'Exit ticket.', extendedLearning: 'Observe at home.', ...more });
const promptOf = (call) => JSON.stringify(call[0]);

beforeEach(() => {
  useDeskStore.setState({ agentRules: {}, myClasses: [] });
  resetTaskActionSupport();
  clearAnswerMemory();
  callGeminiProxy.mockReset();
});

describe('ILAW (the default)', () => {
  it('the week\'s confirmed competencies word for word, About you and the e-signature; invented codes are taken out', async () => {
    const ws = await home();
    callGeminiProxy.mockResolvedValue(answer({ lessonName: 'Solutions', sessions: [session(1), session(2, { flow: 'Use the chart (S7MT-Iz-99).' })] }));
    const out = await run(ws, ARGS);
    expect(out.createdFiles.map((f) => f.path)).toEqual([ILAW]);
    expect(out.content).toMatch(/2 confirmed competencies/);
    const doc = await read(ws, ILAW);
    for (const t of [`${SATURATED} (S7MT-Ic-2)`, `${EXPRESS} (S7MT-Id-3)`, 'Intentions', 'Learning Experience', 'Assessment', 'Ways Forward', 'RIZAL NHS', 'BOW Science Grade 7.docx']) expect(doc.text).toContain(t);
    expect(doc.text).toMatch(/Prepared by:[\s\S]*Ana Reyes[\s\S]*Teacher III/i);
    expect(doc.text).not.toContain('S7MT-Iz-99');
    expect(doc.text).not.toContain('Distinguish mixtures');
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(await readFileBytes(ws.handle, ILAW));
    expect(zip.file('word/media/kt_signature.png')).toBeTruthy();
    // A test made from it later takes its skills from it, exactly.
    expect(lessonSkills(lessonFromParsed(doc))).toEqual([SATURATED, EXPRESS]);
    expect(latestLessonPath([ILAW], '2. Lesson Plans/Science 7')).toBe(ILAW);
  });

  it('more competencies than sessions: none is left out, and the file still gives them all as skills', async () => {
    const ws = await home();
    callGeminiProxy.mockResolvedValue(answer({ lessonName: 'Solutions', sessions: [session(1)] }));
    await run(ws, { ...ARGS, sessions: 1 });
    expect(lessonSkills(lessonFromParsed(await read(ws, ILAW)))).toEqual([SATURATED, EXPRESS]);
    expect(shareOut(['a', 'b', 'c'], [{ competency: 'C9' }, { competency: 'C3' }])).toEqual([['a', 'b'], ['c']]);
  });

  it('the robot after it gets the same competencies in one request', async () => {
    const ws = await home();
    callGeminiProxy.mockImplementation(async (req) => (/ILAW lesson plan/.test(JSON.stringify(req))
      ? answer({ lessonName: 'Solutions', sessions: [session(1), session(2)] })
      : answer({ title: 'Solutions', slides: [{ title: 'Solutions', bullets: ['Salt water'] }] })));
    await run(ws, ARGS, { tasks: [{ id: 't2', tool: 'make_slides', args: { topic: '' }, dependsOn: ['t1'], label: 'Slides' }] });
    const slides = callGeminiProxy.mock.calls.map(promptOf).find((p) => /This follows the lesson plan/.test(p));
    expect(slides).toContain(`Learning competencies: ${SATURATED}; ${EXPRESS}.`);
  });
});

describe('the teacher\'s own template', () => {
  it('is copied, never changed; the app puts the exact competencies where the AI marks the place', async () => {
    const ws = await home();
    const before = await readFileBytes(ws.handle, TEMPLATE);
    const names = (await buildMap(before, 'x.docx')).blocks.filter((b) => /NAME OF TEACHER/.test(b.text)).map((b) => b.id);
    callGeminiProxy
      .mockResolvedValueOnce(answer({ title: 'x', ops: [{ id: 't0.r1.c1', text: 'Study solutions (S7MT-Ib-7) {{COMPETENCIES}}' }, { id: 't0.r2.c1', text: 'Explain saturation (S7MT-Ib-7)' }, { id: 't0.r3.c1', text: 'Stir salt in water' }, ...names.map((id) => ({ id, text: 'Ana Reyes' }))] }));
    const out = await run(ws, { ...ARGS, templatePath: TEMPLATE });
    expect(out.createdFiles.map((f) => f.path)).toEqual([ILAW]);
    expect(callGeminiProxy).toHaveBeenCalledTimes(1);
    expect(promptOf(callGeminiProxy.mock.calls[0])).toContain('Rizal NHS');
    const doc = await read(ws, ILAW);
    expect(doc.text).toContain(`${SATURATED} (S7MT-Ic-2)`);
    expect(doc.text).toContain(`${EXPRESS} (S7MT-Id-3)`);
    expect(doc.text).toContain('Learning Competency');
    expect(doc.text).not.toMatch(/Study solutions|S7MT-Ib-7|Old competency|S8ES-IIa-15/);
    expect(lessonSkills(lessonFromParsed(doc))).toEqual([SATURATED, EXPRESS]);
    expect(await readFileBytes(ws.handle, TEMPLATE)).toEqual(before);
  });

  it('the competency row is the app\'s: an invented one and the template\'s old text never stay', async () => {
    const ws = await home();
    ws.handle.saveVirtualFile(TEMPLATE, await buildDocx({ title: 'DAILY LESSON LOG', blocks: [{ type: 'table', columns: ['', 'Day 1', 'Day 2', 'Day 3', 'Day 4'], rows: [
      ['C. Learning Competencies', 'Old one', 'Old two', 'Old three', 'Old four'], ['Procedures', 'p', 'p', 'p', 'p'],
    ] }] }));
    ws.files = ws.handle.getFiles();
    callGeminiProxy.mockResolvedValue(answer({ ops: [{ id: 't0.r1.c1', text: '{{C2}}' }, { id: 't0.r1.c2', text: 'Compare acids and bases in the kitchen' }, { id: 't0.r2.c1', text: 'Stir' }] }));
    await run(ws, { ...ARGS, sessions: 3, templatePath: TEMPLATE });
    const row = (await read(ws, ILAW)).tables[0].rows ?? (await read(ws, ILAW)).tables[0];
    expect(row[1]).toEqual(['C. Learning Competencies', `${EXPRESS} (S7MT-Id-3)`, `${SATURATED} (S7MT-Ic-2)`, `${EXPRESS} (S7MT-Id-3)`, '']);
    expect(callGeminiProxy).toHaveBeenCalledTimes(1);
  });

  it('a template with no such label: the teacher is asked to add it, the AI is not asked, and nothing is saved', async () => {
    const ws = await home();
    ws.handle.saveVirtualFile(TEMPLATE, await buildDocx({ title: 'PLAN', blocks: [{ type: 'table', columns: ['Part', 'Content'], rows: [['Target', 'Old'], ['Objectives', 'Old objective']] }] }));
    ws.files = ws.handle.getFiles();
    const out = await run(ws, { ...ARGS, templatePath: TEMPLATE });
    expect(out.createdFiles).toEqual([]);
    expect(out.content).toMatch(/School format\.docx has no "Learning Competency" label[\s\S]*Add a line "Learning Competency:"/);
    expect(callGeminiProxy).not.toHaveBeenCalled();
  });

  it('a heading the AI took out: it is asked once more, told which; still gone: the teacher is told', async () => {
    const ws = await home();
    const without = answer({ ops: [{ id: 't0.r2', remove: true }, { id: 't0.r3.c1', text: 'Stir' }] });
    callGeminiProxy.mockResolvedValueOnce(without).mockResolvedValueOnce(answer({ ops: [{ id: 't0.r2.c1', text: 'New objective' }] }));
    const good = await run(ws, { ...ARGS, templatePath: TEMPLATE });
    expect(callGeminiProxy).toHaveBeenCalledTimes(2);
    expect(promptOf(callGeminiProxy.mock.calls[1])).toMatch(/took out or renamed these headings or labels of the template: .{0,3}Objectives/);
    expect((await read(ws, ILAW)).text).toContain('New objective');
    expect(good.content).not.toMatch(/missing or worded differently/);
    callGeminiProxy.mockResolvedValue(without);
    const bad = await run(ws, { ...ARGS, week: 4, templatePath: TEMPLATE });
    expect(callGeminiProxy).toHaveBeenCalledTimes(4);
    expect(bad.content).toMatch(/headings of your template are missing or worded differently in the new file: "Objectives"/);
  });

  it('a learner named in a heading the AI took out is never sent, also when it is asked once more', async () => {
    const ws = await home();
    ws.handle.saveVirtualFile(TEMPLATE, await buildDocx({ title: 'PLAN', blocks: [
      { type: 'table', columns: ['Part', 'Content'], rows: [['Learning Competency', 'Old one'], ['Follow-up of Dela Cruz, Juan Miguel:', 'Reading']] },
      { type: 'table', columns: ['No.', 'Name of Learner', 'LRN', 'Score'], rows: [['1', 'Dela Cruz, Juan Miguel', '123456789012', '9'], ['2', 'Santos, Maria Clara', '123456789013', '7'], ['3', 'Reyes, Pedro Jose', '123456789014', '8']] },
    ] }));
    ws.files = ws.handle.getFiles();
    callGeminiProxy.mockResolvedValue(answer({ ops: [{ id: 't0.r2', remove: true }] }));
    await run(ws, { ...ARGS, templatePath: TEMPLATE });
    expect(callGeminiProxy).toHaveBeenCalledTimes(2);
    const again = promptOf(callGeminiProxy.mock.calls[1]);
    expect(again).toMatch(/took out or renamed these headings[^.]*Follow-up of LearnerQX\d{3}/);
    expect(again).not.toMatch(/Juan Miguel/);
  });

  it('the learners of the class records are hidden in the sources, the instructions and their file names', async () => {
    const ws = await home();
    const notes = '1. Learning Materials/Notes on Juan Dela Cruz.docx';
    ws.handle.saveVirtualFile('6. Score Sheets/Grade 7 - Rizal - Science.xlsx', await buildClassRecordWorkbook({
      meta: { subject: 'Science' }, weights: { ww: 0.4, pt: 0.4, qa: 0.2 }, hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] }, withLrn: true,
      learners: [{ name: 'Dela Cruz, Juan P.', lrn: '136512340001', gender: 'M' }, { name: 'Santos, Maria L.', lrn: '136512340003', gender: 'F' }],
    }));
    ws.handle.saveVirtualFile(notes, await buildDocx({ title: 'Notes', blocks: [{ type: 'paragraph', text: 'JUAN DELA CRUZ (136512340001) and Maria Santos work with salt.' }] }));
    ws.files = ws.handle.getFiles();
    for (const more of [{}, { templatePath: TEMPLATE }]) {
      callGeminiProxy.mockReset();
      callGeminiProxy.mockResolvedValue(answer({ lessonName: 'Salt', sessions: [session(1), session(2)], ops: [{ id: 't0.r2.c1', text: 'New' }] }));
      await run(ws, { ...ARGS, ...more, sourcePaths: [notes], instructions: 'Help Santos, Maria L.' });
      const sent = promptOf(callGeminiProxy.mock.calls[0]);
      expect(sent).toContain('work with salt');
      expect(sent).not.toMatch(/dela cruz|maria|136512/i);
    }
  });

  it('a line that may be an old competency stays as it is, and the teacher is told', async () => {
    const ws = await home();
    const maybe = 'Explain how salt dissolves';
    ws.handle.saveVirtualFile(TEMPLATE, new Uint8Array(await Packer.toBuffer(new Document({ sections: [{ children: ['Learning Competency: Old one', '', maybe, 'Motivation', 'Show a glass'].map((x) => new Paragraph(x)) }] }))));
    ws.files = ws.handle.getFiles();
    const { blocks } = await buildMap(await readFileBytes(ws.handle, TEMPLATE), 'x.docx');
    const id = (t) => blocks.find((b) => b.text === t).id;
    callGeminiProxy.mockResolvedValue(answer({ ops: [{ id: id(maybe), text: 'An invented one' }, { id: id('Show a glass'), text: 'Show salt water' }] }));
    const out = await run(ws, { ...ARGS, templatePath: TEMPLATE });
    const { text } = await read(ws, ILAW);
    for (const t of [SATURATED, EXPRESS, maybe, 'Motivation', 'Show salt water']) expect(text).toContain(t);
    expect(text).not.toMatch(/Old one|invented/);
    expect(out.content).toContain(`**Please check:** I left this line of your template as it is, because I am not sure it is an old competency: "${maybe}"`);
    expect(out.content).toContain('I replaced this old text of your template with the new competencies: "Old one".');
  });

  it('the robot\'s chosen template and My classes fill what is left out; ILAW by name wins', () => {
    const env = { stored: { 'lesson-plan': { values: { template: TEMPLATE } } }, classes: [{ id: 'a', subject: 'Science', grade: 'Grade 7', section: 'Rizal', days: [1, 2, 4] }], home: true };
    const { args, materials } = applyAgentRules('make_lesson_plan', { subject: 'Science', gradeLevel: '7' }, env);
    expect(args).toMatchObject({ templatePath: TEMPLATE, sessions: 3, materialsFolder: '1. Learning Materials/Learning Materials/Science 7/Materials' });
    expect([args.section, args.formats]).toEqual([undefined, undefined]); // one lesson plan for every section
    expect(args.instructions).toMatch(/The template decides everything/);
    expect(materials).toBeUndefined();
    expect(applyAgentRules('make_lesson_plan', { subject: 'Science', gradeLevel: '7', format: 'ilaw' }, env).args.templatePath).toBeUndefined();
    expect(rulesBrief({}, {})).toMatch(/make_lesson_plan, never write_document or use_template; leave its template out \(it uses ILAW\)/);
  });
});

describe('never invented', () => {
  it('no guide: it stops, says what to add and where, and asks the AI for nothing', async () => {
    const ws = await home({ guide: false });
    const out = await run(ws, ARGS);
    expect(out.content).toMatch(/Add the curriculum guide or Budget of Work for Science 7 to 1\. Learning Materials › Competency library/);
    expect(out.content).toMatch(/Read a file/);
    expect(out.createdFiles).toEqual([]);
    expect(callGeminiProxy).not.toHaveBeenCalled();
  });

  it('a guide that is there but not confirmed is read for the review, and not used', async () => {
    const ws = await home({ confirmed: false });
    const out = await run(ws, ARGS);
    expect(out.content).toMatch(/no confirmed competencies for Science 7 yet\. I read BOW Science Grade 7\.docx/);
    expect(JSON.parse(await textOf(ws, LIBRARY_FILE)).files[BOW]).toMatchObject({ status: 'review', how: 'code' });
    expect(out.createdFiles).toEqual([]);
    expect(callGeminiProxy).not.toHaveBeenCalled();
  });

  it('a guide with no weeks: the term\'s list in order; the teacher\'s numbers choose', async () => {
    const ws = await home({ weeks: false });
    const asked = await run(ws, ARGS);
    expect(asked.content).toMatch(new RegExp(`does not say which competencies are for Week 3[\\s\\S]*1\\. ${SATURATED}\\s+2\\. ${EXPRESS}\\s+3\\. Distinguish`));
    expect(asked.createdFiles).toEqual([]);
    callGeminiProxy.mockResolvedValue(answer({ lessonName: 'S', sessions: [session(1), session(1)] }));
    await run(ws, { ...ARGS, competencies: ['2'] });
    expect(lessonSkills(lessonFromParsed(await read(ws, ILAW)))).toEqual([EXPRESS]);
  });

  it('another term or week is never used instead', async () => {
    const ws = await home();
    expect((await run(ws, { ...ARGS, term: 'Term 1' })).content).toMatch(/has Science 7 for Quarter 1, not Term 1\. Which one/);
    expect((await run(ws, { ...ARGS, week: 9 })).content).toMatch(/has no competency for Week 9/);
    expect(callGeminiProxy).not.toHaveBeenCalled();
  });
});

describe('from the chat: what is missing is asked, never guessed', () => {
  const task = (args) => ({ tool: 'make_lesson_plan', args });
  it('the term, the week, the grade and the subject must be the teacher\'s words', () => {
    const prompt = 'Make my Science 7 lesson plan for week 3';
    const guessed = task({ subject: 'Science', gradeLevel: 'Grade 7', term: 'Term 1', week: 3 });
    expect(missingDetails(guessed, { prompt })).toEqual({ question: 'Which term is the lesson plan for? (Term 1, 2 or 3; or the quarter, if your guide uses quarters)', missing: ['term'], choices: ['Term 1', 'Term 2', 'Term 3'] });
    const history = [{ role: 'user', content: prompt }, { role: 'assistant', content: 'Which term…' }];
    expect(missingDetails(guessed, { prompt: 'Term 1', history })).toBeNull();
    expect(missingDetails(guessed, { prompt: '1 po', history })).toBeNull();
    expect(missingDetails(task({ subject: 'Science', gradeLevel: '7', term: 'Quarter 2', week: 4 }), { prompt: 'Science 7 lesson plan, 2nd quarter' }).missing).toEqual(['week']);
    expect(missingDetails(task({}), { prompt: 'make a lesson plan', teacher: { teachingLoad: 'Science 7 – A' } })).toMatchObject({ missing: ['learning area', 'grade level', 'term', 'week'], choices: ['Science 7'] });
    expect(missingDetails(task({ subject: 'Oral Communication', gradeLevel: 'Grade 11', term: 'Term 2', week: 5 }), { prompt: 'Oral Communication grade 11 lesson plan term 2 week 5' })).toBeNull();
  });
});
