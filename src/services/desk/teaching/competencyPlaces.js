/**
 * competencyPlaces.js — where a Word template has its learning competency (the cells and lines labelled "Learning
 * Competency" or "Kasanayan"). These belong to the app: the AI may only say WHICH confirmed competency goes in
 * each ({{COMPETENCIES}}, {{C1}}…); what it or the old template wrote there is
 * replaced. Nothing else of the template is ever removed: a line that may not be the competency stays, and is told.
 *
 *   placesIn(blocks)   docxMap blocks → [place], in the document's order:
 *                      { id, lead, also, kept, tail?, rest?, label, text, row?, col?, down? }
 *                      id: the cell or paragraph; lead: the label kept in it ("Learning Competency: "); also: more
 *                      lines of the old text, removed; kept: lines that may not be it, so they stay; tail: what comes
 *                      after it in the same cell; rest: more cells of it (restRows: their rows), emptied;
 *                      label: the label's own cell or line; row, col: its table row's
 *                      id and cell number; down: it is under a column's heading (its row may be repeated or removed)
 *   ownPlaces(ops, places, share)   the AI's ops (docxTemplate.js) with every place written by code
 *   wrongPlaces(blocks, allowed)    the places of the finished file with anything else in them
 */
import { extractCodes } from '../agent/grounding.js';

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

const MARK = String.raw`^(?:(?:[a-z]|[ivx]+|\d{1,2})[.)]\s*)?`;
const LABEL = new RegExp(`${MARK}(?:(?:objectives?|layunin)\\s*(?:/|and|at|&)\\s*)?(?:mga\\s+|(?:most\\s+)?essential\\s+|target(?:ed)?\\s+)*(?:learning\\s+)?(?:competenc(?:y|ies)|kasanayan[g]?|melcs?|lcs?)\\b(?!-)`, 'i');
// The other headings of a lesson plan: where the place of the competency ends.
const HEADING = new RegExp(`${MARK}(?:(?:learning|specific|lesson|teaching|performance|content|formative|teacher'?s?)\\s+)*(?:objectives?|layunin|content|nilalaman|standards?|pamantayan|resources?|kagamitan|procedures?|pamamaraan|subject|topic|paksa|learning areas?|references?|materials?|activit(?:y|ies)|gawain|assessment|evaluation|pagtataya|assignment|takdang|remarks?|reflections?|codes?|grade|level|section|school|teacher|quarter|term|week|days?|dates?|time|sessions?|monday|tuesday|wednesday|thursday|friday|lunes|martes|miyerkules|huwebes|biyernes|no\\.|part|prepared|noted|checked|approved|submitted)\\b`, 'i');
const isLabel = (t) => { const s = clean(t).split(':')[0]; return s.length <= 90 && LABEL.test(s) && !/standard|pamantayan|^(?:lc|melc)s?\s+codes?$/i.test(s); };
const isHead = (t) => { const s = clean(t); return Boolean(s) && (isLabel(s) || /^.{1,60}:$/.test(s) || /^(?:[A-Z]|[IVX]+)\.\s/.test(s) || (HEADING.test(s) && (s.length <= 40 || /^[^:]{1,40}:/.test(s)))); };
// The rows of a column of competencies: "Day 1", "Monday".
const COUNTED = /^(?:days?|weeks?|sessions?|dates?|time|quarter|term|no\.|monday|tuesday|wednesday|thursday|friday|lunes|martes|miyerkules|huwebes|biyernes)\b/i;
// "Write the LC code for each": a template's own advice under its label.
const ADVICE = /^\(|\bwrite\b|\bcodes?\b|isulat/i;

const hasCode = (t) => extractCodes(t).length > 0;
const VERB = /^(?:analy[sz]e|apply|appraise|appreciate|assess|calculate|carry out|classify|collect|communicate|compare|compose|compute|conduct|construct|convert|create|deduce|define|demonstrate|derive|describe|design|determine|develop|differentiate|discuss|distinguish|draw|estimate|evaluate|examine|explain|explore|express|factor|formulate|gather|generate|give|graph|identify|illustrate|infer|interpret|investigate|justify|list|locate|make|measure|model|name|organi[sz]e|perform|plan|plot|predict|produce|prove|read|recall|recogni[sz]e|relate|represent|round|simplify|solve|state|suggest|summari[sz]e|trace|translate|use|verify|visuali[sz]e|write)s?\b/i;
const FILIPINO = /^(?:na(?!rito|saan|ng\b|ndito|roon)|makapag|makagawa|mai|maka)\p{L}{3,}/iu;
// "Nagpapakita ang guro ng larawan": what happens in class, not what is to be learned.
const CLASSROOM = /\b(?:guro|teachers?|klase|class|mga bata|mag-aaral|learners?|students?|pupils?)\b/i;
const MARKER = /^(?:([•▪●◦*·-])|(\d{1,2})([.)]))\s+/;
const bare = (t) => t.replace(MARKER, '').replace(/^(?:lc|melc|c)\s?\d{1,2}\s*[:.)]\s*/i, '');
/** It has a code, or reads as a competency. */
const readsSo = (t) => VERB.test(bare(t)) || FILIPINO.test(bare(t));
export const isCompetency = (t) => hasCode(t) || (readsSo(t) && !/^\p{L}+ of\b/iu.test(bare(t)) && !CLASSROOM.test(t) && t.split(' ').length >= 3);
const linesOf = (p) => String(p.text ?? '').split('\n').map(clean).filter(Boolean);
const sure = (p) => linesOf(p).every(isCompetency);
const VALUE_LINE = /^[^:]{1,40}:\s*\S/; // "Guro: Magandang umaga"
/** The next one of the same list: the same bullet or Word list, or the next number. */
const follows = (a, b) => {
  if (a.list || b.list) return a.list === b.list;
  const [x, y] = [a, b].map((p) => clean(p.text).match(MARKER));
  return Boolean(x && y && (x[1] ? x[1] === y[1] : x[3] === y[3] && Number(y[2]) === Number(x[2]) + 1));
};
/** Something else than the competency begins here: a heading, "Label: value", a bold line, "Motivation". */
const isOther = (p, prev) => linesOf(p).some((t) => isHead(t) || (!isCompetency(t) && (VALUE_LINE.test(t) || t.split(' ').length < 3)))
  || /^(?:heading|title)/i.test(p.style || '') || (p.bold && (prev ? !prev.bold && !linesOf(p).every(hasCode) : !sure(p)));

