/**
 * dashboard.js — what the Teacher Dashboard shows, worked out by code (no AI, nothing sent anywhere):
 *   - what needs the teacher: new files in 1. Learning Materials, approvals waiting, learners who need help, coming deadlines;
 *   - per class: mastery by skill and the learners below 75% on a skill (from the learner logs);
 *   - what each agent did: the jobs of the last 7 days, from the activity log (tool names and
 *     times only: no file names, no learner names).
 */

import { AGENTS, agentOfTool } from './roster.js';
import { classMastery, needsHelp, MASTERY_THRESHOLD } from './learnerLog.js';
import { isoDay, addDays } from '../../../utils/dates.js';
import { eventsOn } from '../../../pages/desk/calendar/reminders.js';

export const ACTIVITY_MAX = 300;
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** A finished turn's steps → activity entries: { at, tool, ok } for each step an agent did. */
export function activityFromSteps(steps = [], at = Date.now()) {
  return (Array.isArray(steps) ? steps : [])
    .filter((s) => s && typeof s.tool === 'string' && agentOfTool(s.tool) && (s.status === 'done' || s.status === 'error'))
    .map((s) => ({ at, tool: s.tool, ok: s.status === 'done' }));
}

/** The log with new entries, newest last, at most ACTIVITY_MAX. */
export const withActivity = (log = [], entries = []) => [...(Array.isArray(log) ? log : []), ...entries].slice(-ACTIVITY_MAX);

/**
 * Each agent's last 7 days. → [{ agent, jobs, failed, lastAt, lastTool }] in the roster's order.
 */
export function agentWeek(log = [], now = Date.now()) {
  const since = now - WEEK_MS;
  return AGENTS.map((agent) => {
    // No upper bound: a job that finishes while the Dashboard is open counts at once.
    const mine = log.filter((e) => e && e.at >= since && agentOfTool(e.tool)?.id === agent.id);
    const last = mine.reduce((a, e) => (!a || e.at > a.at ? e : a), null);
    return { agent, jobs: mine.length, failed: mine.filter((e) => !e.ok).length, lastAt: last?.at ?? null, lastTool: last?.tool ?? null };
  });
}

/** One class's picture from its learner log. */
export function classSummary(log, threshold = MASTERY_THRESHOLD) {
  const tests = Array.isArray(log?.tests) ? log.tests : [];
  const dates = tests.map((t) => t.date).filter(Boolean).sort();
  const skills = classMastery(log).sort((a, b) => a.percent - b.percent || a.skill.localeCompare(b.skill));
  const help = needsHelp(log, { threshold }); // most weak skills first
  return {
    className: log?.className || '',
    tests: tests.length,
    learners: Object.keys(log?.learners || {}).length,
    lastTest: dates[dates.length - 1] || null,
    skills,
    help,
    weakSkills: skills.filter((s) => s.percent < threshold).length,
  };
}

/**
 * The teacher's own calendar entries in the next 7 days (today included), in the calendar's order.
 * A dismissed alarm (doneAt) does not end the entry: it is still due.
 */
export function comingDeadlines(events = [], now = Date.now()) {
  const today = isoDay(now);
  const list = Array.isArray(events) ? events.filter(Boolean) : [];
  return Array.from({ length: 7 }, (_, i) => eventsOn(list, addDays(today, i))).flat();
}

/** The chat's plan waiting for "Proceed": only in the newest reply (an older plan lapses), or null. */
export function planWaiting(messages = []) {
  const last = [...(messages || [])].reverse().find((m) => m.role === 'assistant' && !m.isThinking);
  return last?.pendingPlan && !last.planDecision ? last : null;
}

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago". */
export function agoText(at, now = Date.now()) {
  const min = Math.floor((now - at) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`;
  const days = Math.round((new Date(isoDay(now)) - new Date(isoDay(at))) / 86400000);
  return days <= 1 ? 'yesterday' : `${days} days ago`;
}
