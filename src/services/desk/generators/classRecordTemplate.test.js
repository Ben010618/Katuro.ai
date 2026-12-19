/**
 * The Class Record Template (DO 015 s.2026): its formulas compute what the order says (a small formula
 * evaluator below runs them as Excel would), the shipped asset is the generator's, a copy for a class
 * is filled in, and KaTuroDesk reads it, tells it by its cells and finds its exam columns.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { buildClassRecordTemplate, fillClassRecord, TERM_SHEETS } from './classRecordTemplate.js';
import { computeTermGrade, transmuteAdjusted, termDescriptor, WEIGHT_GROUPS, weightGroupFor, ADJUSTED_TRANSMUTATION } from '../depedGrading.js';
import { finalGrade } from '../knowledge/gradingRules.js';
import { readDocument } from '../readers/index.js';
import { readClassRecord, findRecordColumn, columnLabelOf, currentTermOf, NO_LEARNERS_YET } from '../records/recordSheet.js';
import { headerOf, classOfHeader, detectClassRecords, recordClassOf, sameClass, clearRecordDetection } from '../records/recordDetect.js';
import { columnKeyFrom } from '../agent/testTools.js';

// ── A small Excel formula evaluator: the functions and operators the template uses ──

const colNum = (s) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const colStr = (n) => { let s = ''; for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s; return s; };
const TOKEN = /\s*(?:("(?:[^"]|"")*")|((?:'[^']+'|[A-Za-z][A-Za-z0-9 ]*?)!)?(\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?)|(\d+(?:\.\d+)?)|([A-Z][A-Z0-9.]*)\(|(>=|<=|<>|[-+*/&=<>(),])|(TRUE|FALSE)(?![A-Za-z0-9(]))/y;

function tokenize(src) {
  const out = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < src.length) {
    const at = TOKEN.lastIndex;
    const m = TOKEN.exec(src);
    if (!m || m.index !== at) throw new Error(`Cannot read the formula at ${src.slice(at)}`);
    if (m[1]) out.push({ t: 'str', v: m[1].slice(1, -1).replace(/""/g, '"') });
    else if (m[3]) out.push({ t: 'ref', sheet: m[2] ? m[2].slice(0, -1).replace(/^'|'$/g, '') : null, v: m[3].replace(/\$/g, '') });
    else if (m[4]) out.push({ t: 'num', v: Number(m[4]) });
    else if (m[5]) out.push({ t: 'fn', v: m[5] });
    else if (m[7]) out.push({ t: 'bool', v: m[7] === 'TRUE' });
    else out.push({ t: 'op', v: m[6] });
    while (TOKEN.lastIndex < src.length && src[TOKEN.lastIndex] === ' ') TOKEN.lastIndex += 1;
  }
  return out;
}

const NA = { error: '#N/A' };
const num = (v) => (v === null || v === undefined || v === '' ? 0 : typeof v === 'number' ? v : typeof v === 'boolean' ? Number(v) : Number.isFinite(Number(v)) ? Number(v) : (() => { throw NA; })());
const flat = (args) => args.flatMap((a) => (a && a.range ? a.range.flat() : [a]));
const roundHalfUp = (x, d) => { const f = 10 ** d; return Math.sign(x) * Math.round(Math.abs(x) * f + 1e-9) / f; };
const FN = {
  IF: (c, a, b = false) => (c() ? a() : b()),
  IFERROR: (a, b) => { try { const v = a(); return v && v.error ? b() : v; } catch { return b(); } },
  OR: (...xs) => xs.some((x) => Boolean(x())),
  SUM: (...xs) => flat(xs.map((x) => x())).reduce((s, v) => s + (typeof v === 'number' ? v : 0), 0),
  COUNT: (...xs) => flat(xs.map((x) => x())).filter((v) => typeof v === 'number').length,
  AVERAGE: (...xs) => { const v = flat(xs.map((x) => x())).filter((y) => typeof y === 'number'); return v.reduce((s, y) => s + y, 0) / v.length; },
  ROUND: (x, d) => roundHalfUp(num(x()), num(d())),
  N: (x) => { const v = x(); return typeof v === 'number' ? v : 0; },
  VLOOKUP: (v, r, i) => {
    const key = String(v()).toLowerCase();
    const row = r().range.find((x) => String(x[0] ?? '').toLowerCase() === key);
    if (!row) throw NA;
    return row[num(i()) - 1];
  },
  LOOKUP: (v, look, res) => {
    const x = num(v());
    const a = flat([look()]);
    const b = flat([res()]);
    let k = -1;
    a.forEach((y, j) => { if (typeof y === 'number' && y <= x) k = j; });
    if (k < 0) throw NA;
    return b[k];
  },
};

