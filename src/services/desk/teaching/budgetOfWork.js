/**
 * budgetOfWork.js — the competencies of DepEd's official PDFs, by code: the three-term Budget of Work
 * (readBudgetOfWork) and the curriculum guides whose competencies have a code each (readCodedGuide) or are
 * numbered (readNumberedGuide). Each gives null when the file is not exactly that: then the AI copies it.
 *
 * A PDF has no tables, only words with their place on the page (readDocument's `positions`). This layout is the
 * same for every subject and grade: "First Term", the standards, then a table "Week | Learning Competency" (TLE adds
 * "Suggested Activities"). In the file's own order a row's week comes before what is beside it. Filipino's table has
 * "Subdomain" for "Week" (no weeks: KaTuro asks) and its competencies have no bullets.
 */
import { extractCodes } from '../agent/grounding.js';
import { gradeIn, periodsIn, subjectIn, subjectNear, weeksIn } from './learningAreas.js';

export const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const BULLET = /^[●•▪■○◦]\s*/;
const WEEK_HEAD = /^(?:weeks?|linggo)$/i;
const ROW_HEAD = /^(?:weeks?|linggo|subdo(?:main|meyn))$/i;
export const TEXT_HEAD = /^(?:(?:most essential )?learning competenc(?:y|ies)|(?:mga )?kasanayan(?:g pampagkatuto| sa pagkatuto))$/i;
export const PAGE_TEXT = /^[^\p{L}\p{N}]*(?:budget of work$|page \d+ of \d+|pahina \d+ ng \d+|last updated|huling (?:na-?|in-?)?update)/iu; // also "`Page 1 of 10"
export const PAGE_HEAD = /(?:grade|baitang)\s*\d{1,2}\s*\|\s*\S/i; // "Grade 7 | TLE: AFA / FCS / IA"
const TABLE_END = /^(?:suggested|mungkahing|content standard|performance (?:standard|task)|pamantayan)/i;

const TERM_TITLE = /^\w+ term(?:ino)?:/i; // "First Term: EFFECTIVE COMMUNICATION IN …"
const DAYS = /^\(?\d* ?(?:days?|araw|sessions?|meetings?|weeks?|linggo|to|-|–)\)?$/i;
const NOTE = /^(?:note\s*:|\*)/i;
const STRAND = /^(?:agriculture and fishery arts|family and consumer science|industrial arts|information and communications? technology|music and arts|physical education and health)\b/i;

/** "Grade 7 | Science" → its grade and subject. */
export const classOf = (text) => ({ grade: gradeIn(text), subject: subjectIn(text.split('|')[1]) || subjectNear(text.split('|')[1]) || clean(text.split('|')[1]) });

/** The words of a page that touch on a line, in the file's order, its header and footer left out: [{ x, y, end, text }]. */
function pieces(items) {
  const out = [];
  for (const it of items) {
    const last = out.at(-1);
    const gap = last ? it.x - last.end : 0;
    if (last && Math.abs(last.y - it.y) < 2 && gap > -2 && gap < 12 && !BULLET.test(last.text)) {
      last.text += `${gap > 1 && !/\s$/.test(last.text) ? ' ' : ''}${it.str}`;
      last.end = it.x + it.w;
    } else out.push({ x: it.x, y: it.y, end: it.x + it.w, text: it.str });
  }
  return out.map((p) => ({ ...p, text: clean(p.text) })).filter((p) => BULLET.test(p.text) || (/[\p{L}\p{N}]/u.test(p.text) && !PAGE_TEXT.test(p.text)));
}

/**
 * pages: [{ items: [{ str, x, y, w }] }]. → [{ subject, grade, term, weeks, code: '', text, topic }], or null when it
 * is not that layout (a guide with other columns is never guessed at). seen.unclear: how many are under something
 * that is no week ("Midterm"): they are listed with no week
 */
