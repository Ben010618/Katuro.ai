/** The template's places for the learning competency (competencyPlaces.js): code's own. */
import { describe, it, expect } from 'vitest';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import { applyTemplateEdits } from '../docmap/docxTemplate.js';
import { buildDocx } from '../generators/docxFromSpec.js';
import { buildMap } from '../docmap/index.js';
import { keptLines, missingHeadings, otherLines, placesIn, ownPlaces, removedLines, wrongPlaces } from './competencyPlaces.js';

const blocksOf = async (blocks) => (await buildMap(await buildDocx({ title: 'Plan', blocks }), 'x.docx')).blocks;
const table = (columns, rows) => ({ type: 'table', columns, rows });
const para = (text) => ({ type: 'paragraph', text });
const texts = (places) => places.map((p) => p.text);

describe('where a template has its learning competency', () => {
  it('a row with a cell for each day, however the label is written', async () => {
    for (const label of ['Learning Competency', 'C. Learning Competencies/Objectives. Write the LC code for each', 'Mga Kasanayan sa Pagkatuto', 'Most Essential Learning Competencies (MELC):', 'MELCs with code', 'LC / Code', 'Kasanayang Pampagkatuto']) {
      const places = placesIn(await blocksOf([table(['', 'Monday', 'Tuesday', 'Wednesday'], [['A. Content Standards', 's', 's', 's'], [label, 'one', '', 'old'], ['IV. Procedures', 'x', 'x', 'x']])]));
      expect(texts(places)).toEqual(['one', '', 'old']);
    }
  });
  it('a column under its heading; a value beside its label; the old text in the label\'s own cell', async () => {
    expect(texts(placesIn(await blocksOf([table(['Day', 'Learning Competency', 'Activities'], [['1', 'a', 'x'], ['2', 'Explain old things', 'y']])])))).toEqual(['a', 'Explain old things']);
    expect(texts(placesIn(await blocksOf([table(['Subject', 'Science'], [['Learning Competency', 'old'], ['Performance Standard', 'keep']])])))).toEqual(['old']);
    const [own] = placesIn(await blocksOf([table(['Learning Competency: old text', 'Date: today'], [['Objectives', 'x']])]));
    expect([own.lead, own.text]).toEqual(['Learning Competency: ', 'old text']);
  });
  it('lines: after the label, up to the next part', async () => {
    const places = placesIn(await blocksOf([para('A. Content Standard: keep'), para('B. Learning Competency:'), para('Describe old things'), para('Explain old things'), para('II. CONTENT'), para('Matter')]));
    expect(places).toHaveLength(1);
    expect(places[0].text).toBe('Describe old things\nExplain old things');
    expect(places[0].also).toHaveLength(1);
    expect(placesIn(await blocksOf([para('Objectives'), para('Nalilinang ang mga kasanayan sa pagbasa'), para('Competency-based learning is used.')]))).toEqual([]);
  });
  it('a place of several parts is the app\'s whole: a label merged over rows, full-width rows, lines after a blank one', () => {
    const cell = (id, text, more = {}) => ({ id, text, paragraphs: [{ id: `${id}.p0`, text }], tables: [], gridSpan: 1, vMerge: null, ...more });
    const grid = (...rows) => [{ type: 'table', id: 't0', rows }];
    const merged = grid([cell('a', 'Learning Competency', { vMerge: 'restart' }), cell('b', 'old one')], [cell('c', '', { vMerge: 'continue' }), cell('d', 'old two')], [cell('e', 'Procedures'), cell('f', 'keep')]);
    const [p, ...others] = placesIn(merged);
    expect([p.id, p.text, others]).toEqual(['b', 'old one\nold two', []]);
    expect(ownPlaces([{ id: 'd', text: 'An invented one' }, { id: 'f', text: 'Stir' }], [p], () => ['NEW'])).toEqual([{ id: 'f', text: 'Stir' }, { id: 'b', text: 'NEW' }, { id: 'd', text: '' }]);
    merged[0].rows[0][1].text = 'NEW';
    expect(wrongPlaces(merged, ['NEW'])).toHaveLength(1); // the second row still has the old one
    merged[0].rows[1][1].text = '';
    expect(wrongPlaces(merged, ['NEW'])).toEqual([]);
    expect(placesIn(grid([cell('a', 'Learning Competency')], [cell('b', 'Describe old one')], [cell('c', 'Explain old two')], [cell('d', 'II. Content')], [cell('e', 'keep')]))).toMatchObject([{ id: 'b', rest: ['c'] }]);
    // A row whose label cell is empty goes on with the row above, until the next label.
    const open = grid([cell('a', 'Learning Competency'), cell('b', 'old one')], [cell('c', ''), cell('d', 'Describe old two')], [cell('e', ''), cell('f', 'Explain old three')], [cell('g', 'Procedures'), cell('h', 'keep')], [cell('i', ''), cell('j', 'keep')]);
    expect(placesIn(open)).toMatchObject([{ id: 'b', rest: ['d', 'f'] }]);
    // A column of competencies ends where another part begins.
    const column = grid([cell('a', 'Subject'), cell('b', 'Learning Competency')], [cell('c', 'Science'), cell('d', 'old')], [cell('e', 'Procedures'), cell('f', 'Show the picture')]);
    expect(placesIn(column).map((x) => x.id)).toEqual(['d']);
    // The objectives in the same cell stay (or are the AI's new ones).
    const both = placesIn(grid([cell('a', 'Learning Competencies/Objectives'), cell('b', 'Old one\nObjectives:\nOld objective')]));
    expect(both).toMatchObject([{ text: 'Old one', tail: 'Objectives:\nOld objective' }]);
    expect(ownPlaces([], both, () => ['NEW'])).toEqual([{ id: 'b', text: 'NEW\nObjectives:\nOld objective' }]);
    expect(ownPlaces([{ id: 'b', text: 'An invented one\nObjectives:\nNew objective' }], both, () => ['NEW'])).toEqual([{ id: 'b', text: 'NEW\nObjectives:\nNew objective' }]);
  });
  it('past a blank line only what is surely a competency is the app\'s; the rest stays and is told', () => {
    const at = (...lines) => placesIn(lines.map((text, i) => ({ type: 'paragraph', id: `p${i}`, text })));
    const after = (...lines) => { const places = at('Learning Competency: Describe the water cycle', ...lines); return [places[0].also, keptLines(places)]; };
    expect(after('', 'Explain how clouds form (S4ES-IVa-1)')).toEqual([['p2'], []]);
    expect(after('', 'Explain how clouds form')).toEqual([[], ['Explain how clouds form']]);
    for (const next of ['Motivation', 'Balik-aral', 'Guro: Magandang umaga, mga bata.', 'Teacher: Good morning, class.', 'A. Preparation', '1. Greet the class.', 'Nagpapakita ang guro ng larawan ng ulap.']) {
      expect(after('', next)[0]).toEqual([]);
      expect(after(next)[0]).toEqual([]);
    }
    expect(after('1. Greet the class.')[1]).toEqual(['1. Greet the class.']);
    const listed = at('Learning Competency:', '1. Describe the water cycle', '', '2. Explain how clouds form', '', '3. Greet the learners', '1. Explain the rules of the game');
    expect([listed[0].id, listed[0].also, keptLines(listed)]).toEqual(['p1', ['p3'], ['3. Greet the learners', '1. Explain the rules of the game']]);
    expect(at('Learning Competency:', '1. Greet the class.')).toMatchObject([{ id: 'p0', lead: 'Learning Competency: ', kept: [{ id: 'p1' }] }]);
    expect(at('Learning Competency: Old one\nMotivation\nShow a picture')).toMatchObject([{ id: 'p0', text: 'Old one', tail: 'Motivation\nShow a picture' }]);
    expect(keptLines(at('Learning Competency:', 'Describe mixtures'))).toEqual(['Describe mixtures']);
    // The AI may not touch a line the teacher is told about.
    expect(ownPlaces([{ id: 'p2', text: 'An invented one' }], at('Learning Competency: Old one', '', 'Explain how clouds form'), () => ['NEW'])).toEqual([{ id: 'p0', text: 'Learning Competency: NEW' }]);
  });
  it('rows the AI repeats get one each; what it wrote there itself never stays', async () => {
    const blocks = await blocksOf([table(['Day', 'Learning Competency', 'Activity'], [['1', 'old', 'x']])]);
    const ops = ownPlaces([{ id: 't0.r1', rows: [['1', '{{C1}}', 'a'], ['2', 'An invented one', 'b']] }, { id: 't0.r0.c1', text: 'Skills' }], placesIn(blocks), (said) => said.map((s, i) => `${i}:${s}`));
    expect(ops).toEqual([{ id: 't0.r1', rows: [['1', '0:{{C1}}', 'a'], ['2', '1:An invented one', 'b']] }]);
    expect(wrongPlaces(blocks, ['other'])).toHaveLength(1);
    expect(wrongPlaces(blocks, ['old'])).toEqual([]);
  });
});

