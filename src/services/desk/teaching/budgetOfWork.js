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
import { gradeIn, periodsIn, subjectIn, weeksIn } from './learningAreas.js';

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const BULLET = /^[●•▪■○◦]\s*/;
const WEEK_HEAD = /^(?:weeks?|linggo)$/i;
const ROW_HEAD = /^(?:weeks?|linggo|subdo(?:main|meyn))$/i;
const TEXT_HEAD = /^(?:(?:most essential )?learning competenc(?:y|ies)|(?:mga )?kasanayan(?:g pampagkatuto| sa pagkatuto))$/i;
const PAGE_TEXT = /^(?:budget of work$|page \d+ of \d+|pahina \d+ ng \d+|last updated|huling na-update)/i;
const PAGE_HEAD = /(?:grade|baitang)\s*\d{1,2}\s*\|\s*\S/i; // "Grade 7 | TLE: AFA / FCS / IA"
const TABLE_END = /^(?:suggested|mungkahing|content standard|performance (?:standard|task)|pamantayan)/i;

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
 * is not that layout (a guide with other columns is never guessed at)
 */
export function readBudgetOfWork(pages = [], base = {}) {
  const entries = [];
  const named = pages.flatMap((p) => pieces(p.items || [])).find((p) => PAGE_HEAD.test(p.text))?.text || '';
  const classOf = (text) => ({ grade: gradeIn(text), subject: subjectIn(text.split('|')[1]) || clean(text.split('|')[1]) });
  let now = { subject: '', grade: '', term: base.term || '', weeks: [], topic: '', ...(named ? classOf(named) : {}) }; // the first page has no such line
  let table = null; // { weeks: it has a Week column, left: where the first column ends, right: where the third starts, bullet }
  let entry = null;
  let heading = false; // the last line was a topic's: the next one may go on with it
  let last = null; // the line before (Filipino's table)
  const finish = () => {
    if (entry) entries.push({ ...entry, text: clean(entry.text).replace(/ ([.,;:)])/g, '$1').replace(/\( /g, '(') });
    entry = null;
    heading = false;
  };
  for (const page of pages) {
    const list = pieces(page.items || []);
    for (const [i, p] of list.entries()) {
      if (PAGE_HEAD.test(p.text)) { now = { ...now, ...classOf(p.text) }; continue; }
      const term = p.text.length < 25 ? periodsIn(p.text) : [];
      if (term.length === 1 && !weeksIn(p.text).length && (!table || p.x > table.left)) { finish(); table = null; now = { ...now, term: term[0], weeks: [], topic: '' }; continue; }
      const next = list[i + 1];
      if (next && ROW_HEAD.test(p.text) && TEXT_HEAD.test(next.text) && Math.abs(next.y - p.y) < 8 && next.x > p.end) { // the heading row
        finish();
        const third = list.slice(i + 2).find((q) => Math.abs(q.y - p.y) < 8 && q.x > next.end);
        if (third && !/^suggested activit/i.test(third.text)) return null;
        // The third column starts left of its centred heading: at its first bullet.
        const right = third ? Math.min(third.x, ...pages.flatMap((g) => g.items || []).filter((t) => BULLET.test(t.str.trim()) && t.x > next.end).map((t) => t.x)) - 2 : Infinity;
        table = { weeks: WEEK_HEAD.test(p.text), left: p.end + 10, right, bullet: 0, headY: p.y };
        now = { ...now, weeks: [], topic: '' };
        last = null;
        continue;
      }
      if (!table || (table.headY !== null && Math.abs(p.y - table.headY) < 2)) continue;
      table.headY = null;
      if (p.x < table.left) {
        if (TABLE_END.test(p.text)) { finish(); table = null; } else if (table.weeks && weeksIn(p.text, true).length) { finish(); now = { ...now, weeks: weeksIn(p.text, true), topic: '' }; } else if (!table.weeks) finish(); // a subdomain's row begins
        continue;
      }
      if (p.x >= table.right) continue;
      const bullet = BULLET.test(p.text);
      const words = p.text.replace(BULLET, '');
      if (table.weeks) {
        if (bullet) table.bullet ||= p.x;
        if (bullet && p.x < table.bullet + 6) { finish(); entry = { ...now, code: '', text: words }; } else if (!bullet && (!table.bullet || p.x < table.bullet - 6)) {
          const topic = heading ? `${now.topic} ${words}` : words;
          finish();
          now = { ...now, topic };
          heading = true;
        } else if (entry) entry.text += ` ${bullet ? '•' : ''}${words}`;
      } else {
        table.bullet ||= p.x; // the competencies' own edge
        // A competency starts at the edge with a capital, after a wide gap, a nested list or a finished sentence.
        const starts = !bullet && p.x < table.bullet + 6 && /^\p{Lu}/u.test(words) && (!entry || !last || Math.abs(last.y - p.y) > 2)
          && (!entry || !last || (last.y - p.y > 18) || last.x > table.bullet + 6 || /[.;]$/.test(entry.text.trim()));
        if (starts) { finish(); entry = { ...now, code: '', text: words }; } else if (entry) entry.text += ` ${bullet ? '•' : ''}${words}`;
        if (!last || Math.abs(last.y - p.y) > 2) last = p; // the line's first word
      }
    }
  }
  finish();
  return entries.length && entries.every((e) => e.term) ? entries.map(({ topic, ...e }) => ({ ...e, subject: e.subject || base.subject || '', grade: e.grade || base.grade || '', ...(topic ? { topic } : {}) })) : null;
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
