/** Phase 8: the Competency library (competencyLibrary.js, learningAreas.js). */
import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import * as XLSX from 'xlsx';
import { buildDocx } from '../generators/docxFromSpec.js';
import { readDocument } from '../readers/index.js';
import { learnersInFile } from '../records/learnerList.js';
import { createNameMasker } from '../agent/privacy.js';
import { subjectKey, gradeKey, gradeIn, subjectIn, periodsIn, periodLabel, weeksAsked, weeksIn, weeksLabel } from './learningAreas.js';
import { DAMAGED_FILE, LIBRARY_FILE, reviewFile, readCode, readCompetencies, copyWithAI, syncLibrary, loadLibrary, updateLibrary, confirmFile, editEntries, removeEntry, groupsOf, pickCompetencies } from './competencyLibrary.js';

const BOW = '1. Learning Materials/Competency library/BOW Science Grade 7.docx';
const bowDocx = () => buildDocx({
  title: 'Budget of Work',
  blocks: [{ type: 'table', columns: ['Quarter', 'Week', 'Learning Competencies', 'Code', 'No. of Days'], rows: [
    ['Quarter 1', 'Week 1-2', 'Describe the components of a scientific investigation', 'S7MT-Ia-1', '8'],
    ['', 'Week 3', 'Investigate properties of unsaturated or saturated solutions', 'S7MT-Ic-2', '4'],
    ['', '', 'Express concentrations of solutions quantitatively', 'S7MT-Id-3', '4'],
    ['Quarter 2', '1', 'Identify parts of the microscope and their functions', 'S7LT-IIa-1', '4'],
    ['', 'Week 2', 'Summative test', '', '1'],
  ] }],
});
const parse = async (bytes, name) => readDocument({ bytes, name });

/** A KaTuro folder in memory. */
function folder() {
  const text = new Map();
  const io = { exists: async (p) => text.has(p), readText: async (p) => text.get(p), writeText: async (p, t) => { text.set(p, t); } };
  return { io, text };
}

describe('how teachers write subjects, grades, terms and weeks', () => {
  it('one key per subject; a longer name is another subject', () => {
    expect(subjectKey('AP')).toBe(subjectKey('Araling Panlipunan (AP)'));
    expect(subjectKey('Math')).toBe(subjectKey('Mathematics'));
    expect(subjectKey('EsP')).toBe(subjectKey('GMRC / Values Education'));
    expect(subjectKey('General Mathematics')).not.toBe(subjectKey('Mathematics'));
    expect(subjectKey('Filipino sa Piling Larang')).not.toBe(subjectKey('Filipino'));
    expect(subjectIn('BOW_General Mathematics_G11')).toBe('General Mathematics');
    expect(subjectIn('AP 8 curriculum guide')).toBe('Araling Panlipunan');
  });
  it('grades, terms and weeks; what is not clear is blank', () => {
    expect([gradeKey('Grade 7'), gradeKey('G10'), gradeKey('Kinder'), gradeKey('7-10'), gradeKey('13')]).toEqual(['7', '10', 'K', '', '']);
    expect([gradeIn('CG_Science_Grade 7'), gradeIn('Science Grades 7-10'), gradeIn('Grade 7 and Grade 8')]).toEqual(['7', '', '']);
    expect([periodLabel('1st Quarter'), periodLabel('Q3'), periodLabel('Unang Markahan'), periodLabel('Term 2'), periodLabel('2'), periodLabel('Quarter IV')]).toEqual(['Quarter 1', 'Quarter 3', 'Quarter 1', 'Term 2', 'Term 2', 'Quarter 4']);
    expect(periodsIn('for this term i need a plan')).toEqual([]);
    expect(periodsIn('Term 4')).toEqual([]);
    expect([weeksIn('Week 1-2'), weeksIn('W3'), weeksIn('Weeks 4 and 5'), weeksIn('ika-3 linggo'), weeksIn('3'), weeksIn('3', true), weeksIn('1, 2', true)]).toEqual([[1, 2], [3], [4, 5], [3], [], [3], [1, 2]]);
  });
  it('a K to 12 code tells the grade, quarter and weeks', () => {
    expect(readCode('(S7MT-Ia-1)')).toEqual({ code: 'S7MT-Ia-1', subject: 'Science', grade: '7', term: 'Quarter 1', weeks: [1] });
    expect(readCode('EN10LC-IV-c-3')).toMatchObject({ subject: 'English', grade: '10', term: 'Quarter 4', weeks: [3] });
    expect(readCode('M8AL-IIIc-d-1')).toMatchObject({ subject: 'Mathematics', grade: '8', term: 'Quarter 3', weeks: [3, 4] });
    expect(readCode('EsP8PIIa-5.1')).toMatchObject({ code: 'EsP8PIIa-5.1', subject: 'EsP', grade: '8', term: 'Quarter 2', weeks: [1] });
    expect(readCode('TLE_AFAT7SW-Ia-1')).toMatchObject({ code: 'TLE_AFAT7SW-Ia-1', grade: '7', weeks: [1] });
    expect(readCode('MT1PA-Ia-i-1').weeks).toHaveLength(9);
    expect(readCode('SCI7-Q1-01')).toBeNull();
    expect(readCode('A4-size')).toBeNull();
  });
});