// Real ways teachers write a plan: each line with "#" is an old competency, the only ones that may go. "**…**" is bold.
const PLANS = {
  'a detailed lesson plan in English': ['**DETAILED LESSON PLAN IN SCIENCE 7**', '**I. OBJECTIVES**', 'A. Content Standard: The learners understand solutions.', '**B. Learning Competency:**', '#Investigate properties of solutions (S7MT-Ic-2)', '', '**Motivation**', 'Show a glass of salt water.', '1. Greet the class.', '2. Check the attendance.', 'Teacher: Good morning, class.', 'II. SUBJECT MATTER', 'Solutions', 'III. PROCEDURE', '1. Review', 'Describe what you see in the picture.'],
  'a Filipino plan with the label and its value on one line': ['MASUSING BANGHAY-ARALIN SA FILIPINO 7', '~Kasanayang Pampagkatuto: #Naipaliliwanag ang kahalagahan ng panitikan (F7PN-Ia-b-1)', '', 'Balik-aral', 'Guro: Magandang umaga, mga bata.', 'Mag-aaral: Magandang umaga po.', '1. Pagbati', 'Nagpapakita ang guro ng isang larawan.', 'Pangkatang Gawain', 'Ilarawan ang nasa larawan.', 'Takdang-Aralin: Basahin ang kuwento.'],
  'several competencies, then the activities with no heading': ['Learning Competencies:', '#1. Describe the water cycle', '#2. Explain how clouds form', '', '1. Greet the learners', '2. Explain the rules of the game', 'Ask: What did you notice?', 'Group Activity', 'Collect the notebooks.'],
  'an ILAW-like plan in lines': ['INTENTIONS', 'Learning Competency', '#Nasusuri ang mga salik sa suplay', '#Natataya ang epekto ng kahirapan', 'Learning Objectives', 'Nakikilala ang suplay', 'LEARNING EXPERIENCE', 'Pre-Lesson: Magtanong tungkol sa palengke.', 'Flow', '1. Meeting Time 1: Pag-usapan ang presyo.', 'WAYS FORWARD', 'Magmasid sa tindahan.'],
  'a bold activity right under the competency': ['~Learning Competency: #Describe old things', '**Identify the parts of the plant**', 'Show a real plant.'],
  'a blank template': ['Subject:', 'Learning Competency:', '', 'Preparation', 'Teacher: ______', 'Prepared by:', 'NAME OF TEACHER'],
  'the label straight over the procedure': ['Most Essential Learning Competency:', 'Panimula', 'Magpakita ng larawan ng pamilya.', '2. Itanong kung sino ang kasama sa bahay.'],
};