function evaluator(wb) {
  const memo = new Map();
  const valueOf = (sheet, addr) => {
    const key = `${sheet}!${addr}`;
    if (memo.has(key)) return memo.get(key);
    const ws = wb.getWorksheet(sheet);
    const cell = ws.getCell(addr);
    let v;
    if (cell.formula) v = run(cell.formula, sheet);
    else {
      const raw = cell.isMerged && cell.master !== cell ? null : cell.value;
      v = raw && typeof raw === 'object' && 'richText' in raw ? raw.richText.map((r) => r.text).join('') : raw ?? null;
    }
    memo.set(key, v);
    return v;
  };
  const rangeOf = (sheet, a, b) => {
    const [, c1, r1] = /([A-Z]+)(\d+)/.exec(a);
    const [, c2, r2] = /([A-Z]+)(\d+)/.exec(b);
    const rows = [];
    for (let r = Number(r1); r <= Number(r2); r++) {
      const row = [];
      for (let c = colNum(c1); c <= colNum(c2); c++) row.push(valueOf(sheet, `${colStr(c)}${r}`));
      rows.push(row);
    }
    return { range: rows };
  };
  function run(formula, sheet) {
    const toks = tokenize(formula);
    let i = 0;
    const peek = () => toks[i];
    const eat = (v) => { if (toks[i]?.v !== v) throw new Error(`Expected ${v} in ${formula}`); i += 1; };
    // Each parse returns a thunk, so IF and IFERROR evaluate only the branch they take.
    const cmp = () => {
      let l = cat();
      while (peek()?.t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(peek().v)) {
        const op = toks[i++].v;
        const r = cat();
        const a = l;
        l = () => {
          let x = a();
          let y = r();
          if (x === null) x = typeof y === 'string' ? '' : 0;
          if (y === null) y = typeof x === 'string' ? '' : 0;
          if (typeof x === 'string' && typeof y === 'string') { x = x.toLowerCase(); y = y.toLowerCase(); }
          return { '=': x === y, '<>': x !== y, '<': x < y, '>': x > y, '<=': x <= y, '>=': x >= y }[op];
        };
      }
      return l;
    };
    const cat = () => {
      let l = add();
      while (peek()?.v === '&') { i += 1; const r = add(); const a = l; l = () => `${a() ?? ''}${r() ?? ''}`; }
      return l;
    };
    const add = () => {
      let l = mul();
      while (peek()?.t === 'op' && ['+', '-'].includes(peek().v)) {
        const op = toks[i++].v; const r = mul(); const a = l;
        l = () => (op === '+' ? num(a()) + num(r()) : num(a()) - num(r()));
      }
      return l;
    };
    const mul = () => {
      let l = unary();
      while (peek()?.t === 'op' && ['*', '/'].includes(peek().v)) {
        const op = toks[i++].v; const r = unary(); const a = l;
        l = () => { if (op === '*') return num(a()) * num(r()); const d = num(r()); if (d === 0) throw { error: '#DIV/0!' }; return num(a()) / d; };
      }
      return l;
    };
    const unary = () => {
      if (peek()?.v === '-') { i += 1; const x = unary(); return () => -num(x()); }
      return primary();
    };
    const primary = () => {
      const t = toks[i++];
      if (t.t === 'num' || t.t === 'str' || t.t === 'bool') return () => t.v;
      if (t.t === 'ref') {
        const sh = t.sheet || sheet;
        const [a, b] = t.v.split(':');
        return b ? () => rangeOf(sh, a, b) : () => valueOf(sh, a);
      }
      if (t.t === 'fn') {
        const args = [];
        if (peek()?.v !== ')') {
          args.push(cmp());
          while (peek()?.v === ',') { i += 1; args.push(cmp()); }
        }
        eat(')');
        if (!FN[t.v]) throw new Error(`No ${t.v}`);
        return () => FN[t.v](...args);
      }
      if (t.v === '(') { const x = cmp(); eat(')'); return x; }
      throw new Error(`Unexpected ${t.v} in ${formula}`);
    };
    const thunk = cmp();
    if (i !== toks.length) throw new Error(`Left over in ${formula}`);
    return thunk();
  }
  return { get: (sheet, addr) => valueOf(sheet, addr) };
}

