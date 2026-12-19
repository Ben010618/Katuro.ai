/** Phase 8: the Competency library (competencyLibrary.js, learningAreas.js). */
import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import * as XLSX from 'xlsx';
import { buildDocx } from '../generators/docxFromSpec.js';
import { readDocument } from '../readers/index.js';
import { subjectKey, gradeKey, gradeIn, subjectIn, periodsIn, periodLabel, weeksIn } from './learningAreas.js';
import { LIBRARY_FILE, readCode, readCompetencies, copyWithAI, syncLibrary, loadLibrary, updateLibrary, confirmFile, editEntries, removeEntry, groupsOf, pickCompetencies } from './competencyLibrary.js';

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
    // Taken out of the folder: gone from the library.
    expect((await syncLibrary({ io, files: [], readParsed })).lib.files).toEqual({});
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
    const readParsed = vi.fn(async () => ({ kind: 'text', text: 'The learners should be able to use compound sentences to show cause and effect.' }));
    const first = await syncLibrary({ io, files, readParsed });
    expect(first.lib.files[files[0].path]).toMatchObject({ status: 'failed', retry: true });
    const llm = async () => ({ items: [{ text: 'use compound sentences to show cause and effect' }] });
    const second = await syncLibrary({ io, files, readParsed, llm });
    expect(second.lib.files[files[0].path]).toMatchObject({ status: 'review', how: 'ai' });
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
