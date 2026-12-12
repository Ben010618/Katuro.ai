import { describe, it, expect, vi } from 'vitest';
import { checkRoutine, cleanRoutine, describeRoutine, exportRoutineText, importRoutineText } from './routine.js';
import { advanceRun, createRun, decideRun, runSummary } from './runRoutine.js';
import { cleanCondition, conditionMet, learnersBelow, suggestConditions } from './conditions.js';

/** A row of cards; `when` = { index: condition } on the wire INTO that card. */
function chain(items, when = {}) {
  const cards = items.map(([type, settings = {}], i) => ({ id: `c${i}`, type, settings }));
  const wires = cards.slice(1).map((c, i) => ({ from: cards[i].id, to: c.id, ...(when[i + 1] ? { when: when[i + 1] } : {}) }));
  return cleanRoutine({ id: 'r1', name: 'Wired', enabled: true, cards, wires }).routine;
}
const REC = 'Records/Grade 7 - Rizal - Science.xlsx';
const fake = (summaries = {}) => {
  const calls = [];
  return {
    calls,
    deps: {
      now: () => new Date(2026, 11, 14, 7).getTime(), // a Monday
      fileExists: () => true,
      folderFiles: (f) => [`${f}/1.jpg`, `${f}/2.jpg`],
      notify: vi.fn(),
      runTasks: vi.fn(async (tasks) => {
        calls.push(tasks[0].tool);
        return { status: 'done', summary: summaries[tasks[0].tool] || `${tasks[0].tool} ok`, files: [`Out/${tasks[0].tool}.docx`] };
      }),
    },
  };
};

