/**
 * layout.js — where everything sits on a KaTuro bubble sheet. Pure code, in millimetres.
 *
 * The sheet maker (sheetPdf.js) and the photo reader (reader.js) both use THIS file, so a
 * bubble is read exactly where it was printed. Layout version 1 must never change once
 * sheets are printed: a new design gets a new version number, and old quizzes keep theirs.
 *   version 1: one set of choices (A–D or A–E) for the whole sheet
 *   version 2: parts (True or False, Matching, Multiple choice), each with its own choices, and two
 *              small side markers halfway down, so slightly bent paper is straightened when read
 *   version 3: the Test Maker's: always A4 landscape with two sheets side by side, and the learner's 4-digit
 *              student number to shade (four rows of 0–9); with or without parts; the side markers too
 *
 * Frame coordinates: the origin is the centre of the top-left corner marker, x to the
 * right, y down. The four corner markers' centres are (0,0), (W,0), (W,H), (0,H).
 */

export const LAYOUT_VERSION = 1;
export const PARTS_VERSION = 2;
export const NUMBER_VERSION = 3;
export const MAX_ITEMS = 100;
export const CHOICE_SETS = { 4: ['A', 'B', 'C', 'D'], 5: ['A', 'B', 'C', 'D', 'E'] };

// The kinds of parts a test can have (version 2). counts = how many choices it may have.
export const PART_TYPES = {
  mc: { label: 'Multiple choice', counts: [3, 4, 5, 6], start: 4 },
  tf: { label: 'True or False', counts: [2], start: 2 },
  match: { label: 'Matching type', counts: [3, 4, 5, 6, 7, 8, 9, 10], start: 6 },
};
export const MAX_PARTS = 6;
/** What "several parts" starts with, to change. */
export const START_PARTS = [{ type: 'match', items: 5, choices: 6 }, { type: 'tf', items: 10, choices: 2 }, { type: 'mc', items: 10, choices: 4 }];
const ABC = 'ABCDEFGHIJ';
/** The letters of a part: T and F, or A, B, C… */
const partLetters = (p) => (p?.type === 'tf' ? ['T', 'F'] : [...ABC.slice(0, Number(p?.choices) || 4)]);

/** Parts as given (a setup form, a saved quiz, the phone), checked. → { parts } or { error } */
export function cleanParts(raw) {
  if (!Array.isArray(raw) || !raw.length) return { error: 'Add at least one part.' };
  if (raw.length > MAX_PARTS) return { error: `A test can have up to ${MAX_PARTS} parts.` };
  const parts = [];
  for (const [i, p] of raw.entries()) {
    const type = Object.keys(PART_TYPES).includes(p?.type) ? p.type : null;
    const items = Number(p?.items);
    if (!type) return { error: `Part ${i + 1}: choose the kind of part.` };
    if (!Number.isInteger(items) || items < 1 || items > MAX_ITEMS) return { error: `Part ${i + 1}: enter the number of items.` };
    const choices = type === 'tf' ? 2 : Number(p.choices);
    if (!PART_TYPES[type].counts.includes(choices)) return { error: `Part ${i + 1}: choose how many choices.` };
    parts.push({ type, items, choices });
  }
  const total = parts.reduce((n, p) => n + p.items, 0);
  if (total > MAX_ITEMS) return { error: `The most is ${MAX_ITEMS} items in all.` };
  return { parts };
}

/** The choices of one item of a test (T/F, A–F…), by its number. */
export function itemLetters(quiz, item) {
  if (!Array.isArray(quiz?.parts)) return CHOICE_SETS[quiz?.choices] || CHOICE_SETS[4];
  let last = 0;
  for (const p of quiz.parts) {
    last += p.items;
    if (item <= last) return partLetters(p);
  }
  return [];
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];
/** Each part with its heading and item numbers. → [{ title, type, from, to, letters }] */
export function partRanges(quiz) {
  let from = 1;
  return (quiz?.parts || []).map((p, i) => {
    const r = { title: `Part ${ROMAN[i]}: ${PART_TYPES[p.type].label}`, type: p.type, from, to: from + p.items - 1, letters: partLetters(p) };
    from += p.items;
    return r;
  });
}

export const BUBBLE_PAPERS = {
  a4: { label: 'A4', width: 210, height: 297 },
  letter: { label: 'Short bond (8.5 × 11 in)', width: 215.9, height: 279.4 },
  long: { label: 'Long bond (8.5 × 13 in)', width: 215.9, height: 330.2 },
  legal: { label: 'Legal (8.5 × 14 in)', width: 215.9, height: 355.6 },
};

