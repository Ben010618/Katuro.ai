/** DepEd's official PDFs read by code (budgetOfWork.js): small made-up pages with the same layout, in the file's own order. */
import { describe, it, expect } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { readDocument } from '../readers/index.js';
import { pickCompetencies, readCompetencies } from './competencyLibrary.js';
import { missingFrom } from './budgetOfWork.js';
import { subjectKey } from './learningAreas.js';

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

  it('a footer is never a part of a competency, however it is written', () => {
    for (const footer of ['Last updated April 8, 2026', 'Huling na-update noong April 8, 2026', 'Huling inupdate noong June 29, 2026', 'Huling in-update noong Abril 8, 2026', '`Page 1 of 10', 'Page 1 of 10', 'Pahina 1 ng 6']) {
      const entries = read([
        page([192, 530, 'Baitang 6 | Araling Panlipunan'], [389, 500, 'Unang Termino'], [99, 480, 'Week'], [248, 480, 'Learning Competency'], [112, 440, '1'], [184, 440, '●'], [202, 440, 'Natatalakay ang mga patakaran na nakatali sa'], [646, 39, footer]),
        page([192, 530, 'Baitang 6 | Araling Panlipunan'], [202, 500, 'neokolonyalismo'], [112, 440, '2'], [184, 440, '●'], [202, 440, 'Nasusuri ang epekto nito'], [646, 39, footer]),
      ], 'ap.pdf');
      expect(entries.map((e) => e.text)).toEqual(['Natatalakay ang mga patakaran na nakatali sa neokolonyalismo', 'Nasusuri ang epekto nito']);
    }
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

describe('the other layouts of the Budget of Work', () => {
  const full = (pages, name) => readCompetencies({ kind: 'pdf', text: 'x', pages }, name);
  const week = (y, w, ...lines) => [[100, y, w], ...lines.map(([x, text], i) => [x, y - i * 13, text])];

  it('a later term with no heading row of its own; TLE with no bullets: the strand, then the competency', () => {
    const entries = read([
      page([388, 560, 'Grade 5'], [388, 540, 'First Term'], [101, 500, 'Week'], [399, 500, 'Learning Competency'], ...week(480, '1 to 4', [170, 'Information and Communications Technology'], [188, '●'], [206, 'Nakikilala ang web browser.']), [95, 400, 'Suggested Activities'], [268, 400, '●'], [286, 400, 'Laro']),
      page([80, 560, 'Grade 5 | EPP: ICT'], [379, 540, 'Second Term'], [89, 520, 'Performance Standard'], [250, 520, 'Hindi ito.'], ...week(480, '1 to 8', [170, 'Information and Communications Technology'], [188, '●'], [206, 'Nakagagawa ng presentation.'])),
    ], 'epp.pdf');
    expect(entries.map(short)).toEqual([['Term 1', '1,2,3,4', 'Nakikilala ang web browser.'], ['Term 2', '1,2,3,4,5,6,7,8', 'Nakagagawa ng presentation.']]);
    const plain = read([page([80, 560, 'Grade 6 | TLE: ICT'], [379, 540, 'First Term'], [101, 500, 'Week'], [399, 500, 'Learning Competency'], ...week(480, '1 to 3', [170, 'Information and Communications Technology'], [170, 'Perform web conferencing in a safe'], [170, 'and responsible manner.']), ...week(400, '4', [170, 'Information and Communications Technology'], [170, 'Use online forms.']))], 'tle.pdf');
    expect(plain.map((e) => [e.topic, ...short(e)])).toEqual([['Information and Communications Technology', 'Term 1', '1,2,3', 'Perform web conferencing in a safe and responsible manner.'], ['Information and Communications Technology', 'Term 1', '4', 'Use online forms.']]);
  });

  it('the content under a competency is not its text; the strand and the topic are kept apart from it; a misspelled subject is found', () => {
    const { entries, missing } = full([page([211, 560, 'Grade 11 | Life and Career Skils'], [388, 540, 'First Term'], [101, 500, 'Week'], [399, 500, 'Learning Competency'],
      ...week(480, '1 to 2', [170, 'Music and Arts'], [170, 'Asian Folk Music'], [188, '●'], [206, 'Examine the sense of self.'], [224, '○'], [242, 'Key Stages'], [260, '■'], [278, 'Growth']))], 'lcs.pdf');
    expect(entries).toMatchObject([{ text: 'Examine the sense of self.', topic: 'Music and Arts: Asian Folk Music', subject: 'Life and Career Skills' }]);
    expect(subjectKey(entries[0].subject)).toBe(subjectKey('Life and Career Skills'));
    expect(missing).toBe('weeks 3, 4, 5, 6, 7 and 8 of Term 1');
  });

  it('something that is no week: its competencies have no week, and are counted', () => {
    const { entries, unclear } = full([page([211, 560, 'Grade 7 | Science'], [388, 540, 'First Term'], [101, 500, 'Week'], [399, 500, 'Learning Competency'], ...week(480, '1', [188, '●'], [206, 'Describe cells.']), [100, 430, 'Midterm'], [188, 430, '●'], [206, 430, 'Review the cells.'])], 'sci.pdf');
    expect([entries.map(short), unclear]).toEqual([[['Term 1', '1', 'Describe cells.'], ['Term 1', '', 'Review the cells.']], 1]);
  });

  it('a term the file names and code could not read: not half a list (the AI copies it), and the review says so', () => {
    const pages = [page([211, 560, 'Grade 7 | Science'], [388, 540, 'First Term'], [101, 500, 'Week'], [399, 500, 'Learning Competency'], ...week(480, '1 to 8', [188, '●'], [206, 'Describe cells.'])), page([388, 540, 'Second Term'], [200, 480, 'Something laid out in another way'])];
    expect(full(pages, 'sci.pdf').entries).toEqual([]);
    const e = (term, weeks) => ({ term, weeks });
    expect(missingFrom(['First Term', 'Second Term', 'Third Term: X', 'In the first term they read'], [e('Term 1', [1, 2, 3, 4, 5, 6, 7]), e('Term 3', [])])).toBe('Term 2 and week 8 of Term 1');
    expect(missingFrom(['First Term'], [e('', [])])).toBe('');
  });

  it('a heading over plain bullets, no weeks (Effective Communication)', () => {
    const entries = read([page([211, 560, 'Grade 11 | Effective Communication'], [195, 540, 'First Term: EFFECTIVE COMMUNICATION IN CONTEXTS'], [126, 520, 'Communicative Events'], [268, 520, '●'], [286, 520, 'Writing a letter'], [347, 480, 'Learning Competencies'], [77, 460, 'Interpreting meaning'], [95, 447, '●'], [113, 447, 'Extract main points from texts.'], [72, 400, 'Note: not by week.'])], 'ec.pdf');
    expect(entries.map((e) => [e.topic, ...short(e)])).toEqual([['Interpreting meaning', 'Term 1', '', 'Extract main points from texts.']]);
  });

  it('GMRC and Values Education: a numbered competency with its a, b, c for each block of weeks; a skipped number → not by code', () => {
    const block = (y, weeks, n) => [[103, y, weeks], [94, y - 13, '(8 days)'], [175, y, 'Pamantayang Pangnilalaman'], [368, y, 'Hindi ito kasanayan.'], [182, y - 26, 'Lilinanging Pagpapahalaga'], [368, y - 26, 'Maagap'], [309, y - 40, 'Kasanayang Pampagkatuto'], [481, y - 40, '(Learning Competency)'], [173, y - 60, `${n}. Nakapagsasanay sa pagiging`], [173, y - 73, 'maagap.'], [191, y - 86, 'a.'], [209, y - 86, 'Nailalarawan ang pag-iimpok.']];
    const pages = (ns) => [page([389, 540, 'First Term'], [103, 520, 'Week']), ...ns.map((n, i) => page([212, 560, 'Grade 5 | Good Manners and Right Conduct'], ...block(500, ['1 to 2', '2-3', '4', '5 to 8'][i], n)))];
    const entries = read(pages([1, 2, 3, 4]), 'gmrc.pdf');
    expect(entries.map((e) => e.weeks)).toEqual([[1, 2], [2, 3], [4], [5, 6, 7, 8]]);
    expect(entries[0]).toMatchObject({ grade: '5', term: 'Term 1', text: 'Nakapagsasanay sa pagiging maagap. a. Nailalarawan ang pag-iimpok.' });
    expect(subjectKey(entries[0].subject)).toBe('gmrc');
    expect(read(pages([1, 2, 4, 5]), 'gmrc.pdf')).toEqual([]);
  });
});

describe('the tables of check marks', () => {
  const ticks = (y, ...xs) => xs.map((x) => [x, y, '✓']);
  const heads = [[100, 520, 'SUB DOMAINS'], [297, 520, 'LEARNING COMPETENCIES'], [551, 528, 'GRADE 4'], [626, 528, 'GRADE 5'], ...['T1', 'T2', 'T3', 'T1', 'T2', 'T3'].map((t, i) => [548 + i * 25, 513, t])];
  const name = [212, 560, 'Grade 5 | English'];

  it('English 4 to 6: the terms ticked under the file\'s own grade; each part after the words it belongs to; the numbers are no weeks', () => {
    const pages = [
      page([388, 560, 'Grade 5'], [389, 550, 'First Term'], [389, 540, 'Third Term'], ...heads, [103, 480, 'Listening and'], [103, 467, 'Reading'],
        [224, 490, 'Comprehend literary texts.'], [224, 470, '1'], [242, 470, 'noting important elements'], ...ticks(470, 548, 573, 598, 623, 648, 673),
        [224, 400, '2'], [242, 440, 'analyzing figures of speech to get'], [242, 427, 'meaning'], [242, 410, 'a'], [262, 410, 'simile'], ...ticks(410, 548, 573), [242, 394, 'b'], [262, 394, 'prefixes'], [262, 377, 'un-, in-'], ...ticks(377, 623), [262, 360, 're-'], ...ticks(360, 648)),
      page(name, [224, 480, '1'], [224, 470, '0'], [242, 475, 'making a summary'], ...ticks(475, 598, 673), [224, 450, 'Use the senses:'], [224, 430, '1'], [242, 430, 'smell'], [224, 410, '2'], [242, 410, 'sight'], ...ticks(410, 548)),
      page(name, [210, 520, 'SAMPLE CLUSTERING OF LEARNING COMPETENCIES FOR ENGLISH 5'], [99, 500, 'Week'], [392, 500, 'Learning Competencies'], [112, 480, '1'], [183, 480, '●'], [201, 480, 'Not again.']),
    ];
    const { entries, unclear } = readCompetencies({ kind: 'pdf', text: 'x', pages }, 'eng.pdf');
    expect(unclear).toBe(1); // "smell" has no mark at all
    const all = 'Comprehend literary texts: noting important elements';
    const figures = 'Comprehend literary texts: analyzing figures of speech to get meaning: prefixes';
    expect(entries.map(short)).toEqual([['Term 1', '', all], ['Term 1', '', `${figures}: un-, in-`], ['Term 2', '', all], ['Term 2', '', `${figures}: re-`], ['Term 3', '', all], ['Term 3', '', 'Comprehend literary texts: making a summary']]);
    expect(entries[0]).toMatchObject({ subject: 'English', grade: '5', topic: 'Listening and Reading' });
  });

  it('English 7 to 10: one column for each grade under TERM 1, then T2 and T3; headings are topics; a list goes on over the page', () => {
    const mark = (y, ...xs) => xs.map((x) => [x, y, '✔']);
    const own = [212, 560, 'Grade 8 | English'];
    const grades = (y, ...xs) => xs.map((x, i) => [x, y, `G${i + 7}`]);
    const entries = read([
      page(own, [207, 480, 'LEARNING COMPETENCIES'], ...grades(520, 538, 602, 666, 726), [619, 505, 'TERM'], [657, 505, '1'], [605, 490, 'TEXT FOCI'], [646, 470, 'POETRY,'],
        [77, 450, 'Evaluating literary texts'], [77, 435, 'Analyze literary texts as expressions'], [77, 421, 'within:'], [77, 400, '1'], [105, 400, 'conflict'], ...mark(400, 538, 602), [77, 380, 'Examine the tools:'], [77, 366, '-diction'], ...mark(380, 602)),
      page(own, [77, 500, '-style'], [77, 480, 'Edit the text.'], ...mark(480, 538)),
      page(own, [126, 480, 'LEARNING COMPETENCIES'], ...grades(500, 391, 497, 604, 706), ...['T2', 'T3', 'T2', 'T3', 'T2', 'T3', 'T2', 'T3'].map((t, i) => [365 + i * 53, 490, t]), [77, 400, 'Extract information.'], ...mark(400, 365, 524), [77, 380, 'State facts.'], ...mark(380, 471), [370, 360, '▪']),
    ], 'eng.pdf');
    expect(entries.map((e) => [e.topic || '', e.term, e.text])).toEqual([
      ['Evaluating literary texts', 'Term 1', 'Analyze literary texts as expressions within: conflict'],
      ['Evaluating literary texts', 'Term 1', 'Examine the tools: -diction -style'],
      ['', 'Term 2', 'State facts.'],
      ['', 'Term 3', 'Extract information.'],
    ]);
  });

  it('English 3: L, S, R, W for the mark, on lines of their own and over the page', () => {
    const entries = read([page([212, 560, 'Grade 5 | English'], ...heads, [212, 480, 'Read words accurately.'], [623, 490, 'L'], [623, 478, 'S']), page(name, [623, 500, 'R'], [618, 488, 'W*'], [212, 470, 'Identify sight words.'], [548, 470, 'L'], [673, 470, 'L'])], 'eng.pdf');
    expect(entries.map((e) => [e.term, e.text])).toEqual([['Term 1', 'Read words accurately.'], ['Term 3', 'Identify sight words.']]);
  });

  it('Filipino 3: ✓ under PK, PS, PB, PSu and PN are not terms; the lists of one row stay together', () => {
    const entries = read([page([386, 560, 'Baitang 3'], [380, 540, 'Unang Termino'], [109, 500, 'Subdomain'], [343, 500, 'Kasanayang Pampagkatuto'], ...['PK', 'PS', 'PB', 'PSu', 'PN'].map((t, i) => [645 + i * 29, 500, t]), [103, 480, 'Talasalitaan'],
      [214, 480, 'Natutukoy ang mga salitang madalas gamitin o'], [214, 467, 'bago'], ...ticks(474, 648, 676), [214, 450, 'Nagagamit ang mga salita tungkol sa (GMRC at'], [214, 437, 'MAKABANSA)'], [222, 424, '●'], [240, 424, 'sarili'], ...ticks(437, 648),
      [214, 400, 'Nakikilala ang kahulugan:'], [222, 387, '(a)'], [240, 387, 'magkapareho'], [222, 374, '(b)'], [240, 374, 'magkasalungat'], ...ticks(387, 648), [214, 350, 'Nauunawaan ang teksto'], [222, 330, '(a) Naibibigay ang elemento'], ...ticks(330, 705), [222, 310, '(b) Nakabubuod'], ...ticks(310, 705)),
    page([207, 560, 'Baitang 3 | Filipino'])], 'fil.pdf');
    expect(entries.map(short)).toEqual(['Natutukoy ang mga salitang madalas gamitin o bago', 'Nagagamit ang mga salita tungkol sa (GMRC at MAKABANSA) ● sarili', 'Nakikilala ang kahulugan: (a) magkapareho (b) magkasalungat', 'Nauunawaan ang teksto: Naibibigay ang elemento', 'Nauunawaan ang teksto: Nakabubuod'].map((t) => ['Term 1', '', t]));
    expect(entries[0]).toMatchObject({ subject: 'Filipino', grade: '3', topic: 'Talasalitaan' });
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