/**
 * The old competency in what follows its label ([{ text, style?, bold?, list? }] or null for a table), and only that:
 * taken, the ones that are surely it; kept, the ones that may be (they stay, and the teacher is told).
 * prev: the competency before them (on the label's own line), or null.
 */
function oldText(items, prev = null) {
  const out = { taken: [], kept: [], blank: null, end: 0 };
  let gap = false;
  for (; out.end < items.length && items[out.end]; out.end += 1) {
    const p = items[out.end];
    const t = clean(p.text);
    if (!t) { gap = true; if (!prev && !out.kept.length) out.blank ||= p; continue; }
    if (!prev && /^\(|^(?:write|isulat)\b.{0,30}(?:\blc\b|codes?\b|competenc|kasanayan)/i.test(t) && !hasCode(t)) continue; // the template's own advice
    if (isOther(p, prev)) {
      if (!isHead(t) && !VALUE_LINE.test(t) && readsSo(t)) out.kept.push(p); // "Describe mixtures": too short to be sure
      break;
    }
    const mine = !prev && !gap ? sure(p) || !MARKER.test(t) : sure(p) && (!gap || linesOf(p).every(hasCode) || Boolean(prev && follows(prev, p)));
    if (mine) { out.taken.push(p); prev = p; } else { out.kept.push(p); gap = true; }
  }
  return out;
}

/** A label with its old text in the same line, or in the lines after it. */
function inLines(paragraphs, canHold = () => true) {
  const places = [];
  for (let i = 0; i < paragraphs.length; i += 1) {
    const p = paragraphs[i];
    if (!p) continue;
    const [first = '', ...more] = String(p.text ?? '').split('\n');
    if (!isLabel(first)) continue;
    const text = clean(first);
    const colon = text.indexOf(':');
    const own = colon < 0 ? '' : text.slice(colon + 1).trim();
    const lead = `${colon < 0 ? text : text.slice(0, colon)}: `;
    const start = own ? { text: own, bold: p.bold } : null;
    // Lines of the same paragraph (Shift+Enter): what is not the old text is written back after the new one.
    const within = oldText(more.map((x) => ({ text: x, bold: p.bold })), start);
    const rest = more.filter((_, n) => n >= within.end || !within.taken.some((x) => x.text === more[n]));
    if (rest.some(clean) || within.taken.length) {
      places.push({ id: p.id, lead, also: [], label: p.id, text: [own, ...within.taken.map((x) => x.text)].join('\n'), ...(rest.some(clean) ? { tail: rest.join('\n') } : {}), kept: [] });
      continue;
    }
    const { taken, kept, blank, end } = oldText(paragraphs.slice(i + 1), start);
    const also = [...taken];
    const at = own ? null : also.shift() || blank;
    places.push({
      ...(at ? { id: at.id, lead: '' } : { id: p.id, lead, alone: !own && (kept.length > 0 || canHold(i + 1 + end)) }),
      also: also.map((x) => x.id), label: p.id, text: [own, ...taken.map((x) => x.text)].filter(Boolean).join('\n'), kept: kept.map(({ id, text: t }) => ({ id, text: t })),
    });
    i += end;
  }
  return places;
}

function inTable(table) {
  const places = [];
  const colOf = (row, ci) => row.slice(0, ci).reduce((n, c) => n + (c.gridSpan || 1), 0);
  // "Objectives: …" after the competency in the same cell is not the competency's.
  const parts = (cell) => {
    const lines = String(cell.text ?? '').split('\n');
    const from = lines.findIndex((l) => clean(l));
    const at = lines.findIndex((l, i) => i > from && clean(l) && (isHead(l) || (VALUE_LINE.test(clean(l)) && !isCompetency(clean(l)))));
    return from < 0 || at < 0 ? { text: cell.text } : { text: lines.slice(0, at).join('\n'), tail: lines.slice(at).join('\n') };
  };
  const cellPlace = (cell, label, more) => ({ id: cell.id, lead: '', also: [], label, ...parts(cell), kept: [], ...more });
  const rowOf = (y) => `${table.id}.r${y}`;
  const keep = (p, c, y) => p.kept.push({ id: c.id, text: c.text, row: rowOf(y) });
  const grow = (p, c, y) => {
    const { text, tail } = parts(c);
    Object.assign(p, { rest: [...(p.rest || []), c.id], restRows: [...(p.restRows || []), rowOf(y)], text: `${p.text}\n${text}`, ...(tail ? { restTail: { ...p.restTail, [c.id]: tail } } : {}) });
  };
  const seen = new Set();
  table.rows.forEach((row, r) => row.forEach((cell, ci) => {
    if (cell.tables?.length) { places.push(...placesIn(cell.tables)); return; }
    if (seen.has(cell.id) || cell.vMerge === 'continue') return;
    const lines = cell.paragraphs.flatMap((p) => linesOf(p).map((text) => ({ text })));
    const first = lines[0];
    const rowId = rowOf(r);
    const inside = () => places.push(...inLines(cell.paragraphs.map((p) => ({ ...p }))).map((p) => ({ ...p, row: rowId, col: ci })));
    if (!first || !isLabel(first.text)) { if (lines.some((p) => isLabel(p.text))) inside(); return; }
    // The old text is in the label's own cell.
    const own = clean(first.text).includes(':') && clean(first.text).split(':').slice(1).join(':').trim();
    if ((own && !ADVICE.test(own)) || lines.slice(1).some((p) => !ADVICE.test(clean(p.text)))) { inside(); return; }
    const valuesIn = (r2, from) => { const out = []; for (const c of r2.slice(from)) { if (isHead(c.text)) break; out.push(c); } return out; };
    const right = valuesIn(row, ci + 1);
    // Cells of the rows after it that go on with it: [[cell, row, number, in the label's own (merged) rows]]
    const more = [];
    for (let y = r + 1; y < table.rows.length; y += 1) { // the label merged over them, or left empty in them
      const x = table.rows[y].findIndex((c, i) => colOf(table.rows[y], i) === colOf(row, ci));
      const under = table.rows[y][x];
      if (!under || (under.vMerge !== 'continue' && clean(under.text))) break;
      for (const c of valuesIn(table.rows[y], x + 1)) if (c.vMerge !== 'continue') more.push([c, y, table.rows[y].indexOf(c), under.vMerge === 'continue']);
    }
    const under = table.rows[r + 1];
    const below = under?.[under.findIndex((c, i) => colOf(under, i) === colOf(row, ci))];
    const header = row.length > 1 && row.some((c, i) => i !== ci && clean(c.text))
      && (row.every((c) => !clean(c.text) || isHead(c.text)) || Boolean((row.length > 2 || clean(right[0]?.text).split(' ').length <= 3) && clean(below?.text) && sure(below) && !right.some((c) => clean(c.text) && sure(c))));
    let found = [];
    if (right.length && !header) {
      const values = right.filter((c) => c.vMerge !== 'continue');
      found = values.map((c) => cellPlace(c, cell.id, { row: rowId, col: row.indexOf(c) }));
      for (const [c, y, x, merged] of more) { // the row under it, in the same column (or the first one)
        const p = found.find((q) => q.col === x) || found[0];
        if (p) (merged || sure(c) ? grow : keep)(p, c, y);
      }
    } else if (row.length > 1 && under) {
      for (let y = r + 1; y < table.rows.length; y += 1) {
        const x = table.rows[y].findIndex((c, i) => colOf(table.rows[y], i) === colOf(row, ci));
        const c = table.rows[y][x];
        // Another part begins ("Prepared by:", "Objectives"): the column is over, for the rows after it too.
        if (table.rows[y].length === 1 || [table.rows[y][0], c].some((z) => isHead(z?.text) && !COUNTED.test(clean(z.text)))) break;
        if (!c || c.vMerge === 'continue') continue;
        if (!found.length || (sure(c) && (clean(c.text) || !found.some((p) => p.kept.length)))) found.push(cellPlace(c, cell.id, { row: rowOf(y), col: x, down: true }));
        else if (clean(c.text)) keep(found.at(-1), c, y);
      }
    } else if (row.length === 1 && under && under.length > 1 && !isHead(under[0].text)) {
      found = valuesIn(under, 0).filter((c) => c.vMerge !== 'continue').map((c) => cellPlace(c, cell.id, { row: rowOf(r + 1), col: under.indexOf(c) }));
    } else if (row.length === 1 && under) { // full-width rows: as lines
      const wide = table.rows.slice(r + 1).map(([c, ...others]) => (others.length || c.tables?.length ? null : { ...c, bold: c.paragraphs.every((p) => p.bold || !clean(p.text)) }));
      const { taken, kept, blank } = oldText(wide);
      const at = taken.shift() || blank;
      const no = (c) => r + 1 + wide.findIndex((w) => w?.id === c.id);
      if (at) found = [cellPlace(at, cell.id, { row: rowOf(no(at)), col: 0 })]; else inside();
      kept.forEach((c) => keep(found[0] || places.at(-1), c, no(c)));
      if (!at) return;
      taken.forEach((c) => grow(found[0], c, no(c)));
    }
    found.forEach((p) => [p.id, ...(p.rest || [])].forEach((id) => seen.add(id)));
    if (found.length) places.push(...found); else inside();
  }));
  return places;
}

export function placesIn(blocks = []) {
  const tables = new Map(blocks.filter((b) => b.type === 'table').map((b) => [b.id, inTable(b)]));
  // A table ends the lines before it (null); a heading right over a table that has its own place is only a title.
  const lines = inLines(blocks.map((b) => (b.type === 'table' ? null : b)), (k) => !tables.get(blocks[k]?.id)?.length);
  return [...lines.filter((p) => p.alone !== false || p.text.trim()), ...[...tables.values()].flat()];
}

/** What comes after the competency in its own cell: as the AI wrote it anew, else as it was. */
const tailOf = (p, said) => {
  if (!p.tail) return '';
  const lines = String(said ?? '').split('\n');
  const at = lines.findIndex((l) => isHead(l) && !isLabel(l));
  return at < 0 ? p.tail : lines.slice(at).join('\n').trim();
};
/** The lines under the label that may be an old competency or not: they stay, and the teacher is told. */
export const keptLines = (places) => places.flatMap((p) => [...p.kept.map((k) => k.text), p.tail, ...Object.values(p.restTail || {})]).filter(Boolean).flatMap((t) => t.split('\n')).map(clean).filter(Boolean);

/** The old lines that go, without a code: the teacher is told these too, in case one was something else. */
export const removedLines = (places) => [...new Set(places.flatMap((p) => p.text.split('\n')).map(clean).filter((t) => /\p{L}{2}/u.test(t) && !hasCode(t)))];

// The parts of a lesson that often stand alone, with no number or colon.
const PART = /^(?:motivation|balik-aral|review|preparation|panimula|presentation|paglalahad|discussion|pagtalakay|application|paglalapat|generali[sz]ation|paglalahat|abstraction|analysis|intentions|learning experience|ways forward|pre-?lesson|flow)\b/i;
/** A template's headings and field names, without their number and value: "A. Content Standard: …" → "Content Standard". */
function headingsOf(blocks) {
  const out = new Set();
  const look = (p, where) => linesOf(p).forEach((t) => {
    const name = t.replace(new RegExp(MARK, 'i'), '');
    const label = name.split(':')[0].trim();
    const named = HEADING.test(t) || /^[^:]{1,60}:$/.test(t) || (PART.test(name) && name.length <= 40) || /^heading/i.test(p.style || '') || ((where === 'first' || p.bold) && /^(?:[A-Z]|[IVX]+)\.\s/.test(t));
    if (named && (t.includes(':') || where !== 'cell' || p.bold) && (t.includes(':') ? label.length <= 60 : name.length <= 90) && !/\d|_{2}/.test(label) && /\p{L}{2}/u.test(label) && (t.includes(':') || !HEADING.test(t) || name.length <= 40)) out.add(label);
  });
  blocks.forEach((b) => (b.type === 'table' ? b.rows.forEach((r) => r.forEach((c, i) => { c.paragraphs.forEach((p) => look(p, i === 0 ? 'first' : 'cell')); headingsOf(c.tables || []).forEach((h) => out.add(h)); })) : look(b, 'line')));
  return [...out];
}
const allLines = (blocks) => blocks.flatMap((b) => (b.type === 'table' ? b.rows.flat().flatMap((c) => linesOf(c)) : linesOf(b)));
const bareKey = (t) => clean(t).replace(new RegExp(MARK, 'i'), '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** The template's own lines outside its places: they may be found beside a place of the finished file. */
export const otherLines = (blocks, places) => {
  const old = new Set(places.flatMap((p) => p.text.split('\n')).map(clean));
  return allLines(blocks).filter((t) => !old.has(t));
};
/** The template's headings and field names that the finished file does not have. */
export const missingHeadings = (template, finished) => {
  const lines = allLines(finished).map(bareKey);
  return headingsOf(template).filter((h) => !lines.some((l) => l === bareKey(h) || l.startsWith(`${bareKey(h)} `)));
};

/** The AI's ops, with every place written by code. share(said): the text of each place (said: what the AI put there, '' when nothing). */
export function ownPlaces(ops, places, share) {
  const byId = new Map(ops.map((o) => [o.id, o]));
  const ids = new Set(places.flatMap((p) => [p.id, p.label, ...p.also, ...p.kept.map((k) => k.id), ...(p.rest || [])]));
  const fixedRows = new Set(places.filter((p) => !p.down && p.row).flatMap((p) => [p.row, ...(p.restRows || [])]).concat(places.flatMap((p) => p.kept.map((k) => k.row))));
  const tables = new Set(places.filter((p) => p.row).map((p) => p.row.replace(/\.r\d+$/, '')));
  const under = (id) => [...ids].some((x) => id === x || id.startsWith(`${x}.`));
  const kept = ops.filter((o) => !under(o.id) && !fixedRows.has(o.id) && !(o.remove && tables.has(o.id)))
    .map((o) => (Array.isArray(o.rows) ? { ...o, rows: o.rows.map((r) => (Array.isArray(r) ? [...r] : [r])) } : o));
  const slots = [];
  for (const p of places) {
    const row = p.down && kept.find((o) => o.id === p.row);
    if (row?.remove || row?.rows?.length === 0) continue;
    if (row) {
      for (const cells of row.rows) slots.push({ said: String(cells[p.col] ?? ''), write: (t) => { while (cells.length < p.col) cells.push(''); cells[p.col] = t; } });
      continue;
    }
    const model = byId.get(p.row)?.rows?.[0];
    const said = [p.id, p.label].map((id) => ops.filter((o) => o.id === id || o.id.startsWith(`${id}.`)).map((o) => o.text ?? '').join(' ')).join(' ') || (Array.isArray(model) ? model[p.col] : '');
    slots.push({ said: String(said ?? ''), write: (t) => kept.push({ id: p.id, text: [`${p.lead}${t}`, tailOf(p, said)].filter(Boolean).join('\n') }, ...p.also.map((id) => ({ id, remove: true })), ...(p.rest || []).map((id) => ({ id, text: p.restTail?.[id] || '' }))) });
  }
  if (!slots.length) return null; // the AI took out every row that could hold one
  share(slots.map((s) => s.said)).forEach((t, i) => slots[i].write(t));
  return kept;
}

/** Places of the finished file that hold anything but the allowed lines. */
export const wrongPlaces = (blocks, allowed) => {
  const ok = new Set(allowed.map(clean));
  return placesIn(blocks).filter((p) => p.text.split('\n').map((l) => clean(l).replace(/^•\s*/, '')).some((l) => l && !ok.has(l)));
};
