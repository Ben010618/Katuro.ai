/**
 * competencyPlaces.js — where a Word template has its learning competency (the cells and lines labelled "Learning
 * Competency" or "Kasanayan"). These belong to the app: the AI may only say WHICH confirmed competency goes in
 * each ({{COMPETENCIES}}, {{C1}}…); what it or the old template wrote there never stays.
 *
 *   placesIn(blocks)   docxMap blocks → [place], in the document's order:
 *                      { id, lead, also, label, text, row?, col?, down? }
 *                      id: the cell or paragraph; lead: the label kept in it ("Learning Competency: "); also: more
 *                      lines of the old text, removed; label: the label's own cell or line; row, col: its table row's
 *                      id and cell number; down: it is under a column's heading (its row may be repeated or removed)
 *   ownPlaces(ops, places, share)   the AI's ops (docxTemplate.js) with every place written by code
 *   wrongPlaces(blocks, allowed)    the places of the finished file with anything else in them
 */
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

const MARK = String.raw`^(?:(?:[a-z]|[ivx]+|\d{1,2})[.)]\s*)?`;
const LABEL = new RegExp(`${MARK}(?:(?:objectives?|layunin)\\s*(?:/|and|at|&)\\s*)?(?:mga\\s+|(?:most\\s+)?essential\\s+|target(?:ed)?\\s+)*(?:learning\\s+)?(?:competenc(?:y|ies)|kasanayan[g]?)\\b(?!-)`, 'i');
// The other headings of a lesson plan: where the place of the competency ends.
const HEADING = new RegExp(`${MARK}(?:(?:learning|specific|lesson|teaching|performance|content|formative|teacher'?s?)\\s+)*(?:objectives?|layunin|content|nilalaman|standards?|pamantayan|resources?|kagamitan|procedures?|pamamaraan|subject|topic|paksa|learning areas?|references?|materials?|activit(?:y|ies)|gawain|assessment|evaluation|pagtataya|assignment|takdang|remarks?|reflections?|codes?|grade|level|section|school|teacher|quarter|term|week|days?|dates?|time|sessions?|monday|tuesday|wednesday|thursday|friday|lunes|martes|miyerkules|huwebes|biyernes|no\\.|part|prepared|noted|checked|approved|submitted)\\b`, 'i');
const isLabel = (t) => { const s = clean(t).split(':')[0]; return s.length <= 90 && LABEL.test(s) && !/standard|pamantayan/i.test(s); };
const isHead = (t) => { const s = clean(t); return Boolean(s) && (isLabel(s) || /^.{1,60}:$/.test(s) || /^(?:[A-Z]|[IVX]+)\.\s/.test(s) || (HEADING.test(s) && (s.length <= 40 || /^[^:]{1,40}:/.test(s)))); };
// "Write the LC code for each": a template's own advice under its label.
const ADVICE = /^\(|\bwrite\b|\bcodes?\b|isulat/i;

/** A label with its old text in the same line, or in the lines after it. */
function inLines(paragraphs, canHold = () => true) {
  const places = [];
  for (let i = 0; i < paragraphs.length; i += 1) {
    const p = paragraphs[i];
    if (!p || !isLabel(p.text)) continue;
    const text = clean(p.text);
    const colon = text.indexOf(':');
    const own = colon < 0 ? '' : text.slice(colon + 1).trim();
    const after = [];
    let blank = null;
    let k = i + 1;
    for (; k < paragraphs.length && paragraphs[k]; k += 1) {
      const t = clean(paragraphs[k].text);
      if (!t) { if (after.length) break; blank ||= paragraphs[k]; } else if (isHead(t) || /^heading/i.test(paragraphs[k].style || '')) break;
      else after.push(paragraphs[k]);
    }
    const at = own ? null : after.shift() || blank;
    places.push(at ? { id: at.id, lead: '', also: after.map((x) => x.id), label: p.id, text: [at, ...after].map((x) => x.text).join('\n') }
      : { id: p.id, lead: `${colon < 0 ? text : text.slice(0, colon)}: `, also: after.map((x) => x.id), label: p.id, text: [own, ...after.map((x) => x.text)].join('\n'), alone: !own && canHold(k) });
    i = k - 1;
  }
  return places;
}

function inTable(table) {
  const places = [];
  const colOf = (row, ci) => row.slice(0, ci).reduce((n, c) => n + (c.gridSpan || 1), 0);
  const cellPlace = (cell, label, more) => ({ id: cell.id, lead: '', also: [], label, text: cell.text, ...more });
  const seen = new Set();
  table.rows.forEach((row, r) => row.forEach((cell, ci) => {
    if (cell.tables?.length) { places.push(...placesIn(cell.tables)); return; }
    if (seen.has(cell.id) || cell.vMerge === 'continue') return;
    const lines = cell.paragraphs.filter((p) => clean(p.text));
    const first = lines[0];
    const rowId = `${table.id}.r${r}`;
    const inside = () => places.push(...inLines(cell.paragraphs.map((p) => ({ ...p }))).map((p) => ({ ...p, row: rowId, col: ci })));
    if (!first || !isLabel(first.text)) { if (lines.some((p) => isLabel(p.text))) inside(); return; }
    // The old text is in the label's own cell.
    const own = clean(first.text).includes(':') && clean(first.text).split(':').slice(1).join(':').trim();
    if ((own && !ADVICE.test(own)) || lines.slice(1).some((p) => !ADVICE.test(clean(p.text)))) { inside(); return; }
    const right = [];
    for (const c of row.slice(ci + 1)) { if (isHead(c.text)) break; right.push(c); }
    const under = table.rows[r + 1];
    const header = row.length > 1 && row.every((c) => !clean(c.text) || isHead(c.text)) && row.some((c, i) => i !== ci && clean(c.text));
    let found = [];
    if (right.length && !header) found = right.map((c) => cellPlace(c, cell.id, { row: rowId, col: row.indexOf(c) }));
    else if (row.length > 1 && under) {
      for (let y = r + 1; y < table.rows.length; y += 1) {
        const x = table.rows[y].findIndex((c, i) => colOf(table.rows[y], i) === colOf(row, ci));
        const c = table.rows[y][x];
        if (table.rows[y].length === 1 || isLabel(c?.text)) break;
        if (c && c.vMerge !== 'continue') found.push(cellPlace(c, cell.id, { row: `${table.id}.r${y}`, col: x, down: true }));
      }
    } else if (row.length === 1 && under && !isHead(under[0].text)) found = under.filter((c) => c.vMerge !== 'continue').map((c, i) => cellPlace(c, cell.id, { row: `${table.id}.r${r + 1}`, col: i }));
    found.forEach((p) => seen.add(p.id));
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

/** The AI's ops, with every place written by code. share(said): the text of each place (said: what the AI put there, '' when nothing). */
export function ownPlaces(ops, places, share) {
  const byId = new Map(ops.map((o) => [o.id, o]));
  const ids = new Set(places.flatMap((p) => [p.id, p.label, ...p.also]));
  const fixedRows = new Set(places.filter((p) => !p.down && p.row).map((p) => p.row));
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
    slots.push({ said: String(said ?? ''), write: (t) => kept.push({ id: p.id, text: `${p.lead}${t}` }, ...p.also.map((id) => ({ id, remove: true }))) });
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
