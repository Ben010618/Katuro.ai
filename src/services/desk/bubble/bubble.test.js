import { describe, it, expect } from 'vitest';
import {
  cleanParts, itemLetters, partRanges, sheetLayout, capacities, cutStackOrder, paperCount, sheetCode, parseSheetCode, newSetId, MAX_ITEMS, BUBBLE_PAPERS, PER_PAGE,
} from './layout';
import { qrModules, sheetsOf, buildBubbleSheetsPdf } from './sheetPdf';
import { readSheet, homography } from './reader';
import { keyProblem, newQuiz, parseQuiz, readKey } from './quiz';
import { createScanSession } from './scanSession';
import { scoreSheet } from '../generators/answerSheets';

/**
 * A pretend phone photo of a filled-in sheet: the layout drawn in millimetres, seen
 * through a perspective (tilted phone), with uneven light, noise and a background.
 * marks: { item: letter | [letters] | { letter, gray } }
 */
function photo(layout, { code, marks = {}, corners, width = 900, height = 1250, rotate180 = false, bendY = 0, bendX = 0, warp = null }) {
  const F = layout.frame;
  const m = layout.marker;
  const toFrame = homography(corners, [[0, 0], [F.w, 0], [F.w, F.h], [0, F.h]]);
  const mods = qrModules(code);
  const mod = layout.qr.size / mods.length;
  const shade = new Map();
  for (const [item, v] of Object.entries(marks)) {
    for (const one of [].concat(v)) {
      const letter = typeof one === 'string' ? one : one.letter;
      shade.set(`${item}:${letter}`, typeof one === 'string' ? 70 : one.gray);
    }
  }
  const hash = new Map();
  for (const b of layout.bubbles) {
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
      const k = `${Math.floor(b.x / 3) + dx},${Math.floor(b.y / 3) + dy}`;
      if (!hash.has(k)) hash.set(k, []);
      hash.get(k).push(b);
    }
  }
  const ink = (x, y) => {
    if (x < -m / 2 - 3 || y < -m / 2 - 3 || x > F.w + m / 2 + 3 || y > F.h + m / 2 + 3) return 110; // table
    for (const [cx, cy] of [[0, 0], [F.w, 0], [F.w, F.h], [0, F.h]]) if (Math.abs(x - cx) <= m / 2 && Math.abs(y - cy) <= m / 2) return 20;
    for (const s of layout.sides || []) if (Math.abs(x - s.x) <= s.size / 2 && Math.abs(y - s.y) <= s.size / 2) return 20;
    const q = layout.qr;
    if (x >= q.x && y >= q.y && x < q.x + q.size && y < q.y + q.size) return mods[Math.floor((y - q.y) / mod)][Math.floor((x - q.x) / mod)] ? 20 : 238;
    for (const b of hash.get(`${Math.floor(x / 3)},${Math.floor(y / 3)}`) || []) {
      const d = Math.hypot(x - b.x, y - b.y);
      const s = shade.get(`${b.item}:${b.letter}`);
      if (s !== undefined && d <= b.r * 0.9) return s;
      if (Math.abs(d - b.r) <= 0.13) return 70;
    }
    return 238;
  };
  const gray = new Uint8Array(width * height);
  let seed = 7;
  const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 14; };
  for (let py = 0; py < height; py += 1) {
    for (let px = 0; px < width; px += 1) {
      // Bent paper: the middle is shifted (mm), the corners are where they should be.
      const [x0, y0] = toFrame(px + 0.5, py + 0.5);
      const bow = (v, size) => Math.sin(Math.PI * Math.min(1, Math.max(0, v / size)));
      const [wx, wy] = warp ? warp(x0, y0) : [0, 0];
      const x = x0 + bendX * bow(x0, F.w) + wx;
      const y = y0 + bendY * bow(y0, F.h) + wy;
      const light = 0.75 + 0.25 * (px / width);
      gray[py * width + px] = Math.max(0, Math.min(255, ink(x, y) * light + noise()));
    }
  }
  if (rotate180) gray.reverse();
  return { gray, width, height };
}

const tilted = [[120, 140], [790, 95], [830, 1150], [70, 1110]];

