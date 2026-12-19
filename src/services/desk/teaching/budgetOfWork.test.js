/** DepEd's official PDFs read by code (budgetOfWork.js): small made-up pages with the same layout, in the file's own order. */
import { describe, it, expect } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { readDocument } from '../readers/index.js';
import { pickCompetencies, readCompetencies } from './competencyLibrary.js';

/** [x, y, text] per word or line → a page as readDocument's `positions` gives it. */
const page = (...items) => ({ items: items.map(([x, y, str]) => ({ x, y, str, w: str.length * 5 })) });
const read = (pages, name) => readCompetencies({ kind: 'pdf', text: 'x', pages }, name).entries;
const short = (e) => [e.term, e.weeks.join(), e.text];

describe('the three-term Budget of Work', () => {
  const standards = [[104, 480, 'Content Standard'], [268, 480, '●'], [286, 480, 'Not a competency.'], [89, 450, 'Performance Standard'], [250, 450, 'Not one either.']];
  const pages = [
    page([389, 511, 'SCIENCE'], [392, 495, 'Grade 7'], [388, 488, 'First Term'], ...standards, [101, 400, 'Week'], [399, 400, 'Learning Competency'], [721, 50, 'Page 1 of 3'], [646, 39, 'Last updated April 8, 2026']),
    page([80, 530, 'Budget of Work'], [211, 530, 'Grade 7 | Science'],
      [100, 440, '1 to 3'], [170, 480, 'The Particle Model'], [188, 470, '●'], [206, 470, 'Recognize that models are used'], [206, 457, 'to explain things.'], [188, 444, '●'], [206, 444, 'Explain the changes of state:'], [224, 431, 'a.'], [242, 431, 'solid to liquid'],
      [114, 400, '4'], [170, 410, 'Solutions'], [188, 400, '●'], [206, 400, 'Identify the solute.'], [721, 50, 'Page 2 of 3']),
    page([80, 530, 'Budget of Work'], [211, 530, 'Grade 7 | Science'], [188, 491, '●'], [206, 491, 'Describe a solution.'],
      [95, 294, 'Suggested Activities'], [268, 330, '●'], [286, 330, 'Learners mix salt and water.'], [386, 280, 'Second Term'], ...standards.map(([x, y, s]) => [x, y - 240, s]), [101, 150, 'Week'], [399, 150, 'Learning Competency'], [100, 120, '8 to 9'], [170, 130, 'Cells'], [188, 120, '●'], [206, 120, 'Differentiate cells (S7LT-IIa-1).']),
  ];

  it('each bullet with its week and term; standards, headings and activities are not competencies; a row goes on over the page', () => {
    const entries = read(pages, 'bow.pdf');
    expect(entries.map(short)).toEqual([
      ['Term 1', '1,2,3', 'Recognize that models are used to explain things.'],
      ['Term 1', '1,2,3', 'Explain the changes of state: a. solid to liquid'],
      ['Term 1', '4', 'Identify the solute.'],
      ['Term 1', '4', 'Describe a solution.'],
      ['Term 2', '8,9', 'Differentiate cells.'],
    ]);
    expect(entries[0]).toMatchObject({ subject: 'Science', grade: '7', topic: 'The Particle Model', code: '' });
    expect(entries[4].code).toBe('S7LT-IIa-1');
  });

  it('TLE: the activities column is left out; two strands in one week are asked about, never mixed', () => {
    const row = (y, week, strand, text) => [[112, y, week], [166, y + 10, strand], [184, y, '●'], [202, y, text], [493, y, '●'], [511, y, 'A fun activity']];
    const entries = read([page([192, 530, 'Grade 7 | TLE: AFA / FCS / IA'], [389, 413, 'First Term'], [99, 299, 'Week'], [248, 299, 'Learning Competency'], [556, 299, 'Suggested Activities'], ...row(260, '1', 'Agriculture and Fishery Arts', 'Discuss farm careers'), ...row(220, '2', 'Agriculture and Fishery Arts', 'Discuss farm safety'), ...row(180, '1', 'Industrial Arts', 'Discuss shop careers'))], 'tle.pdf');
    expect(entries.map((e) => [e.topic, ...short(e)])).toEqual([['Agriculture and Fishery Arts', 'Term 1', '1', 'Discuss farm careers'], ['Agriculture and Fishery Arts', 'Term 1', '2', 'Discuss farm safety'], ['Industrial Arts', 'Term 1', '1', 'Discuss shop careers']]);
    const lib = { files: { a: { status: 'confirmed', entries } } };
    const want = { subject: 'TLE', grade: '7', term: 'Term 1' };
    expect(pickCompetencies(lib, { ...want, week: 1 })).toMatchObject({ status: 'ask', why: 'strands' });
    expect(pickCompetencies(lib, { ...want, week: 1, chosen: ['3'] }).items.map((c) => c.topic)).toEqual(['Industrial Arts']);
    expect(pickCompetencies(lib, { ...want, week: 2 }).status).toBe('ok');
  });

  it('Filipino: subdomains, no weeks; paragraphs, with their lists', () => {
    const entries = read([
      page([207, 530, 'Baitang 7 | Filipino'], [372, 480, 'Ikalawang Termino'], [114, 450, 'Pamantayang'], [247, 450, 'Hindi ito kasanayan.'], [121, 400, 'Subdomain'], [420, 400, 'Kasanayang Pampagkatuto'],
        [82, 350, 'Pag-unawa at Pagsusuri'], [247, 380, 'Naiisa-isa ang mga pangyayari'], [247, 367, 'ng teksto.'], [247, 354, 'Nasusuri ang detalye ng teksto:'], [265, 341, '●'], [283, 341, 'Mga Tula:'], [705, 50, 'Pahina 1 ng 2']),
      page([207, 530, 'Baitang 7 | Filipino'], [301, 500, '(a)'], [320, 500, 'Natutukoy ang sukat.'], [247, 470, 'Nakabubuo ng sanaysay.'], [72, 100, '* Pangkatin ang mga kasanayan.']),
    ], 'fil.pdf');
    expect(entries.map(short)).toEqual([['Term 2', '', 'Naiisa-isa ang mga pangyayari ng teksto.'], ['Term 2', '', 'Nasusuri ang detalye ng teksto: • Mga Tula: (a) Natutukoy ang sukat.'], ['Term 2', '', 'Nakabubuo ng sanaysay.']]);
    expect(entries[0]).toMatchObject({ subject: 'Filipino', grade: '7' });
  });
});