// ── The DO 015 s.2026 sample (Annex D, Table 5: Science, Key Stage 2) ──

const LEARNERS = [
  { name: 'Dela Cruz, Juan P.', lrn: '136512340001', sex: 'M' },
  { name: 'Reyes, Pedro A.', lrn: '136512340002', sex: 'M' },
  { name: 'Santos, Maria L.', lrn: '136512340003', sex: 'F' },
];
const META = { region: 'IV-A', division: 'Laguna', school: 'Rizal ES', schoolId: '108000', schoolYear: '2026-2027', gradeSection: 'Grade 6 - Rizal', teacher: 'Ana Cruz', subject: 'Science', weights: 'core' };

async function filled() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await fillClassRecord(await buildClassRecordTemplate(), { meta: META, learners: LEARNERS }));
  return wb;
}

/** The sample's HPS and Dela Cruz's scores into a term sheet (row 12: the first male). */
function putSample(ws, row = 12) {
  [20, 25, 20, 20].forEach((h, i) => { ws.getCell(10, 4 + i).value = h; });
  [17, 22, 20, 15].forEach((s, i) => { ws.getCell(row, 4 + i).value = s; });
  [25, 25].forEach((h, i) => { ws.getCell(10, 17 + i).value = h; });
  [20, 23].forEach((s, i) => { ws.getCell(row, 17 + i).value = s; });
  ws.getCell('AD10').value = 20; ws.getCell('AE10').value = 20; ws.getCell('AF10').value = 40;
  ws.getCell(`AD${row}`).value = 15; ws.getCell(`AE${row}`).value = 18; ws.getCell(`AF${row}`).value = 35;
}

describe('DO 015 s.2026 grading', () => {
  it('computes the order\'s sample: IG 85.76 → Term Grade 88 (Benchmarking)', () => {
    const res = computeTermGrade({
      ww: { scores: [17, 22, 20, 15], hps: [20, 25, 20, 20] },
      pt: { scores: [20, 23], hps: [25, 25] },
      ex: { st1: { score: 15, hps: 20 }, st2: { score: 18, hps: 20 }, te: { score: 35, hps: 40 } },
    }, WEIGHT_GROUPS.core);
    expect(res.components.ww).toEqual({ ps: 87.06, ws: 17.41 });
    expect(res.components.pt).toEqual({ ps: 86, ws: 43 });
    expect(res.components.ex).toEqual({ ps: 84.5, ws: 25.35 });
    expect(res.initialGrade).toBe(85.76);
    expect(res.termGrade).toBe(88);
    expect(res.descriptor).toBe('Benchmarking');
  });

  it.each([[100, 100], [99.5, 100], [99.49, 99], [85.76, 88], [70, 75], [69.99, 74], [65.34, 74], [65.33, 73], [4.68, 61], [4.67, 60], [0, 60]])('adjusted transmutation %s → %s', (ig, tg) => {
    expect(transmuteAdjusted(ig)).toBe(tg);
  });

  it('has the 41 rows of Annex D Table 4, and the weights of Tables 9 and 10', () => {
    expect(ADJUSTED_TRANSMUTATION).toHaveLength(41);
    for (const g of Object.values(WEIGHT_GROUPS)) expect(Math.round((g.ww + g.pt + g.ex) * 100)).toBe(100);
    expect(WEIGHT_GROUPS.core).toMatchObject({ ww: 0.2, pt: 0.5, ex: 0.3 });
    expect(WEIGHT_GROUPS.eppMapeh).toMatchObject({ ww: 0.2, pt: 0.6, ex: 0.2 });
    expect(WEIGHT_GROUPS.shsTechPro).toMatchObject({ ww: 0.15, pt: 0.65, ex: 0.2 });
    expect(WEIGHT_GROUPS.shsImmersion).toMatchObject({ ww: 0.2, pt: 0.8, ex: 0 });
    expect(weightGroupFor('MAPEH', 'Grade 8')).toBe('eppMapeh');
    expect(weightGroupFor('Science', 'Grade 6')).toBe('core');
    expect(weightGroupFor('Work Immersion', 'Grade 11')).toBe('shsImmersion');
    expect(weightGroupFor('General Mathematics', 'Grade 12')).toMatch(/^g12/);
  });

  it('zero-based grading (SY 2027-2028) rounds the Initial Grade; the Final Grade waits for the three terms', () => {
    const c = { ww: { scores: [17, 22, 20, 15], hps: [20, 25, 20, 20] }, pt: { scores: [20, 23], hps: [25, 25] }, ex: { st1: { score: 15, hps: 20 }, st2: { score: 18, hps: 20 }, te: { score: 35, hps: 40 } } };
    expect(computeTermGrade(c, WEIGHT_GROUPS.core, { mode: 'zeroBased' }).termGrade).toBe(86);
    expect(finalGrade([88, 90])).toBeNull();
    expect(finalGrade([88, 90, 85])).toBe(88);
    expect(termDescriptor(64)).toBe('Emerging');
  });
});

