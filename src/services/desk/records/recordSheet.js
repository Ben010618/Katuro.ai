/**
 * recordSheet.js — reads a DepEd E-Class Record (Written Work / Performance Task / Quarterly
 * Assessment) the way the KaTuro App needs it, and plans the cells to write when the
 * teacher records one task's scores from the phone.
 *
 * Done by code only (no AI): the layout comes from readers/scoreSheet.js, which already
 * knows E-Class Records (group headers, HPS row, Male/Female dividers).
 *
 * The rule (classRecords.js): learners are matched by LRN, in a record without LRNs by the full name
 * (learnerId), and nothing is recorded into a record that is not ready.
 */
import { headerOf } from './recordDetect.js';
import { currentTermOf, statedTermOf, termSheetName, termSheetsIn } from './currentTerm.js';
import { detectScoreTable } from '../readers/scoreSheet.js';
import { indexToCol } from '../docmap/addr.js';
import { checkClassList, cleanLrn, learnerId } from './classRecords.js';

const COMPONENTS = [['ww', 'Written Work'], ['pt', 'Performance Task'], ['qa', 'Quarterly Assessment']];
// DO 015 s.2026: the Examinations (Summative Tests 1 and 2, the Term Exam) in the Quarterly Assessment's place.
const EXAMS = [[/^(st|summative\s*tests?)\s*#?\s*1$/i, 'Summative Test 1'], [/^(st|summative\s*tests?)\s*#?\s*2$/i, 'Summative Test 2'], [/^(te|term\s*exam(ination)?)$/i, 'Term Exam']];
const examLabelOf = (header) => EXAMS.find(([re]) => re.test(String(header || '').trim()))?.[1] || '';
const LRN_HEADER = /^\s*(lrn|learner'?s?\s+reference\s+(no\.?|number))\s*$/i;
const HEADER_SCAN_ROWS = 15;

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
};

/** A score cell → a number, the text in it ("Absent", "INC"), or undefined when blank. */
function cellValue(v) {
  if (v === null || v === undefined) return undefined;
  const t = String(v).trim();
  if (!t) return undefined;
  const n = num(t);
  return n === null ? t : n;
}

function findLrnColumn(rows, table) {
  const last = Math.min(rows.length, Math.max(HEADER_SCAN_ROWS, (table.headerRowIndex ?? 0) + 3));
  for (let r = 0; r < last; r++) {
    const row = rows[r] || [];
    for (let c = 0; c < row.length; c++) if (LRN_HEADER.test(String(row[c] ?? ''))) return c;
  }
  return null;
}

/** The learner's own No. in their row: the last whole number (1 to 99) before the name, or 0. */
function numberIn(row = [], table, lrnCol) {
  for (let c = (table.nameCol ?? 0) - 1; c >= 0; c -= 1) {
    const n = c === lrnCol ? null : num(row[c]);
    if (Number.isInteger(n) && n >= 1 && n <= 99) return n;
  }
  return 0;
}

/**
 * Each learner's 4-digit student number (shaded on the bubble sheet), from the No. in the class record. Boys and
 * girls are each numbered from 1 there, so the girls' start at 101: 0007 = boy No. 7, 0107 = girl No. 7. A record
 * numbered straight through keeps its numbers; one without clear numbers goes by the order of its list (1, 2, 3…).
 * → Map(learner → number)
 */
export function studentNumbers(learners = []) {
  const unique = (xs) => xs.every((n) => n > 0) && new Set(xs).size === xs.length;
  const own = learners.map((l) => l.no || 0);
  const split = learners.map((l, i) => own[i] && own[i] + (/^f/i.test(l.sex || '') ? 100 : 0));
  const numbers = unique(own) ? own : unique(split) ? split : learners.map((_, i) => i + 1);
  return new Map(learners.map((l, i) => [l, numbers[i]]));
}

/** "Written Work 3", "Quarterly Assessment", "Summative Test 1", "Term Exam": a record column in words. */
export const columnLabelOf = (c) => c.examLabel || (c.component === 'qa' ? c.componentLabel : `${c.componentLabel} ${c.n}`);

/**
 * The record's column a teacher names: "ww3", "Written Work 3", "PT 1", "Quarterly Assessment", "ST 1",
 * "Summative Test 2", "TE", "Term Exam". → the column, or null.
 */
export function findRecordColumn(record, text) {
  const named = recordColumnName(text);
  if (!named || !record?.columns) return null;
  if (named.exam) return record.columns.find((c) => c.examLabel === named.exam) || null;
  // A record with Examinations (ST 1, ST 2, TE) has no one Quarterly Assessment: those go by their names.
  if (named.key.startsWith('qa') && record.columns.some((c) => c.examLabel)) return null;
  return record.columns.find((c) => c.key === named.key) || null;
}

/**
 * What a teacher's words name as a record column: { exam } ("ST 1", "TE", "Term Exam"), { key } ("WW 3",
 * "PT1", "QA", "Quarterly Assessment"), or null (a column letter such as "F", or other words).
 */
export function recordColumnName(text) {
  const t = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!t) return null;
  const exam = /^(st|summativetests?)1$/.test(t) ? 'Summative Test 1' : /^(st|summativetests?)2$/.test(t) ? 'Summative Test 2' : /^(te|termexam(ination)?)$/.test(t) ? 'Term Exam' : '';
  if (exam) return { exam };
  let k = t.replace(/^writtenworks?/, 'ww').replace(/^performancetasks?/, 'pt').replace(/^(quarterlyassessment|quarterlyexam(ination)?|periodicaltest|periodicalexam|quarterlytest)/, 'qa');
  if (k === 'qa') k = 'qa1';
  return /^(ww|pt|qa)\d{1,2}$/.test(k) ? { key: k } : null;
}

export { currentTermOf };

export const NO_LEARNERS_YET = 'This class record has no learners yet. Type their names (and LRNs) in Term 1 first.';

/**
 * parsed = readDocument(...) of an .xlsx; options { term, sheet, emptyOk } (see below; emptyOk: a record with no
 * learners yet is read too, learners: [], for its columns: blank bubble sheets)
 * → { sheet, learners: [{ row, id (learnerId), name, lrn, sex }], columns: [{ key, component, componentLabel, n, label, cell (column letter), hps, hpsCell, filled }],
 *     scores: { [key]: { [id]: number } }, ready, problems }
 *   or { error, noNames? } when no E-Class Record table is found (noNames: it is one, without names on that sheet).
 * Rows are Excel row numbers (1-based).
 */
export function readClassRecord(parsed, { term = currentTermOf(parsed), sheet: only = '', emptyOk = false } = {}) {
  // A record with a sheet per term (the Class Record Template): the current term's sheet first. sheet: that
  // sheet only (an undo goes back to the sheet its recording wrote).
  const all = parsed?.sheets || [];
  const sheets = only && all.some((s) => s.name === only) ? all.filter((s) => s.name === only) : [...all];
  const termName = termSheetName(sheets.map((s) => s.name), term);
  const termSheet = termName ? sheets.find((s) => s.name === termName) : null;
  if (termSheet) sheets.sort((a, b) => (a === termSheet ? -1 : b === termSheet ? 1 : 0));
  for (const sheet of sheets) {
    const rows = sheet.rows || [];
    // A term sheet with the class record's header (the Class Record Template) is read with any number of
    // learners, so one just made (or with 1 or 2 learners) is not mistaken for another file.
    const known = /^term\s*\d$/i.test(String(sheet.name || '').trim()) && Boolean(headerOf({ sheets: [sheet] }));
    const table = detectScoreTable(rows, known ? { minLearners: 0 } : undefined);
    if (!table || table.mode !== 'components') continue;
    if (!table.learners.length && !emptyOk) {
      // The names may be on another term's sheet only (Term 2 not prepared yet): told, never taken for this one.
      const other = only ? '' : termSheetsIn(all.map((s) => s.name)).find((n) => n !== sheet.name && readClassRecord(parsed, { sheet: n }).learners?.length);
      return { noNames: true, error: only ? `${sheet.name} has no names. Type the learners' names there first.` : other ? `${sheet.name} has no names yet (${other} has them). Copy the learners' names from ${other} to ${sheet.name} first.` : NO_LEARNERS_YET };
    }
    const lrnCol = findLrnColumn(rows, table);
    const learners = table.learners.map((l) => ({
      row: l.row + 1,
      name: l.name,
      lrn: lrnCol === null ? '' : cleanLrn(rows[l.row]?.[lrnCol]),
      sex: l.gender || '',
      no: numberIn(rows[l.row], table, lrnCol),
    })).map((l) => ({ ...l, id: learnerId(l) }));
    const check = checkClassList(learners);
    const hpsRow = table.hpsRowIndex ?? null;
    const header = rows[table.headerRowIndex] || [];
    // A record with its groups above ("WRITTEN / ORAL WORKS") and 1, 2, 3 or ST1, ST2, TE under them.
    const under = hpsRow !== table.headerRowIndex + 1 && !learners.some((l) => l.row === table.headerRowIndex + 2) ? rows[table.headerRowIndex + 1] || [] : [];
    const columns = [];
    const scores = {};
    for (const [k, componentLabel] of COMPONENTS) {
      const comp = table.components[k];
      comp.cols.forEach((col, i) => {
        const key = `${k}${i + 1}`;
        const letter = indexToCol(col);
        // What is in each learner's cell, as typed: a number, or text such as "Absent" or
        // "INC". Text counts as occupied, so it is never overwritten without the teacher's yes.
        const values = {};
        table.learners.forEach((l, li) => {
          const v = cellValue(rows[l.row]?.[col]);
          if (v !== undefined && learners[li].id) values[learners[li].id] = v;
        });
        scores[key] = values;
        const own = String(under[col] ?? '').trim();
        const examLabel = k === 'qa' ? examLabelOf(own) || examLabelOf(header[col]) : '';
        const label = (examLabelOf(own) && own) || (/^\d+$/.test(own) ? '' : String(header[col] ?? '').trim()) || `${k.toUpperCase()} ${i + 1}`;
        columns.push({
          key,
          component: k,
          componentLabel: examLabel ? 'Examination' : componentLabel,
          ...(examLabel ? { examLabel } : {}),
          n: i + 1,
          label,
          cell: letter,
          hps: num(comp.hps[i]),
          hpsCell: hpsRow === null ? null : `${letter}${hpsRow + 1}`,
          filled: Object.keys(values).length,
        });
      });
    }
    return { sheet: sheet.name, ...(termSheet === sheet ? { term } : {}), learners, columns, scores, ready: check.ready, problems: check.problems, lrnColumn: lrnCol === null ? null : indexToCol(lrnCol) };
  }
  return { error: 'No E-Class Record table (Written Work, Performance Task, and Quarterly Assessment or Examinations) was found in this file.' };
}

/** The class record of every term's sheet that has names (the term scores go into now first). → { records, many: a sheet per term } */
export function recordsByTerm(parsed) {
  const own = readClassRecord(parsed);
  const terms = termSheetsIn((parsed?.sheets || []).map((s) => s.name));
  const many = terms.length > 1 && (Boolean(own.error) || terms.includes(own.sheet));
  const all = many ? [own, ...terms.filter((t) => t !== own.sheet).map((sheet) => readClassRecord(parsed, { sheet }))] : [own];
  return { records: all.filter((r) => !r.error), many };
}

/** The class record for its learners: the term scores go into now, else the first term that has names. */
export function recordWithNames(parsed) {
  const { records } = recordsByTerm(parsed);
  return records[0] || readClassRecord(parsed);
}

/**
 * The class record a test was made from, on the sheet its scores go to: its own term; a test made before 1.36 kept
 * none, and its column was read on the stated term, else the first sheet. One made for no column: the term of now.
 */
export const recordOfTest = (parsed, quiz) => readClassRecord(parsed, quiz.recordSheet ? { sheet: quiz.recordSheet } : quiz.column ? { term: statedTermOf(parsed) } : undefined);

/**
 * The columns a test's scores can go to, in every term's sheet (the term scores go into now first).
 * → [{ id ('ww3', or 'Term 2!ww3' in a record with a sheet per term), key, sheet, name ("Written Work 3"), hps, filled }]
 */
export function scoreColumns(parsed) {
  const { records, many } = recordsByTerm(parsed);
  return records.flatMap((r) => r.columns.filter((c) => c.examLabel || c.component !== 'qa' || c.n === 1).map((c) => ({
    id: many ? `${r.sheet}!${c.key}` : c.key, key: c.key, sheet: many ? r.sheet : '', name: columnLabelOf(c), hps: c.hps, filled: c.filled,
  })));
}

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Plans the cells for one task's scores.
 *   record = readClassRecord(...)   column = 'ww3'   hps = the task's highest possible score
 *   scores = [{ lrn, name, score }]        score: number, or null to leave the learner blank (absent)
 *   overwrite = true only after the teacher confirmed changing scores already in the file
 *   newHps = true: a column with no scores yet takes the task's own highest possible score (a test's number of items)
 * → { ok: true, edits: [{ sheet, cell, value }], written: [{ lrn, name, score, before }], unchanged, missing: [learner], hpsSet }
 *   or { ok: false, reason, message, conflicts?: [{ lrn, name, before, after }], invalid?: [...], unknown?: [...] }
 */
