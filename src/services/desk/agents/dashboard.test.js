/** Phase 4: the Teacher Dashboard's numbers, worked out by code. */
import { describe, it, expect } from 'vitest';
import { activityFromSteps, withActivity, agentWeek, classSummary, comingDeadlines, planWaiting, agoText, ACTIVITY_MAX, WEEK_MS } from './dashboard';
import { emptyLog, withTestResult } from './learnerLog';
import { useDeskStore } from '../../../store/deskStore';

const NOW = new Date(2026, 11, 11, 15, 0).getTime(); // Friday, December 11, 2026, 3 PM

describe('the activity log keeps only what an agent did (tool names and times)', () => {
  it('a turn\'s finished agent steps become entries; planning, running and unknown steps do not', () => {
    const steps = [
      { id: 'plan', label: 'Planned 2 task(s)', status: 'done' },
      { id: 't1', tool: 'plan_intervention', label: 'Intervention plan – Grade 7 - Rizal', status: 'done' },
      { id: 't2', tool: 'make_test', label: 'Re-test – Dela Cruz, Juan', status: 'error' },
      { id: 't3', tool: 'sort_inbox', status: 'running' },
      { id: 't4', tool: 'search_files', status: 'done' }, // the assistant's own tool, no agent
    ];
    const entries = activityFromSteps(steps, NOW);
    expect(entries).toEqual([{ at: NOW, tool: 'plan_intervention', ok: true }, { at: NOW, tool: 'make_test', ok: false }]);
    expect(JSON.stringify(entries)).not.toMatch(/Rizal|Dela Cruz/);
  });

  it('the log keeps the newest entries only', () => {
    const log = Array.from({ length: ACTIVITY_MAX }, (_, i) => ({ at: i, tool: 'make_test', ok: true }));
    const next = withActivity(log, [{ at: 9999, tool: 'sort_inbox', ok: true }]);
    expect(next).toHaveLength(ACTIVITY_MAX);
    expect(next[next.length - 1].at).toBe(9999);
    expect(next[0].at).toBe(1);
  });

  it('the store logs a turn and keeps the log across restarts', () => {
    useDeskStore.setState({ agentActivity: [] });
    useDeskStore.getState().logAgentActivity([{ tool: 'read_memo', status: 'done' }]);
    expect(useDeskStore.getState().agentActivity).toMatchObject([{ tool: 'read_memo', ok: true }]);
    expect(useDeskStore.persist.getOptions().partialize(useDeskStore.getState()).agentActivity).toHaveLength(1);
  });

  it('each agent\'s week: jobs, failures and the last job; older jobs do not count', () => {
    const log = [
      { at: NOW - WEEK_MS - 1, tool: 'make_test', ok: true },
      { at: NOW - 3 * 3600000, tool: 'make_test', ok: true },
      { at: NOW - 3600000, tool: 'bubble_quiz', ok: false },
      { at: NOW - 60000, tool: 'sort_inbox', ok: true },
      { at: NOW + 60000, tool: 'read_memo', ok: true }, // finished after the Dashboard opened
    ];
    const week = agentWeek(log, NOW);
    expect(week).toHaveLength(7);
    expect(week.find((w) => w.agent.id === 'test-maker')).toMatchObject({ jobs: 2, failed: 1, lastAt: NOW - 3600000, lastTool: 'bubble_quiz' });
    expect(week.find((w) => w.agent.id === 'doc-processing')).toMatchObject({ jobs: 2, lastTool: 'read_memo' });
    expect(week.find((w) => w.agent.id === 'powerpoint')).toMatchObject({ jobs: 0, lastAt: null });
  });
});

describe('a class on the dashboard', () => {
  it('mastery by skill (weakest first) and the learners below 75%', () => {
    const { log } = withTestResult(emptyLog('Grade 7 - Rizal - Science'), {
      id: 'Q1', title: 'Mixtures', date: '2026-12-01', column: 'Written Work 1',
      skills: ['Identify mixtures', 'Identify mixtures', 'Separate mixtures', 'Separate mixtures'],
      learners: [
        { name: 'Dela Cruz, Juan P.', lrn: '1', correct: [true, true, false, false] },
        { name: 'Santos, Maria L.', lrn: '2', correct: [true, true, true, true] },
      ],
    });
    const c = classSummary(log);
    expect(c).toMatchObject({ className: 'Grade 7 - Rizal - Science', tests: 1, learners: 2, lastTest: '2026-12-01', weakSkills: 1 });
    expect(c.skills.map((s) => [s.skill, s.percent])).toEqual([['Separate mixtures', 50], ['Identify mixtures', 100]]);
    expect(c.help).toMatchObject([{ name: 'Dela Cruz, Juan P.', skills: [{ skill: 'Separate mixtures', percent: 0 }] }]);
  });

  it('an empty log shows nothing, without errors', () => {
    expect(classSummary(emptyLog('X'))).toMatchObject({ tests: 0, skills: [], help: [], lastTest: null });
  });
});

describe('what needs the teacher', () => {
  it('this week\'s calendar entries in the calendar\'s order; a dismissed alarm is still due; later ones left out', () => {
    const events = [
      { id: 'a', title: 'LAC', date: '2026-12-17', time: '13:00' },
      { id: 'b', title: 'Submit SF2', date: '2026-12-11' },
      { id: 'b2', title: 'Parent meeting', date: '2026-12-11', time: '16:00' },
      { id: 'c', title: 'Too late', date: '2026-12-18' },
      { id: 'd', title: 'Past', date: '2026-12-10' },
      { id: 'e', title: 'Alarm dismissed', date: '2026-12-12', time: '08:00', doneAt: 1 },
    ];
    expect(comingDeadlines(events, NOW).map((e) => e.id)).toEqual(['b2', 'b', 'e', 'a']);
  });

  it('a plan in the chat waits for "Proceed" only while it is the latest reply and not decided', () => {
    const plan = { role: 'assistant', id: 'm1', pendingPlan: { tasks: [] } };
    expect(planWaiting([plan])).toBe(plan);
    expect(planWaiting([{ ...plan, planDecision: 'approved' }])).toBeNull();
    expect(planWaiting([plan, { role: 'user' }, { role: 'assistant', id: 'm2' }])).toBeNull();
    expect(planWaiting([plan, { role: 'user' }, { role: 'assistant', id: 'm2', isThinking: true }])).toBe(plan);
    expect(planWaiting([])).toBeNull();
  });

  it('times read like a person says them', () => {
    expect(agoText(NOW - 20000, NOW)).toBe('just now');
    expect(agoText(NOW - 5 * 60000, NOW)).toBe('5 min ago');
    expect(agoText(NOW - 3 * 3600000, NOW)).toBe('3 h ago');
    expect(agoText(NOW - 26 * 3600000, NOW)).toBe('yesterday');
    expect(agoText(NOW - 4 * 86400000, NOW)).toBe('4 days ago');
  });
});