export function readBudgetOfWork(pages = [], base = {}, seen = {}) {
  const entries = [];
  const named = pages.flatMap((p) => pieces(p.items || [])).find((p) => PAGE_HEAD.test(p.text))?.text || '';
  let now = { subject: '', grade: '', term: base.term || '', weeks: [], topic: '', ...(named ? classOf(named) : {}) }; // the first page has no such line
  let table = null; // { weeks: it has a Week column, left: where the first column ends, right: where the third starts, bullet, alone: no first column }
  let before = null; // the last Week table: the next term's may not repeat its heading row
  let strand = false; // the line before is the row's strand
  let entry = null;
  let heading = false; // the last line was a topic's: the next one may go on with it
  let reopens = false;
  let last = null; // the line before (Filipino's table)
  const finish = () => {
    if (entry?.text) entries.push({ ...entry, text: clean(entry.text).replace(/ ([.,;:)])/g, '$1').replace(/\( /g, '(') });
    entry = null;
    heading = false;
  };
  for (const page of pages) {
    const list = pieces(page.items || []);
    for (const [i, p] of list.entries()) {
      if (PAGE_HEAD.test(p.text)) { now = { ...now, ...classOf(p.text) }; continue; }
      const term = p.text.length < 25 || TERM_TITLE.test(p.text) ? periodsIn(p.text.split(':')[0]) : [];
      const next = list[i + 1];
      if (term.length === 1 && !weeksIn(p.text).length && (!table || p.x > table.left)) { finish(); table = null; now = { ...now, term: term[0], weeks: [], topic: '' }; reopens = Boolean(before); continue; }
      if (TEXT_HEAD.test(p.text) && !list.some((q) => q !== p && Math.abs(q.y - p.y) < 8)) { // a heading over plain bullets, no table
        finish();
        table = { weeks: true, left: 0, right: Infinity, bullet: 0, headY: null, alone: true };
        continue;
      }
      if (!table && reopens && p.x < before.left && weeksIn(p.text, true).length) table = { ...before, headY: null };
      if (next && ROW_HEAD.test(p.text) && TEXT_HEAD.test(next.text) && Math.abs(next.y - p.y) < 8 && next.x > p.end) { // the heading row
        finish();
        const third = list.slice(i + 2).find((q) => Math.abs(q.y - p.y) < 8 && q.x > next.end);
        if (third && !/^suggested activit/i.test(third.text)) return null;
        // The third column starts left of its centred heading: at its first bullet.
        const right = third ? Math.min(third.x, ...pages.flatMap((g) => g.items || []).filter((t) => BULLET.test(t.str.trim()) && t.x > next.end).map((t) => t.x)) - 2 : Infinity;
        table = { weeks: WEEK_HEAD.test(p.text), left: p.end + 10, right, bullet: 0, headY: p.y };
        before = table.weeks ? table : null;
        reopens = false;
        now = { ...now, weeks: [], topic: '' };
        last = null;
        continue;
      }
      if (!table || (table.headY !== null && Math.abs(p.y - table.headY) < 2)) continue;
      table.headY = null;
      if (p.x < table.left) {
        const weeks = table.weeks ? weeksIn(p.text, true) : [];
        if (TABLE_END.test(p.text)) { finish(); table = null; } else if (!table.weeks) finish(); // a subdomain's row begins
        else if (weeks.length || !DAYS.test(p.text)) { finish(); now = { ...now, weeks: weeks.length ? weeks : null, topic: '' }; } // null: "Midterm"
        continue;
      }
      if (p.x >= table.right) continue;
      if (table.alone && NOTE.test(p.text)) { finish(); table = null; continue; }
      const bullet = BULLET.test(p.text);
      const words = p.text.replace(BULLET, '');
      if (table.weeks) {
        if (bullet) table.bullet ||= p.x;
        const strandLine = !bullet && STRAND.test(words);
        if (!bullet && !table.bullet && strand && !strandLine && !list.some((q) => BULLET.test(q.text) && q.x > p.x && q.x < p.x + 40)) { // TLE with no bullets: the strand, then one competency
          if (entry) entry.text += ` ${words}`; else entry = { ...now, code: '', text: words };
          continue;
        }
        strand = strandLine;
        if (bullet && p.x < table.bullet + 6) { finish(); entry = { ...now, code: '', text: words }; } else if (!bullet && (!table.bullet || p.x < table.bullet - 6)) {
          const topic = heading ? `${now.topic}${STRAND.test(now.topic) && !now.topic.includes(':') ? ':' : ''} ${words}` : words;
          finish();
          now = { ...now, topic };
          heading = true;
        } else if (entry && bullet && p.x > table.bullet + 6 && /\.$/.test(entry.text.trim())) finish(); // the content under a finished competency
        else if (entry) entry.text += ` ${bullet ? '•' : ''}${words}`;
      } else {
        table.bullet ||= p.x; // the competencies' own edge
        // A competency starts at the edge with a capital, after a wide gap, a nested list or a finished sentence.
        const starts = !bullet && p.x < table.bullet + 6 && /^\p{Lu}/u.test(words) && (!entry || !last || Math.abs(last.y - p.y) > 2)
          && (!entry || !last || last.y - p.y > 15 || (last.y < p.y && /^Na/.test(words)) || last.x > table.bullet + 6 || /[.;]$/.test(entry.text.trim()));
        if (starts) { finish(); entry = { ...now, code: '', text: words }; } else if (entry) entry.text += ` ${bullet ? '•' : ''}${words}`;
        if (!last || Math.abs(last.y - p.y) > 2) last = p; // the line's first word
      }
    }
  }
  finish();
  if (!entries.length || !entries.every((e) => e.term)) return null;
  return weeksSure(entries, seen).map(({ topic, ...e }) => ({ ...e, subject: e.subject || base.subject || '', grade: e.grade || base.grade || '', ...(topic ? { topic } : {}) }));
}