export function planRecord(record, { column, hps, scores = [], overwrite = false, newHps = false } = {}) {
  if (record.error) return { ok: false, reason: 'not_a_record', message: record.error };
  if (!record.ready) return { ok: false, reason: 'not_ready', message: 'This class record is not ready yet: every learner needs a clear full name of their own (and an LRN, when the record has LRNs). Fix it on KaTuroDesk first.' };
  const col = record.columns.find((c) => c.key === column);
  if (!col) return { ok: false, reason: 'no_column', message: `The column ${column} is not in this class record.` };

  const edits = [];
  let total = col.hps;
  let hpsSet = false;
  const given = num(hps);
  if (total === null) {
    if (!(given > 0)) return { ok: false, reason: 'needs_hps', message: `What is the highest possible score for ${col.label}?` };
    if (!col.hpsCell) return { ok: false, reason: 'no_hps_row', message: 'This class record has no HIGHEST POSSIBLE SCORE row. Add one on KaTuroDesk first.' };
    total = given;
    hpsSet = true;
    edits.push({ sheet: record.sheet, cell: col.hpsCell, value: given });
  } else if (given !== null && given !== total && !overwrite && !(newHps && !col.filled)) {
    return { ok: false, reason: 'hps_differs', message: `${col.label} already has ${total} as its highest possible score, not ${given}. Check the number of items.`, hpsInFile: total };
  } else if (given !== null && given !== total) {
    if (!col.hpsCell) return { ok: false, reason: 'no_hps_row', message: 'This class record has no HIGHEST POSSIBLE SCORE row.' };
    total = given;
    hpsSet = true;
    edits.push({ sheet: record.sheet, cell: col.hpsCell, value: given });
  }

  const byId = new Map(record.learners.map((l) => [l.id, l]));
  const existing = record.scores[column] || {};
  const invalid = [];
  const unknown = [];
  const conflicts = [];
  const written = [];
  let unchanged = 0;
  const seen = new Set();
  for (const s of scores) {
    const lrn = cleanLrn(s?.lrn);
    const id = learnerId(s);
    const l = id ? byId.get(id) : null;
    if (!l) { unknown.push({ lrn, name: s?.name || '' }); continue; }
    if (seen.has(id)) { invalid.push({ lrn, name: l.name, score: s.score, why: 'twice in the list' }); continue; }
    seen.add(id);
    if (s.score === null || s.score === undefined || s.score === '') continue;
    const v = num(s.score);
    if (v === null || v < 0 || v > total) { invalid.push({ lrn, name: l.name, score: s.score, why: `must be from 0 to ${total}` }); continue; }
    const value = round2(v);
    const before = existing[id];
    if (before !== undefined && before === value) { unchanged += 1; continue; }
    if (before !== undefined && !overwrite) { conflicts.push({ lrn, name: l.name, before, after: value }); continue; }
    edits.push({ sheet: record.sheet, cell: `${col.cell}${l.row}`, value });
    written.push({ id, lrn, name: l.name, score: value, ...(before !== undefined ? { before } : {}) });
  }
  if (unknown.length) return { ok: false, reason: 'unknown_learners', message: `${unknown.length} learner(s) are not in this class record. Refresh the class on the phone and try again.`, unknown };
  if (invalid.length) return { ok: false, reason: 'invalid', message: `Some scores are not valid: ${invalid.slice(0, 3).map((x) => `${x.name} (${x.score}: ${x.why})`).join('; ')}.`, invalid };
  if (conflicts.length) return { ok: false, reason: 'conflicts', message: `${conflicts.length} learner(s) already have a score in ${col.label}. Confirm to replace them.`, conflicts };

  const scoredNow = new Set([...Object.keys(existing), ...written.map((w) => w.id)]);
  const missing = record.learners.filter((l) => !scoredNow.has(l.id)).map(({ lrn, name, sex }) => ({ lrn, name, sex }));
  return { ok: true, edits, written, unchanged, missing, hps: total, hpsSet, column: col };
}
