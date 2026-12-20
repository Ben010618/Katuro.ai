/**
 * codeColumnGuide.js — DepEd's K to 12 curriculum guides (2016), by code: a table on every page whose competencies
 * have their code in the column beside them ("LEARNING COMPETENCY | CODE | LEARNING MATERIALS"), as in
 * "Science CG with tagged sci equipment.pdf". The code says the grade, the quarter and the weeks (S10FE-IIa-b-47).
 *
 * A PDF has no tables, only words with their place on the page (readDocument's `positions`): the header row tells the
 * columns, and a code's line is where its competency begins. The materials beside it (textbooks and their
 * authors) are never read.
 */
import { extractCodes } from '../agent/grounding.js';

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const LEAD = /^the learners? (?:should|shall|must|will)? ?be able to\s*(?:…|\.{2,}|:)?\s*/i;
const TAIL = /[\s.]*the learners? (?:should|shall|must|will)? ?be able to\s*(?:…|\.{2,}|:)?\s*$/i;
const NUMBER = /^\d{1,2}(?:\.\d{1,2})*[.)]?\s+(?=\p{L})/u;
// A code begins with its subject and grade ("S10FE", "EsP8", "PNEK"); "IIa-b-1" goes on with the one above it.
const CODE_START = /^(?:[A-Z][A-Za-z]{0,5}\d{1,2}[A-Z]|PNEK|[A-Z][A-Za-z]{0,5}\d{1,2}-)/;
const ITEM = /^\d{1,2}\.\s*(?!\d)\S/;
const JOINED = /^([A-Z]+\d{0,2}[A-Z]*)-?((?:IV|I{1,3})[a-z]?(?:-[a-z])?-\d.*)$/;

const bare = (s) => clean(s).replace(LEAD, '').replace(NUMBER, '').toLowerCase();
/** True when `more` begins as `text` does. */
const repeats = (text, more) => { const n = Math.min(14, bare(text).length, bare(more).length); return bare(text).slice(0, n) === bare(more).slice(0, n); };

/** Words on one line, in reading order: [{ y, text }], top first. */
function linesOf(items) {
  const lines = [];
  for (const it of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const line = lines.find((l) => Math.abs(l.y - it.y) < 4);
    if (line) line.words.push(it); else lines.push({ y: it.y, words: [it] });
  }
  return lines.map(({ y, words }) => ({ y, text: clean(words.sort((a, b) => a.x - b.x).map((w) => w.str).join(' ')) }));
}

/** The columns of a page with the header row, or null. */
function columnsOf(items) {
  const at = (re, test = () => true) => items.filter((t) => re.test(clean(t.str)) && test(t));
  for (const code of at(/^CODE$/)) {
    const near = (t) => Math.abs(t.y - code.y) < 14;
    const competency = at(/COMPETENC(?:Y|IES)$/, (t) => near(t) && t.x < code.x).at(-1);
    if (!competency) continue;
    const after = at(/^(?:LEARNING|MATERIALS|LEARNING MATERIALS?)$/, (t) => near(t) && t.x > code.x).map((t) => t.x);
    const right = after.length ? Math.min(...after) - 18 : Infinity;
    return { left: competency.x - (/^LEARNING/.test(clean(competency.str)) ? 20 : 30), code: code.x - 22, right, top: Math.min(code.y, competency.y) - 6 };
  }
  return null;
}

/**
 * pages: [{ items: [{ str, x, y, w }] }]. → [{ code, text }], each code once, in the guide's order; or null when it is
 * not that layout. seen.unclear: codes with no words beside them (left out)
 */
