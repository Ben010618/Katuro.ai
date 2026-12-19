/**
 * Phase 6 (docs/AGENT_RULES_PLAN.md): each robot's rules, the robots' own folders
 * and the Test Maker's parts (true or false, matching, identification, essay) and TOS.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { callGeminiProxy } from '../../geminiConfig';
import { runDeskAgentTurn, clearAnswerMemory } from './deskAgent';
import { resetTaskActionSupport } from './llm';
import { useDeskStore } from '../../../store/deskStore';
import { createVirtualWorkspace, readFileBytes, flattenFileTree } from '../../localFileSystem';
import { buildClassRecordWorkbook } from '../generators/xlsxWriters';
import { buildDocx } from '../generators/docxFromSpec';
import { normalizeDocumentSpec } from '../docSpec';
import { WEIGHT_PRESETS } from '../depedGrading';
import { QUIZ_FILE } from '../bubble/quiz';
import {
  AGENT_RULES, resolveRules, rulesReady, hasEditableRules, cleanValue, classOf, lessonPlaces,
  applyAgentRules, latestLessonPath, classFolderOf, rulesBrief,
} from '../agents/agentRules';
import { partCounts, checkParts, bubbleParts, paperBlocks, keyBlocks, buildTos, essayRubric, itemRanges, objectiveCount, sharesOf, level } from './testParts';
import { validateTestJson } from './testTools';
import { trapTab } from '../../../pages/desk/focusTrap';
import { AGENTS } from '../agents/roster';

vi.mock('../../geminiConfig', () => ({ callGeminiProxy: vi.fn() }));

const RECORD = '6. Score Sheets/Grade 7 - Rizal - Science.xlsx';
const LEARNERS = [
  { name: 'Dela Cruz, Juan P.', lrn: '136512340001', gender: 'M' },
  { name: 'Santos, Maria L.', lrn: '136512340003', gender: 'F' },
];

async function home(extra = {}) {
  const ws = createVirtualWorkspace('KaTuro');
  ws.handle.katuroHome = true;
  ws.handle.saveVirtualFile(RECORD, await buildClassRecordWorkbook({
    meta: { subject: 'Science' }, weights: WEIGHT_PRESETS.scienceMath,
    hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] }, learners: LEARNERS, withLrn: true,
  }));
  for (const [path, bytes] of Object.entries(extra)) ws.handle.saveVirtualFile(path, bytes);
  ws.files = ws.handle.getFiles();
  return ws;
}
const turn = (workspace, tasks, prompt = 'go') => runDeskAgentTurn({
  prompt, workspace, user: { uid: 'u1' }, profile: { fullName: 'Ana Reyes', school: 'Rizal NHS' }, autoApprove: true,
  confirmedPlan: { reply: '', tasks },
});

beforeEach(() => {
  useDeskStore.setState({ agentRules: {}, myClasses: [] });
  resetTaskActionSupport();
  clearAnswerMemory();
  callGeminiProxy.mockReset();
});

describe("each robot's rules", () => {
  it('every robot has rules in three parts; defaults until saved; the teacher\'s values are checked', () => {
    for (const a of AGENTS) {
      expect(AGENT_RULES[a.id], a.id).toBeTruthy();
      expect(Object.keys(AGENT_RULES[a.id])).toEqual(['info', 'rules', 'saves']);
    }
    // Robots with only locked rules are always ready; makers need setting up once.
    expect(rulesReady('test-encoder', {})).toBe(true);
    expect(hasEditableRules('test-maker')).toBe(true);
    expect(rulesReady('test-maker', {})).toBe(false);
    expect(rulesReady('test-maker', { 'test-maker': { saved: true } })).toBe(true);
    expect(resolveRules('test-maker')).toMatchObject({ mcItems: 20, mcChoices: 4, tfItems: 0, matchItems: 0, tos: true });
    // Every robot names its output folder where it saves (not a choice).
    for (const a of AGENTS) expect(AGENT_RULES[a.id].saves.some((r) => r.key === 'folder' && r.text.startsWith(`${a.folder.replace(/\//g, ' › ')} › `)), a.id).toBe(true);
    // Out of range, wrong type → clamped or the default.
    const mc = AGENT_RULES['test-maker'].rules.find((r) => r.key === 'mcItems');
    expect(cleanValue(mc, 500)).toBe(100);
    expect(cleanValue(mc, 'x')).toBe(20);
    expect(resolveRules('test-maker', { 'test-maker': { values: { mcChoices: 7, tos: 'yes' } } })).toMatchObject({ mcChoices: 4, tos: true });
    // My classes' own setting is the Lesson Plan Maker's / Presentation Maker's rule.
    expect(resolveRules('lesson-plan', {}, { teaching: { planFormat: 'dll' } }).planFormat).toBe('dll');
    expect(resolveRules('powerpoint', {}, { teaching: { slideCount: 14 } }).slideCount).toBe(14);
    // One class's own test parts (Grade 10 uses A–E); the rest stays the same for all classes.
    const stored = { 'test-maker': { values: { mcItems: 30 }, byClass: { g10: { mcChoices: 5, tos: false } }, saved: true } };
    expect(resolveRules('test-maker', stored, { classId: 'g10' })).toMatchObject({ mcItems: 30, mcChoices: 5, tos: true });
    expect(resolveRules('test-maker', stored, { classId: 'g7' })).toMatchObject({ mcChoices: 4 });
  });

  it('class folders: My classes\' spelling, one folder for all sections; the class\'s latest lesson plan', () => {
    const classes = [{ id: 'a', subject: 'Science', grade: 'Grade 7', section: 'Rizal' }, { id: 'b', subject: 'Science', grade: 'Grade 7', section: 'Bonifacio' }, { id: 'c', subject: 'Mathematics', grade: 'Grade 8' }];
    expect(classOf({ subject: 'science', gradeLevel: 'Grade 7' }, classes)).toEqual({ subject: 'Science', grade: '7' });
    // Two sections share the class folder; a class's own rules need its section.
    expect(classOf({ subject: 'Science', gradeLevel: 'Grade 7', section: 'Bonifacio' }, classes)).toEqual({ subject: 'Science', grade: '7', id: 'b' });
    expect(classOf({ subject: 'Math' }, classes)).toMatchObject({ subject: 'Mathematics', grade: '8' });
    expect(classOf({ subject: 'Filipino', gradeLevel: '9' }, classes)).toEqual({ subject: 'Filipino', grade: '9' });
    expect(classOf({ subject: 'Filipino' }, classes)).toBeNull();
    expect(lessonPlaces({ subject: 'Science', grade: '7' })).toEqual({ lessons: '2. Lesson Plans/Science 7', materials: '1. Learning Materials/Learning Materials/Science 7/Materials' });
    // The class a job's files go under: its class record's name, else its subject and grade.
    expect(classFolderOf({ recordPath: RECORD })).toBe('Grade 7 - Rizal - Science');
    expect(classFolderOf({ subject: 'science', gradeLevel: 'Grade 7' }, classes)).toBe('Science 7');
    expect(classFolderOf({ className: 'Grade 8 - A - Math' })).toBe('Grade 8 - A - Math');
    expect(classFolderOf({ instructions: 'a letter' })).toBe('');
    // Not a class: a file whose name has three parts but no grade, or a class named loosely.
    expect(classFolderOf({ targetPath: '6. Score Sheets/SF2 - October - 2026.xlsx' })).toBe('');
    expect(classFolderOf({ className: 'Grade 7 Rizal' })).toBe('');
    expect(classFolderOf({ className: 'Grade 7 Rizal', subject: 'science', gradeLevel: '7' }, classes)).toBe('Science 7');
    expect(classFolderOf({ className: 'Kinder - Sampaguita - Reading' })).toBe('Kinder - Sampaguita - Reading');
    // KaTuro's own file names ("_" for spaces) are found too.
    const W = '2. Lesson Plans/Science 7';
    expect(latestLessonPath([`${W}/DLL_Science_7_Week_3.docx`], W)).toBe(`${W}/DLL_Science_7_Week_3.docx`);
    expect(latestLessonPath([`${W}/Detailed_Lesson_Plan_in_Science_7.docx`], W)).toBe(`${W}/Detailed_Lesson_Plan_in_Science_7.docx`);
    // The newest one when the files say when they changed.
    expect(latestLessonPath([{ path: `${W}/DLL Week 9.docx`, lastModified: 2 }, { path: `${W}/DLL Week 10.docx`, lastModified: 1 }], W)).toBe(`${W}/DLL Week 9.docx`);
    // One class in My classes: another section never gets its own rules.
    expect(classOf({ subject: 'Science', gradeLevel: 'Grade 7', section: 'Mabini' }, [classes[0]])).toEqual({ subject: 'Science', grade: '7' });
    expect(classOf({ subject: 'Science', gradeLevel: 'Grade 7' }, [classes[0]])).toEqual({ subject: 'Science', grade: '7', id: 'a' });
    expect(latestLessonPath([`${W}/DLL - Science 7.docx`, `${W}/Slides.pptx`, `${W}/Old/DLL.docx`, `${W}/Notes.docx`], W)).toBe(`${W}/DLL - Science 7.docx`);
  });

  it('rules fill what a job leaves out; what the teacher said wins; the lesson plan is looked for only in the KaTuro folder', () => {
    const env = { stored: { powerpoint: { values: { animation: 'bullets' } } }, teaching: { slideCount: 12 }, home: true };
    const slides = applyAgentRules('make_slides', { topic: 'Mixtures', subject: 'Science', gradeLevel: 'Grade 7' }, env);
    expect(slides.args).toMatchObject({ slideCount: 12, animation: 'bullets' });
    expect(slides.args.outputFolder).toBeUndefined(); // the Presentation Maker's own folder (deskAgent)
    expect(slides.findLessonIn).toBe('2. Lesson Plans/Science 7');
    expect(slides.materials).toBe('1. Learning Materials/Learning Materials/Science 7/Materials');
    expect(applyAgentRules('make_slides', { topic: 'Mixtures', subject: 'Science', gradeLevel: '7', slideCount: 6, animation: 'none', outputFolder: 'Mine' }, env).args)
      .toMatchObject({ slideCount: 6, animation: 'none', outputFolder: 'Mine' });
    expect(applyAgentRules('make_slides', { topic: 'Mixtures', subject: 'Science', gradeLevel: '7' }, { ...env, home: false }).findLessonIn).toBeUndefined();

    const plan = applyAgentRules('write_document', { docType: 'dlp', title: 'Mixtures', instructions: 'Grade 7', subject: 'Filipino', gradeLevel: '7' }, { stored: { 'lesson-plan': { values: { objectives: 4, pdf: true } } }, home: true });
    expect(plan.args.instructions).toMatch(/Write 4 measurable objective/);
    expect(plan.args.instructions).toMatch(/Filipino for Filipino/);
    expect(plan.args.formats).toEqual(['docx', 'pdf']);
    expect(plan.args.outputFolder).toBeUndefined();
    // The teacher's own template follows the same objectives and language (no PDF there).
    const fromTemplate = applyAgentRules('use_template', { templatePath: '2. Lesson Plans/Lessonplan templates/DLP.docx', instructions: 'Grade 7', subject: 'English', gradeLevel: '7' }, { stored: { 'lesson-plan': { values: { objectives: 2, language: 'fil', pdf: true } } } });
    expect(fromTemplate.args.instructions).toMatch(/Write 2 measurable objective[\s\S]*Write it in Filipino\./);
    expect(fromTemplate.args.formats).toBeUndefined();
    // A letter or certificate from a template is not a lesson plan: untouched.
    const cert = { templatePath: '2. Lesson Plans/Lessonplan templates/Certificate.docx', instructions: 'Recognition for Ana', subject: 'English', gradeLevel: '7' };
    expect(applyAgentRules('use_template', cert, { stored: { 'lesson-plan': { values: { language: 'fil' } } }, home: true })).toEqual({ args: cert });
    expect(applyAgentRules('use_template', { templatePath: '2. Lesson Plans/Lessonplan templates/DLP_Template.docx', instructions: 'Mixtures' }, {}).args.instructions).toMatch(/objective/);
    for (const name of ['LessonPlan.docx', 'DLPTemplate.docx', 'Banghay-Aralin.docx']) {
      expect(applyAgentRules('use_template', { templatePath: `2. Lesson Plans/Lessonplan templates/${name}`, instructions: 'Mixtures' }, {}).args.instructions).toMatch(/objective/);
    }
    // A letter is not a lesson plan: untouched.
    expect(applyAgentRules('write_document', { docType: 'letter', instructions: 'x' }, env).args).toEqual({ docType: 'letter', instructions: 'x' });

    const test = applyAgentRules('make_test', { recordPath: RECORD, column: 'WW 1', items: 15 }, { stored: { 'test-maker': { values: { tfItems: 10, saveTo: 'tests' } } }, home: true }); // an old saved place choice is ignored
    expect(test.args).toMatchObject({ items: 15, choices: 4, tfItems: 0, matchItems: 0, tos: true });
    expect(test.args.testsFolder).toBeUndefined();
    // Naming one part means only that part: "a 15-item true or false quiz".
    const tfOnly = applyAgentRules('make_test', { recordPath: RECORD, column: 'WW 1', tfItems: 15 }, { stored: { 'test-maker': { values: { mcItems: 20, essayItems: 2 } } }, home: true });
    expect(tfOnly.args).toMatchObject({ items: 0, tfItems: 15, matchItems: 0, idItems: 0, essayItems: 0 });
    expect(rulesBrief({ 'test-maker': { values: { tfItems: 10 } }, powerpoint: { values: { handout: true } } }, {}))
      .toMatch(/20 multiple choice \(A to D\), 10 true or false.*Table of Specifications/s);
  });
});

describe("the Test Maker's parts", () => {
  const c = partCounts({ items: 2, choices: 4, tfItems: 2, matchItems: 2, idItems: 1, essayItems: 1, essayPoints: 10 });
  const raw = {
    tf: [{ statement: 'Air is a mixture.', answer: 'True', skill: 'Mixtures', level: 'easy' }, { statement: 'Gold is a mixture.', answer: 'mali', skill: 'Mixtures' }],
    match: { columnA: [{ prompt: 'Filtering', answer: 'b', skill: 'Separating' }, { prompt: 'Evaporation', answer: 'Salt from water', skill: 'Separating', level: 'hard' }], columnB: ['A. Iron from sand', 'Sand from water', 'Salt from water', 'Oil from water'] },
    identification: [{ question: 'A mixture with one look throughout', answer: 'Homogeneous', skill: 'Mixtures' }],
    essay: [{ prompt: 'Why is clean water a mixture?', skill: 'Mixtures' }],
  };

  it('counts, the matching choices (two more than items), the AI\'s parts checked', () => {
    expect(c).toMatchObject({ mc: 2, tf: 2, match: 2, matchChoices: 4, id: 1, essay: 1 });
    expect(objectiveCount(c)).toBe(6);
    expect(partCounts({ matchItems: 20 }).match).toBe(8);
    expect(partCounts({ matchItems: 8 }).matchChoices).toBe(10);
    const ok = checkParts(raw, c);
    expect(ok.problems).toEqual([]);
    expect(ok.tf.map((x) => x.answer)).toEqual(['T', 'F']);
    expect(ok.match.items.map((x) => x.answer)).toEqual(['B', 'C']);
    expect(ok.match.choices[0]).toBe('Iron from sand');
    expect(ok.match.items[1].level).toBe('difficult');
    const bad = checkParts({ ...raw, tf: [{ statement: 'x', answer: 'maybe' }], match: { columnA: [{ prompt: 'p', answer: 'A' }, { prompt: 'q', answer: 'A' }], columnB: ['a', 'b', 'c'] } }, c);
    expect(bad.problems.join(' ')).toMatch(/1 statements, but 2/);
    expect(bad.problems.join(' ')).toMatch(/must be T or F/);
    expect(bad.problems.join(' ')).toMatch(/Column B needs exactly 4/);
    expect(bad.problems.join(' ')).toMatch(/one item only/);
  });

  it('the bubble sheet, the paper numbered on, the key, the rubric and the TOS', () => {
    const parts = checkParts(raw, c);
    const mc = [{ question: 'Q1', choices: ['a', 'b', 'c', 'd'], answer: 'A', skill: 'Mixtures', level: 'easy' }, { question: 'Q2', choices: ['a', 'b', 'c', 'd'], answer: 'D', skill: 'Separating', level: 'average' }];
    const test = { mc, ...parts };
    expect(bubbleParts(c)).toEqual([{ type: 'mc', items: 2, choices: 4 }, { type: 'tf', items: 2, choices: 2 }, { type: 'match', items: 2, choices: 4 }]);
    expect(bubbleParts(partCounts({ items: 10 }))).toBeNull();
    const paper = paperBlocks(test, c);
    expect(paper.filter((b) => b.type === 'heading').map((b) => b.text)).toEqual(['Part I. Multiple Choice', 'Part II. True or False', 'Part III. Matching Type', 'Part IV. Identification', 'Part V. Essay']);
    expect(paper.filter((b) => b.type === 'questions').map((b) => b.start)).toEqual([1, 3, 7]);
    expect(paper.find((b) => b.type === 'table').rows[0]).toEqual(['5. Filtering', 'A. Iron from sand']);
    const key = keyBlocks(test, c);
    expect(key[0].rows.map((r) => r[1])).toEqual(['A', 'D', 'T', 'F', 'B', 'C', '—']);
    expect(key[1].text).toBe('Bubble sheet key: ADTFBC');
    expect(essayRubric(10)).toEqual([['Content and ideas', 5], ['Organization', 3], ['Language and mechanics', 2]]);
    const tos = buildTos(test);
    expect(tos.rows.find((r) => r[0] === 'Mixtures')).toEqual(['Mixtures', '5', '63%', '2', '2', '1', '1, 3-4, 7, E1']);
    expect(tos.rows.at(-1).slice(0, 3)).toEqual(['Total', '8', '100%']);
    expect(itemRanges([1, 2, 3, 5, 7, 8])).toBe('1-3, 5, 7-8');
    // Shares add up to 100; one level reader for every part ("hard" is difficult).
    expect(sharesOf([1, 1, 1])).toEqual([34, 33, 33]);
    expect(buildTos({ mc: [1, 2, 3].map((i) => ({ skill: `S${i}`, level: 'easy' })), tf: [], match: { items: [] }, id: [], essay: [] }).rows.slice(0, 3).map((r) => r[2])).toEqual(['34%', '33%', '33%']);
    expect(level('Hard')).toBe('difficult');
    expect(validateTestJson({ items: [{ question: 'Q', choices: ['a', 'b', 'c', 'd'], answer: 'A', level: 'hard' }] }, { items: 1, choices: 4 }).test.items[0].level).toBe('difficult');
  });

  it('over 100 bubble-sheet items: asks before any AI call', async () => {
    useDeskStore.setState({ agentRules: { 'test-maker': { values: { mcItems: 90, tfItems: 20 }, saved: true } } });
    const ws = await home();
    const res = await turn(ws, [{ id: 't1', tool: 'make_test', label: 'Test', args: { recordPath: RECORD, topic: 'Mixtures', column: 'Written Work 2' } }]);
    expect(res.content).toMatch(/holds up to 100 items.*110/s);
    expect(callGeminiProxy).not.toHaveBeenCalled();
  });

  it('the keyboard skips the controls behind an open panel, and reaches its class picker', () => {
    const doc = { activeElement: null };
    vi.stubGlobal('document', doc);
    const el = (id, inert = false) => ({ id, closest: (sel) => (sel === '[inert]' && inert ? {} : null), focus() { doc.activeElement = this; } });
    const items = [el('card', true), el('x'), el('cls'), el('save')];
    const container = { querySelectorAll: (sel) => (sel.includes('select:not([disabled])') ? items : items.filter((x) => x.id !== 'cls')) };
    const tab = (shiftKey = false) => trapTab({ key: 'Tab', shiftKey, preventDefault() {} }, container);
    items[1].focus();
    tab();
    expect(doc.activeElement.id).toBe('cls');
    items[3].focus();
    tab();
    expect(doc.activeElement.id).toBe('x');
    tab(true);
    expect(doc.activeElement.id).toBe('save');
    vi.unstubAllGlobals();
  });

  it('end to end: the default rules put the test, key, TOS and parts sheets in the Test Maker\'s folder for the class', async () => {
    useDeskStore.setState({ agentRules: { 'test-maker': { values: { mcItems: 2, tfItems: 2, matchItems: 2 }, saved: true } } });
    const prompts = [];
    callGeminiProxy.mockImplementation(async (req) => {
      prompts.push(JSON.stringify(req.contents));
      return { text: JSON.stringify({ title: 'Mixtures Test', directions: 'Choose.', items: [
        { question: 'Which is a mixture?', choices: ['Salt water', 'Gold', 'Oxygen', 'Iron'], answer: 'A', skill: 'Mixtures', level: 'easy' },
        { question: 'Which separates sand from water?', choices: ['Melting', 'Freezing', 'Boiling', 'Filtering'], answer: 'D', skill: 'Separating' },
      ], tf: raw.tf, match: raw.match }) };
    });
    const ws = await home();
    const madeDirs = vi.spyOn(ws.handle, 'createVirtualDirectory');
    const res = await turn(ws, [{ id: 't1', tool: 'make_test', label: 'Test', args: { recordPath: RECORD, topic: 'Mixtures', column: 'Written Work 2' } }]);
    expect(res.content, res.content).toMatch(/Made "Mixtures Test".*2 multiple choice \(A to D\), 2 true or false, 2 matching type/s);
    expect(prompts[0]).toMatch(/About 60% easy, 30% average and 10% difficult/);
    const art = res.artifacts.find((a) => a.type === 'files');
    const folder = '4. Tests/Test BubbleSheets/Grade 7 Rizal - Mixtures Test';
    const questions = '4. Tests/Test Questions/Grade 7 Rizal - Mixtures Test';
    expect(art.files.map((f) => f.path)).toEqual([
      `${questions}/Mixtures Test - Test.docx`, `${folder}/Mixtures Test - Answer Key.docx`, `${questions}/Mixtures Test - TOS.docx`, `${folder}/Mixtures Test - Bubble Sheets.pdf`,
    ]);
    const manifest = JSON.parse(new TextDecoder().decode(await readFileBytes(ws.handle, `${folder}/${QUIZ_FILE}`)));
    expect(manifest.items).toBe(6);
    expect(manifest.parts.map((p) => p.type)).toEqual(['mc', 'tf', 'match']);
    expect(manifest.paper).toBe('a4');
    expect(manifest.skills).toHaveLength(6);
    // No class or week folders are made any more (only the robot's own).
    expect(madeDirs.mock.calls.flat().some((p) => /Materials|Week/.test(p))).toBe(false);
  });

  it('end to end: the slides find the class\'s latest DLL by themselves and make the handout the rule asks for', async () => {
    const lessons = '2. Lesson Plans/Science 7';
    const week = '3. Slides/Science 7';
    const dll = normalizeDocumentSpec({ title: 'DLL - Science 7', blocks: [{ type: 'paragraph', text: 'I. OBJECTIVES' }, { type: 'paragraph', text: 'Learning Competency: Separate mixtures (S7MT-Ie-f-4)' }, { type: 'paragraph', text: 'II. CONTENT' }] });
    const ws = await home({ [`${lessons}/DLL - Science 7.docx`]: await buildDocx(dll) });
    useDeskStore.setState({ agentRules: { powerpoint: { values: { handout: true, animation: 'none' }, saved: true } } });
    const prompts = [];
    callGeminiProxy.mockImplementation(async (req) => {
      prompts.push(JSON.stringify(req.contents));
      return { text: JSON.stringify({ title: 'Separating Mixtures', slides: [{ title: 'Objectives', bullets: ['Separate mixtures'] }, { title: 'Filtering', bullets: ['Sand and water'] }] }) };
    });
    const res = await turn(ws, [{ id: 's1', tool: 'make_slides', label: 'Slides', args: { topic: 'Separating mixtures', subject: 'Science', gradeLevel: 'Grade 7' } }]);
    expect(res.content, res.content).toMatch(/Created Separating_Mixtures\.pptx/);
    expect(res.content).toMatch(/handout/);
    expect(res.content).toMatch(/following DLL - Science 7/);
    expect(prompts[0]).toMatch(/Separate mixtures/);
    const files = flattenFileTree(ws.handle.getFiles()).map((f) => f.path);
    expect(files.some((p) => p.startsWith(`${week}/`) && p.endsWith('.pptx'))).toBe(true);
    expect(files.some((p) => p.startsWith(`${week}/`) && /handout, 3 per page\)\.pdf$/.test(p))).toBe(true);
  });
});

it('slides for a week with no lesson plan: asked, never made from another week\'s; with a topic they go on without it, and it is told', async () => {
  const other = '2. Lesson Plans/Science 7/Lesson Plan - Grade 7 Rizal - Science - Term 1 Week 4.docx';
  const ws = await home({ [other]: await buildDocx({ title: 'x', blocks: [{ type: 'paragraph', text: 'Old week' }] }) });
  callGeminiProxy.mockResolvedValue({ text: JSON.stringify({ title: 'Salt', slides: [{ title: 'Salt', bullets: ['Salt water'] }] }), finishReason: 'STOP' });
  const slides = (topic) => turn(ws, [{ id: 's1', tool: 'make_slides', label: 'Slides', args: { topic, subject: 'Science', gradeLevel: 'Grade 7' } }]);
  expect((await slides('Science 7 Week 5')).content).toMatch(/Needs your input[^]*no lesson plan for Week 5[^]*Term 1 Week 4/);
  expect(callGeminiProxy).not.toHaveBeenCalled();
  const out = await slides('Dissolving salt, week 5');
  expect(out.content).toMatch(/Please check:\*\* I found no lesson plan for Week 5/);
  expect(JSON.stringify(callGeminiProxy.mock.calls)).not.toContain('Old week');
});

describe('a test or slides over several weeks', () => {
  const W = '2. Lesson Plans/Science 7';
  const skills = { 1: ['Describe atoms', 'Draw a model of an atom'], 2: ['Explain how salt dissolves'], 4: ['Separate sand and water'] };
  const nameOf = (n) => `Lesson Plan - Grade 7 - Science - Term 1 Week ${n}`;
  const plans = async () => Object.fromEntries(await Promise.all(Object.entries(skills).map(async ([n, xs]) => [`${W}/${nameOf(n)}.docx`, await buildDocx(normalizeDocumentSpec({
    title: nameOf(n), blocks: [{ type: 'table', columns: ['', 'Session 1'], rows: [['Learning Competency', xs.map((x) => `• ${x}`).join('\n')]] }],
  }))])));
  const answer = (marks) => callGeminiProxy.mockImplementation(async () => ({ text: JSON.stringify({ title: 'Summative Test', directions: 'Choose.', items: marks.map((skill, i) => ({ question: `Question ${i + 1}?`, choices: ['a', 'b', 'c', 'd'], answer: 'A', skill })) }), finishReason: 'STOP' }));
  const sent = () => JSON.stringify(callGeminiProxy.mock.calls);
  const test = (ws, args, prompt) => turn(ws, [{ id: 't1', tool: 'make_test', label: 'Test', args: { recordPath: RECORD, column: 'Written Work 2', ...args } }], prompt);
  const all = Object.values(skills).flat();

  it('every week\'s competencies go to the questions, the tags and the TOS; the plans are named, and the week with none', async () => {
    for (const args of [{ topic: 'Week 1' }, { topic: 'Weeks 1 to 4', lessonPath: `${W}/${nameOf(1)}.docx` }]) {
      callGeminiProxy.mockReset();
      clearAnswerMemory();
      answer([...all, ...all].slice(0, 5));
      const ws = await home(await plans());
      const res = await test(ws, { ...args, items: 5 }, 'Make a 5-item summative test for Science 7 Rizal covering weeks 1 to 4, WW 2');
      for (const x of all) expect(sent()).toContain(x);
      expect(res.content).toContain(`following 3 lesson plans: ${[1, 2, 4].map(nameOf).join('; ')}`);
      expect(res.content).toMatch(/Please check:\*\* I found no lesson plan for (?:Term 1 )?Week 3 in/);
      expect(res.content).toContain('Weeks covered: 1, 2 and 4.');
      const files = flattenFileTree(ws.handle.getFiles()).map((f) => f.path);
      const manifest = JSON.parse(new TextDecoder().decode(await readFileBytes(ws.handle, files.find((f) => f.endsWith(QUIZ_FILE)))));
      expect(manifest.skills).toEqual([...all, all[0]]);
      const { readDocument } = await import('../readers/index');
      const tos = (await readDocument({ bytes: await readFileBytes(ws.handle, files.find((f) => /TOS\.docx$/.test(f))), name: 'tos.docx' })).text;
      for (const x of all) expect(tos).toContain(x);
    }
  });
  it('fewer items than competencies, or an item the AI left out: told by name', async () => {
    answer([all[0], all[2], all[3]]);
    const few = await test(await home(await plans()), { topic: 'Weeks 1, 2 and 4', items: 3 });
    expect(few.content).toContain('3 items cannot check every competency, so this one is not in the test: "Draw a model of an atom"');
    answer([all[0], all[0], all[2], all[2]]);
    expect((await test(await home(await plans()), { topic: 'linggo 1 hanggang 2', items: 4 })).content).toContain('No item is marked for "Draw a model of an atom"');
  });
  it('one week names its plan too', async () => {
    answer([all[2]]);
    expect((await test(await home(await plans()), { topic: 'Week 2', items: 1 })).content).toContain(`counts as Written Work 2, following ${nameOf(2)}.`);
  });
  it('the slides cover every week', async () => {
    callGeminiProxy.mockResolvedValue({ text: JSON.stringify({ title: 'Review', slides: [{ title: 'Atoms', bullets: ['x'] }] }), finishReason: 'STOP' });
    const res = await turn(await home(await plans()), [{ id: 's1', tool: 'make_slides', label: 'Slides', args: { topic: 'Review', subject: 'Science', gradeLevel: 'Grade 7' } }], 'Review slides for Science 7, week 1 to week 4');
    for (const x of all) expect(sent()).toContain(x);
    expect(sent()).toContain('Leave no lesson plan out');
    expect(res.content).toContain('following 3 lesson plans');
    expect(res.content).toContain('no lesson plan for Week 3');
  });
  it('each job of one request has its own weeks', async () => {
    answer([all[2]]);
    const res = await turn(await home(await plans()), [1, 2].map((n) => ({ id: `t${n}`, tool: 'make_test', label: `Test ${n}`, args: { recordPath: RECORD, column: `Written Work ${n}`, topic: `Week ${n}`, title: `Quiz ${n}`, items: 2 } })), 'A quiz on week 1 and a quiz on week 2');
    expect(res.content).not.toContain('2 lesson plans');
  });
  it('an item type after the weeks takes none of them away', async () => {
    answer([...all, ...all].slice(0, 5));
    const res = await test(await home(await plans()), { topic: 'Summative', items: 5 }, 'Make a test for Science 7 Rizal, weeks 1 to 4 multiple choice, 5 items, WW 2');
    expect(res.content).toContain('following 3 lesson plans');
    expect(res.content).not.toContain('if you meant more');
  });
  it('several weeks in words KaTuro cannot read: it says which plan it used, for a test and for slides', async () => {
    answer([all[0], all[1]]);
    const one = await test(await home(await plans()), { topic: 'Week 1', items: 2 }, 'A test on weeks uno to kwatro');
    expect(one.content).toContain('I used Week 1 only; tell me the weeks if you meant more');
    callGeminiProxy.mockResolvedValue({ text: JSON.stringify({ title: 'Review', slides: [{ title: 'Atoms', bullets: ['x'] }] }), finishReason: 'STOP' });
    const slides = (prompt, topic = 'Review') => plans().then(home).then((ws) => turn(ws, [{ id: 's1', tool: 'make_slides', label: 'Slides', args: { topic, subject: 'Science', gradeLevel: 'Grade 7' } }], prompt));
    expect((await slides('Slides for weeks uno to kwatro')).content).toMatch(/I could not tell which week you meant, so I used Lesson Plan - [^.]+\. Tell me the week to change it\./);
    expect((await slides('Slides for week 2')).content).not.toContain('if you meant more');
  });
  it('the weeks are always said when the request names one, for a test and for slides', async () => {
    answer([all[2]]);
    const say = async (prompt, files, args = {}) => (await test(await home(files), { topic: 'Salt', items: 1, ...args }, prompt)).content;
    expect(await say('A quiz on salt, week 2', await plans())).toContain('Weeks covered: 2.');
    expect(await say('A quiz on salt, week 2 and 4 essay', await plans())).toMatch(/Weeks covered: 2\.[^]*I used Week 2 only/);
    expect(await say('A quiz on salt, week 3', await plans())).toContain('Weeks in your request: 3 (no lesson plan of that week was used).');
    expect(await say('A quiz on salt, week 3', {})).toContain('Weeks in your request: 3 (no lesson plan');
    expect(await say('A quiz on salt', await plans())).not.toMatch(/Weeks (?:covered|in your)/);
    callGeminiProxy.mockResolvedValue({ text: JSON.stringify({ title: 'Salt', slides: [{ title: 'Salt', bullets: ['x'] }] }), finishReason: 'STOP' });
    const slides = await turn(await home(await plans()), [{ id: 's1', tool: 'make_slides', label: 'Slides', args: { topic: 'Salt', subject: 'Science', gradeLevel: 'Grade 7' } }], 'Slides for weeks 1 to 2');
    expect(slides.content).toContain('Weeks covered: 1 and 2.');
  });
  it('an ordinal week before a number of items is that week; a week not understood names the plan used', async () => {
    answer([all[2]]);
    const say = async (prompt, topic = 'Quiz') => (await test(await home(await plans()), { topic, items: 1 }, prompt)).content;
    const second = await say('Make a quiz for the 2nd week 20 items');
    // Right after the plan followed, before the files and the printing.
    expect(second).toContain(`following ${nameOf(2)}. Weeks covered: 2. The test paper`);
    for (const t of ['A quiz on every week so far', 'Quiz sa lahat ng linggo', 'Quiz sa huling dalawang linggo']) expect(await say(t), t).toContain(`I could not tell which week you meant, so I used ${nameOf(4)}. Tell me the week to change it.`);
    expect(await say('A quiz on weeks nos. 1 to 2')).toContain('Weeks covered: 1 and 2.');
  });
  it('the lesson plans the teacher attached are followed and named, of two terms or of another week', async () => {
    const other = `${W}/Lesson Plan - Grade 7 - Science - Term 2 Week 1.docx`;
    const files = { ...await plans(), [other]: await buildDocx(normalizeDocumentSpec({ title: 'x', blocks: [{ type: 'table', columns: ['', 'Session 1'], rows: [['Learning Competency', 'Measure speed']] }] })) };
    const four = `${W}/${nameOf(4)}.docx`;
    const attach = async (prompt, paths) => {
      callGeminiProxy.mockReset();
      clearAnswerMemory();
      answer([all[3], 'Measure speed']);
      return (await runDeskAgentTurn({ prompt, attachedPaths: paths, workspace: await home(files), user: { uid: 'u1' }, profile: { fullName: 'Ana Reyes', school: 'Rizal NHS' }, autoApprove: true, confirmedPlan: { reply: '', tasks: [{ id: 't1', tool: 'make_test', label: 'Test', args: { recordPath: RECORD, column: 'Written Work 2', topic: 'Review', items: 2, sourcePaths: paths } }] } })).content;
    };
    const two = await attach('A test on Term 1 week 4 to Term 2 week 1', [other, four]);
    expect(two).toContain('following 2 lesson plans');
    expect(two).toContain('From the attached lesson plans: Term 2 Week 1; Term 1 Week 4.');
    expect(two).not.toMatch(/no lesson plan|Needs your input/);
    expect(sent()).toMatch(/Separate sand and water[^]*Measure speed/);
    // Week 2 was asked and Week 4 attached: both are used, and both are named.
    const both = await attach('A test on week 2', [four]);
    expect(both).toContain('Weeks covered: 2. From the attached lesson plan: Term 1 Week 4.');
    const none = await attach('A test on week 3', [four]);
    expect(none).toContain('From the attached lesson plan: Term 1 Week 4.');
    expect(none).toContain('I found no lesson plan for Term 1 Week 3');
    expect(none).not.toContain('was used');
    expect(await attach('A test from this', [four])).toContain(`following ${nameOf(4)}.`);
  });
  it('an attached plan tells the term of the other weeks; of two terms, none is chosen; each week is said with its term', async () => {
    const T2 = (n) => `${W}/Lesson Plan - Grade 7 - Science - Term 2 Week ${n}.docx`;
    const doc = (skill) => buildDocx(normalizeDocumentSpec({ title: 'x', blocks: [{ type: 'table', columns: ['', 'Session 1'], rows: [['Learning Competency', skill]] }] }));
    const files = { ...await plans(), [T2(1)]: await doc('Measure speed'), [T2(2)]: await doc('Measure force') };
    const attach = async (prompt, paths) => {
      callGeminiProxy.mockReset();
      clearAnswerMemory();
      answer(Array(5).fill('x'));
      return (await runDeskAgentTurn({ prompt, attachedPaths: paths, workspace: await home(files), user: { uid: 'u1' }, profile: { fullName: 'Ana Reyes', school: 'Rizal NHS' }, autoApprove: true, confirmedPlan: { reply: '', tasks: [{ id: 't1', tool: 'make_test', label: 'Test', args: { recordPath: RECORD, column: 'Written Work 2', topic: 'Review', items: 5, sourcePaths: paths } }] } })).content;
    };
    const one = await attach('Make a test on weeks 1 and 2', [`${W}/${nameOf(2)}.docx`]);
    expect(one).toContain(`following 2 lesson plans: ${nameOf(1)}; ${nameOf(2)}`);
    expect(one).toContain('Weeks covered: 1 and 2.');
    expect(sent()).not.toContain('Measure');
    expect(await attach('Make a test on weeks 1 and 2', [T2(2)])).toContain('following 2 lesson plans: Lesson Plan - Grade 7 - Science - Term 2 Week 1; ');
    // Term 2 asked, a Term 1 plan attached: its Week 2 is not Term 2's.
    const other = await attach('Make a test on Term 2 weeks 1 and 4', [`${W}/${nameOf(4)}.docx`]);
    expect(other).toContain('I found no lesson plan for Term 2 Week 4');
    expect(other).toContain('From the attached lesson plan: Term 1 Week 4.');
    expect(sent()).toContain('Measure speed');
    const two = await attach('Make a test on weeks 1, 2 and 4', [`${W}/${nameOf(2)}.docx`, T2(1)]);
    expect(two).toMatch(/Your lesson plans are of Term 1 and Term 2, so I did not choose one for Week 4: that week is not covered/);
    expect(two).toContain('Weeks covered: Term 1 Week 2; Term 2 Week 1.');
    expect(sent()).not.toContain('Separate sand');
  });
  it('an attached plan of another class is said; notes in 2. Lesson Plans are not a lesson plan', async () => {
    const math = '2. Lesson Plans/Mathematics 8/Lesson Plan - Term 1 Week 2.docx';
    const notes = `${W}/Reading notes.docx`;
    const files = { ...await plans(), [math]: await buildDocx(normalizeDocumentSpec({ title: 'x', blocks: [{ type: 'table', columns: ['', 'Session 1'], rows: [['Learning Competency', 'Solve equations']] }] })), [notes]: await buildDocx(normalizeDocumentSpec({ title: 'Notes', blocks: [{ type: 'paragraph', text: 'Salt dissolves in water.' }] })) };
    const attach = async (paths, tool = 'make_test', args = { recordPath: RECORD, column: 'Written Work 2', items: 1 }) => {
      callGeminiProxy.mockReset();
      callGeminiProxy.mockResolvedValue({ text: JSON.stringify({ title: 'Quiz', items: [{ question: 'Q?', choices: ['a', 'b', 'c', 'd'], answer: 'A', skill: 'x' }], slides: [{ title: 'S', bullets: ['x'] }] }) });
      return (await runDeskAgentTurn({ prompt: 'Make it', attachedPaths: paths, workspace: await home(files), user: { uid: 'u1' }, profile: { fullName: 'Ana Reyes', school: 'Rizal NHS' }, autoApprove: true, confirmedPlan: { reply: '', tasks: [{ id: 't1', tool, label: 'Job', args: { topic: 'Salt', sourcePaths: paths, ...args } }] } })).content;
    };
    expect(await attach([math])).toContain('This plan is for Grade 8 Mathematics; the test is for Grade 7 Science.');
    expect(await attach([math], 'make_slides', { subject: 'Science', gradeLevel: 'Grade 7' })).toContain('This plan is for Grade 8 Mathematics; the slides are for Grade 7 Science.');
    expect(await attach([`${W}/${nameOf(2)}.docx`])).not.toContain('This plan is for');
    const read = await attach([notes]);
    expect(sent()).toContain('Salt dissolves in water');
    expect(read).not.toMatch(/following[^.]*Reading notes|attached lesson plan|could not find the competencies/);
  });
  it('weeks of two terms: asked, nothing made', async () => {
    const res = await test(await home(await plans()), { topic: 'Atoms', items: 2 }, 'A test on Term 1 week 3 to Term 2 week 2');
    expect(res.content).toMatch(/Needs your input[^]*one term at a time[^]*Which term and weeks/);
    expect(callGeminiProxy).not.toHaveBeenCalled();
  });
  it('a re-test on named skills does not read the newest lesson plan; the skills\' own words are asked for', async () => {
    answer(['Cells', 'Cells']);
    const res = await test(await home(await plans()), { topic: 'Cells', skills: ['Cells'], items: 2 });
    expect(res.content).not.toContain('following');
    expect(sent()).not.toContain('Separate sand and water');
    expect(sent()).toContain('word for word as given above');
    expect(sent()).not.toContain('at most 10 words');
  });
  it('two jobs, and a week of the request that no job has: told', async () => {
    answer([all[0], all[1]]);
    const jobs = async (prompt) => (await turn(await home(await plans()), [1, 2].map((n) => ({ id: `t${n}`, tool: 'make_test', label: `Test ${n}`, args: { recordPath: RECORD, column: `Written Work ${n}`, topic: `Week ${n}`, title: `Quiz ${n}`, items: 2 } })), prompt)).content;
    expect(await jobs('Two quizzes, for weeks 1 and 2')).not.toContain('if you meant more');
    expect(await jobs('Two quizzes, for weeks 1 to 4')).toContain('I used Week 1 only');
  });
});
