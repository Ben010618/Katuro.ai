import { describe, it, expect } from 'vitest';
import { sheetLayout, pageSize, pageCells, sheetCode, parseSheetCode, NUMBER_VERSION, NUMBER_ROWS, studentNumber } from './layout';
import { buildBubbleSheetsPdf } from './sheetPdf';
import { readSheet } from './reader';
import { newQuiz, parseQuiz, reviewSheets, sheetFromRead, whoseSheet } from './quiz';
import { createScanSession } from './scanSession';
import { withPhoneSheets } from './tests';
import { photo } from './photo.test-helper';
import { studentNumbers } from '../records/recordSheet';

const PARTS = [{ type: 'mc', items: 20, choices: 4 }, { type: 'tf', items: 10, choices: 2 }, { type: 'match', items: 5, choices: 7 }];
const tilted = [[60, 70], [835, 95], [870, 1175], [40, 1150]];
const digits = (n) => Object.fromEntries([...studentNumber(n)].map((d, i) => [NUMBER_ROWS[i], d]));
const learners = [{ name: 'Cruz, Juan', number: 1 }, { name: 'Reyes, Pedro', number: 2 }, { name: 'Santos, Maria', number: 101 }];
const quizOf = (more = {}) => newQuiz({ title: 'Quiz 1', section: 'Grade 10 Dao', items: 20, choices: 4, paper: 'a4', perPage: 2, layout: NUMBER_VERSION, learners, ...more }).quiz;