describe('the Class Record Template', () => {
  it('computes the order\'s sample in its own formulas: IG 85.76, Term Grade 88, and the Summary', async () => {
    const wb = await filled();
    putSample(wb.getWorksheet('Term 1'));
    const x = evaluator(wb);
    expect(x.get('Term 1', 'P10')).toBe(0.2);
    expect(x.get('Term 1', 'AC10')).toBe(0.5);
    expect(x.get('Term 1', 'AH10')).toBe(0.3);
    expect(x.get('Term 1', 'O12')).toBe(87.06);
    expect(x.get('Term 1', 'P12')).toBe(17.41);
    expect(x.get('Term 1', 'AC12')).toBe(43);
    expect(x.get('Term 1', 'AG12')).toBe(84.5);
    expect(x.get('Term 1', 'AH12')).toBe(25.35);
    expect(x.get('Term 1', 'AI12')).toBe(85.76);
    expect(x.get('Term 1', 'AJ12')).toBe(88);
    // A learner with nothing yet: 0 → 60 (the table's floor); an empty row: blank.
    expect(x.get('Term 1', 'AJ13')).toBe(60);
    expect(x.get('Term 1', 'AJ20')).toBe('');
    // Terms 2 and 3 show Term 1's header and learners, with their own term number.
    expect(x.get('Term 2', 'C12')).toBe('Dela Cruz, Juan P.');
    expect(x.get('Term 2', 'C5')).toBe('Grade 6 - Rizal');
    expect(String(x.get('Term 2', 'W4'))).toBe('2');
    expect(x.get('Term 2', 'AJ12')).toBe(''); // no HPS yet in Term 2
    expect(x.get('Summary', 'D12')).toBe(88);
    expect(x.get('Summary', 'G12')).toBe(''); // the Final Grade waits for the three terms
  });

  it('gives the Final Grade and its descriptor once the three terms are in', async () => {
    const wb = await filled();
    for (const name of TERM_SHEETS) putSample(wb.getWorksheet(name));
    const x = evaluator(wb);
    expect([x.get('Summary', 'D12'), x.get('Summary', 'E12'), x.get('Summary', 'F12')]).toEqual([88, 88, 88]);
    expect(x.get('Summary', 'G12')).toBe(88);
    expect(x.get('Summary', 'H12')).toBe('Benchmarking');
  });

  it('follows the Weights for list (MAPEH 20/60/20) and the zero-based grading choice', async () => {
    const wb = await filled();
    const ws = wb.getWorksheet('Term 1');
    putSample(ws);
    ws.getCell('C6').value = WEIGHT_GROUPS.eppMapeh.label;
    let x = evaluator(wb);
    expect([x.get('Term 1', 'P10'), x.get('Term 1', 'AC10'), x.get('Term 1', 'AH10')]).toEqual([0.2, 0.6, 0.2]);
    const ig = x.get('Term 1', 'AI12');
    expect(ig).toBe(computeTermGrade({ ww: { scores: [17, 22, 20, 15], hps: [20, 25, 20, 20] }, pt: { scores: [20, 23], hps: [25, 25] }, ex: { st1: { score: 15, hps: 20 }, st2: { score: 18, hps: 20 }, te: { score: 35, hps: 40 } } }, WEIGHT_GROUPS.eppMapeh).initialGrade);
    ws.getCell('C6').value = WEIGHT_GROUPS.core.label;
    ws.getCell('W6').value = wb.getWorksheet('Weights').getCell('I3').value; // zero-based
    x = evaluator(wb);
    expect(x.get('Term 1', 'AJ12')).toBe(86);
  });

  it('is the shipped asset (electron/assets): run scripts/make-class-record-template.mjs after a change', async () => {
    const cells = async (bytes) => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(bytes);
      const out = [];
      wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((c) => out.push(`${ws.name}!${c.address}=${c.formula || JSON.stringify(c.value)}`))));
      return out;
    };
    const asset = fs.readFileSync(fileURLToPath(new URL('../../../../electron/assets/Class Record Template.xlsx', import.meta.url)));
    expect(await cells(asset)).toEqual(await cells(await buildClassRecordTemplate()));
  });

  it('marks a score typed under a task with no HPS (conditional formatting on every score column)', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildClassRecordTemplate());
    const cf = wb.getWorksheet('Term 1').conditionalFormattings;
    expect(cf.map((c) => c.ref)).toEqual(['D12:M51', 'D53:M92', 'Q12:Z51', 'Q53:Z92', 'AD12:AF51', 'AD53:AF92']);
    expect(cf[0].rules[0].formulae).toEqual(['AND(D$10="",D12<>"")']);
  });

  it('a copy for a class has its header and learners; too many learners is refused', async () => {
    const wb = await filled();
    const ws = wb.getWorksheet('Term 1');
    expect(ws.getCell('C3').value).toBe('IV-A');
    expect(ws.getCell('C5').value).toBe('Grade 6 - Rizal');
    expect(ws.getCell('I5').value).toBe('Ana Cruz');
    expect(ws.getCell('W5').value).toBe('Science');
    expect([ws.getCell('C12').value, ws.getCell('C13').value, ws.getCell('C53').value]).toEqual(['Dela Cruz, Juan P.', 'Reyes, Pedro A.', 'Santos, Maria L.']);
    const many = Array.from({ length: 41 }, (_, i) => ({ name: `Learner Name ${String.fromCharCode(65 + (i % 26))}`, lrn: String(136512340100 + i), sex: 'M' }));
    await expect(fillClassRecord(await buildClassRecordTemplate(), { learners: many })).rejects.toThrow(/rows for 40 male learners/);
  });
});