describe('bubble sheet layout', () => {
  it('every paper and sheets-per-page choice fits its items inside the corner markers, clear of the name lines and the QR code', () => {
    for (const paper of Object.keys(BUBBLE_PAPERS)) for (const choices of [4, 5]) for (const perPage of PER_PAGE) {
      const cap = capacities(paper, choices)[perPage];
      expect(cap, `${paper} ${perPage}`).toBeGreaterThanOrEqual(perPage === 8 ? 14 : 34);
      const L = sheetLayout({ paper, perPage, items: cap, choices });
      expect(L.ok).toBe(true);
      expect(L.bubbles).toHaveLength(cap * choices);
      for (const b of L.bubbles) {
        expect(b.x - b.r).toBeGreaterThan(L.marker / 2);
        expect(b.x + b.r).toBeLessThan(L.frame.w - L.marker / 2);
        expect(b.y - b.r).toBeGreaterThan(L.header.y + L.header.h);
        expect(b.y + b.r).toBeLessThan(L.frame.h - L.marker / 2);
      }
      expect(L.header.x + L.header.w).toBeLessThan(L.qr.x);
      expect(sheetLayout({ paper, perPage, items: cap + 1, choices }).ok).toBe(false);
    }
  });

  it('A4 holds 4 sheets of up to 38 items; too many items or a bad setting is explained, not printed', () => {
    expect(capacities('a4', 4)).toEqual({ 1: 100, 2: 95, 4: 38, 8: 24 });
    expect(sheetLayout({ paper: 'a4', perPage: 4, items: 39, choices: 4 }).error).toMatch(/holds up to 38 items/);
    expect(sheetLayout({ paper: 'a4', perPage: 1, items: MAX_ITEMS + 1, choices: 4 }).error).toMatch(/most is 100/);
    expect(sheetLayout({ paper: 'a4', perPage: 4, items: 0, choices: 4 }).ok).toBe(false);
    expect(sheetLayout({ paper: 'a4', perPage: 3, items: 10, choices: 4 }).ok).toBe(false);
    expect(sheetLayout({ paper: 'a4', perPage: 4, items: 10, choices: 3 }).ok).toBe(false);
  });

  it('cut-and-stack order puts the class list back in order after cutting; paper count', () => {
    // 10 sheets, 4 per page → 3 pages; pile 1 (top-left of every page) holds sheets 0,1,2…
    const order = cutStackOrder(10, 4);
    expect(order).toEqual([[0, 3, 6, 9], [1, 4, 7, null], [2, 5, 8, null]]);
    const piles = [0, 1, 2, 3].flatMap((pos) => order.map((page) => page[pos]).filter((x) => x !== null));
    expect(piles).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(paperCount(10, 4)).toBe(3);
    expect(paperCount(40, 8)).toBe(5);
  });

  it('learner codes', () => {
    const id = newSetId(() => 0.5);
    expect(id).toMatch(/^[A-Z2-9]{6}$/);
    expect(sheetCode('ABC234', 7)).toBe('KT1:ABC234:007');
    expect(parseSheetCode('KT1:ABC234:007')).toEqual({ setId: 'ABC234', number: 7 });
    expect(parseSheetCode('KT1:abc234:007')).toBeNull();
    expect(parseSheetCode('hello')).toBeNull();
  });

  it('prints one page per 4 sheets with learners first, then blank sheets', async () => {
    const quiz = { setId: 'ABC234', title: 'Science Quiz 1', section: 'Grade 7 - Rizal', items: 30, choices: 4, paper: 'a4', perPage: 4, learners: [{ n: 1, name: 'Dela Cruz, Ana', lrn: '123456789012' }, { n: 2, name: 'Peñafrancia, Ben', lrn: '' }], blanks: 3 };
    expect(sheetsOf(quiz).map((s) => s.number)).toEqual([1, 2, 0, 0, 0]);
    const pdf = await buildBubbleSheetsPdf(quiz);
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(0).getSize().width).toBeCloseTo((210 * 72) / 25.4, 1);
    await expect(buildBubbleSheetsPdf({ ...quiz, items: 60 })).rejects.toThrow(/do not fit/);
    await expect(buildBubbleSheetsPdf({ ...quiz, learners: [], blanks: 0 })).rejects.toThrow(/no learners/);
  });
});

