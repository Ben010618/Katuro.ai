/** The template's places for the learning competency (competencyPlaces.js): code's own. */
import { describe, it, expect } from 'vitest';
import { buildDocx } from '../generators/docxFromSpec.js';
import { buildMap } from '../docmap/index.js';
import { placesIn, ownPlaces, wrongPlaces } from './competencyPlaces.js';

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
    expect(texts(placesIn(await blocksOf([table(['Day', 'Learning Competency', 'Activities'], [['1', 'a', 'x'], ['2', 'b', 'y']])])))).toEqual(['a', 'b']);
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
    expect(placesIn(grid([cell('a', 'Learning Competency')], [cell('b', 'old one')], [cell('c', 'old two')], [cell('d', 'II. Content')], [cell('e', 'keep')]))).toMatchObject([{ id: 'b', rest: ['c'] }]);
    const lines = ['B. Learning Competency:', 'old one', '', 'old two', 'II. CONTENT', 'keep'].map((text, i) => ({ type: 'paragraph', id: `p${i}`, text }));
    expect(placesIn(lines)).toMatchObject([{ id: 'p1', also: ['p3'], text: 'old one\nold two' }]);
  });
  it('rows the AI repeats get one each; what it wrote there itself never stays', async () => {
    const blocks = await blocksOf([table(['Day', 'Learning Competency', 'Activity'], [['1', 'old', 'x']])]);
    const ops = ownPlaces([{ id: 't0.r1', rows: [['1', '{{C1}}', 'a'], ['2', 'An invented one', 'b']] }, { id: 't0.r0.c1', text: 'Skills' }], placesIn(blocks), (said) => said.map((s, i) => `${i}:${s}`));
    expect(ops).toEqual([{ id: 't0.r1', rows: [['1', '0:{{C1}}', 'a'], ['2', '1:An invented one', 'b']] }]);
    expect(wrongPlaces(blocks, ['other'])).toHaveLength(1);
    expect(wrongPlaces(blocks, ['old'])).toEqual([]);
  });
});