export const PER_PAGE = [1, 2, 4, 8];
const GRID = { 1: [1, 1], 2: [1, 2], 4: [2, 2], 8: [2, 4] }; // [columns, rows] of sheets on a page
const PAGE_MARGIN = 6; // printers cannot print at the very edge
const CELL_PAD = 4; // white space between a cut line and the sheet's markers

// Sizes by how small the sheet is. marker = corner square side, bubble = circle diameter,
// pitch = distance between choices, row = distance between items, num = item-number width.
const TIERS = {
  large: { marker: 7, bubble: 5, pitch: 6.6, row: 6.6, num: 8, colGap: 4, qr: 20, font: 9 },
  medium: { marker: 6, bubble: 4.4, pitch: 5.8, row: 5.6, num: 7, colGap: 3.5, qr: 16, font: 8 },
  small: { marker: 5, bubble: 3.6, pitch: 4.7, row: 4.6, num: 5.5, colGap: 2.5, qr: 14, font: 6.5 },
};
// Version 3: two sheets on A4 landscape, the biggest of these that holds the items.
const HALF_TIERS = [TIERS.large, TIERS.medium, { ...TIERS.small, num: 5.2, pitch: 4.6, colGap: 2 }];
const DIGITS = [...'0123456789'];
/** The four rows of the student number, as items of their own in a sheet's bubbles. */
export const NUMBER_ROWS = ['n1', 'n2', 'n3', 'n4'];
/** 12 → "0012" */
export const studentNumber = (n) => String(n).padStart(4, '0');

const tierFor = (perPage) => (perPage === 1 ? TIERS.large : perPage === 8 ? TIERS.small : TIERS.medium);
const PT_MM = 0.3528;

/** A page's size in mm: { width, height }. Version 3 sheets are on landscape paper. */
export function pageSize({ paper, layout }) {
  const p = Object.hasOwn(BUBBLE_PAPERS, paper) ? BUBBLE_PAPERS[paper] : null;
  return p && layout === NUMBER_VERSION ? { width: p.height, height: p.width } : p;
}

/** The page split into sheet cells: [{ x, y, w, h }] in page millimetres, top-left first, row by row. */
export function pageCells(paper, perPage, layout = LAYOUT_VERSION) {
  const p = pageSize({ paper, layout });
  const [cols, rows] = layout === NUMBER_VERSION ? [2, 1] : GRID[perPage] || [];
  if (!p || !cols) return [];
  const w = (p.width - 2 * PAGE_MARGIN) / cols;
  const h = (p.height - 2 * PAGE_MARGIN) / rows;
  const cells = [];
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) cells.push({ x: PAGE_MARGIN + c * w, y: PAGE_MARGIN + r * h, w, h });
  return cells;
}

/**
 * The full geometry of one sheet.
 * layout: 3 = the Test Maker's sheet (always A4 landscape, two on a page; paper and perPage are not asked).
 * → { ok: true, frame: { w, h }, tier, header, qr, bubbles: [{ item, choice, letter, x, y, r }],
 *     numbers: [{ item, x, y }], capacity, cell } or { ok: false, error, capacity }
 */
export function sheetLayout({ layout = 0, ...setup } = {}) {
  if (layout !== NUMBER_VERSION) return layoutWith(setup);
  let last;
  for (const tier of HALF_TIERS) {
    last = layoutWith({ ...setup, paper: 'a4', perPage: 2 }, tier);
    if (last.ok) return last;
  }
  return { ...last, error: setup.parts || !(last.capacity > 0 && Number(setup.items) > last.capacity) ? last.error.replace(/Use fewer sheets per page.*/, 'Use fewer items.') : `A sheet on half an A4 page holds up to ${last.capacity} items. Use fewer items.` };
}