describe('reading a photo of a sheet', () => {
  const layout = sheetLayout({ paper: 'a4', perPage: 4, items: 30, choices: 4 });
  const accept = (c) => parseSheetCode(c)?.setId === 'ABC234';
  const marks = { 1: 'A', 2: 'B', 3: 'C', 4: 'D', 5: 'A', 7: ['B', 'C'], 8: { letter: 'D', gray: 185 }, 30: 'D' };

  it('a tilted photo in uneven light: learner code, answers, blanks, two marks and a light mark', () => {
    const res = readSheet(photo(layout, { code: 'KT1:ABC234:012', marks, corners: tilted }), layout, { accept });
    expect(res.ok).toBe(true);
    expect(res.code).toBe('KT1:ABC234:012');
    expect([1, 2, 3, 4, 5, 30].map((i) => res.answers[i])).toEqual(['A', 'B', 'C', 'D', 'A', 'D']);
    expect(res.answers[6]).toBe('');
    expect(res.answers[7]).toBe('?');
    expect(res.notes[7]).toBe('two marks');
    expect(res.answers[8]).toBe('?');
    expect(res.notes[8]).toBe('light mark');
    expect(Object.values(res.answers).filter((a) => a === '')).toHaveLength(30 - 8);
  });

  it('upside down reads the same', () => {
    const res = readSheet(photo(layout, { code: 'KT1:ABC234:012', marks, corners: tilted, rotate180: true }), layout, { accept });
    expect(res.code).toBe('KT1:ABC234:012');
    expect(res.answers[1]).toBe('A');
    expect(res.answers[30]).toBe('D');
  });

  it("a sheet from another quiz is read, but its learner code is not accepted", () => {
    const res = readSheet(photo(layout, { code: 'KT1:ZZZ999:004', marks, corners: tilted }), layout, { accept });
    expect(res.ok).toBe(true);
    expect(res.code).toBeNull();
  });

  it('a sheet printed with a different layout is refused, never scored', () => {
    const other = sheetLayout({ paper: 'a4', perPage: 4, items: 10, choices: 5 });
    const res = readSheet(photo(other, { code: 'KT1:ABC234:003', marks: {}, corners: tilted }), layout, { accept });
    expect(res.ok).toBe(false);
  });

  it('a photo without a sheet is refused', () => {
    const width = 400;
    const height = 500;
    const gray = new Uint8Array(width * height).fill(200);
    for (let i = 0; i < 4000; i += 1) gray[(i * 7919) % gray.length] = 30;
    expect(readSheet({ gray, width, height }, layout, { accept })).toEqual({ ok: false, error: 'corners' });
  });
});

// A sheet per page, like the tests teachers print: matching, true or false, multiple choice.
const PARTS = [{ type: 'match', items: 5, choices: 6 }, { type: 'tf', items: 10 }, { type: 'mc', items: 10, choices: 4 }];
const answersFor = (layout) => Object.fromEntries(Array.from({ length: layout.items }, (_, i) => {
  const row = layout.bubbles.filter((b) => b.item === i + 1);
  return [i + 1, i % 7 === 6 ? '' : row[(i * 5 + 1) % row.length].letter];
}));
const marksOf = (answers) => Object.fromEntries(Object.entries(answers).filter(([, a]) => a));

describe('bent paper is never scored wrong', () => {
  it.each([[sheetLayout({ paper: 'a4', perPage: 1, items: 50 }), 'KT1:ABC234:001'], [sheetLayout({ paper: 'a4', perPage: 1, parts: PARTS }), 'KT2:ABC234:001']])('every bend either reads right or is refused', (layout, code) => {
    const want = answersFor(layout);
    const outcomes = [];
    for (const bend of [{ bendY: 2 }, { bendY: 3 }, { bendY: 4 }, { bendY: 5 }, { bendY: 6.6 }, { bendY: -4 }, { bendY: -6.6 }, { bendX: 3 }, { bendX: 6.6 }]) {
      const r = readSheet(photo(layout, { code, marks: marksOf(want), corners: tilted, ...bend }), layout);
      if (!r.ok) { outcomes.push(r.error); continue; }
      const wrong = Object.keys(want).filter((i) => r.answers[i] !== want[i] && r.answers[i] !== '?');
      expect(wrong, JSON.stringify(bend)).toEqual([]);
      outcomes.push('read');
    }
    expect(outcomes.filter((o) => o !== 'read').every((o) => ['bent', 'alignment'].includes(o))).toBe(true);
    expect(outcomes).toContain('bent');
  }, 120000);
});