const weeksSure = (entries, seen) => {
  seen.unclear = entries.filter((e) => !e.weeks).length;
  return entries.map((e) => ({ ...e, weeks: e.weeks || [] }));
};

/**
 * GMRC and Values Education: for each week or weeks a block with its standards and value, then "Kasanayang
 * Pampagkatuto" with one numbered competency and its a, b, c. The check: 1, 2, 3… in every term.
 */
export function readValuesGuide(pages = [], base = {}, seen = {}) {
  const entries = [];
  let now = { subject: base.subject || '', grade: base.grade || '', term: base.term || '' };
  let weeks = null;
  let entry = null;
  let inside = false;
  for (const p of pages.flatMap((g) => pieces(g.items || []))) {
    const term = p.text.length < 25 ? periodsIn(p.text) : [];
    const cell = p.x < 130 ? weeksIn(p.text.replace(/\(\d+ (?:days?|araw)\)/i, ''), true) : [];
    if (PAGE_HEAD.test(p.text)) now = { ...now, ...classOf(p.text) };
    else if (term.length === 1) { now = { ...now, term: term[0] }; weeks = null; inside = false; } else if (/^kasanayang pampagkatuto/i.test(p.text)) { inside = true; entry = null; } else if (cell.length) { weeks = cell; inside = false; } else if (/^(?:pamantayan|lilinanging|week$|linggo$|note\s*:|\*)/i.test(p.text)) inside = false;
    else if (inside && !/^\(learning competenc/i.test(p.text)) {
      const n = p.text.match(/^(\d{1,2})\.\s*(?!\d)/);
      if (n) {
        if (Number(n[1]) !== entries.filter((e) => e.term === now.term).length + 1) return null;
        entries.push(entry = { ...now, weeks, code: '', text: p.text.slice(n[0].length) });
        weeks = null; // a block without its own week has none
      } else if (entry) entry.text += ` ${p.text}`; else return null;
    }
  }
  const grade = entries.find((e) => e.grade)?.grade || ''; // the first page does not say it
  return entries.length > 3 && entries.every((e) => e.term) ? weeksSure(entries, seen).map((e) => ({ ...e, grade: e.grade || grade, subject: e.subject || entries.find((x) => x.subject)?.subject || '', text: clean(e.text) })) : null;
}

const PERIOD_LINE = /^(?:(?:first|second|third|fourth|unang|ikalawang|ikatlong|ika-?apat na) (?:term|termino|quarter|markahan)|(?:term|quarter) [1-4])\b\s*(?::|$)/i;
const sentence = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs[0] || '');
/**
 * What a list read from a guide does not have although the file names it: a term or quarter with no competency, and
 * (a Budget of Work with weeks) weeks with none. lines: the file's. → "Term 2, and weeks 4 and 5 of Term 3", or ''
 */
export function missingFrom(lines, entries) {
  if (!entries.some((e) => e.term)) return ''; // no term at all: the review asks for it
  const named = [...new Set(lines.filter((l) => PERIOD_LINE.test(l)).map((l) => periodsIn(l.split(':')[0])[0]).filter(Boolean))].sort();
  const out = named.filter((t) => !entries.some((e) => e.term === t) && entries.some((e) => e.term.split(' ')[0] === t.split(' ')[0]));
  for (const t of named.filter((x) => x.startsWith('Term'))) {
    const own = entries.filter((e) => e.term === t);
    const weeks = new Set(own.flatMap((e) => e.weeks));
    if (!weeks.size) continue;
    const none = Array.from({ length: Math.max(8, ...weeks) }, (_, i) => i + 1).filter((w) => !weeks.has(w)); // a term has 8 weeks or more
    if (none.length) out.push(`week${none.length > 1 ? 's' : ''} ${sentence(none)} of ${t}`);
  }
  return sentence(out);
}