export function readCodeColumnGuide(pages = [], seen = {}) {
  const entries = new Map(); // code → { code, text }
  let headed = 0;
  let open = null; // the last competency of the page before: it may go on
  const lost = new Set(); // codes with no words beside them
  const loose = []; // numbered competencies with no code beside them
  for (const page of pages) {
    const items = page.items || [];
    const cols = columnsOf(items);
    if (!cols) { open = null; continue; }
    headed += 1;
    const body = items.filter((t) => t.y < cols.top && t.y > 64);
    // A code is broken over lines ("S10FE-IIa-", "b-47"): its parts are put together until it is whole. "3." is the
    // number of a textbook beside it.
    const codes = [];
    for (const { y, text } of linesOf(body.filter((t) => t.x >= cols.code && t.x < cols.right && !/^\d{1,2}\.$/.test(t.str.trim())))) {
      const part = text.replace(/\s+/g, '').replace(/[–—]/g, '-');
      if (CODE_START.test(part)) codes.push({ y, raw: part });
      else if (part && codes.length) codes.at(-1).raw += part;
    }
    for (const c of codes) c.code = wholeCode(c.raw);
    // The competencies: each begins at its number ("3. identify …"). A code is for the one that begins beside it.
    const lines = linesOf(body.filter((t) => t.x >= cols.left && t.x < cols.code)).filter(({ text }) => !/^grade\s*\d|^(?:first|second|third|fourth) (?:quarter|grading)/i.test(text));
    const begins = lines.map(({ text }) => ITEM.test(text));
    const owner = new Map(); // line → its code
    for (const c of codes.filter((x) => x.code)) {
      const free = (i) => !owner.has(i);
      const near = lines.map((l, i) => ({ i, gap: Math.abs(l.y - c.y) })).filter(({ i, gap }) => begins[i] && free(i) && gap <= 52).sort((a, b) => a.gap - b.gap);
      let at = near[0]?.i ?? -1;
      if (at < 0) { // beside "The learners should be able to…", over the number; or a competency with no number
        const from = lines.findIndex((l) => l.y <= c.y + 5 && l.y > c.y - 30); // none: its words are on the page before
        const next = from < 0 ? -1 : lines.findIndex((l, i) => i >= from && begins[i]);
        const between = next < 0 ? '' : clean(lines.slice(from, next).map((l) => l.text).join(' '));
        at = next >= 0 && from >= 0 && free(next) && between && !clean(between.replace(LEAD, '')) ? next : from;
      }
      if (at >= 0 && free(at)) owner.set(at, c.code); else if (!entries.has(c.code)) lost.add(c.code);
    }
    const blocks = [];
    let block = { code: '', text: '', first: true };
    lines.forEach(({ text }, i) => {
      if (owner.has(i) || begins[i]) blocks.push(block = { code: owner.get(i) || '', text });
      else if (!blocks.length) { block.text += ` ${text}`; if (block.first) { blocks.push(block); } } else block.text += ` ${text}`;
    });
    for (const { code, text } of blocks) {
      if (!bare(text)) continue;
      if (!code) {
        // Word prints a row again at the top of the next page: those words are there already.
        if (open && text === blocks[0].text && !ITEM.test(clean(text))) { if (!repeats(open.text, text)) open.text += ` ${text}`; } else loose.push(text);
        continue;
      }
      const had = entries.get(code);
      if (had) { if (bare(text).length > bare(had.text).length) had.text = text; open = had; } else entries.set(code, open = { code, text });
    }
  }
  const out = [...entries.values()].map(({ code, text }) => ({ code, text: clean(clean(text).replace(TAIL, '').replace(LEAD, '').replace(NUMBER, '').replace(LEAD, '').replace(/ ([.,;:)])/g, '$1')).replace(/[;,]?(?: and)?$/, '').replace(/\.$/, '') }))
    .filter((e) => (e.text.match(/\p{L}{2,}/gu) || []).length >= 2);
  seen.unclear = [...lost].filter((c) => !entries.has(c)).length + new Set(loose.map(bare).filter((t) => ![...entries.values()].some((e) => repeats(e.text, t)))).size;
  return headed >= 2 && out.length > 3 ? out : null;
}

function wholeCode(printed) {
  // Two slips of the guide itself: a small L for the I of a quarter ("S8FE-li-31") and a dash left out ("IIg-h12").
  const raw = printed.replace(/-l(?=[a-j]-)/, '-I').replace(/(-[a-j])(?=\d+$)/, '$1-');
  const m = raw.match(JOINED);
  const code = m ? `${m[1]}-${m[2]}` : raw;
  return extractCodes(code)[0] || '';
}