describe('paper curled only at an edge', () => {
  it.each([[{ paper: 'a4', perPage: 1, items: 100 }, 'KT1:ABC234:001'], [{ paper: 'a4', perPage: 1, parts: [{ type: 'match', items: 20, choices: 6 }, { type: 'tf', items: 20 }, { type: 'mc', items: 20, choices: 4 }] }, 'KT2:ABC234:001']])('the curled items are for the teacher to look at, never read wrong; flat paper is not flagged', (setup, code) => {
    const layout = sheetLayout(setup);
    const want = answersFor(layout);
    const F = layout.frame;
    const curl = (right, fy, sx, sy, ax, ay) => (x, y) => {
      const dx = (right ? F.w - x : x) / sx;
      const dy = (y - fy * F.h) / sy;
      const g = Math.exp(-((dx > 0 ? dx * dx : 0) + dy * dy) / 2);
      return [ax * g, ay * g];
    };
    for (const warp of [curl(1, 0.7, 20, 30, 4, 5), curl(1, 0.55, 35, 20, 0, 6.6), curl(0, 0.7, 20, 45, 0, -6.6), curl(1, 0.7, 20, 20, -6.6, 0), curl(0, 0.55, 35, 30, 0, 8)]) {
      const r = readSheet(photo(layout, { code, marks: marksOf(want), corners: tilted, warp }), layout);
      if (r.ok) expect(Object.keys(want).filter((i) => r.answers[i] !== want[i] && r.answers[i] !== '?')).toEqual([]);
    }
    expect(readSheet(photo(layout, { code, marks: marksOf(want), corners: tilted }), layout).answers).toEqual(want);
  }, 120000);
});

