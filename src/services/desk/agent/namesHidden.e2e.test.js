/**
 * No learner's name and no LRN in ANY prompt, whatever tool the job runs (RA 10173): a lesson plan, letter or deck
 * that names learners of the class records, written in any order, in the text, the file's name and the chat.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Document, Packer, Paragraph, Table, TableRow, TableCell } from 'docx';
import { callGeminiProxy } from '../../geminiConfig';
import { runDeskAgentTurn, clearAnswerMemory } from './deskAgent';
import { createNameMasker } from './privacy';
import { resetTaskActionSupport } from './llm';
import { useDeskStore } from '../../../store/deskStore';
import { createVirtualWorkspace, flattenFileTree, readFileBytes } from '../../localFileSystem';
import { buildClassRecordWorkbook } from '../generators/xlsxWriters';
import { buildDocx } from '../generators/docxFromSpec';
import { buildPptx } from '../generators/pptxFromSpec';
import { normalizeDocumentSpec, normalizeSlidesSpec } from '../docSpec';
import { readDocument } from '../readers/index';
import { WEIGHT_PRESETS } from '../depedGrading';
import { clearKnownLearners } from '../records/knownLearners';
import { clearRecordDetection } from '../records/recordDetect';
import { extractGuideSequence } from '../teaching/guideImport';

vi.mock('../../geminiConfig', () => ({ callGeminiProxy: vi.fn() }));

const RECORD = '6. Score Sheets/Grade 7 - Rizal - Science.xlsx';
const OTHER = '6. Score Sheets/Grade 8 - Luna - Mathematics.xlsx';
const PLAN = '2. Lesson Plans/Science 7/Lesson Plan for Juan Dela Cruz - Term 1 Week 3.docx';
const DECK = '3. Slides/Science 7/Maria Santos report.pptx';
const LETTER = '1. Learning Materials/Letter for PEÑA_CARLO_MIGUEL.docx';
const SAID = [
  'Dela Cruz, Juan P. was absent on Monday.', 'Juan P. Dela Cruz and Juan Dela Cruz need help.', 'DELA CRUZ JUAN is in group 2 with MARIA SANTOS.',
  'Call the mother of Santos, Maria L. (LRN 136512340003, or 136512-340001).', 'Carlo Miguel Peña, Carlo M. Pena and Carlo Peña of Grade 8 visit.',
  'Barangay Santos and the town of Rizal are near the school.',
];
// Any part that says who it is; "Santos" and "Rizal" alone are ordinary words.
const LEAK = /dela[\s_]*cruz|maria[\s_]+(?:l\.?[\s_]+)?santos|santos,?[\s_]+maria|pe(?:ñ|n)a\b|carlo|136512/i;

const record = (subject, learners) => buildClassRecordWorkbook({
  meta: { subject }, weights: WEIGHT_PRESETS.scienceMath,
  hps: { ww: [10, ...Array(9).fill(null)], pt: Array(10).fill(null), qa: [null] }, learners, withLrn: true,
});
const lessonDoc = (title = 'Lesson') => buildDocx(normalizeDocumentSpec({
  title, blocks: [{ type: 'table', columns: ['', 'Session 1'], rows: [['Learning Competency', '• Help Juan Dela Cruz describe atoms\n• Explain how salt dissolves']] }, ...SAID.map((text) => ({ type: 'paragraph', text }))],
}));
const formDoc = async () => new Uint8Array(await Packer.toArrayBuffer(new Document({ sections: [{ children: [
  new Paragraph('Parent of Juan Dela Cruz: ____________'), new Paragraph('Remarks: ____________'), new Paragraph('{{remark}}'),
  new Table({ rows: [new TableRow({ children: [new TableCell({ children: [new Paragraph('Adviser')] }), new TableCell({ children: [new Paragraph('')] })] })] }),
] }] })));

async function home(more = {}) {
  const ws = createVirtualWorkspace('Files of Juan Dela Cruz');
  ws.handle.katuroHome = true;
  const files = {
    [RECORD]: await record('Science', [{ name: 'Dela Cruz, Juan P.', lrn: '136512340001', gender: 'M' }, { name: 'Santos, Maria L.', lrn: '136512340003', gender: 'F' }]),
    [OTHER]: await record('Mathematics', [{ name: 'Peña, Carlo Miguel T.', lrn: '136512340009', gender: 'M' }, { name: 'Abad, Lea', lrn: '136512340010', gender: 'F' }]),
    [PLAN]: await lessonDoc(),
    [DECK]: await buildPptx(normalizeSlidesSpec({ title: 'Report', slides: [{ title: 'Groups', bullets: SAID.slice(0, 4) }] })),
    [LETTER]: await lessonDoc('Letter'),
    '1. Learning Materials/form.docx': await formDoc(),
    ...more,
  };
  for (const [path, bytes] of Object.entries(files)) ws.handle.saveVirtualFile(path, bytes);
  ws.files = ws.handle.getFiles();
  return ws;
}
const everything = () => JSON.stringify(callGeminiProxy.mock.calls.map(([o]) => o.contents));
const run = (workspace, tasks, more = {}) => runDeskAgentTurn({ prompt: 'go', workspace, user: { uid: 'u1' }, profile: { fullName: 'Ana Reyes', school: 'Rizal NHS' }, autoApprove: true, ...(tasks ? { confirmedPlan: { reply: '', tasks: [].concat(tasks).map((t, i) => ({ id: `t${i + 1}`, label: t.tool, ...t })) } } : {}), ...more });
const reply = (value) => callGeminiProxy.mockImplementation(async () => ({ text: typeof value === 'string' ? value : JSON.stringify(value), finishReason: 'STOP' }));

beforeEach(() => {
  useDeskStore.setState({ agentRules: {}, myClasses: [] });
  resetTaskActionSupport();
  clearAnswerMemory();
  clearKnownLearners();
  clearRecordDetection();
  callGeminiProxy.mockReset();
});

const ASK = 'For Juan Dela Cruz (LRN 136512340001) and SANTOS, MARIA L.';
const src = { sourcePaths: [PLAN, LETTER], instructions: ASK };
const spec = { title: 'Letter for Juan Dela Cruz', type: 'document', blocks: [{ type: 'paragraph', text: `One\nJuan Dela Cruz\n${SAID.join('\n')}` }] };
const JOBS = {
  make_test: { recordPath: RECORD, column: 'Written Work 2', topic: 'Help Juan Dela Cruz', title: 'Quiz of Maria Santos', items: 2, lessonPath: PLAN, ...src },
  're-test': { tool: 'make_test', recordPath: RECORD, column: 'Written Work 2', items: 2, skills: ['Help Juan Dela Cruz describe atoms'], learners: ['Juan Dela Cruz'], ...src },
  make_slides: { subject: 'Science', gradeLevel: 'Grade 7', lessonPath: PLAN, ...src },
  'make_slides, its topic': { tool: 'make_slides', topic: 'Atoms for Juan Dela Cruz', subject: 'Science', ...src },
  'write_document (letter)': { tool: 'write_document', docType: 'letter', title: 'Letter for Juan Dela Cruz', ...src },
  'write_document (dll)': { tool: 'write_document', docType: 'dll', title: 'DLL for Juan Dela Cruz', subject: 'Science', gradeLevel: 'Grade 7', ...src },
  'write_document (summary)': { tool: 'write_document', docType: 'summary', ...src },
  answer_from_files: { paths: [PLAN, DECK, LETTER, RECORD], question: 'How is Juan Dela Cruz?' },
  make_spreadsheet: { title: 'Visits of Juan Dela Cruz', ...src },
  make_remedial_package: { competency: 'Help Juan Dela Cruz describe atoms', sourcePaths: [PLAN] },
  translate_document: { path: PLAN, language: 'Filipino' },
  edit_slides: { path: DECK, instructions: 'Make it shorter for Juan Dela Cruz' },
  edit_file: { path: LETTER, instructions: 'Say that Juan Dela Cruz passed' },
  understand_file: { path: LETTER },
  use_template: { templatePath: LETTER, title: 'For Maria Santos', instructions: ASK, sourcePaths: [PLAN] },
  fill_word_form: { path: '1. Learning Materials/form.docx', ...src },
  fill_template: { templatePath: '1. Learning Materials/form.docx', ...src },
  check_essays: { paths: [LETTER], question: 'What did Juan Dela Cruz do?', rubricPath: PLAN },
  read_memo: { path: LETTER },
  extract_table: { path: PLAN },
  compare_files: { pathA: PLAN, pathB: LETTER },
  transfer_data: { sourcePath: LETTER, targetPath: PLAN, instructions: ASK },
};

describe('no learner name or LRN in any prompt', () => {
  it.each(Object.entries(JOBS))('%s', async (name, { tool = name, ...args }) => {
    reply({ title: 'T', items: [{ question: 'Q1?', choices: ['a', 'b', 'c', 'd'], answer: 'A' }], slides: [{ title: 'S', bullets: ['x'] }], blocks: [{ type: 'paragraph', text: 'x' }], sheets: [], days: [{ day: 'Monday', topic: 'Help Juan' }], answer: 'ok' });
    await run(await home(), { tool, args }, { prompt: `${name} for Juan Dela Cruz` });
    expect(callGeminiProxy).toHaveBeenCalled();
    expect(everything()).not.toMatch(LEAK);
    expect(everything()).toMatch(/LearnerQX\d{3}|⟪1⟫/); // the translator and the slide editor use their own marks
  });

  it('revise_document, the chat and the planner (history, file list, attached and open files)', async () => {
    reply({ title: 'T', blocks: [{ type: 'paragraph', text: 'x' }] });
    await run(await home(), { tool: 'revise_document', args: { instructions: ASK } }, { activeArtifact: { type: 'document', title: spec.title, spec, files: [] } });
    expect(everything()).not.toMatch(LEAK);
    callGeminiProxy.mockReset();
    reply({ reply: 'LearnerQX001 is fine.', tasks: [] });
    const res = await run(await home(), null, {
      prompt: 'How is Juan Dela Cruz doing in the plan?', attachedPaths: [PLAN], activeFile: { kind: 'file', path: DECK }, activeArtifact: { type: 'document', title: spec.title, spec },
      history: [{ role: 'user', content: 'Who is absent?' }, { role: 'assistant', content: 'DELA CRUZ, JUAN P. (136512340001)' }],
    });
    expect(everything()).not.toMatch(LEAK);
    expect(res.content).toMatch(/is fine\./);
    expect(res.content).not.toContain('LearnerQX001');
  });

  it('a path with a name is hidden and the real file still opened; a name is turned back as the teacher wrote it', async () => {
    let n = 0;
    callGeminiProxy.mockImplementation(async ({ contents }) => {
      n += 1;
      const text = JSON.stringify(contents);
      if (n > 1) return { text: `${/(LearnerQX\d{3}[a-z]?) (?:and|was)/.exec(text)?.[1]} was absent.` };
      const path = /2\. Lesson Plans\/Science 7\/[^"\\(]*?\.docx/.exec(text)[0];
      expect(path).toMatch(/Lesson Plan for LearnerQX\d{3}[a-z]? - Term 1 Week 3\.docx/);
      return { text: JSON.stringify({ reply: 'Reading it.', tasks: [{ id: 't1', tool: 'answer_from_files', args: { paths: [path], question: `About ${/for (LearnerQX\d{3}[a-z]?)/.exec(path)[1]}` } }] }) };
    });
    const res = await run(await home(), null, { prompt: 'What does the plan say about Juan Dela Cruz?' });
    expect(everything()).not.toMatch(LEAK);
    expect(everything()).toContain('need help'); // the plan was really read
    expect(res.content).toContain('Dela Cruz, Juan P. was absent.'); // as the plan has it
    expect(res.content).not.toContain("couldn't find");
  });

  it('the planner drops a detail of a path, or the teacher names the file another way: the real file is opened', async () => {
    const essay = '5. Checked Papers/JuanDelaCruz_Essay.docx';
    const ws = await home({ [essay]: await lessonDoc('Essay') });
    const open = async (prompt, pathIn) => {
      callGeminiProxy.mockReset();
      let n = 0;
      callGeminiProxy.mockImplementation(async ({ contents }) => {
        n += 1;
        return { text: n > 1 ? 'It is about atoms.' : JSON.stringify({ reply: 'Reading it.', tasks: [{ id: 't1', tool: 'answer_from_files', args: { paths: [pathIn(contents.map((c) => c.parts.map((p) => p.text).join('\n')).join('\n'))], question: 'What is it about?' } }] }) };
      });
      const res = await run(ws, null, { prompt });
      expect(everything()).not.toMatch(LEAK);
      expect(callGeminiProxy).toHaveBeenCalledTimes(2);
      expect(res.content).toContain('It is about atoms.');
      expect(res.content).toContain(`Using the file: ${essay}.`); // it was named another way
      expect(res.content).not.toContain("couldn't find");
    };
    await open('What is the essay about?', (t) => /5\. Checked Papers\/LearnerQX\d+[a-z]_Essay/.exec(t)[0].replace(/QX0+(\d+)[a-z]/, '-qx$1'));
    await open('Open JuanDelaCruz_Essay', (t) => /"(ItemQX\d+)" is the file 5\. Checked Papers\/LearnerQX\d+[a-z]_Essay\.docx/.exec(t)[1]);
    await open('Open juan dela cruz essay', () => 'LearnerQX001a essay');
  });

  it('a skill that comes back with its name in another order is still that skill', async () => {
    callGeminiProxy.mockImplementation(async ({ contents }) => {
      const code = /Help (LearnerQX\d{3}) describe atoms/.exec(JSON.stringify(contents))[1];
      return { text: JSON.stringify({ title: 'Quiz', items: [`help ${code} describe atoms`, 'Explain how salt dissolves'].map((skill) => ({ question: `${skill}?`, choices: ['a', 'b', 'c', 'd'], answer: 'A', skill })) }) };
    });
    const res = await run(await home(), { tool: 'make_test', args: { ...JOBS.make_test, title: 'Quiz', topic: 'Dela Cruz, Juan P.: atoms', instructions: '' } });
    expect(res.content).toContain('Made "Quiz"');
    expect(res.content).not.toContain('No item is marked');
  });

  it('a class record that cannot be read: the files are not sent, and nothing is promised', async () => {
    reply({ title: 'T', slides: [{ title: 'S', bullets: ['x'] }] });
    const broken = { [RECORD]: new Uint8Array([80, 75, 3, 4, 9, 9, 9]) };
    const own = await run(await home(broken), { tool: 'make_slides', args: JOBS.make_slides });
    expect(own.content).toMatch(/Needs your input[^]*could not read Grade 7 - Rizal - Science\.xlsx[^]*cannot hide[^]*did not send your files/);
    expect(callGeminiProxy).not.toHaveBeenCalled();
    // Another grade's record: the job is done, and said.
    const other = await run(await home(broken), { tool: 'make_slides', args: { ...JOBS.make_slides, gradeLevel: 'Grade 8', subject: 'Mathematics' } });
    expect(other.content).toContain('Please check:** I could not read Grade 7 - Rizal - Science.xlsx, so the name of a learner who is only there was not hidden');
    // Names not protected: the teacher chose it, nothing is held.
    const off = await run(await home(broken), { tool: 'make_slides', args: JOBS.make_slides }, { privacyMode: false });
    expect(off.content).not.toContain('could not read Grade 7');
  });

  it('another class\'s damaged record stops no other job; the job\'s own section does', async () => {
    const DAMAGED = '6. Score Sheets/Grade 9 - Mabini - English.xlsx';
    const broken = { [DAMAGED]: new Uint8Array([80, 75, 3, 4, 9, 9, 9]) };
    for (const [name, args] of Object.entries({ read_memo: JOBS.read_memo, answer_from_files: { ...JOBS.answer_from_files, paths: [LETTER] }, 'write_document (letter)': JOBS['write_document (letter)'], translate_document: JOBS.translate_document, make_slides: JOBS.make_slides, 'make_slides, its topic': JOBS['make_slides, its topic'], make_test: JOBS.make_test })) {
      callGeminiProxy.mockReset();
      clearAnswerMemory();
      reply({ title: 'T', slides: [{ title: 'S', bullets: ['x'] }], blocks: [{ type: 'paragraph', text: 'x' }], t: [], items: [] });
      const { tool = name, ...rest } = args;
      const res = await run(await home(broken), { tool, args: rest });
      expect(callGeminiProxy, name).toHaveBeenCalled();
      expect(res.content, name).not.toContain('did not send your files');
      expect(res.content, name).toContain('Please check:** I could not read Grade 9 - Mabini - English.xlsx');
      expect(everything(), name).not.toMatch(LEAK);
    }
    const slides = async (args) => (await run(await home(broken), { tool: 'make_slides', args: { ...JOBS.make_slides, gradeLevel: 'Grade 9', ...args } })).content;
    expect(await slides({})).toContain('did not send your files');
    expect(await slides({ section: 'Mabini' })).toContain('did not send your files');
    expect(await slides({ section: 'Luna' })).not.toContain('did not send your files');
  });

  it('a test for a class whose own record cannot be read: the reason, and what to do', async () => {
    for (const bytes of [new Uint8Array([80, 75, 3, 4, 9, 9, 9]), new TextEncoder().encode('not a workbook')]) {
      for (const privacyMode of [true, false]) {
        const { recordPath, column, items } = JOBS.make_test;
        const res = await run(await home({ [RECORD]: bytes }), { tool: 'make_test', args: { recordPath, column, items, topic: 'Atoms' } }, { privacyMode });
        expect(res.content).toMatch(/Needs your input[^]*could not read Grade 7 - Rizal - Science\.xlsx \(it may be open in Excel, locked or damaged\)\. Close or fix it, or move it out of 6\. Score Sheets/);
        expect(res.content).not.toContain('No E-Class Record table');
      }
    }
  });

  it('a record that cannot be read, in a chat without files: said once, until KaTuroDesk is opened again', async () => {
    const broken = { '6. Score Sheets/Grade 9 - Mabini - English.xlsx': new TextEncoder().encode('this is not a workbook') };
    reply({ reply: 'Good morning.', tasks: [] });
    const ws = await home(broken);
    const say = async (prompt) => (await run(ws, null, { prompt })).content;
    expect(await say('Any tips for a good day of teaching?')).toMatch(/^Good morning\.\n\n\*\*Please check:\*\* I could not read Grade 9 - Mabini - English\.xlsx[^]*is not hidden from the AI/);
    expect(await say('And another tip for the afternoon?')).toBe('Good morning.');
    expect(await say('Any tips for a good day of teaching?')).toBe('Good morning.');
  });

  it('an anonymous file keeps its own "Learner 12"; a learner the AI made up is said; no code is ever saved', async () => {
    const many = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`5. Checked Papers/Rosales${'abcdefghijklmno'[i]}, Ana.docx`, new Uint8Array([1])]));
    many['6. Score Sheets/Grade 10 - Silang - Filipino.xlsx'] = await record('Filipino', Object.keys(many).map((p, i) => ({ name: p.split('/')[1].replace('.docx', ''), lrn: String(136512350000 + i), gender: 'F' })));
    const anon = '1. Learning Materials/Anonymous results.docx';
    many[anon] = await buildDocx(normalizeDocumentSpec({ title: 'Results', blocks: [{ type: 'paragraph', text: 'Learner 12 got 5 and LearnerQX012 got 7.' }] }));
    callGeminiProxy.mockImplementation(async () => ({ text: JSON.stringify({ title: 'Summary', blocks: [{ type: 'paragraph', text: 'Learner 12 got 5, LearnerQX012 got 7, LearnerZQ088 was absent.' }] }) }));
    const ws = await home(many);
    const res = await run(ws, { tool: 'write_document', args: { docType: 'summary', title: 'Summary', sourcePaths: [anon] } }, { prompt: 'Summarize' });
    const file = res.createdFiles.find((f) => f.format === 'docx');
    const { text } = await readDocument({ bytes: await readFileBytes(ws.handle, file.path), name: file.name });
    expect(text).toContain('Learner 12 got 5, LearnerQX012 got 7, a learner was absent.');
    expect(text).not.toContain('Rosales');
    expect(res.content).toContain('Please check:** the AI wrote a learner I could not match to a name');
  });

  it('records are read once, again only when they change; one that cannot be read later keeps its names', async () => {
    const { knownLearners } = await import('../records/knownLearners');
    const bytes = await record('Science', [{ name: 'Dela Cruz, Juan P.', lrn: '136512340001', gender: 'M' }]);
    const read = vi.fn(async () => readDocument({ bytes, name: 'r.xlsx' }));
    const file = { path: RECORD, lastModified: 1, size: 5 };
    expect((await knownLearners([file], read)).lists.flat()).toEqual(['Dela Cruz, Juan P.']);
    await knownLearners([file], read);
    expect(read).toHaveBeenCalledTimes(1);
    const locked = await knownLearners([{ ...file, lastModified: 2 }], async () => { throw new Error('EBUSY'); });
    expect(locked).toEqual({ lists: [['Dela Cruz, Juan P.']], unread: [] });
  });

  it('a curriculum guide read for the lesson sequence', async () => {
    reply({ items: [] });
    const ws = await home();
    const readParsed = async (p) => readDocument({ bytes: await readFileBytes(ws.handle, p), name: p.split('/').pop() });
    await extractGuideSequence({ parsed: { text: `${SAID.join('\n')}\n`.repeat(3) }, subject: 'Science', grade: 'Grade 7', term: 1, files: flattenFileTree(ws.files), readParsed });
    expect(callGeminiProxy).toHaveBeenCalled();
    expect(everything()).not.toMatch(LEAK);
  });
});

// What mask() gives, to read: #1 is the first code, #1a another way to write the same.
const seen = (masked) => masked.replace(/\uFDD0(\d+):(\d+)\uFDD1/g, (_, n, form) => `#${n}${' abcdefghijklmnopqrt'[form].trim()}`);

describe('the masker', () => {
  const masker = (...lists) => { const m = createNameMasker(); lists.forEach((l) => m.addKnown(l)); return m; };

  it('every order and case is the same learner, with one code; a surname, a first name and a place are not names', () => {
    const m = masker(['Dela Cruz, Juan P.', 'Santos, Maria L.', 'Rizal, Ana', 'Reyes, Jose Mari D. Jr.']);
    for (const s of ['Dela Cruz, Juan P.', 'Juan P. Dela Cruz', 'Juan Dela Cruz', 'DELA CRUZ, JUAN', 'Dela Cruz Juan P.', 'juan  dela cruz', 'Juan_Dela_Cruz', 'Juan Perez Dela Cruz', 'Dela Cruz,\nJuan']) {
      expect(seen(m.mask(`x ${s} y`)), s).toMatch(/^x #1[a-z]?(?:\s+#1[a-z]?)? y$/);
      expect(m.unmask(m.mask(`x ${s} y`)), s).toBe(`x ${s} y`);
    }
    expect(seen(m.mask('Reyes, Jose Mari / Jose Mari D. Reyes Jr. / Jose Reyes'))).toBe('#2 / #2a / #2b');
    const plain = 'Grade 7 Rizal, Barangay Santos, Dr. Jose Rizal, Juan and Maria; Reyes; Cruz';
    expect(m.mask(plain)).toBe(plain);
    expect(seen(m.mask('{"text":"Group:\\nJuan Dela Cruz\\nMaria Santos"}'))).toMatch(/^\{"text":"Group:\\n#1[a-z]?\\n#3"\}$/);
    expect(seen(m.mask('Dela Cruz | Juan | 88'))).toMatch(/^#1[a-z] \| #1[a-z] \| 88$/);
    expect(seen(m.mask('Absent: Maria Santos, Dela Cruz, Ju…'))).toMatch(/^Absent: #3, #1[a-z]…$/);
  });

  it('two learners of nearly one name keep their own codes; a name from a table is turned back as the table has it', () => {
    const m = createNameMasker();
    m.addNames(['Cruz, Ana', 'Cruz, Ana M.', 'Cruz, Ana Marie']);
    expect(seen(m.mask('Ana Cruz; Cruz, Ana M.; Ana Marie Cruz'))).toBe('#1a; #2; #3a');
    const k = masker(['DELA CRUZ, JUAN P.']);
    expect(k.unmask(k.mask('write to juan dela cruz'))).toBe('write to juan dela cruz');
    k.addNames(['Dela Cruz, Juan P.']);
    expect(k.unmask('\uFDD01:0\uFDD1')).toBe('Dela Cruz, Juan P.');
  });

  it('LRNs are hidden and come back; more than 999 learners', () => {
    const m = masker(['Dela Cruz, Juan P.']);
    const s = 'LearnerQX001 is the example. Juan Dela Cruz 136512340001 and 1365 1234 0001, total 1250';
    const hidden = m.mask(s);
    expect(seen(hidden)).toBe('LearnerQX001 is the example. #1 #2 and #3, total 1250');
    expect(m.unmask(hidden)).toBe(s);
    const letters = (n) => [...String(n).padStart(4, '0')].map((d) => 'abcdefghij'[d]).join('');
    const big = createNameMasker();
    const names = Array.from({ length: 1200 }, (_, i) => `Sur${letters(i)}, First${letters(i)}`);
    big.addNames(names);
    expect(big.unmask(big.mask(names[1100]))).toBe(names[1100]);
    const text = `${names.slice(0, 600).join(' reads well. ')} `.repeat(4);
    const t = performance.now();
    big.mask(text);
    expect(performance.now() - t).toBeLessThan(1500); // about 40 ms here
  });

  it('two files whose names differ only in how the learner is written stay two files', () => {
    const m = masker(['Dela Cruz, Juan P.']);
    const files = ['A/Juan Dela Cruz.docx', 'A/Dela Cruz, Juan P.docx', 'A/Notes.docx'];
    m.addPaths(files);
    const hidden = files.map((f) => m.mask(f));
    expect(new Set(hidden).size).toBe(3);
    expect(hidden.map((f) => m.unmask(f))).toEqual(files);
  });

  it('a changed file keeps each name as it had it', () => {
    const m = masker(['Dela Cruz, Juan P.']);
    m.mask('juan dela cruz');
    expect(m.respell({ text: 'Dear JUAN DELA CRUZ, hello' }, ['Name: Dela Cruz, Juan P.', 'x'])).toEqual({ text: 'Dear Dela Cruz, Juan P., hello' });
  });
});
