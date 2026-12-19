/**
 * registry.js — every tool the planner can choose, in one catalog.
 */

import { TOOLS as BASE_TOOLS } from './tools.js';
import { UNDERSTAND_TOOLS } from './understandTools.js';
import { CALENDAR_TOOLS } from './calendarTools.js';
import { TEST_TOOLS } from './testTools.js';
import { READING_TOOLS } from './readingTools.js';
import { INTERVENTION_TOOLS } from './interventionTools.js';
import { LESSON_PLAN_TOOLS } from './lessonPlanTools.js';
import { INBOX_TOOLS } from './inboxTools.js';
import { ESSAY_TOOLS } from './essayTools.js';

export const TOOLS = { ...BASE_TOOLS, ...UNDERSTAND_TOOLS, ...CALENDAR_TOOLS, ...TEST_TOOLS, ...READING_TOOLS, ...INTERVENTION_TOOLS, ...LESSON_PLAN_TOOLS, ...INBOX_TOOLS, ...ESSAY_TOOLS };
export const TOOL_NAMES = Object.keys(TOOLS);

/** Tool catalog text for the planner prompt. */
const STOP = new Set('this that with from your have make into what when them they then their there these those please about sir maam ma\'am po naman lang yung mga para'.split(' '));
// Teachers' short terms count too (DLL, TOS, SF2, PDF…), not only longer words.
const SHORT_TERMS = /\b(dll|dlp|tos|sf\d{1,2}|pdf|lrn|ppt|pptx|xlsx?|docx?|lms|las|ilaw|mps|wps|rpms)\b/g;
const wordsOf = (text) => {
  const t = String(text || '').toLowerCase();
  return new Set([...(t.match(/[a-z\u00f1]{4,}/g)?.filter((w) => !STOP.has(w)) || []), ...(t.match(SHORT_TERMS) || [])]);
};
/** Cut to about 240 characters at a word, before an unclosed bracket (never "… (e.g. AP"). */
const clip = (s) => {
  if (s.length <= 240) return s;
  let t = s.slice(0, 237).replace(/\s+\S*$/, '');
  if (t.lastIndexOf('(') > t.lastIndexOf(')')) t = t.slice(0, t.lastIndexOf('(')).trimEnd();
  return `${t.replace(/[,;:]$/, '')}…`;
};
/** The description's first full sentence (not cut at "e.g." or "i.e."), at most about 240 characters. */
const firstSentence = (d) => {
  const text = String(d);
  const re = /[.!?](?=\s)/g;
  let m;
  while ((m = re.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 4), m.index + 1).toLowerCase();
    if (m.index < 60 || /(e\.g\.|i\.e\.|etc\.|vs\.|no\.)$/.test(before)) continue;
    return clip(text.slice(0, m.index + 1));
  }
  return clip(text);
};

/**
 * The tools for the planner. With focus (the request and recent chat), the tools it is about keep
 * their whole description and the rest give their first sentence (every tool's args stay whole):
 * the planner reads a third less each time, so it answers sooner. Without focus: all in full.
 */
export function toolCatalog(focus, { full = 10 } = {}) {
  let keep = null;
  if (focus) {
    const words = wordsOf(focus);
    const score = (name) => {
      const own = wordsOf(`${name.replace(/_/g, ' ')} ${TOOLS[name].description}`);
      let n = 0;
      for (const w of words) if (own.has(w)) n += 1;
      return n;
    };
    keep = new Set(TOOL_NAMES.map((n) => [n, score(n)]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).slice(0, full).map(([n]) => n));
  }
  return TOOL_NAMES.map((name) => `- ${name}: ${!keep || keep.has(name) ? TOOLS[name].description : firstSentence(TOOLS[name].description)}\n  args: ${TOOLS[name].args}`).join('\n');
}
