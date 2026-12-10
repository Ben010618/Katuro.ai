/**
 * inboxTools.js — the Doc Processing Head's front door.
 *
 *   "Sort my Inbox"         → sort_inbox: what each file in Inbox/ is (by code, from its name and the
 *                             start of its text), where it belongs, and which teammate takes it next.
 *                             Nothing moves yet.
 *   "Move them"             → move_inbox_files: always asked first; moves the files the sort found a
 *                             place for. Never overwrites ("name (2).ext"); unknown files stay.
 *   "Read the deadlines in this memo" → read_memo: the dates in a DepEd memo (Word, PDF, photo)
 *                             proposed as calendar entries. Nothing is added yet.
 *   "Add them"              → add_memo_dates: the proposed dates go to the calendar.
 */

import { classify } from './organizeFolder.js';
import { needsInfo } from './tools.js';
import { GROUNDING_RULES } from './grounding.js';
import { CALENDAR_TOOLS, dayLabel } from './calendarTools.js';
import { agentById, agentName } from '../agents/roster.js';
import { isoDay } from '../teaching/teachingDay.js';

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const fileName = (p) => String(p).split('/').pop();
export const INBOX = 'Inbox';
export const PAPERS_DIR = 'Records/School Papers';
const MAX_FILES = 40;

/** Where each kind of paper goes, and the teammate who takes it from there. */
const ROUTES = [
  { kinds: ['Memo'], folder: PAPERS_DIR, agent: 'doc-processing', next: (n) => `"Read the deadlines in ${n}"` },
  { kinds: ['Letter', 'Certificate', 'IPCRF', 'Report'], folder: PAPERS_DIR, agent: 'doc-processing', next: (n) => `"Put ${n} in DepEd format" or "Sign ${n}"` },
  { kinds: ['Masterlist'], folder: 'Records', agent: 'test-maker', next: () => '"Make a test with bubble sheets for this class"' },
  { kinds: ['Class Record', 'Grades', 'Report Card'], folder: 'Records', agent: 'test-encoder', next: () => '"Record the test scores in it"' },
  { kinds: ['Attendance'], folder: 'Records', agent: 'intervention', next: (n) => `"Check the attendance in ${n}"` },
  { kinds: ['DLL', 'Lesson Plan'], folder: 'Lessons', agent: 'powerpoint', next: (n) => `"Make slides from ${n}"` },
  { kinds: ['Slides', 'Worksheet', 'TOS', 'Summative Test', 'Quiz'], folder: 'Lessons', agent: 'test-maker', next: (n) => `"Make a quiz from ${n}"` },
];

/** A file's place: { kind, folder, agent, next } or null (KaTuro cannot tell; it stays in the Inbox). */
export function routeFor(info, path) {
  const kind = info?.form && /^SF\s*2$/i.test(info.form) ? 'Attendance' : info?.kind;
  const route = ROUTES.find((r) => r.kinds.includes(kind));
  if (!route) return null;
  return { kind, folder: route.folder, agent: route.agent, next: route.next(fileName(path)) };
}

/** The teacher's files directly in the Inbox (KaTuro's own data, Office lock files and half-written files left out). */
export function inboxFiles(paths) {
  const dir = `${INBOX.toLowerCase()}/`;
  return paths.filter((p) => {
    const low = String(p).toLowerCase();
    if (!low.startsWith(dir) || low.slice(dir.length).includes('/')) return false;
    const name = fileName(p);
    return !/^(~\$|\.)/.test(name) && !/\.katuro-tmp$/i.test(name) && !/^katuro .*\.json$/i.test(name);
  });
}

/** Each Inbox file with its place (by code; the start of a readable file's text helps when its name says nothing). */
export async function sortPlan(ctx, report = () => {}) {
  const files = inboxFiles(ctx.allFiles().map((f) => f.path));
  if (!files.length) throw needsInfo('Your Inbox is empty. Files you send from the KaTuro App or drop in the Inbox folder show up there.');
  const moves = [];
  const unknown = [];
  for (const [i, path] of files.slice(0, MAX_FILES).entries()) {
    if (i % 5 === 0) report(`Looking at ${i + 1} of ${Math.min(files.length, MAX_FILES)} files…`);
    let info = classify(path);
    if (!info.kind) {
      try {
        const parsed = await ctx.readParsed(path, { full: false });
        info = classify(path, parsed?.text || '');
      } catch { /* unreadable: its name decides */ }
    }
    const route = routeFor(info, path);
    if (route) moves.push({ path, ...route });
    else unknown.push(path);
  }
  return { moves, unknown, more: Math.max(0, files.length - MAX_FILES) };
}

