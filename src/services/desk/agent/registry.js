/**
 * registry.js — every tool the planner can choose, in one catalog.
 */

import { TOOLS as BASE_TOOLS } from './tools.js';
import { UNDERSTAND_TOOLS } from './understandTools.js';
import { CALENDAR_TOOLS } from './calendarTools.js';
import { TEST_TOOLS } from './testTools.js';
import { READING_TOOLS } from './readingTools.js';
import { INTERVENTION_TOOLS } from './interventionTools.js';
import { INBOX_TOOLS } from './inboxTools.js';
import { ESSAY_TOOLS } from './essayTools.js';

export const TOOLS = { ...BASE_TOOLS, ...UNDERSTAND_TOOLS, ...CALENDAR_TOOLS, ...TEST_TOOLS, ...READING_TOOLS, ...INTERVENTION_TOOLS, ...INBOX_TOOLS, ...ESSAY_TOOLS };
export const TOOL_NAMES = Object.keys(TOOLS);

/** Tool catalog text for the planner prompt. */
const STOP = new Set('this that with from your have make into what when them they then their there these those please about sir maam ma\'am po naman lang yung mga para'.split(' '));
const wordsOf = (text) => new Set(String(text || '').toLowerCase().match(/[a-z\u00f1]{4,}/g)?.filter((w) => !STOP.has(w)) || []);
const firstSentence = (d) => {
  const s = String(d).split(/(?<=[.!?])\s/)[0];
  return s.length > 220 ? `${s.slice(0, 217)}…` : s;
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