describe('sheets with parts (version 2)', () => {
  it('every part has its own choices, numbered on; all bubbles and headings inside the markers', () => {
    const L = sheetLayout({ paper: 'a4', perPage: 1, parts: PARTS });
    expect(L).toMatchObject({ ok: true, version: 2, items: 25 });
    expect(partRanges(L).map((p) => [p.title, p.from, p.to, p.letters.join('')])).toEqual([
      ['Part I: Matching type', 1, 5, 'ABCDEF'], ['Part II: True or False', 6, 15, 'TF'], ['Part III: Multiple choice', 16, 25, 'ABCD'],
    ]);
    expect(itemLetters(L, 6)).toEqual(['T', 'F']);
    expect(L.bubbles).toHaveLength(5 * 6 + 10 * 2 + 10 * 4);
    for (const perPage of PER_PAGE) for (const paper of Object.keys(BUBBLE_PAPERS)) {
      const l = sheetLayout({ paper, perPage, parts: PARTS });
      if (!l.ok) { expect(l.error).toMatch(/do not fit/); continue; }
      for (const b of l.bubbles) {
        expect(b.x - b.r).toBeGreaterThan(l.marker / 2);
        expect(b.x + b.r).toBeLessThan(l.frame.w - l.marker / 2);
        expect(b.y - b.r).toBeGreaterThan(l.header.y + l.header.h);
        expect(b.y + b.r).toBeLessThan(l.frame.h - l.marker / 2);
      }
      for (let i = 0; i < l.bubbles.length; i += 1) for (let j = i + 1; j < l.bubbles.length; j += 1) {
        const [a, b] = [l.bubbles[i], l.bubbles[j]];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
      }
    }
  });

  it('what cannot be printed is said plainly', () => {
    expect(cleanParts([]).error).toMatch(/at least one part/);
    expect(cleanParts([{ type: 'essay', items: 5 }]).error).toMatch(/kind of part/);
    expect(cleanParts([{ type: 'constructor', items: 5, choices: 4 }]).error).toMatch(/kind of part/);
    expect(cleanParts([{ type: 'mc', items: 0, choices: 4 }]).error).toMatch(/number of items/);
    expect(cleanParts([{ type: 'mc', items: 5, choices: 26 }]).error).toMatch(/how many choices/);
    expect(cleanParts([{ type: 'mc', items: 60, choices: 4 }, { type: 'tf', items: 60 }]).error).toMatch(/most is 100/);
    expect(sheetLayout({ paper: 'a4', perPage: 8, parts: [{ type: 'match', items: 90, choices: 10 }] }).error).toMatch(/do not fit/);
  });

  it('read from a tilted photo, upside down too; printed as a PDF', async () => {
    const L = sheetLayout({ paper: 'a4', perPage: 1, parts: PARTS });
    const want = answersFor(L);
    for (const rotate180 of [false, true]) {
      const r = readSheet(photo(L, { code: 'KT2:ABC234:007', marks: marksOf(want), corners: tilted, rotate180 }), L);
      expect(r).toMatchObject({ ok: true, code: 'KT2:ABC234:007', answers: want });
    }
    const res = newQuiz({ title: 'Values Ed', items: 1, choices: 4, parts: PARTS, paper: 'a4', perPage: 1, learners: [{ name: 'Cruz, Ana' }] });
    expect(res.ok).toBe(true);
    expect((await buildBubbleSheetsPdf(res.quiz)).length).toBeGreaterThan(1000);
    expect(parseQuiz(JSON.stringify(res.quiz))).toEqual(res.quiz);
    expect(parseQuiz(JSON.stringify({ ...res.quiz, items: 24 }))).toBeNull();
    expect(parseQuiz(JSON.stringify({ ...res.quiz, layout: 1 }))).toBeNull(); // parts never read as an old sheet
  }, 60000);

  it('an older sheet is never read with the new layout, nor a new one with the old', () => {
    const v1 = sheetLayout({ paper: 'a4', perPage: 1, items: 25 });
    const v2 = sheetLayout({ paper: 'a4', perPage: 1, parts: PARTS });
    expect(readSheet(photo(v2, { code: 'KT2:ABC234:001', marks: marksOf(answersFor(v2)), corners: tilted }), v1).ok).toBe(false);
    expect(readSheet(photo(v1, { code: 'KT1:ABC234:001', marks: marksOf(answersFor(v1)), corners: tilted }), v2).ok).toBe(false);
    expect(parseSheetCode(sheetCode('ABC234', 5, 2))).toEqual({ setId: 'ABC234', number: 5 });
    expect(sheetCode('ABC234', 5)).toBe('KT1:ABC234:005'); // unchanged
  }, 60000);

  it('the key: typed, checked per part, scanned, scored', () => {
    const quiz = newQuiz({ title: 'T', parts: PARTS, paper: 'a4', perPage: 1, learners: [{ name: 'A' }] }).quiz;
    const letters = 'FEDCB' + 'TFTFTFTFTF' + 'ABCDABCDAB';
    expect(readKey('Part I\n1. F 2. E 3. D 4. C 5. B\nPart II\nTrue False Tama Mali T F T F T F\nPart III\nABCDABCDAB', quiz).key.join('')).toBe(letters);
    expect(readKey(letters, quiz).key).toHaveLength(25);
    expect(readKey(letters.slice(1), quiz).error).toMatch(/24 answers/);
    expect(keyProblem([...('G' + letters.slice(1))], quiz)).toMatch(/Item 1 .* A, B, C, D, E, F/);
    expect(keyProblem([...(letters.slice(0, 5) + 'A' + letters.slice(6))], quiz)).toMatch(/Item 6 .* T, F/);
    const session = createScanSession(quiz, { mode: 'key' });
    const read = { ok: true, code: null, answers: Object.fromEntries([...letters].map((a, i) => [i + 1, a])) };
    session.feed(read);
    expect(session.feed(read)).toEqual({ status: 'key', key: [...letters] });
    expect(scoreSheet({ answers: read.answers }, [...letters]).score).toBe(25);
  });
});