function layoutWith({ paper = 'a4', perPage = 4, items, choices = 4, parts = null } = {}, numbered = null) {
  const cells = pageCells(paper, perPage, numbered ? NUMBER_VERSION : LAYOUT_VERSION);
  const letters = CHOICE_SETS[choices];
  if (!cells.length) return { ok: false, error: 'Choose a paper size and how many sheets go on one page.', capacity: 0 };
  if (!parts && !letters) return { ok: false, error: 'Choices must be A to D or A to E.', capacity: 0 };
  const t = numbered || tierFor(perPage);
  const cell = cells[0];
  const m = t.marker;
  const contentW = cell.w - 2 * CELL_PAD;
  const contentH = cell.h - 2 * CELL_PAD;
  const frame = { w: contentW - m, h: contentH - m };

  // Header: name lines on the left, the learner's QR code on the right.
  const line = t.font * PT_MM * 1.45;
  const lines = perPage === 8 ? 3 : 4;
  const headerH = Math.max(t.qr, lines * line) + 2;
  const top = -m / 2;
  const qr = { x: frame.w - m / 2 - 2 - t.qr, y: top, size: t.qr };
  const header = { x: m / 2 + 2.5, y: top, w: qr.x - (m / 2 + 2.5) - 3, h: headerH, line, lines, font: t.font };

  // Answer grid between the header and the bottom markers.
  const gx0 = m / 2 + 1;
  const gx1 = frame.w - m / 2 - 1;
  const gy1 = frame.h - m / 2 - 1.5;
  const idGrid = numbered ? numberGrid(t, header.x, top + headerH) : null;
  const gy0 = top + headerH + 2 + (idGrid ? idGrid.h + 2 : 0);
  // Version 3 sheets: their number rows and side markers, whatever the items are.
  const finish = (L) => {
    if (!L.ok || !idGrid) return L;
    const side = { y: frame.h / 2, size: m * 0.5 };
    return { ...L, version: NUMBER_VERSION, landscape: true, idGrid, bubbles: [...idGrid.bubbles, ...L.bubbles], sides: [{ x: 0, ...side }, { x: frame.w, ...side }] };
  };
  if (parts) return finish(partsLayout({ parts, paper, perPage, t, m, cell, frame, header, qr, gx0, gx1, gy0, gy1 }));
  const colW = t.num + choices * t.pitch + t.colGap;
  const maxRows = Math.floor((gy1 - gy0) / t.row);
  const maxCols = Math.floor((gx1 - gx0 + t.colGap) / colW);
  const capacity = Math.max(0, Math.min(MAX_ITEMS, maxRows * maxCols));
  const n = Number(items);
  if (!Number.isInteger(n) || n < 1) return { ok: false, error: 'Enter the number of items (1 or more).', capacity };
  if (n > MAX_ITEMS) return { ok: false, error: `The most is ${MAX_ITEMS} items.`, capacity };
  if (n > capacity) {
    return { ok: false, error: `${n} items do not fit when ${perPage} sheet${perPage > 1 ? 's' : ''} share a page. This size holds up to ${capacity} items. Use fewer sheets per page or a bigger paper.`, capacity };
  }
  const cols = Math.ceil(n / maxRows);
  const rows = Math.ceil(n / cols);
  const gridW = cols * colW - t.colGap;
  const x0 = gx0 + (gx1 - gx0 - gridW) / 2;
  const bubbles = [];
  const numbers = [];
  for (let i = 0; i < n; i += 1) {
    const cx = x0 + Math.floor(i / rows) * colW;
    const cy = gy0 + (i % rows) * t.row + t.row / 2;
    numbers.push({ item: i + 1, x: cx + t.num - 1.2, y: cy });
    letters.forEach((letter, c) => bubbles.push({ item: i + 1, choice: c, letter, x: cx + t.num + c * t.pitch + t.pitch / 2, y: cy, r: t.bubble / 2 }));
  }
  return finish({ ok: true, version: LAYOUT_VERSION, paper, perPage, items: n, choices, frame, tier: t, marker: m, header, qr, bubbles, numbers, capacity, cell, pad: CELL_PAD });
}

/** The student number: a line of words, then four rows (a box to write the digit in, and 0–9 to shade). */
function numberGrid(t, x, y) {
  const words = t.font * PT_MM * 1.45;
  const box = t.bubble + 0.6;
  const rows = NUMBER_ROWS.map((item, i) => ({ item, box: { x, y: y + words + i * t.row + (t.row - box) / 2, size: box } }));
  const bubbles = rows.flatMap((r) => DIGITS.map((letter, c) => ({ item: r.item, choice: c, letter, x: x + box + 2 + c * t.pitch + t.pitch / 2, y: r.box.y + box / 2, r: t.bubble / 2 })));
  return { x, y: y + words * 0.75, h: words + 4 * t.row, rows, bubbles };
}

/**
 * Version 2: the parts side by side, left to right. A part starts at the top of a new column under
 * its heading (a long one goes on in the next column). All columns share the same rows; the fewest
 * rows that fit the width are used.
 */