describe('nothing but an old competency is ever taken out of the template', () => {
  for (const [name, plan] of Object.entries(PLANS)) {
    it(name, async () => {
      const runs = (l) => { const b = /^\*\*(.*)\*\*$/.exec(l); return b ? [new TextRun({ text: b[1], bold: true })] : [new TextRun(l.replace(/^~/, '').replace('#', ''))]; };
      const doc = new Uint8Array(await Packer.toBuffer(new Document({ sections: [{ children: plan.map((l) => new Paragraph({ children: runs(l) })) }] })));
      const places = placesIn((await buildMap(doc, 'x.docx')).blocks);
      expect(places).toHaveLength(1);
      const { bytes, skipped } = await applyTemplateEdits(doc, ownPlaces([], places, () => ['THE NEW ONE (S7MT-Id-3)']));
      expect(skipped).toEqual([]);
      const { blocks } = await buildMap(bytes, 'x.docx');
      const out = blocks.map((b) => b.text.trim());
      const stays = plan.flatMap((l) => (l.startsWith('#') ? [] : [l.startsWith('~') ? `${l.slice(1, l.indexOf('#')).trim()} THE NEW ONE (S7MT-Id-3)` : l.replace(/\*\*/g, '')])).filter(Boolean);
      const left = out.filter((l) => l && !/^THE NEW ONE/.test(l)).map((l) => (stays.includes(l) ? l : l.replace(' THE NEW ONE (S7MT-Id-3)', '')));
      expect(left).toEqual(stays); // every other line, once, in its order
      expect(out.join('\n').match(/THE NEW ONE/g)).toHaveLength(1);
      expect(wrongPlaces(blocks, ['THE NEW ONE (S7MT-Id-3)', ...keptLines(places)])).toEqual([]);
    });
  }
  // Tables the same way: "#" is an old competency, "*" a blank cell that gets a new one; every other cell stays as it is.
  const TABLES = {
    'a Daily Lesson Log': [['', 'Monday', 'Tuesday'], ['I. OBJECTIVES', '', ''], ['A. Content Standards', 'Solutions', 'Solutions'], ['C. Learning Competencies/Objectives. Write the LC code for each', '#Describe old things', '#Explain old things'], ['', '#S8ES-IIa-15', '#S8ES-IIa-16'], ['II. CONTENT', 'Mixtures', 'Mixtures'], ['', 'Salt', 'Sugar'], ['A. Balik-aral', 'Itanong ang aralin kahapon', 'Magbigay ng halimbawa'], ['', 'Guro: Ano ito?', 'Guro: Bakit?']],
    'the competency column first, then signatures': [['Learning Competency', 'Activities', 'Assessment'], ['#Describe mixtures', 'Mix salt', 'Quiz'], ['*', 'Filter sand', 'Report'], ['Prepared by:', '', 'Noted by:'], ['', '', ''], ['ANA CRUZ', '', 'JOSE REYES'], ['Teacher III', '', 'Principal']],
    'the competency column first, then assignment and reflection': [['Learning Competencies', 'Learning Activities', 'Materials'], ['#Old topic of the week', 'Mix salt', 'Salt'], ['Assignment', 'Read page 5', ''], ['', '', ''], ['Reflection', 'What worked?', '']],
    'the competency beside the objectives': [['Learning Competency', 'Objectives'], ['#Nasusuri ang suplay', 'Nakikilala ang suplay'], ['Subject Matter', 'Suplay'], ['Procedure', 'Pangkatang gawain'], ['', 'Pag-uulat']],
    'the competency beside its code': [['Learning Competency', 'Code'], ['#Describe mixtures', 'S7'], ['Objectives', 'Name the mixtures'], ['Procedure', 'Mix and filter'], ['Explain the rules of the game', 'Play']],
    'a column whose heading is not a usual one': [['Learning Competency', 'Strategies'], ['#Describe the mixtures', 'Group work'], ['Pangkatang Gawain', 'Think-pair-share']],
    'rows with an empty label that are something else': [['Learning Competency', '#Describe mixtures', '#Old one'], ['', 'At the end of the lesson, learners name the parts', ''], ['', 'Integration of Filipino values in science', ''], ['', 'Group work', 'Seat work'], ['', '#Explain how to separate mixtures', ''], ['Procedure', 'Mix', 'Filter']],
    'a column by day, with other work in it': [['Day', 'Learning Competency', 'Activity'], ['Monday', '#Old one', 'Mix'], ['Tuesday', '#Explain old things', 'Filter'], ['Wednesday', 'Pagbisita sa hardin ng paaralan', 'Walk'], ['Thursday', '', 'Rest'], ['Remarks', '', '']],
    'full-width rows': [['Learning Competency'], ['#Describe the mixtures'], ['#Explain the solutions'], ['Motivation'], ['Show a glass of salt water']],
  };
  for (const [name, rows] of Object.entries(TABLES)) {
    it(`a table: ${name}`, async () => {
      const doc = await buildDocx({ title: 'DLL', blocks: [table(rows[0].map((c) => c.replace(/^[#*]/, '')), rows.slice(1).map((r) => r.map((c) => c.replace(/^[#*]/, ''))))] });
      const at = async (bytes) => (await buildMap(bytes, 'x.docx')).blocks;
      const grid = (blocks) => blocks.find((b) => b.type === 'table').rows.map((r) => r.map((c) => c.text));
      const before = await at(doc);
      expect(grid(before)).toEqual(rows.map((r) => r.map((c) => c.replace(/^[#*]/, ''))));
      const places = placesIn(before);
      const { bytes } = await applyTemplateEdits(doc, ownPlaces([], places, (said) => said.map((_, i) => `NEW ${i + 1}`)));
      const blocks = await at(bytes);
      const after = grid(blocks);
      rows.forEach((r, y) => r.forEach((c, x) => (/^[#*]/.test(c) ? expect(after[y][x]).toMatch(/^(?:NEW \d+)?$/) : expect(after[y][x]).toBe(c))));
      expect(after.flat()).toContain('NEW 1');
      expect(missingHeadings(before, blocks)).toEqual([]);
      expect(wrongPlaces(blocks, [...places.map((_, i) => `NEW ${i + 1}`), ...otherLines(before, places)])).toEqual([]);
      // Whatever goes and has no code is told; so is whatever may be one and stays.
      expect(removedLines(places).sort()).toEqual(rows.flat().filter((c) => /^#/.test(c) && !/\w-\w+-\d/.test(c)).map((c) => c.slice(1)).sort());
      if (/empty label/.test(name)) expect(keptLines(places)).toEqual(['At the end of the lesson, learners name the parts', 'Integration of Filipino values in science', 'Group work', 'Seat work']);
      if (/by day/.test(name)) expect(keptLines(places)).toEqual(['Pagbisita sa hardin ng paaralan']);
    });
  }
  it('the headings the finished file no longer has', () => {
    const lines = (...xs) => xs.map((text, i) => ({ type: 'paragraph', id: `p${i}`, text }));
    const plan = lines('DETAILED LESSON PLAN IN SCIENCE 7', 'I. Objectives', 'A. mitosis', 'Motivation', 'Materials: salt', 'Prepared by:', 'NAME OF TEACHER', 'Week 3');
    expect(missingHeadings(plan, lines('I. Objectives', 'Motivation: Show salt', 'Materials: sand', 'Prepared by:'))).toEqual([]);
    expect(missingHeadings(plan, lines('Objectives', 'Show salt', 'The materials are ready', 'Prepared by: Ana'))).toEqual(['Motivation', 'Materials']);
  });
  it('in a table, a line with no colon is a heading in the first column or when bold', async () => {
    const [t] = (await blocksOf([table(['Part', 'Content'], [['Motivation', 'Review'], ['Activity', 'Materials: salt']])])).filter((b) => b.type === 'table');
    const body = { ...t, rows: t.rows.slice(1) };
    expect(missingHeadings([body], [])).toEqual(['Motivation', 'Activity', 'Materials']);
    const bold = { ...body, rows: body.rows.map((r) => r.map((c) => ({ ...c, paragraphs: c.paragraphs.map((p) => ({ ...p, bold: true })) }))) };
    expect(missingHeadings([bold], [])).toContain('Review');
  });
  it('a two-column row under the competency is no header row: its label is not the competency', async () => {
    for (const label of ['List of materials', 'Use of time', 'Use of the time left']) {
      const places = placesIn(await blocksOf([table(['Subject', 'Science'], [['Learning Competency', 'Solutions of salt in water (last year)'], [label, 'Salt, water and a glass for each group of learners']])]));
      expect(texts(places)).toEqual(['Solutions of salt in water (last year)']);
    }
  });
});