describe('the Test Maker sheet: A4 landscape, two on a page, a student number to shade', () => {
  it('is always A4 landscape with two sheets side by side', () => {
    expect(pageSize({ paper: 'a4', layout: 3 })).toEqual({ width: 297, height: 210 });
    expect(pageCells('a4', 2, 3)).toHaveLength(2);
    const [a, b] = pageCells('a4', 2, 3);
    expect([a.y, b.y, b.x]).toEqual([6, 6, 6 + a.w]);
    expect(sheetLayout({ layout: 3, items: 20, paper: 'long', perPage: 8 })).toMatchObject({ ok: true, version: 3, paper: 'a4', perPage: 2, landscape: true });
  });

  it.each([[4], [5]])('holds up to 100 items (%i choices), everything inside and nothing on top of another', (choices) => {
    for (const setup of [{ items: 10 }, { items: 57 }, { items: 100 }, { parts: PARTS }]) {
      const L = sheetLayout({ layout: 3, choices, ...setup });
      expect(L.ok).toBe(true);
      for (const b of L.bubbles) {
        expect(b.x - b.r).toBeGreaterThan(L.marker / 2);
        expect(b.x + b.r).toBeLessThan(L.frame.w - L.marker / 2);
        expect(b.y + b.r).toBeLessThan(L.frame.h - L.marker / 2);
        expect(b.y - b.r).toBeGreaterThan(L.header.y + L.header.h);
      }
      for (let i = 0; i < L.bubbles.length; i += 1) for (let j = i + 1; j < L.bubbles.length; j += 1) {
        expect(Math.hypot(L.bubbles[i].x - L.bubbles[j].x, L.bubbles[i].y - L.bubbles[j].y)).toBeGreaterThan(2 * L.bubbles[i].r);
      }
    }
  });

  it('too many items are told in plain words, with no other paper offered', () => {
    const L = sheetLayout({ layout: 3, parts: [{ type: 'match', items: 90, choices: 10 }] });
    expect(L.ok).toBe(false);
    expect(L.error).toMatch(/Use fewer items\.$/);
    expect(L.error).not.toMatch(/sheets per page|bigger paper/);
  });

  it('its code has 4 digits; the older codes read as before', () => {
    expect(sheetCode('ABC234', 101, 3)).toBe('KT3:ABC234:0101');
    expect(parseSheetCode('KT3:ABC234:0101')).toEqual({ setId: 'ABC234', number: 101 });
    expect(parseSheetCode('KT1:ABC234:007')).toEqual({ setId: 'ABC234', number: 7 });
    expect(parseSheetCode('KT3:ABC234:101')).toBeNull();
  });

  it.each([[{ items: 20 }], [{ items: 100 }], [{ parts: PARTS }]])('a photo gives the answers and the number shaded %j', (setup) => {
    const L = sheetLayout({ layout: 3, choices: 4, ...setup });
    const answers = Object.fromEntries(L.numbers.map(({ item }) => { const own = L.bubbles.filter((b) => b.item === item); return [item, own[item % own.length].letter]; }));
    const res = readSheet(photo(L, { code: 'KT3:ABC234:0101', marks: { ...answers, ...digits(101) }, corners: setup.items === 100 ? tilted.map(([x, y]) => [x * 1.6, y * 1.6]) : tilted, ...(setup.items === 100 ? { width: 1440, height: 2000 } : {}) }), L);
    expect(res).toMatchObject({ ok: true, code: 'KT3:ABC234:0101', shaded: 101 });
    expect(res.answers).toEqual(answers);
  });

  it('a number left blank, and one not clear', () => {
    const L = sheetLayout({ layout: 3, items: 10 });
    expect(readSheet(photo(L, { code: 'KT3:ABC234:0001', marks: { 1: 'A' }, corners: tilted }), L).shaded).toBe('');
    expect(readSheet(photo(L, { code: 'KT3:ABC234:0001', marks: { ...digits(1), n4: ['1', '7'] }, corners: tilted }), L).shaded).toBe('?');
  });

  it('whose sheet: the code and the number agree, a blank sheet goes by the number, two different learners are asked', () => {
    const q = quizOf();
    expect(q.learners.map((l) => l.n)).toEqual([1, 2, 101]);
    expect(parseQuiz(JSON.stringify(q))).toEqual(q);
    expect(whoseSheet(q, 1, 1)).toEqual({ number: 1, shaded: 1 });
    expect(whoseSheet(q, 1, '')).toEqual({ number: 1 });
    expect(whoseSheet(q, 1, '?')).toEqual({ number: 1, shaded: '?' });
    expect(whoseSheet(q, 0, 101)).toEqual({ number: 101, shaded: 101 });
    expect(whoseSheet(q, 0, 77)).toEqual({ number: 0, shaded: 77 });
    const clash = sheetFromRead(q, { ok: true, code: sheetCode(q.setId, 1, 3), answers: {}, shaded: 2 });
    expect(clash).toMatchObject({ number: null, clash: 1, shaded: 2 });
    const { rows } = reviewSheets(q, null, { 'Photos/a.jpg': clash });
    expect(rows[0].issues[0].note).toBe('The sheet is printed for 0001 (Cruz, Juan), but the number shaded is 0002 (Reyes, Pedro). Choose whose sheet it is.');
    // A sheet of another test is never given to a learner by its number.
    expect(sheetFromRead(q, { ok: true, code: 'KT3:ZZZZZZ:0001', answers: {}, shaded: 1 })).toMatchObject({ number: null });
  });

  it('on the phone too, and the clash reaches KaTuroDesk', () => {
    const q = quizOf();
    const s = createScanSession(q);
    const read = { ok: true, code: sheetCode(q.setId, 1, 3), answers: { 1: 'A' }, shaded: 2 };
    s.feed(read);
    const { sheet } = s.feed(read);
    expect(sheet).toMatchObject({ number: null, clash: 1, shaded: 2 });
    const kept = Object.values(withPhoneSheets(q, null, 'dev1', { 'Scan 001-a': sheet }, {}).sheets)[0];
    expect(kept).toMatchObject({ number: null, clash: 1, shaded: 2 });
    const blank = { ok: true, code: sheetCode(q.setId, 0, 3), answers: { 1: 'B' }, shaded: 101 };
    s.feed(blank);
    expect(s.feed(blank)).toMatchObject({ status: 'accepted', number: 101 });
  });

  it('prints two sheets on one A4 landscape page', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(await buildBubbleSheetsPdf(quizOf()));
    expect(doc.getPageCount()).toBe(2); // 3 learners
    const { width, height } = doc.getPage(0).getSize();
    expect([Math.round(width), Math.round(height)]).toEqual([842, 595]);
  });

  it('student numbers come from the No. in the class record: the girls from 101', () => {
    const nums = (ls) => [...studentNumbers(ls).values()];
    expect(nums([{ no: 1, sex: 'M' }, { no: 2, sex: 'M' }, { no: 1, sex: 'F' }])).toEqual([1, 2, 101]);
    expect(nums([{ no: 1, sex: 'M' }, { no: 2, sex: 'M' }, { no: 3, sex: 'F' }])).toEqual([1, 2, 3]);
    expect(nums([{ no: 0, sex: 'M' }, { no: 5, sex: 'M' }, { no: 1, sex: 'F' }])).toEqual([1, 2, 3]);
  });
});