describe('reading a guide by code', () => {
  it('a Budget of Work table: quarter, weeks, code and text, with merged cells carried down', async () => {
    const { entries, unclear } = readCompetencies(await parse(await bowDocx(), 'BOW Science Grade 7.docx'), 'BOW Science Grade 7.docx');
    expect(unclear).toBe(0);
    expect(entries.slice(0, 4)).toEqual([
      { subject: 'Science', grade: '7', term: 'Quarter 1', weeks: [1, 2], code: 'S7MT-Ia-1', text: 'Describe the components of a scientific investigation' },
      { subject: 'Science', grade: '7', term: 'Quarter 1', weeks: [3], code: 'S7MT-Ic-2', text: 'Investigate properties of unsaturated or saturated solutions' },
      { subject: 'Science', grade: '7', term: 'Quarter 1', weeks: [3], code: 'S7MT-Id-3', text: 'Express concentrations of solutions quantitatively' },
      { subject: 'Science', grade: '7', term: 'Quarter 2', weeks: [1], code: 'S7LT-IIa-1', text: 'Identify parts of the microscope and their functions' },
    ]);
  });

  it('an Excel guide for several grades: band rows, a code inside the text, split by grade', async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Budget of Work in Mathematics'],
      ['Learning Competencies (with code)', 'Week'],
      ['GRADE 7'], ['Term 1'],
      ['Describe well-defined sets and subsets (M7NS-Ia-1)', 1],
      ['Illustrate the union and intersection of sets', 2],
      ['GRADE 8'], ['Term 1'],
      ['Factor completely different types of polynomials (M8AL-Ia-b-1)', 'Week 1'],
    ]), 'BOW');
    const parsed = await parse(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })), 'BOW Math.xlsx');
    const { entries } = readCompetencies(parsed, 'BOW Math.xlsx');
    expect(groupsOf(entries).map((g) => [g.title, g.entries.length])).toEqual([['Mathematics, Grade 7', 2], ['Mathematics, Grade 8', 1]]);
    expect(entries[0]).toEqual({ subject: 'Mathematics', grade: '7', term: 'Term 1', weeks: [1], code: 'M7NS-Ia-1', text: 'Describe well-defined sets and subsets' });
    expect(entries[1]).toMatchObject({ code: '', weeks: [2] });
    expect(entries[2]).toMatchObject({ grade: '8', term: 'Term 1', weeks: [1] });
  });

  it('paragraphs that carry a code; a row whose columns are not clear is left out and counted', () => {
    const { entries } = readCompetencies({ kind: 'docx', text: 'Quarter 1\n1. Describe the components of a scientific investigation (S7MT-Ia-1)\nSome other paragraph about teaching.', tables: [] }, 'CG.docx');
    expect(entries).toEqual([{ subject: 'Science', grade: '7', term: 'Quarter 1', weeks: [1], code: 'S7MT-Ia-1', text: 'Describe the components of a scientific investigation' }]);
    const odd = readCompetencies({ kind: 'docx', text: '', tables: [{ rows: [['Week', 'Learning Competency', 'Code'], ['Describe something well', 'S7MT-Ia-1'], ['1', 'Describe mixtures and substances', 'S7MT-Ia-2']] }] }, 'Science 7.docx');
    expect(odd.unclear).toBe(1);
    expect(odd.entries).toHaveLength(1);
  });
});

