/**
 * Phase 5 of the KaTuro team: the Lesson Plan Maker hands its lesson to the Presentation Maker and the
 * Test Maker; slides move (transitions, bullets one by one); the Test Checker suggests essay scores.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import JSZip from 'jszip';
import { callGeminiProxy } from '../../geminiConfig';
import { runDeskAgentTurn, clearAnswerMemory } from './deskAgent';
import { resetTaskActionSupport } from './llm';
import { useDeskStore } from '../../../store/deskStore';
import { createVirtualWorkspace, readFileBytes } from '../../localFileSystem';
import { buildClassRecordWorkbook } from '../generators/xlsxWriters';
import { buildDocx } from '../generators/docxFromSpec';
import { buildPptx } from '../generators/pptxFromSpec';
import { normalizeDocumentSpec } from '../docSpec';
import { WEIGHT_PRESETS } from '../depedGrading';
import { QUIZ_FILE } from '../bubble/quiz';
import { lessonFromSpec, lessonFromParsed, lessonSkills, lessonFromDeps, skillLabel } from '../agents/lessonHandoff';
import { withMotion, bulletShapes } from '../generators/slideMotion';
import { cleanRubric, learnerFromFile, learnersOf, cleanEssayScores, DEFAULT_RUBRIC } from './essayTools';
import { agentOfTool } from '../agents/roster';

vi.mock('../../geminiConfig', () => ({ callGeminiProxy: vi.fn() }));

const RECORD = '6. Score Sheets/Grade 7 - Rizal - Science.xlsx';
const LESSON = '1. Learning Materials/Learning Materials/DLL Week 3 - Mixtures.docx';
const LEARNERS = [
  { name: 'Dela Cruz, Juan P.', lrn: '136512340001', gender: 'M' },
  { name: 'Santos, Maria L.', lrn: '136512340003', gender: 'F' },
];
const dllSpec = () => normalizeDocumentSpec({
  title: 'DLL Week 3 - Mixtures',
  meta: [{ label: 'Grade Level', value: 'Grade 7' }, { label: 'Learning Area', value: 'Science' }],
  blocks: [{
    type: 'table',
    columns: ['', 'Monday', 'Tuesday'],
    rows: [
      ['I. OBJECTIVES', '', ''],
      ['A. Content Standards', 'Mixtures and their components', 'Same as Monday'],
      ['C. Learning Competencies/Objectives', 'Distinguish mixtures from substances (S7MT-Ic-d-2)\nIdentify the parts of a mixture\nGive examples of mixtures at home', 'Separate mixtures by simple methods (S7MT-Ie-f-4)\nFilter muddy water'],
      ['II. CONTENT', 'Mixtures', 'Separating mixtures'],
    ],
  }],
});

async function home() {
  const ws = createVirtualWorkspace('KaTuro');
  ws.handle.katuroHome = true;
  ws.handle.saveVirtualFile(RECORD, await buildClassRecordWorkbook({
    meta: { subject: 'Science' }, weights: WEIGHT_PRESETS.scienceMath,
    hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] }, learners: LEARNERS, withLrn: true,
  }));
  ws.handle.saveVirtualFile(LESSON, await buildDocx(dllSpec()));
  ws.files = ws.handle.getFiles();
  return ws;
}
const turn = (workspace, tasks) => runDeskAgentTurn({
  prompt: 'go', workspace, user: { uid: 'u1' }, profile: { fullName: 'Ana Reyes', school: 'Rizal NHS' }, autoApprove: true,
  confirmedPlan: { reply: '', tasks },
});

beforeEach(() => {
  // No TOS in these tests (Phase 6 tests it). No item count by rule: KaTuro asks.
  useDeskStore.setState({ agentRules: { 'test-maker': { values: { tos: false, mcItems: 0 }, saved: true } } });
  resetTaskActionSupport();
  clearAnswerMemory();
  callGeminiProxy.mockReset();
});

describe('the Lesson Plan Maker hands its lesson on', () => {
  it('reads the competencies (codes off) and objectives of a DLL it wrote', () => {
    const lesson = lessonFromSpec(dllSpec(), { path: LESSON });
    expect(lesson).toMatchObject({
      title: 'DLL Week 3 - Mixtures', subject: 'Science', gradeLevel: 'Grade 7', path: LESSON,
      competencies: ['Distinguish mixtures from substances', 'Separate mixtures by simple methods'],
      objectives: ['Identify the parts of a mixture', 'Give examples of mixtures at home', 'Filter muddy water'],
    });
    expect(lessonSkills(lesson)).toEqual(lesson.competencies);
    expect(lessonFromDeps({ t1: { data: { lesson } } })).toBe(lesson);
    expect(lessonFromDeps({ t1: { summary: 'x' } })).toBeNull();
    expect(skillLabel('Monday: (EN7LC-I-a-1) Listen for important points.')).toBe('Listen for important points');
    // List markers go; numbers that belong to the skill stay; a code needs two dashes.
    expect(skillLabel('2D and 3D shapes')).toBe('2D and 3D shapes');
    expect(skillLabel('3 states of matter')).toBe('3 states of matter');
    expect(skillLabel('- Monday: Describe heat')).toBe('Describe heat');
    expect(skillLabel('a. describe a mixture;')).toBe('describe a mixture');
    expect(skillLabel('Identify CO2-I emissions')).toBe('Identify CO2-I emissions');
    expect(skillLabel('Separate mixtures M7NS-Ia-1')).toBe('Separate mixtures');
  });

  it('reads the objectives of a lesson plan file: a DLL table, or the lines under "Objectives"', () => {
    const fromTable = lessonFromParsed({ tables: [{ rows: dllSpec().blocks[0].rows }] }, { path: LESSON });
    expect(fromTable.competencies).toHaveLength(2);
    const dlp = lessonFromParsed({ text: 'Detailed Lesson Plan\nI. Objectives\nAt the end of the lesson, learners can:\n1. describe a food chain;\n2. draw a food web.\nII. Content\nEcosystems' }, { path: '1. Learning Materials/Learning Materials/DLP Food Chains.docx' });
    expect(dlp).toMatchObject({ title: 'DLP Food Chains', competencies: [], objectives: ['describe a food chain', 'draw a food web'] });
    expect(lessonFromParsed({ text: 'no lesson here' })).toBeNull();
    // The DepEd DLP layout: standards left out, the competency as the competency, lettered objectives.
    const deped = lessonFromParsed({ text: [
      'I. Objectives', 'A. Content Standards', 'The learners demonstrate an understanding of mixtures.', 'B. Performance Standards', 'The learners shall be able to present a report.',
      'C. Learning Competencies/Objectives', 'Distinguish mixtures from substances (S7MT-Ic-d-2)', 'D. Objectives', 'a. describe a mixture;', 'b. give examples of mixtures.', 'II. Content', 'Mixtures',
    ].join('\n') });
    expect(deped).toMatchObject({ competencies: ['Distinguish mixtures from substances'], objectives: ['describe a mixture', 'give examples of mixtures'] });
    const inline = lessonFromParsed({ text: 'I. Objectives\nContent Standard: The learners demonstrate an understanding of heat.\nLearning Competency: Explain how heat moves (S7LT-IIIh-i-11)\nAt the end of the lesson, learners can:\n1. describe conduction;\nII. Content: Heat' });
    expect(inline).toMatchObject({ competencies: ['Explain how heat moves'], objectives: ['describe conduction'] });
    expect(lessonSkills(inline)).toEqual(['Explain how heat moves']);
    // Lower-case roman numerals are objectives, not the next part.
    expect(lessonFromParsed({ text: 'I. Objectives\nLearners can:\ni. describe a mixture\nii. separate a mixture\niii. value clean water\nII. Content\nMixtures' }).objectives)
      .toEqual(['describe a mixture', 'separate a mixture', 'value clean water']);
  });

  it('the Test Maker tags every item with the lesson\'s competencies (from the lesson plan file)', async () => {
    const ws = await home();
    const prompts = [];
    callGeminiProxy.mockImplementation(async (req) => {
      prompts.push(JSON.stringify(req.contents));
      return { text: JSON.stringify({ title: 'Mixtures Test', directions: 'Choose.', items: [
        { question: 'Which is a mixture?', choices: ['Salt water', 'Gold', 'Oxygen', 'Iron'], answer: 'A', skill: 'distinguish mixtures from substances' },
        { question: 'Which separates sand from water?', choices: ['Filtering', 'Freezing', 'Melting', 'Boiling'], answer: 'A', skill: 'Separate mixtures by simple methods' },
      ] }) };
    });
    const res = await turn(ws, [{ id: 't1', tool: 'make_test', label: 'Test', args: { recordPath: RECORD, lessonPath: LESSON, items: 2, column: 'Written Work 2' } }]);
    expect(res.content, res.content).toMatch(/Made "Mixtures Test"/);
    expect(prompts[0]).toMatch(/This follows the lesson plan/);
    expect(prompts[0]).toMatch(/Distinguish mixtures from substances/);
    expect(prompts[0]).not.toMatch(/RE-TEST/);
    const manifest = JSON.parse(new TextDecoder().decode(await readFileBytes(ws.handle, `4. Tests/Test BubbleSheets/Grade 7 Rizal - Mixtures Test/${QUIZ_FILE}`)));
    expect(manifest.skills).toEqual(['Distinguish mixtures from substances', 'Separate mixtures by simple methods']);
  });

  it('in one request the slides get the lesson the DLL task just wrote', async () => {
    const prompts = [];
    const lesson = lessonFromSpec(dllSpec(), { path: LESSON });
    // The DLL task's result is stood in for by a task whose data carries the lesson (write_document's hand-off).
    const { TOOLS } = await import('./registry');
    const slides = await TOOLS.make_slides.run({ animation: 'bullets' }, {
      masker: { mask: (s) => s, unmask: (s) => s, names: () => [] }, readParsed: async () => ({ text: 'IV. PROCEDURES ...', kind: 'docx' }), readBytes: async () => new Uint8Array(),
      llm: async (o) => { prompts.push(o.prompt); return { title: 'Mixtures', slides: [{ title: 'Objectives', bullets: ['Tell a mixture from a substance'] }, { title: 'Review', bullets: ['What is matter?', 'Give an example'] }] }; },
      saveOutput: async (name, bytes) => ({ path: `KaTuro Outputs/${name}`, name, bytes }),
      teacher: {}, memory: new Map(),
    }, () => {}, { t1: { data: { lesson } } });
    expect(slides.summary).toMatch(/slides fade in and bullets appear one by one\), following DLL Week 3 - Mixtures/);
    expect(prompts.at(-1)).toMatch(/Start with an objectives slide/);
    expect(prompts.at(-1)).toMatch(/Separate mixtures by simple methods/);
    expect(agentOfTool('make_slides')?.id).toBe('powerpoint');
  });
});

describe('the Presentation Maker\'s animations', () => {
  const SLIDE = '<p:sld><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="3" name="Title"></p:cNvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>T</a:t></a:r></a:p></p:txBody></p:sp>'
    + '<p:sp><p:nvSpPr><p:cNvPr id="5" name="Text 3"></p:cNvPr></p:nvSpPr><p:txBody><a:p><a:pPr><a:buChar char="•"/></a:pPr><a:r><a:t>one</a:t></a:r></a:p><a:p><a:pPr><a:buChar char="•"/></a:pPr><a:r><a:t>two</a:t></a:r></a:p></p:txBody></p:sp>'
    + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';

  it('fade: a transition right after clrMapOvr; bullets: one click per bullet on the bulleted box only; never twice', () => {
    expect(bulletShapes(SLIDE)).toEqual([{ id: 5, paragraphs: 2 }]);
    const fade = withMotion(SLIDE, 'fade');
    expect(fade).toContain('</p:clrMapOvr><p:transition spd="med"><p:fade/></p:transition></p:sld>');
    expect(fade).not.toContain('<p:timing>');
    const built = withMotion(SLIDE, 'bullets');
    expect(built.match(/nodeType="clickEffect"/g)).toHaveLength(2);
    expect(built).toContain('<p:pRg st="0" end="0"/>');
    expect(built).toContain('<p:pRg st="1" end="1"/>');
    expect(built).toContain('<p:bldP spid="5" grpId="0" build="p"/>');
    expect(built.indexOf('<p:transition')).toBeLessThan(built.indexOf('<p:timing>'));
    expect(withMotion(built, 'bullets')).toBe(built);
    expect(withMotion(SLIDE, 'none')).toBe(SLIDE);
    // Unique cTn ids.
    const ids = [...built.matchAll(/<p:cTn id="(\d+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('a real deck: every slide fades in; with "bullets" the bullet slides build; "none" stays still', async () => {
    const spec = { title: 'T', slides: [{ title: 'A', bullets: ['one', 'two'] }, { title: 'B', layout: 'twoColumn', left: ['l1'], right: ['r1', 'r2'] }] };
    const slidesOf = async (bytes) => {
      const z = await JSZip.loadAsync(bytes);
      return Promise.all(Object.keys(z.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort().map((n) => z.file(n).async('string')));
    };
    const fade = await slidesOf(await buildPptx(spec));
    expect(fade.every((x) => x.includes('<p:transition'))).toBe(true);
    expect(fade.some((x) => x.includes('<p:timing>'))).toBe(false);
    const bullets = await slidesOf(await buildPptx(spec, { animation: 'bullets' }));
    expect(bullets[1].match(/nodeType="clickEffect"/g)).toHaveLength(2);
    expect(bullets[2].match(/nodeType="clickEffect"/g)).toHaveLength(3); // left then right column
    const still = await slidesOf(await buildPptx(spec, { animation: 'none' }));
    expect(still.some((x) => x.includes('<p:transition'))).toBe(false);
  });
});

describe('the Test Checker suggests essay scores', () => {
  it('rubrics, learners from file names, and scores kept inside each criterion', () => {
    expect(cleanRubric([{ name: 'Content', points: 10 }, { name: 'content', points: 5 }, { name: '', points: 3 }, { name: 'Style', points: 0 }, { criterion: 'Grammar', max: '5' }]))
      .toEqual([{ name: 'Content', points: 10, description: '' }, { name: 'Grammar', points: 5, description: '' }]);
    expect(learnerFromFile('Essays/Dela Cruz, Juan P. - Essay 1.docx')).toBe('Dela Cruz, Juan P.');
    expect(learnerFromFile('Essays/Santos_Maria essay.jpg')).toBe('Santos Maria');
    expect(['Essay - Juan Dela Cruz.docx', 'Sanaysay_Maria Santos.docx', 'Final Output - Ana Reyes.docx', 'Juan Dela Cruz-Essay.docx', 'Ana-Marie Cruz.docx', 'Reyes, Ben T. (Essay No. 2).pdf',
      'Juan Dela Cruz Essay No. 2.docx', 'Grade 7 - Juan Dela Cruz.docx', 'Rizal - Juan Dela Cruz.docx', 'G7 Rizal - Santos, Maria L. - Essay.docx'].map(learnerFromFile))
      .toEqual(['Juan Dela Cruz', 'Maria Santos', 'Ana Reyes', 'Juan Dela Cruz', 'Ana-Marie Cruz', 'Reyes, Ben T.', 'Juan Dela Cruz', 'Juan Dela Cruz', 'Juan Dela Cruz', 'Santos, Maria L.']);
    expect(learnerFromFile('Noel Sec Cruz.docx')).toBe('Noel Sec Cruz');
    // A batch: the parts every file shares (a two-word section, a title) are dropped; every other part is masked.
    const batch = learnersOf(['Jose Rizal - Juan Dela Cruz.docx', 'Jose Rizal - Maria Santos.docx']);
    expect(batch.map((b) => b.name)).toEqual(['Juan Dela Cruz', 'Maria Santos']);
    const titled = learnersOf(['Essay 1 - My Family - Juan Dela Cruz.docx', 'Essay 1 - My Family - Ana Reyes.docx']);
    expect(titled.map((b) => b.name)).toEqual(['Juan Dela Cruz', 'Ana Reyes']);
    // One learner's essays: the shared part IS the name; it is the label and it is masked.
    const same = learnersOf(['Juan Dela Cruz - Pre-test.docx', 'Juan Dela Cruz - Post-test.docx']);
    expect(same.map((b) => b.name)).toEqual(['Juan Dela Cruz', 'Juan Dela Cruz']);
    expect(same[0].parts).toContain('Juan Dela Cruz');
    expect(batch[0].parts).toEqual(['Jose Rizal', 'Juan Dela Cruz']);
    // One file alone: whichever part is the name, all of them are masked.
    expect(learnersOf(['Jose Rizal - Juan Dela Cruz.docx'])[0].parts).toEqual(['Jose Rizal', 'Juan Dela Cruz']);
    const r = cleanEssayScores({ scores: [{ criterion: 'content and ideas', score: 12, reason: 'Clear.' }, { criterion: 'Organization', score: 3.3 }], feedback: 'Good start.' }, DEFAULT_RUBRIC);
    expect(r.scores.map((s) => s.score)).toEqual([10, 3.5, null]);
    expect(r.total).toBeNull();
    expect(r.max).toBe(20);
    expect(r.flags).toEqual(['Content and ideas score kept within 0 to 10', 'no score for Language and mechanics']);
  });

  it('checks the essays (names masked), saves suggested scores and records nothing', async () => {
    const ws = createVirtualWorkspace('KaTuro');
    ws.handle.saveVirtualFile('Essays/Dela Cruz, Juan P. - Essay.txt', 'My name is Dela Cruz, Juan P. Mixtures are everywhere: salt water, air and soil are mixtures because their parts keep their own properties.');
    ws.handle.saveVirtualFile('Essays/Santos, Maria L. - Essay.txt', 'Mixture is two thing mix. Like halo-halo it have many thing inside and you can see them.');
    ws.handle.saveVirtualFile('Essays/Rubric.txt', 'Content - 10 points. Language - 5 points.'); // in the folder, not an essay
    ws.files = ws.handle.getFiles();
    const prompts = [];
    callGeminiProxy.mockImplementation(async (req) => {
      const p = JSON.stringify(req.contents);
      prompts.push(p);
      return { text: JSON.stringify({ scores: [{ criterion: 'Content', score: p.includes('halo-halo') ? 6 : 9, reason: 'Uses examples.' }, { criterion: 'Language', score: p.includes('halo-halo') ? 2 : 5, reason: 'Grammar.' }], feedback: 'Nice examples. Check your grammar.' }) };
    });
    const res = await turn(ws, [{ id: 't1', tool: 'check_essays', label: 'Essays', args: { folder: 'Essays', rubricPath: 'Essays/Rubric.txt', criteria: [{ name: 'Content', points: 10 }, { name: 'Language', points: 5 }], question: 'What is a mixture?' } }]);
    expect(res.content, res.content).toMatch(/Checked 2 essay\(s\) with your criteria; average 11 of 15/);
    expect(res.content).toMatch(/SUGGESTED scores/);
    expect(res.content).toMatch(/Nothing was recorded/);
    expect(prompts.join('')).not.toMatch(/Dela Cruz|Santos/);
    const sheet = res.artifacts.find((a) => a.type === 'sheet');
    expect(sheet.spec.sheets[0].rows.map((r) => r.slice(0, 4))).toEqual([['Dela Cruz, Juan P.', 9, 5, 14], ['Santos, Maria L.', 6, 2, 8]]);
    expect(agentOfTool('check_essays')?.id).toBe('test-checker');
  });
});

describe('the shared pool', () => {
  it('keeps the order, runs a few at a time, and stops starting jobs after one fails', async () => {
    const { runPool } = await import('./pool');
    let running = 0;
    let most = 0;
    const out = await runPool([1, 2, 3, 4, 5], 2, async (x) => { running += 1; most = Math.max(most, running); await new Promise((r) => setTimeout(r, 5)); running -= 1; return x * 10; });
    expect(out).toEqual([10, 20, 30, 40, 50]);
    expect(most).toBe(2);
    const started = [];
    await expect(runPool([1, 2, 3, 4, 5], 1, async (x) => { started.push(x); if (x === 2) throw new Error('AI off'); })).rejects.toThrow('AI off');
    expect(started).toEqual([1, 2]);
  });

  it('a lesson plan that cannot be opened is asked about, not a raw error', async () => {
    const { findLesson } = await import('../agents/lessonHandoff');
    await expect(findLesson({ lessonPath: '1. Learning Materials/Learning Materials/Missing.docx', ctx: { readParsed: async () => { throw new Error('File not found'); } } })).rejects.toMatchObject({ code: 'NEEDS_INFO' });
    const plain = await findLesson({ lessonPath: '1. Learning Materials/Learning Materials/Notes.docx', ctx: { readParsed: async () => ({ text: 'just notes' }) } });
    expect(plain).toMatchObject({ title: 'Notes', path: '1. Learning Materials/Learning Materials/Notes.docx', competencies: [], objectives: [] });
  });
});