const TERM_LEAD = /^(?:grade|quarter|first|second|third|fourth|unang|ikalawang|ikatlong|ikaapat)\b/i;
const PART_END = /^(?:performance standard|pamantayan|suggested|mungkahing|by the end of)/i;
const NUMBERED = /^(\d{1,2})[.)]\s*(?!\d)/;
const GRADE_WORDS = { apat: '4', limang: '5', lima: '5', anim: '6', pitong: '7', walong: '8', siyam: '9', sampung: '10' };
const gradeNamed = (t) => (/^(?:grade|baitang)\s*\d/i.test(t) && gradeIn(t)) || (/^[^a-z]+ \d{1,2}$/.test(t) && subjectIn(t) && gradeIn(`grade ${t.split(' ').at(-1)}`))
  || GRADE_WORDS[t.match(/\bika-?(apat|lima(?:ng)?|anim|pitong|walong|siyam|sampung) (?:na )?baitang\b/i)?.[1].toLowerCase()] || '';

/**
 * A curriculum guide whose competencies each start with their code (MATATAG English: "EN4LR-I-1 Comprehend …").
 * The check: the codes of a kind are 1, 2, 3… → [{ code, text }] (the code says the grade and quarter), or null
 */
export function readCodedGuide(pages = []) {
  const entries = [];
  let entry = null;
  for (const page of pages) {
    const list = pieces(page.items || []);
    const codeOf = (p) => extractCodes(p.text).find((c) => p.text.startsWith(c));
    if (!list.some(codeOf)) entry = null; // after the last table
    for (const p of list) {
      const code = codeOf(p);
      if (code) entries.push(entry = { code, x: p.x, text: p.text.slice(code.length) });
      else if (TABLE_END.test(p.text) || (p.text.length < 12 && TERM_LEAD.test(p.text))) entry = null;
      else if (entry && p.x > entry.x - 4 && !(p.y < 45 && /^\d+$/.test(p.text))) entry.text += ` ${p.text}`;
    }
  }
  const last = {};
  const inOrder = entries.every(({ code }) => {
    const [, kind, n] = code.match(/^(.*-)(\d+)$/) || [];
    const ok = kind && Number(n) === (last[kind] || 0) + 1;
    last[kind] = Number(n);
    return ok;
  });
  return entries.length > 3 && inOrder ? entries.map(({ code, text }) => ({ code, text: clean(text) })) : null;
}

/**
 * A curriculum guide (MATATAG) whose quarters each have a column of numbered competencies. Its numbers are the
 * check: 1, 2, 3… in every quarter, none skipped. → entries as readBudgetOfWork's (no weeks), or null
 */
export function readNumberedGuide(pages = [], base = {}) {
  const parts = []; // { grade, term, lines }: one quarter's table
  let part = null;
  let grade = base.grade || '';
  let term = '';
  let headed = false;
  for (const page of pages) {
    for (const p of pieces(page.items || []).sort((a, b) => (Math.abs(a.y - b.y) < 2 ? a.x - b.x : b.y - a.y))) {
      const terms = TERM_LEAD.test(p.text) ? periodsIn(p.text.slice(0, 45)) : [];
      const named = p.text.length < 60 ? gradeNamed(p.text) : '';
      if (named && named !== grade) { grade = named; term = ''; part = null; }
      if (terms.length === 1) {
        [term] = terms;
        part = headed ? { grade, term, lines: [] } : null;
        if (part) parts.push(part);
      } else if (TEXT_HEAD.test(p.text)) {
        headed = true;
        if (term && !part) parts.push(part = { grade, term, lines: [] });
      } else if (PART_END.test(p.text) && p.x < 250) part = null;
      else if (part) part.lines.push(p);
    }
  }
  const entries = [];
  for (const { lines, ...at } of parts) {
    // The competencies are the numbered column at the right (the content beside it may be numbered too).
    const edge = Math.max(0, ...lines.filter((p) => NUMBERED.exec(p.text)?.[1] === '1').map((p) => p.x));
    if (!edge && lines.filter((p) => p.x > 250).length < 5) continue; // a heading with nothing under it yet
    if (edge < 250) return null;
    const own = [];
    for (const p of lines.filter((q) => q.x > edge - 8)) {
      const n = p.x < edge + 8 && NUMBERED.exec(p.text);
      if (n) {
        if (Math.abs(Number(n[1]) - own.length) > 1) return null; // one printed twice (a typing slip of the guide) is fine
        own.push(p.text.slice(n[0].length));
      } else if (own.length) own[own.length - 1] += ` ${p.text}`;
    }
    entries.push(...own.map((text) => ({ subject: base.subject || '', ...at, weeks: [], code: '', text: clean(text).replace(/[;,]?(?: and)?$/, '') })));
  }
  return entries.length > 3 && entries.every((e) => e.grade && e.text) ? entries : null;
}