describe('the AI only copies', () => {
  const text = 'Grade 5 English\nThe learners should be able to use compound sentences to show cause and effect.\nThey infer the meaning of unfamiliar words using context clues.';
  it('what is not word for word in the file, or has a code the file does not have, is dropped', async () => {
    const llm = vi.fn(async () => ({ items: [
      { text: 'use compound sentences to show cause and effect', code: '', quarterOrTerm: '', weeks: '' },
      { text: 'use compound sentences to show cause and effect in essays', code: '' },
      { text: 'infer the meaning of unfamiliar words using context clues', code: 'EN5V-Ia-12' },
      { text: 'Write a five-paragraph essay', code: '' },
    ] }));
    const out = await copyWithAI({ text, name: 'English Grade 5.pdf', llm });
    expect(out.entries).toEqual([{ subject: 'English', grade: '5', term: '', weeks: [], code: '', text: 'use compound sentences to show cause and effect' }]);
    expect(out.dropped).toBe(3);
  });
});

describe('the library: read once, confirmed, read again when changed', () => {
  const file = (path, size, lastModified) => ({ path, size, lastModified });
  async function setup() {
    const { io, text } = folder();
    const bytes = await bowDocx();
    const readParsed = vi.fn(async (p) => parse(bytes, p.split('/').pop()));
    return { io, text, readParsed };
  }
  const want = { subject: 'Science', grade: 'Grade 7', term: 'Quarter 1', week: 3 };

  it('a file is read once; nothing is used before the teacher confirms; a changed file is confirmed again', async () => {
    const { io, readParsed } = await setup();
    const files = [file(BOW, 100, 1), file(LIBRARY_FILE, 5, 1), file('2. Lesson Plans/x.docx', 1, 1)];
    expect((await syncLibrary({ io, files, readParsed })).read).toEqual([BOW]);
    expect((await syncLibrary({ io, files, readParsed })).read).toEqual([]);
    expect(readParsed).toHaveBeenCalledTimes(1);
    expect(pickCompetencies(await loadLibrary(io), want, files)).toEqual({ status: 'none', waiting: [BOW] });

    const lib = await updateLibrary(io, (l) => confirmFile(l, BOW));
    expect(pickCompetencies(lib, want, files).items.map((c) => c.code)).toEqual(['S7MT-Ic-2', 'S7MT-Id-3']);

    const changed = [file(BOW, 120, 2)];
    expect(pickCompetencies(lib, want, changed).status).toBe('none'); // not used even before it is read again
    const again = await syncLibrary({ io, files: changed, readParsed });
    expect(again.lib.files[BOW].status).toBe('review');
  });

  it('a stale or partial file list takes nothing out; only a guide that is really gone, and only for the panel', async () => {
    const { io, text, readParsed } = await setup();
    text.set(BOW, 'the file');
    await syncLibrary({ io, files: [file(BOW, 100, 1)], readParsed });
    await updateLibrary(io, (l) => confirmFile(l, BOW));
    expect((await syncLibrary({ io, files: [], readParsed, prune: true })).lib.files[BOW].status).toBe('confirmed');
    text.delete(BOW);
    expect((await syncLibrary({ io, files: [], readParsed })).lib.files[BOW].status).toBe('confirmed');
    expect((await syncLibrary({ io, files: [], readParsed, prune: true })).lib.files).toEqual({});
  });

  it('a guide that cannot be reached now is not gone; what the reader could not open is told', async () => {
    const { io, readParsed } = await setup();
    const { lib } = await syncLibrary({ io, files: [file(BOW, 100, 1)], readParsed: async (p) => ({ ...(await readParsed(p)), warnings: ['Page 2: damaged'] }) });
    expect(lib.files[BOW].warnings).toEqual(['Page 2: damaged']);
    const busy = { ...io, exists: async (p) => { if (p === BOW) throw new Error('EBUSY'); return io.exists(p); } };
    expect((await syncLibrary({ io: busy, files: [], readParsed, prune: true })).lib.files[BOW]).toBeTruthy();
  });

  it('Confirm is only for the reading that was shown', async () => {
    const { io, readParsed } = await setup();
    const files = [file(BOW, 100, 1)];
    const shown = (await syncLibrary({ io, files, readParsed })).lib.files[BOW];
    await syncLibrary({ io, files, readParsed, force: BOW }); // read again elsewhere, same date and size
    const no = await reviewFile(io, BOW, shown, (l) => confirmFile(l, BOW));
    expect([no.changed, no.lib.files[BOW].status]).toEqual([true, 'review']);
    const yes = await reviewFile(io, BOW, no.lib.files[BOW], (l) => confirmFile(l, BOW));
    expect([yes.changed, yes.lib.files[BOW].status]).toEqual([false, 'confirmed']);
    expect((await reviewFile(io, 'gone.docx', shown, (l) => confirmFile(l, BOW))).changed).toBe(true);
  });

  it('Read again that fails keeps what was confirmed', async () => {
    const { io, readParsed } = await setup();
    const files = [file(BOW, 100, 1)];
    await syncLibrary({ io, files, readParsed });
    await updateLibrary(io, (l) => confirmFile(l, BOW));
    const { lib } = await syncLibrary({ io, files, force: BOW, readParsed: async () => { throw new Error('open in Word'); } });
    expect(lib.files[BOW]).toMatchObject({ status: 'confirmed', error: expect.stringMatching(/open in Word.*is kept/) });
    expect(pickCompetencies(lib, want, files).status).toBe('ok');
  });

  it('a damaged library file: a copy is kept and the teacher is told; a record with no entries is fine', async () => {
    const { io, text, readParsed } = await setup();
    text.set(LIBRARY_FILE, '{"kind":"katuro-comp');
    const { lib } = await syncLibrary({ io, files: [file(BOW, 100, 1)], readParsed });
    expect(text.get(DAMAGED_FILE)).toBe('{"kind":"katuro-comp');
    expect((await loadLibrary(io)).note).toMatch(/damaged.*confirm them again/);
    expect(lib.files[BOW].status).toBe('review');
    expect((await updateLibrary(io, (l) => confirmFile(l, BOW))).note).toBeUndefined(); // seen and confirmed again
    text.set(LIBRARY_FILE, JSON.stringify({ kind: lib.kind, version: 1, files: { [BOW]: { status: 'confirmed', mtime: 1, size: 100 } } }));
    expect(pickCompetencies(await loadLibrary(io), want).status).toBe('none');
  });

  it('the teacher edits and removes; a competency with no grade cannot be confirmed', async () => {
    const { io, readParsed } = await setup();
    const files = [file(BOW, 100, 1)];
    const { lib } = await syncLibrary({ io, files, readParsed });
    const last = lib.files[BOW].entries.at(-1);
    let next = removeEntry(lib, BOW, last.id);
    expect(next.files[BOW].entries).toHaveLength(lib.files[BOW].entries.length - 1);
    next = editEntries(next, BOW, ['c1'], { grade: '', weeks: ['2', 2, 1] });
    expect(next.files[BOW].entries[0].weeks).toEqual([1, 2]);
    expect(confirmFile(next, BOW).files[BOW].status).toBe('review');
    next = editEntries(next, BOW, ['c1'], { grade: 'Grade 7' });
    expect(confirmFile(next, BOW).files[BOW].status).toBe('confirmed');
  });

  it('an unstructured file waits for the AI, and is tried again when it is back', async () => {
    const { io } = folder();
    const files = [file('1. Learning Materials/Competency library/English Grade 5.txt', 9, 1)];
    const readParsed = vi.fn(async () => ({ kind: 'text', text: 'Curriculum guide. Week 1. The learners should be able to use compound sentences to show cause and effect.' }));
    const first = await syncLibrary({ io, files, readParsed });
    expect(first.lib.files[files[0].path]).toMatchObject({ status: 'failed', retry: true });
    const llm = async () => ({ items: [{ text: 'use compound sentences to show cause and effect' }] });
    const second = await syncLibrary({ io, files, readParsed, llm });
    expect(second.lib.files[files[0].path]).toMatchObject({ status: 'review', how: 'ai' });
  });

  it('the AI stops halfway: the parts it copied are kept, and it is not asked again on every opening', async () => {
    const { io } = folder();
    const path = '1. Learning Materials/Competency library/English Grade 5.txt';
    const files = [file(path, 9, 1)];
    const long = `Learning competencies, Quarter 1. The learners use compound sentences to show cause and effect.\n${'About teaching.\n'.repeat(1400)}The learners infer the meaning of unfamiliar words using context clues.`;
    const readParsed = async () => ({ kind: 'text', text: long });
    const say = (text) => ({ items: [{ text }] });
    const llm = vi.fn().mockResolvedValueOnce(say('use compound sentences to show cause and effect')).mockRejectedValueOnce(new Error('busy')).mockResolvedValue(say('infer the meaning of unfamiliar words using context clues'));
    const first = await syncLibrary({ io, files, readParsed, llm });
    expect(first.lib.files[path]).toMatchObject({ status: 'failed', tries: 1, entries: [], part: { done: 1 }, error: expect.stringMatching(/after 1 of its 2 parts \(busy\)/) });
    expect((await syncLibrary({ io, files, readParsed, llm })).read).toEqual([]);
    expect(llm).toHaveBeenCalledTimes(2);
    const { lib } = await syncLibrary({ io, files, readParsed, llm, force: path });
    expect(llm).toHaveBeenCalledTimes(3);
    expect(lib.files[path]).toMatchObject({ status: 'review', how: 'ai' });
    expect(lib.files[path].entries).toHaveLength(2);
    expect(lib.files[path].part).toBeUndefined();
  });

  it('a class list or class record is never sent to the AI; names in a guide are masked', async () => {
    const { io } = folder();
    const path = '1. Learning Materials/Competency library/Grade 7 Rizal.pdf';
    const read = async (parsed, llm, masker, n = 1) => (await syncLibrary({ io, files: [file(path, n, n)], readParsed: async () => parsed, llm, masker })).lib.files[path];
    const llm = vi.fn(async () => ({ items: [{ text: 'Explain why mixtures can be separated' }] }));
    const pad = 'The learners of this section are listed here for the teacher.\n';
    const lists = [
      { kind: 'pdf', text: `${pad}1 DELA CRUZ, JUAN P. M 136501120034` },
      { kind: 'pdf', text: `${pad}${['DELA CRUZ, JUAN P.', 'REYES, ANA M.', 'SANTOS, MARIA L.', 'RAMOS, PEDRO', 'GARCIA, JOSE'].map((x, i) => `${i + 1}. ${x} 45`).join('\n')}` },
      { kind: 'xlsx', text: pad, sheets: [{ name: 'Sheet1', rows: [['No', 'Name of Learner'], [1, 'Juan Dela Cruz'], [2, 'Ana Reyes']] }] },
      { kind: 'docx', text: `Class List\n${pad}` },
    ];
    for (const [i, parsed] of lists.entries()) expect(await read(parsed, llm, undefined, i + 1)).toMatchObject({ status: 'failed', error: expect.stringMatching(/class list or class record/) });
    // No surname-comma-name, no label: still only names; and anything that says nothing a guide says.
    const people = ['REYES ANA M.', 'DELA CRUZ JUAN P.', 'SANTOS MARIA L.'];
    for (const [i, text] of [people.map((x, n) => `${n + 1}. ${x}`).join('\n'), 'Quarter 1\nAna Reyes\nPedro Ramos\nJose Garcia', people.map((x) => `${x},90`).join('\n')].entries()) expect(await read({ kind: 'text', text: `${text}\n` }, llm, undefined, i + 20)).toMatchObject({ status: 'failed', error: expect.stringMatching(/class list or class record/) });
    expect(await read({ kind: 'text', text: `${pad}Juan ninety, Ana eighty-five, Pedro seventy-eight.` }, llm, undefined, 30)).toMatchObject({ status: 'failed', error: expect.stringMatching(/does not look like a curriculum guide or Budget of Work/) });
    // Remarks about learners are a class list, whatever words they use; a guide's own lines and makers are not.
    for (const [i, text] of ['Juan Dela Cruz - below the performance standard\nAna Reyes - meets the performance standard', 'Ana: absent for a week\nPedro: did not meet the content standard\nJose: needs help', 'Learning competencies\n1. Santos, Maria – reads slowly\n2. Ramos, Pedro – kailangan ng tulong'].entries()) expect(await read({ kind: 'text', text: `${text}\n` }, llm, undefined, i + 50)).toMatchObject({ status: 'failed', error: expect.stringMatching(/class list or class record/) });
    expect(learnersInFile({ kind: 'text', text: 'Content Standard: The learners understand cells.\nMusic and Arts: Folk songs\nCell Division - Describe mitosis in plants\nLife Cycles - Explain how insects grow\nAna Reyes - Writer\nJose Cruz - Reviewer' }).isList).toBe(false);
    // "Week", "quarter", "term" or "standard" alone do not make a guide.
    for (const [i, text] of ['Ana was absent for a week and needs help in reading this quarter.', 'For the 2nd term, Juan is still below standard; his mother was called on Week 3.', 'Si Pedro ay hindi pumasok ng dalawang linggo ngayong markahan; kulang ang kasanayan niya sa pagbasa.'].entries()) expect(await read({ kind: 'text', text }, llm, undefined, i + 40)).toMatchObject({ status: 'failed', error: expect.stringMatching(/does not look like/) });
    expect(llm).not.toHaveBeenCalled();
    const guide = { kind: 'pdf', text: 'Budget of Work\nReyes, Ana M.\nExplain why mixtures can be separated\nFor any question call 09171234567 or +639171234567.' };
    expect(await read(guide, llm, undefined, 9)).toMatchObject({ status: 'review' });
    expect(llm.mock.calls[0][0].prompt).not.toContain('Reyes');
    await read(guide, llm, createNameMasker({ enabled: false }), 10);
    expect(llm.mock.calls[1][0].prompt).toContain('Reyes');
  });

  it('no weeks in the guide: the term\'s competencies in order, to choose from; another term is never used', () => {
    const entries = ['Describe mixtures well', 'Separate mixtures well'].map((text, i) => ({ id: `c${i}`, subject: 'Science', grade: '7', term: 'Term 1', weeks: [], code: i ? 'S7MT-Ib-2' : '', text }));
    const lib = { files: { 'a.docx': { status: 'confirmed', entries } } };
    const ask = { subject: 'Science', grade: '7', term: 'Term 1', week: 3 };
    expect(pickCompetencies(lib, ask)).toMatchObject({ status: 'ask', why: 'no_weeks', options: [{ text: 'Describe mixtures well' }, { text: 'Separate mixtures well' }] });
    expect(pickCompetencies(lib, { ...ask, chosen: ['2'] }).items.map((c) => c.text)).toEqual(['Separate mixtures well']);
    expect(pickCompetencies(lib, { ...ask, chosen: ['describe mixtures well', 'S7MT-Ib-2'] }).items).toHaveLength(2);
    expect(pickCompetencies(lib, { ...ask, chosen: ['Explain evaporation'] })).toMatchObject({ status: 'ask', why: 'not_found' });
    expect(pickCompetencies(lib, { ...ask, term: 'Quarter 1' })).toEqual({ status: 'no_term', terms: ['Term 1'] });
    expect(pickCompetencies(lib, { ...ask, grade: '8' }).status).toBe('none');
  });

  it('the hidden file is left out of the folder lists, like the move log', () => {
    const src = createRequire(import.meta.url)('node:fs').readFileSync('electron/readTree.cjs', 'utf8');
    expect(src).toContain(`'${LIBRARY_FILE.split('/').pop()}'`);
  });
});

it('every week a request names, in English and Filipino; a number of items is no week', () => {
  const say = (t) => weeksAsked(t).join();
  for (const t of ['covering weeks 1 to 4, WW 2', 'weeks 1-4', 'week 1 to week 4', 'linggo 1 hanggang 4', 'ika-1 hanggang ika-4 na linggo', 'Weeks 1, 2, 3 and 4', 'the first four weeks', '1st to 4th week', 'W1-W4']) expect(say(t), t).toBe('1,2,3,4');
  for (const t of ['week 3, 20 items', 'week 3, 20-item quiz', 'week 3 and 20 multiple choice', 'week 3, 7 Rizal', 'ikatlong linggo', 'Week 3 at 7:30']) expect(say(t), t).toBe('3');
  expect([say('week 3 and 4'), say('week 2 to week 4'), say('sa linggo, WW 2')]).toEqual(['3,4', '2,3,4', '']);
  expect([[1, 2, 3, 4], [1, 3], [5], []].map(weeksLabel)).toEqual(['Weeks 1 to 4', 'Weeks 1 and 3', 'Week 5', '']);
});
