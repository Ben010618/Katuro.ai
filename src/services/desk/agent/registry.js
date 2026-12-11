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
export function toolCatalog() {
  return TOOL_NAMES.map((name) => `- ${name}: ${TOOLS[name].description}\n  args: ${TOOLS[name].args}`).join('\n');
}