const teammate = (id) => agentName(agentById(id));

// ── Memo dates ───────────────────────────────────────────
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** Each month as memos write it: full, short ("Sept."), and in Filipino ("Setyembre"; "Set.", "Ago.", "Dis." only with their dot: they are also words). */
const MONTH_WORDS = [
  ['enero'], ['pebrero', 'peb'], ['marso'], ['abril'], ['mayo'], ['hunyo'], ['hulyo'], ['agosto', 'ago\\.'], ['sept', 'setyembre', 'set\\.'], ['oktubre', 'okt'], ['nobyembre', 'nob'], ['disyembre', 'dis\\.'],
].map((fil, i) => [...new Set([MONTHS[i], MONTHS[i].slice(0, 3), ...fil])].sort((a, b) => b.length - a.length));
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** True when the memo's own text has this day: its month (name or short name) near the day number, or a numeric date. */
export function dateInText(iso, text) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = String(text).toLowerCase();
  const name = `(?:${MONTH_WORDS[m - 1].join('|')})\\.?`;
  const day = `0?${d}(?:st|nd|rd|th)?`;
  const near = new RegExp(`\\b${name}\\s*(?:\\d{1,2}\\s*(?:-|–|to|and|,)\\s*)*${day}(?!\\d)|\\b${day}\\s*(?:-|–|to|and|,|of|ng)?\\s*(?:\\d{1,2}\\s*)?${name}\\b`, 'i');
  const numeric = new RegExp(`\\b0?${m}[/.-]${day}[/.-](?:${y}|${String(y).slice(2)})\\b|\\b${y}-0?${m}-${day}\\b`);
  return near.test(t) || numeric.test(t);
}

/**
 * The AI's dates, checked by code: real coming days that the memo's text has, short titles,
 * 24-hour times, no repeats. → [{ title, date, time }]
 */