describe('curriculum guides', () => {
  const quarter = (y, title, texts) => [[39, y, title], [39, y - 10, 'Content'], [171, y - 10, 'Content Standards'], [342, y - 10, 'Learning Competency'], ...texts.flatMap((t, i) => [[167, y - 24 - i * 20, `${i + 1}. A standard`], [339, y - 24 - i * 20, `${t}`], [360, y - 34 - i * 20, 'and more;']]), [39, y - 120, 'Performance Standard'], [227, y - 130, 'Not one.']];
  it('a numbered column for each quarter and grade; a skipped number → not read by code', () => {
    const ok = [page(...quarter(520, 'GRADE 4 FIRST QUARTER- Materials', ['1. describe', '2.observe']), ...quarter(300, 'GRADE 7 SECOND QUARTER', ['1. identify', '2. compare']))];
    expect(read(ok, 'Science CG.pdf').map((e) => [e.subject, e.grade, e.term, e.text])).toEqual([['Science', '4', 'Quarter 1', 'describe and more'], ['Science', '4', 'Quarter 1', 'observe and more'], ['Science', '7', 'Quarter 2', 'identify and more'], ['Science', '7', 'Quarter 2', 'compare and more']]);
    expect(read([page(...quarter(520, 'GRADE 4 FIRST QUARTER', ['1. describe', '3. observe', '4. draw', '5. tell']))], 'Science CG.pdf')).toEqual([]);
  });
  it('a code before each: the code says the grade and the quarter; a code that is missing → not read by code', () => {
    const coded = (codes) => [page([389, 549, 'QUARTER 1'], [93, 420, 'SUBDOMAINS'], [397, 420, 'LEARNING COMPETENCIES'], [95, 300, 'Listening'], ...codes.flatMap((c, i) => [[191, 392 - i * 30, c], [270, 392 - i * 30, 'Comprehend texts.'], [194, 377 - i * 30, '1'], [215, 377 - i * 30, 'noting details']]))];
    const codes = ['EN4LR-I-1', 'EN4LR-I-2', 'EN4SW-I-1', 'EN7LIT-II-1'];
    expect(read(coded(codes), 'CG.pdf').map((e) => [e.subject, e.grade, e.term, e.code, e.text])).toEqual(codes.map((c) => ['English', c[2], c.includes('-II-') ? 'Quarter 2' : 'Quarter 1', c, 'Comprehend texts. 1 noting details']));
    expect(read(coded(['EN4LR-I-1', 'EN4LR-I-3', 'EN4SW-I-1', 'EN4SW-I-2']), 'CG.pdf')).toEqual([]);
  });
  it('another table is never guessed at; the places are read only when asked for', async () => {
    expect(read([page([388, 500, 'First Term'], [101, 400, 'Week'], [250, 400, 'Learning Competency'], [450, 400, 'Days'], [101, 380, '1'], [250, 380, 'Describe it well'])], 'x.pdf')).toEqual([]);
    const doc = await PDFDocument.create();
    doc.addPage([842, 595]).drawText('Grade 7 | Science', { x: 211, y: 530, size: 10, font: await doc.embedFont(StandardFonts.Helvetica) });
    const bytes = await doc.save();
    expect((await readDocument({ bytes, name: 'a.pdf' })).pages[0].items).toBeUndefined();
    const [item] = (await readDocument({ bytes, name: 'a.pdf', positions: true })).pages[0].items;
    expect(item).toMatchObject({ str: 'Grade 7 | Science', x: 211, y: 530 });
    expect(item.w).toBeGreaterThan(50);
  });
});