function partsLayout({ parts: raw, paper, perPage, t, m, cell, frame, header, qr, gx0, gx1, gy0, gy1 }) {
  const { parts, error } = cleanParts(raw);
  if (error) return { ok: false, error, capacity: 0 };
  const line = t.font * PT_MM * 1.25;
  const head = 2 * line + 1; // the part's heading: two lines ("Part II", "True or False")
  const maxRows = Math.floor((gy1 - gy0 - head) / t.row);
  const gap = t.colGap + 1;
  const widthOf = (choices) => t.num + choices * t.pitch;
  const total = parts.reduce((n, p) => n + p.items, 0);
  let rows = 0;
  for (let r = 1; r <= maxRows && !rows; r += 1) {
    const need = parts.reduce((w, p) => w + Math.ceil(p.items / r) * (widthOf(p.choices) + gap), -gap);
    if (need <= gx1 - gx0) rows = r;
  }
  if (!rows) return { ok: false, error: `These parts (${total} items) do not fit when ${perPage} sheet${perPage > 1 ? 's' : ''} share a page. Use fewer sheets per page, a bigger paper, or fewer items.`, capacity: 0 };
  const gridW = parts.reduce((w, p) => w + Math.ceil(p.items / rows) * (widthOf(p.choices) + gap), -gap);
  const bubbles = [];
  const numbers = [];
  const headings = [];
  let x = gx0 + (gx1 - gx0 - gridW) / 2;
  let item = 0;
  for (const part of partRanges({ parts })) {
    const colW = widthOf(part.letters.length) + gap;
    const n = part.to - part.from + 1;
    const cols = Math.ceil(n / rows);
    const [top, label] = part.title.split(': ');
    const w = cols * colW - gap;
    headings.push({ text: top, x, y: gy0 + line * 0.8, w }, { text: label, x, y: gy0 + line * 1.8, w });
    for (let i = 0; i < n; i += 1) {
      item += 1;
      const at = item;
      const cx = x + Math.floor(i / rows) * colW;
      const cy = gy0 + head + (i % rows) * t.row + t.row / 2;
      numbers.push({ item: at, x: cx + t.num - 1.2, y: cy });
      part.letters.forEach((letter, c) => bubbles.push({ item: at, choice: c, letter, x: cx + t.num + c * t.pitch + t.pitch / 2, y: cy, r: t.bubble / 2 }));
    }
    x += cols * colW;
  }
  const side = { y: frame.h / 2, size: m * 0.5 };
  return {
    ok: true, version: PARTS_VERSION, paper, perPage, items: total, choices: Math.max(...parts.map((p) => p.choices)), parts,
    frame, tier: t, marker: m, header, qr, bubbles, numbers, headings, capacity: total, cell, pad: CELL_PAD,
    sides: [{ x: 0, ...side }, { x: frame.w, ...side }],
  };
}

/** The most items each "sheets per page" choice holds, for the settings screen. */
export function capacities(paper, choices) {
  return Object.fromEntries(PER_PAGE.map((k) => [k, sheetLayout({ paper, perPage: k, items: 1, choices }).capacity]));
}

/**
 * Cut-and-stack order: with k sheets per page and P pages, place learner (pos * P + page)
 * at position `pos` of page `page`. Cut the whole stack at once, put pile 1 on pile 2 and
 * so on, and the sheets come out in class-list order.
 * → pages: [[sheetIndex | null, …k], …P]
 */
export function cutStackOrder(count, perPage) {
  const pages = Math.max(1, Math.ceil(count / perPage));
  return Array.from({ length: pages }, (_, page) => Array.from({ length: perPage }, (__, pos) => {
    const i = pos * pages + page;
    return i < count ? i : null;
  }));
}

/** Sheets of paper needed. */
export const paperCount = (count, perPage) => Math.ceil(Math.max(0, count) / perPage);

// ── The learner code printed in the QR code ─────────────────────
// "KT1:<set>:<nnn>" (version 2 and 3 sheets: "KT2:…", "KT3:…" with 4 digits, which older KaTuro Apps leave alone) — set = 6 letters/digits naming this quiz, nnn = the learner's number
// in the list (000 = a blank sheet). Only QR "alphanumeric" characters, so it stays small.
const SET_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newSetId(random = Math.random) {
  let s = '';
  for (let i = 0; i < 6; i += 1) s += SET_CHARS[Math.floor(random() * SET_CHARS.length)];
  return s;
}

export function sheetCode(setId, number, version = LAYOUT_VERSION) {
  return `KT${version}:${setId}:${version === NUMBER_VERSION ? studentNumber(number) : String(number).padStart(3, '0')}`;
}

/** → { setId, number } or null. */
export function parseSheetCode(text) {
  const m = String(text || '').trim().match(/^KT(?:[12]:([A-Z0-9]{6}):(\d{3})|3:([A-Z0-9]{6}):(\d{4}))$/);
  return m ? { setId: m[1] || m[3], number: Number(m[2] || m[4]) } : null;
}