describe('reading a class record made from the template', () => {
  beforeEach(() => clearRecordDetection());
  const parsedOf = async (wb) => readDocument({ bytes: new Uint8Array(await wb.xlsx.writeBuffer()), name: 'x.xlsx' });

  it('reads the current term\'s sheet, with Summative Test 1, Summative Test 2 and the Term Exam', async () => {
    const wb = await filled();
    let parsed = await parsedOf(wb);
    expect(currentTermOf(parsed)).toBe(1);
    let rec = readClassRecord(parsed);
    expect(rec.sheet).toBe('Term 1');
    expect(rec.ready).toBe(true);
    expect(rec.learners.map((l) => l.name)).toEqual(['Dela Cruz, Juan P.', 'Reyes, Pedro A.', 'Santos, Maria L.']);
    expect(rec.columns.filter((c) => c.component === 'qa').map(columnLabelOf)).toEqual(['Summative Test 1', 'Summative Test 2', 'Term Exam']);
    expect(findRecordColumn(rec, 'ST 2')).toMatchObject({ key: 'qa2', cell: 'AE' });
    expect(findRecordColumn(rec, 'Term Exam')).toMatchObject({ key: 'qa3', cell: 'AF' });
    expect(findRecordColumn(rec, 'Written Work 3')).toMatchObject({ key: 'ww3', cell: 'F' });
    expect(findRecordColumn(rec, 'Quarterly Assessment')).toBeNull(); // no single QA in a DO 015 record: asked
    // The teacher moves on to Term 2 (Summary › Current Term): scores go there.
    wb.getWorksheet('Summary').getCell('C3').value = 2;
    parsed = await parsedOf(wb);
    rec = readClassRecord(parsed);
    expect(rec.sheet).toBe('Term 2');
    expect(rec.term).toBe(2);
    expect(rec.learners.map((l) => l.name)).toEqual(['Dela Cruz, Juan P.', 'Reyes, Pedro A.', 'Santos, Maria L.']);
  });

  it('a record just made (no learners) says so; one or two learners are read', async () => {
    const empty = new ExcelJS.Workbook();
    await empty.xlsx.load(await fillClassRecord(await buildClassRecordTemplate(), { meta: META, learners: [] }));
    expect(readClassRecord(await parsedOf(empty))).toEqual({ error: NO_LEARNERS_YET });
    expect(NO_LEARNERS_YET).toBe('This class record has no learners yet. Type their names (and LRNs) in Term 1 first.');
    for (const n of [1, 2]) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await fillClassRecord(await buildClassRecordTemplate(), { meta: META, learners: LEARNERS.slice(0, n) }));
      const rec = readClassRecord(await parsedOf(wb));
      expect(rec.error).toBeUndefined();
      expect(rec.learners.map((l) => l.name)).toEqual(LEARNERS.slice(0, n).map((l) => l.name));
      expect(rec.ready).toBe(true);
    }
  });

  it('encode_scores types into the CURRENT TERM\'s sheet: Term 2, WW 3', async () => {
    const wb = await filled();
    wb.getWorksheet('Summary').getCell('C3').value = 2;
    const target = new Uint8Array(await wb.xlsx.writeBuffer());
    const SRC = 'Scores/Quiz.xlsx';
    const TARGET = 'Other/Grade 6 - Rizal - Science.xlsx'; // outside 6. Score Sheets: no records gate here
    let saved = null;
    const ctx = {
      masker: { addNames() {}, sees() {}, mask: (x) => x },
      readBytes: async () => target,
      readParsed: async (p) => (p === SRC
        ? { sheets: [{ name: 'Quiz', rows: [['Name', 'Score'], ['Dela Cruz, Juan P.', 18], ['Reyes, Pedro A.', 15], ['Santos, Maria L.', 19]] }] }
        : readDocument({ bytes: target, name: 'x.xlsx' })),
      saveWorkingCopy: async (p, bytes) => { saved = bytes; return { name: p, inPlace: true, backups: [] }; },
    };
    const { TOOLS } = await import('../agent/tools.js');
    await TOOLS.encode_scores.run({ sourcePath: SRC, targetPath: TARGET, targetColumn: 'WW 3' }, ctx, () => {});
    const out = new ExcelJS.Workbook();
    await out.xlsx.load(saved);
    const t2 = out.getWorksheet('Term 2');
    expect([t2.getCell('F12').value, t2.getCell('F13').value, t2.getCell('F53').value]).toEqual([18, 15, 19]);
    expect(out.getWorksheet('Term 1').getCell('F12').value).toBeNull();
  });

  it('encode_scores takes a record column\'s name before a column letter: "TE" is the Term Exam (AF); "QA" is asked back', async () => {
    const wb = await filled();
    const target = new Uint8Array(await wb.xlsx.writeBuffer());
    const SRC = 'Scores/Exam.xlsx';
    let saved = null;
    const ctx = {
      masker: { addNames() {}, sees() {}, mask: (x) => x },
      readBytes: async () => target,
      readParsed: async (p) => (p === SRC
        ? { sheets: [{ name: 'Exam', rows: [['Name', 'Score'], ['Dela Cruz, Juan P.', 35], ['Reyes, Pedro A.', 30], ['Santos, Maria L.', 38]] }] }
        : readDocument({ bytes: target, name: 'x.xlsx' })),
      saveWorkingCopy: async (p, bytes) => { saved = bytes; return { name: p, inPlace: true, backups: [] }; },
    };
    const { TOOLS } = await import('../agent/tools.js');
    await TOOLS.encode_scores.run({ sourcePath: SRC, targetPath: 'Other/Rec.xlsx', targetColumn: 'TE' }, ctx, () => {});
    const out = new ExcelJS.Workbook();
    await out.xlsx.load(saved);
    expect([out.getWorksheet('Term 1').getCell('AF12').value, out.getWorksheet('Term 1').getCell('AF53').value]).toEqual([35, 38]);
    await expect(TOOLS.encode_scores.run({ sourcePath: SRC, targetPath: 'Other/Rec.xlsx', targetColumn: 'QA' }, ctx, () => {}))
      .rejects.toMatchObject({ message: expect.stringMatching(/has no "QA" column.*Summative Test 1, Summative Test 2, Term Exam/) });
  });

  it('is recognised by code on every term sheet, and transfer_data fills the CURRENT TERM\'s sheet only', async () => {
    const { buildMap } = await import('../docmap/index.js');
    const { buildScoreSheetWorkbook } = await import('./scoreSheet.js');
    const { UNDERSTAND_TOOLS } = await import('../agent/understandTools.js');
    const { classRecordTemplateLayout } = await import('./classRecordTemplate.js');
    const wb = await filled();
    wb.getWorksheet('Summary').getCell('C3').value = 2;
    const target = new Uint8Array(await wb.xlsx.writeBuffer());
    const layout = classRecordTemplateLayout(await buildMap(target, 'x.xlsx'));
    expect(layout.tables.map((t) => t.location.sheet)).toEqual(['Term 1', 'Term 2', 'Term 3']);
    expect(layout.tables[1].columns.filter((c) => c.meaning === 'score').map((c) => c.column).slice(-3)).toEqual(['AD', 'AE', 'AF']);
    // The source: an older Score Sheet with Quiz 1's scores (known by code too).
    const src = new ExcelJS.Workbook();
    await src.xlsx.load(await buildScoreSheetWorkbook({ learners: LEARNERS }));
    const sheet = src.getWorksheet('Score Sheet');
    sheet.getCell('E6').value = 'Quiz 1';
    sheet.getCell('E7').value = 20;
    [18, 15, 19].forEach((v, i) => { sheet.getCell(`E${8 + i}`).value = v; });
    const files = { 'Other/Quiz.xlsx': new Uint8Array(await src.xlsx.writeBuffer()), 'Other/Rec.xlsx': target };
    const ctx = () => ({
      memory: new Map(),
      masker: { addNames() {}, sees() {}, mask: (x) => x, unmask: (x) => x },
      templateMemory: { find: () => null, touch() {}, remember() {} },
      readBytes: async (p) => files[p],
      llm: async () => ({ mapping: { t1: 'ww3' } }),
      docPersona: '',
    });
    const res = await UNDERSTAND_TOOLS.transfer_data.run({ sourcePath: 'Other/Quiz.xlsx', targetPath: 'Other/Rec.xlsx' }, ctx(), () => {});
    const edits = res.artifacts[0].data.edits;
    expect(edits.length).toBeGreaterThan(0);
    expect(new Set(edits.map((e) => e.sheet))).toEqual(new Set(['Term 2']));
    expect(edits.find((e) => e.cell === 'F12')).toMatchObject({ sheet: 'Term 2', value: 18 });
    // Term 2 no longer reads as a learner table (its headings changed): asked, never written into Term 1.
    wb.getWorksheet('Term 2').getCell('C9').value = 'Pangalan';
    files['Other/Rec.xlsx'] = new Uint8Array(await wb.xlsx.writeBuffer());
    await expect(UNDERSTAND_TOOLS.transfer_data.run({ sourcePath: 'Other/Quiz.xlsx', targetPath: 'Other/Rec.xlsx' }, ctx(), () => {}))
      .rejects.toMatchObject({ message: expect.stringMatching(/couldn't find Term 2's learner table/) });
  });

  it('a copy of a class record chosen as the template carries none of its learners or scores (the HPS stays)', async () => {
    const wb = await filled();
    putSample(wb.getWorksheet('Term 1'));
    wb.getWorksheet('Term 2').getCell('D12').value = 9;
    const copy = new ExcelJS.Workbook();
    await copy.xlsx.load(await fillClassRecord(new Uint8Array(await wb.xlsx.writeBuffer()), { meta: { gradeSection: 'Grade 6 - Mabini', subject: 'Science' }, learners: [{ name: 'Lopez, Ana B.', lrn: '136512340009', sex: 'F' }] }));
    const t1 = copy.getWorksheet('Term 1');
    expect([t1.getCell('B12').value, t1.getCell('C12').value, t1.getCell('D12').value, t1.getCell('AF12').value, t1.getCell('C13').value]).toEqual([null, null, null, null, null]);
    expect(t1.getCell('C53').value).toBe('Lopez, Ana B.');
    expect(t1.getCell('D10').value).toBe(20); // the HPS is kept
    expect(copy.getWorksheet('Term 2').getCell('D12').value).toBeNull();
    expect(copy.getWorksheet('Term 2').getCell('C12').formula).toBeTruthy(); // its formulas stay
  });

  it('the exam names map to their columns for make_test', () => {
    expect(['ST 1', 'Summative Test 2', 'TE', 'Term Exam', 'WW 3', 'QA'].map(columnKeyFrom)).toEqual(['qa1', 'qa2', 'qa3', 'qa3', 'ww3', 'qa1']);
  });

  it('is told by its Grade & Section and Learning Area cells, whatever its name (cached by path and date)', async () => {
    const parsed = await parsedOf(await filled());
    expect(headerOf(parsed)).toEqual({ gradeSection: 'Grade 6 - Rizal', subject: 'Science' });
    expect(classOfHeader({ gradeSection: 'Grade 6 - Rizal', subject: 'Science' })).toEqual({ gradeLevel: 'Grade 6', section: 'Rizal', subject: 'Science' });
    expect(classOfHeader({ gradeSection: '10-Dao', subject: 'Math' })).toEqual({ gradeLevel: 'Grade 10', section: 'Dao', subject: 'Math' });
    const report = { sheets: [{ name: 'S', rows: [['GRADE & SECTION:', 'Grade 6 - Rizal'], ['SUBJECT:', 'Science'], ['Item', 'Correct']] }] };
    let reads = 0;
    const readParsed = async (p) => { reads += 1; return p.endsWith('Report.xlsx') ? report : parsed; };
    const files = [
      { path: '6. Score Sheets/SY 2026-2027/Science 6 Rizal.xlsx', lastModified: 1, size: 10 }, // any name: its cells say so
      { path: '6. Score Sheets/Rizal/Item Report.xlsx', lastModified: 1, size: 10 }, // the header, but no record table
      { path: '6. Score Sheets/Class Record Template/Class Record Template.xlsx', lastModified: 1, size: 10 }, // the template: never
      { path: '1. Learning Materials/Science 6 Rizal.xlsx', lastModified: 1, size: 10 }, // not in 6. Score Sheets
      { path: '6. Score Sheets/Grade 7 - Rizal - Science.xlsx', lastModified: 1, size: 10 }, // named so: listed
    ];
    expect(await detectClassRecords(files, readParsed)).toEqual(['6. Score Sheets/SY 2026-2027/Science 6 Rizal.xlsx', '6. Score Sheets/Grade 7 - Rizal - Science.xlsx']);
    expect(reads).toBe(3);
    await detectClassRecords(files, readParsed);
    expect(reads).toBe(3); // cached
    await detectClassRecords([{ ...files[0], lastModified: 2 }], readParsed);
    expect(reads).toBe(4); // changed: read again
    // The class is its cells' (also for the one named otherwise).
    expect(recordClassOf(files[0].path)).toEqual({ gradeLevel: 'Grade 6', section: 'Rizal', subject: 'Science' });
    expect(recordClassOf(files[4].path)).toEqual({ gradeLevel: 'Grade 6', section: 'Rizal', subject: 'Science' });
    expect(sameClass(recordClassOf(files[0].path), { grade: '6', section: 'rizal', subject: 'SCIENCE' })).toBe(true);
    expect(sameClass(recordClassOf(files[0].path), { gradeLevel: 'Grade 6', section: 'Rizal', subject: 'Math' })).toBe(false);
  });
});