describe('KaturoBot Automation: conditions on wires', () => {
  it('reads how many learners a result says are below 75% (and "none" as 0)', () => {
    expect(learnersBelow('MPS 68% (Moving Towards Mastery); 4 least mastered item(s) out of 20; 7 learner(s) below 75%')).toBe(7);
    expect(learnersBelow('3 learners in Grade 7 - Rizal - Science need help, below 75% on: Mixtures')).toBe(3);
    expect(learnersBelow('Good news: no learner in Grade 7 - Rizal is below 75% on a skill (2 tests).')).toBe(0);
    expect(learnersBelow('MPS 90%; 0 learner(s) below 75%')).toBe(0);
  });

  it('suggests what fits the two robots, best first', () => {
    expect(suggestConditions('do.intervention', 'do.test')[0]).toMatchObject({ cond: { kind: 'someoneBelow' }, why: { en: expect.stringMatching(/re-test only when/) } });
    expect(suggestConditions('do.checkPapers', 'ask.approve')[0].cond).toEqual({ kind: 'allClear' });
    expect(suggestConditions('when.newFiles', 'do.checkPapers')[0].cond).toEqual({ kind: 'minFiles', min: 5 });
    expect(suggestConditions('do.dll', 'do.slides')[0].cond).toEqual({ kind: 'days', days: [1] });
    // A card that cannot tell who is below 75% never gets that suggestion.
    expect(suggestConditions('do.toPdf', 'save.notify').map((s) => s.cond.kind)).not.toContain('someoneBelow');
  });

  it('conditions are plain data: cleaned, kept in a shared file, and unknown ones dropped', () => {
    expect(cleanCondition({ kind: 'minFiles', min: '900' })).toEqual({ kind: 'minFiles', min: 200 });
    expect(cleanCondition({ kind: 'days', days: [1, 1, 9, 'x'] })).toEqual({ kind: 'days', days: [1] });
    expect(cleanCondition({ kind: 'runCode', code: 'alert(1)' })).toBeNull();
    const r = chain([['when.manual'], ['do.intervention', { recordPath: REC }], ['do.test', { recordPath: REC, column: 'WW4', topic: 'Mixtures' }]], { 2: { kind: 'someoneBelow', extra: 'x' } });
    expect(r.wires[1]).toEqual({ from: 'c1', to: 'c2', when: { kind: 'someoneBelow' } });
    expect(importRoutineText(exportRoutineText(r)).routine.wires[1].when).toEqual({ kind: 'someoneBelow' });
    expect(describeRoutine(r)).toBe('When I press Play → Plan the intervention → (if someone below 75%) Make a test');
  });

  it('the board says when a condition cannot work on its wire', () => {
    const r = chain([['when.manual'], ['do.dll', { subject: 'Science', gradeLevel: 'Grade 7', topic: 'Mixtures' }], ['do.slides']], { 2: { kind: 'someoneBelow' } });
    expect(checkRoutine(r).map((p) => p.text).join(' ')).toMatch(/"Make slides": the condition on its wire: "Write a Daily Lesson Log" cannot tell/);
    const words = chain([['when.manual'], ['do.dll', { subject: 'S', gradeLevel: 'G', topic: 'T' }], ['do.slides']], { 2: { kind: 'mentions', text: '' } });
    expect(checkRoutine(words).map((p) => p.text).join(' ')).toMatch(/type the words to look for/);
  });

  it('a re-test only when someone needs it: none below → "not needed", not an error', async () => {
    const r = chain([['when.manual'], ['do.intervention', { recordPath: REC }], ['do.test', { recordPath: REC, column: 'WW4', topic: 'Mixtures' }], ['save.notify']], { 2: { kind: 'someoneBelow' } });
    const good = fake({ plan_intervention: 'Good news: no learner in Grade 7 - Rizal - Science is below 75% on a skill.' });
    const run = await advanceRun(createRun(r), good.deps);
    expect(good.calls).toEqual(['plan_intervention']);
    expect(run.status).toBe('done');
    expect(run.steps.c2).toMatchObject({ status: 'skipped', notNeeded: true });
    expect(run.steps.c3).toMatchObject({ status: 'skipped', notNeeded: true });
    expect(runSummary(run)).toMatch(/2 step\(s\) not needed/);
    const help = fake({ plan_intervention: '4 learners in Grade 7 - Rizal - Science need help, below 75% on: Mixtures.' });
    const run2 = await advanceRun(createRun(r), help.deps);
    expect(help.calls).toEqual(['plan_intervention', 'make_test']);
    expect(run2.status).toBe('done');
  });

  it('through "Ask me first" the condition looks at the working card before it', async () => {
    const r = chain([
      ['when.manual'], ['get.folder', { folder: 'Inbox/Scans' }], ['do.checkPapers', { answerKeyPath: 'Lessons/Key.docx' }],
      ['ask.approve'], ['do.typeScores', { targetPath: REC, targetColumn: 'WW3' }],
    ], { 4: { kind: 'allClear' } });
    expect(checkRoutine(r)).toEqual([]);
    const unclear = fake({ check_answer_sheets: 'Checked 30 of 30 answer sheet(s): average 15/20. 2 sheet(s) need a quick look (see "Please check").', encode_scores: '30 score(s) typed' });
    const waiting = await advanceRun(createRun(r), unclear.deps);
    const run = await advanceRun(decideRun(waiting, true), unclear.deps);
    expect(unclear.calls).toEqual(['check_answer_sheets']);
    expect(run.steps.c4).toMatchObject({ status: 'skipped', notNeeded: true });
  });

  it('days and files conditions', () => {
    const monday = new Date(2026, 11, 14, 7).getTime();
    expect(conditionMet({ kind: 'days', days: [1] }, { now: monday })).toBe(true);
    expect(conditionMet({ kind: 'days', days: [5] }, { now: monday })).toBe(false);
    expect(conditionMet({ kind: 'minFiles', min: 3 }, { output: { paths: ['a', 'b'] } })).toBe(false);
    expect(conditionMet({ kind: 'minFiles', min: 2 }, { output: { paths: ['a', 'b'] } })).toBe(true);
    expect(conditionMet({ kind: 'mentions', text: 'BELOW 75' }, { step: { summary: '7 learner(s) below 75%' } })).toBe(true);
  });
});