export function cleanMemoEvents(raw, { text, today = isoDay() } = {}) {
  const out = [];
  const seen = new Set();
  for (const e of Array.isArray(raw?.events) ? raw.events : []) {
    const title = clean(e?.title).slice(0, 120);
    const date = clean(e?.date);
    const time = HHMM.test(clean(e?.time)) ? clean(e.time) : '';
    if (!title || !ISO.test(date) || date < today) continue;
    const [y, m, d] = date.split('-').map(Number);
    const real = new Date(y, m - 1, d);
    if (real.getMonth() !== m - 1 || real.getDate() !== d) continue;
    if (!dateInText(date, text)) continue;
    const key = `${date}|${time}|${title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title, date, time });
  }
  return out.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(0, 12);
}

/** The memo's words: its text, or (a photo or a scan) read on this computer. */
async function memoText(path, ctx, report) {
  const parsed = await ctx.readParsed(path);
  if (clean(parsed?.text).length > 40 && !parsed.needsVision) return parsed.text;
  const O = await import('../readers/ocr.js');
  if (!O.ocrAvailable()) throw needsInfo(`${fileName(path)} is a photo or a scan; its words can be read in the KaTuroDesk app.`);
  report(`Reading the words in ${fileName(path)} on this computer…`);
  const r = await O.deskOcr().readFile({ key: `memo|${path}`, kind: parsed?.kind === 'pdf' ? 'pdf' : 'image', getBytes: () => ctx.readBytes(path) });
  return (r.pages || []).map((p) => p.text).join('\n');
}

/** The memo the teacher means: the path given, or the only memo in the Inbox and School Papers. */
function chooseMemo(path, ctx) {
  if (clean(path)) return clean(path);
  const paths = ctx.allFiles().map((f) => f.path);
  const memos = [...inboxFiles(paths), ...paths.filter((p) => p.toLowerCase().startsWith(`${PAPERS_DIR.toLowerCase()}/`))]
    .filter((p) => classify(p).kind === 'Memo');
  if (memos.length === 1) return memos[0];
  if (!memos.length) throw needsInfo('Which memo should I read? Attach it, or put it in your Inbox.');
  throw needsInfo(`Which memo? ${memos.slice(0, 6).map(fileName).join('; ')}.`);
}

// What read_memo found, for add_memo_dates when the teacher says yes (this session only).
const proposals = new Map();
const memoKey = (path) => clean(path).toLowerCase();
const PROPOSAL_TTL_MS = 2 * 60 * 60 * 1000;

async function memoEvents(path, ctx, report) {
  const text = (await memoText(path, ctx, report)).slice(0, 14000);
  if (clean(text).length < 20) throw new Error(`I could not read the words in ${fileName(path)}.`);
  report('Finding the dates and deadlines…');
  const today = isoDay();
  const raw = await ctx.llm({
    system: `You are KaTuro, helping a DepEd (Philippines) teacher. ${GROUNDING_RULES}`,
    prompt: [
      `Today is ${today}. Below is a school memo. List each date the teacher must act on or attend: deadlines, submissions, meetings, trainings, activities, events.`,
      'Use ONLY dates written in the memo. A date range is its first day (say the range in the title). Skip the memo\'s own issue date and dates already past.',
      'Return ONLY JSON: {"events": [{"title": what happens, short (e.g. "Submit SF2 - Division memo 123"), "date": "YYYY-MM-DD", "time"?: "HH:MM" 24-hour only if the memo gives a time}]}.',
      '',
      ctx.masker.mask(text),
    ].join('\n'),
    json: true,
    maxTokens: 1500,
  });
  const events = cleanMemoEvents(JSON.parse(ctx.masker.unmask(JSON.stringify(raw ?? {}))), { text, today });
  proposals.set(memoKey(path), { at: Date.now(), events });
  return events;
}

const whenOf = (e, today) => `${dayLabel(e.date, today)}${e.time ? ` at ${e.time}` : ''}`;

/** read_memo's answer: the numbered list, and nothing added until the teacher says yes. */
function memoList(memo, events, lead = '') {
  const today = isoDay();
  if (!events.length) return { summary: `No coming dates found in ${fileName(memo)}.`, reply: `${lead}I found no coming dates or deadlines in ${fileName(memo)}.` };
  return {
    summary: `${events.length} date(s) in ${fileName(memo)}.`,
    reply: `${lead}The dates in ${fileName(memo)}:\n${events.map((e, i) => `${i + 1}. ${e.title}: ${whenOf(e, today)}`).join('\n')}\n\nShall I add ${events.length === 1 ? 'it' : 'them'} to your calendar? Say "add them" (or "add 1 and 3").`,
    data: { path: memo, events },
  };
}

export const INBOX_TOOLS = {
  sort_inbox: {
    label: 'Sort my Inbox',
    description: "The Doc Processing Head: look at the files in the Inbox folder (files sent from the KaTuro App or dropped there) and say what each one is, where it belongs (Records, Lessons, Records/School Papers) and which teammate takes it next. It moves NOTHING: the teacher then says \"move them\" (move_inbox_files). Use for \"sort / check / what's in my Inbox\", \"file my new papers\".",
    args: '{}',
    async run(_args, ctx, report) {
      report('Looking at your Inbox…');
      const { moves, unknown, more } = await sortPlan(ctx, report);
      const lines = moves.map((m) => `- **${fileName(m.path)}** (${m.kind}) → ${m.folder}. Next: ${teammate(m.agent)}, ${m.next}`);
      const stay = unknown.length ? `\n\nI could not tell what ${unknown.length === 1 ? 'this one is' : 'these are'}, so ${unknown.length === 1 ? 'it stays' : 'they stay'} in the Inbox: ${unknown.map(fileName).join('; ')}.` : '';
      const extra = more ? `\n\n${more} more file${more === 1 ? '' : 's'} wait${more === 1 ? 's' : ''} for the next sort.` : '';
      const ask = moves.length ? `\n\nSay "move them" and I will move ${moves.length === 1 ? 'it' : `these ${moves.length}`} (I ask once more first; nothing is overwritten).` : '';
      return {
        summary: `${moves.length} of ${moves.length + unknown.length} Inbox file(s) have a place.`,
        reply: `${moves.length ? `Here is where your Inbox files go:\n${lines.join('\n')}` : 'I could not tell where any of your Inbox files belong.'}${stay}${extra}${ask}`,
        data: { moves, unknown },
      };
    },
  },

  move_inbox_files: {
    label: 'Move my Inbox files',
    description: 'Move the Inbox files sort_inbox found a place for into those folders. Only after the teacher saw sort_inbox\'s list and said to move them ("move them", "yes, file them"). paths = only these Inbox files (when the teacher picked some). Never overwrites; files KaTuro could not place stay in the Inbox.',
    args: '{ "paths"?: string[] }',
    async run({ paths = [] } = {}, ctx, report) {
      if (typeof ctx.moveFile !== 'function') throw new Error('Moving files works in the KaTuroDesk app.');
      const { moves } = await sortPlan(ctx, report);
      const picked = (Array.isArray(paths) ? paths : []).map((p) => clean(p).toLowerCase()).filter(Boolean);
      const chosen = picked.length ? moves.filter((m) => picked.some((p) => m.path.toLowerCase() === p || fileName(m.path).toLowerCase() === p)) : moves;
      if (!chosen.length) throw needsInfo(picked.length ? 'Those files are not in the Inbox list I can place. Say "sort my Inbox" to see it again.' : 'There is nothing in the Inbox I can place. Say "sort my Inbox" to see what is there.');
      const done = [];
      const failed = [];
      for (const m of chosen) {
        report(`Moving ${fileName(m.path)}…`);
        try {
          done.push({ ...m, to: await ctx.moveFile(m.path, m.folder) });
        } catch (err) {
          failed.push(`${fileName(m.path)}: ${err?.message || err}`);
        }
      }
      const lines = done.map((m) => `- ${fileName(m.path)} → ${m.to}. Next: ${teammate(m.agent)}, ${m.next}`);
      return {
        summary: `Moved ${done.length} file(s)${failed.length ? `; ${failed.length} not moved` : ''}.`,
        reply: [done.length ? `Moved:\n${lines.join('\n')}` : '', failed.length ? `Not moved:\n${failed.map((f) => `- ${f}`).join('\n')}` : ''].filter(Boolean).join('\n\n'),
        data: { moved: done.map((m) => ({ from: m.path, to: m.to })), failed },
      };
    },
  },

  read_memo: {
    label: 'Read memo deadlines',
    description: "The Doc Processing Head: read a DepEd / school memo (Word, PDF, photo or scan) and list its dates and deadlines (submissions, meetings, trainings, events) as calendar entries to add. It adds NOTHING: the teacher then says \"add them\" (add_memo_dates). path = the memo (leave out when there is one memo in the Inbox). Use for \"what are the deadlines in this memo\", \"put the memo's dates in my calendar\".",
    args: '{ "path"?: string }',
    async run({ path = '' } = {}, ctx, report) {
      const memo = chooseMemo(path, ctx);
      report(`Reading ${fileName(memo)}…`);
      ctx.memory?.set(`memo-shown:${memoKey(memo)}`, true);
      return memoList(memo, await memoEvents(memo, ctx, report));
    },
  },

  add_memo_dates: {
    label: 'Add memo dates to my calendar',
    description: 'Add the dates read_memo listed to the teacher\'s calendar. Only after the teacher saw read_memo\'s list and said yes ("add them", "add 1 and 3"). path = that memo; numbers = the list numbers the teacher picked (leave out for all).',
    args: '{ "path"?: string, "numbers"?: number[] }',
    async run({ path = '', numbers = [] } = {}, ctx, report) {
      const memo = chooseMemo(path, ctx);
      const kept = proposals.get(memoKey(memo));
      // Only the list the teacher saw is added. Gone (an old list, KaTuroDesk restarted)? Read it again and ask again.
      // A list read in this same turn has not been seen yet either.
      if (!kept || Date.now() - kept.at >= PROPOSAL_TTL_MS || ctx.memory?.has(`memo-shown:${memoKey(memo)}`)) return memoList(memo, await memoEvents(memo, ctx, report), 'I read the memo again, so check the list before I add anything. ');
      const { events } = kept;
      const want = (Array.isArray(numbers) ? numbers : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= events.length);
      const chosen = want.length ? [...new Set(want)].map((n) => events[n - 1]) : events;
      if (!chosen.length) throw needsInfo(`I found no coming dates in ${fileName(memo)} to add.`);
      const replies = [];
      for (const e of chosen) {
        try {
          const r = await CALENDAR_TOOLS.add_calendar_event.run({ title: e.title, date: e.date, time: e.time, note: `From ${fileName(memo)}` });
          replies.push(`- ${r.reply}`);
        } catch (err) {
          replies.push(`- ${e.title}: ${err?.message || err}`);
        }
      }
      return { summary: `${chosen.length} memo date(s) handled.`, reply: replies.join('\n') };
    },
  },
};
