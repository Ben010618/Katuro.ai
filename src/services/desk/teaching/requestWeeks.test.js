/** The weeks a request names: every wording it must read (a week dropped in silence makes a test with a hole in it). */
import { describe, it, expect } from 'vitest';
import { periodsIn, weeksIn } from './learningAreas.js';
import { readRequest, weeksAsked, weeksLabel, weeksList } from './requestWeeks.js';

const unsure = (t) => readRequest(t).unsure;
const several = (t) => readRequest(t).several;

const TABLE = {
  '1,2,3,4': [
    'Make a 20-item summative test for Science 7 Rizal covering weeks 1 to 4, WW 2', 'weeks 1-4', 'weeks 1 - 4', 'weeks 1–4', 'Week 1 - 4 test', 'week 1 to week 4', 'W1-W4', 'W1 to W4', 'wks. 1-4', 'weeks 1to4',
    'linggo 1 hanggang 4', 'mga linggo 1 hanggang 4', 'linggo 1 hanggang linggo 4', 'ika-1 hanggang ika-4 na linggo', 'unang linggo hanggang ikaapat na linggo', 'ika-1 linggo hanggang ika-4 na linggo', 'unang apat na linggo',
    'Weeks 1, 2, 3 and 4', 'weeks 1, 2, 3, 4', 'weeks 1, 2, 3 and 4 multiple choice', 'mga linggo 1, 2, 3 at 4', 'week 1, week 2, week 3 and week 4', 'the first four weeks', 'the first 4 weeks', '1st to 4th week', 'first week to fourth week', 'from the first up to the fourth week',
    'weeks one to four', 'week one to week four', 'weeks 1 through 4', 'weeks 1 up to 4', 'between weeks 1 and 4', 'from week 1 of Term 1 to week 4 of Term 1', 'Quarter 1 weeks 1 to 4', 'week 1 (June 15) to week 4 (July 6)',
    'weeks 1 to 4 multiple choice, 20 items', 'weeks 1 to 4 true or false', 'weeks 1 to 4 essay test', 'weeks 1 to 4 identification', 'weeks 1 to 4 matching type', 'weeks 1 to 4 bubble sheet', 'weeks 1 to 4 group activity', 'weeks 1 to 4 sections A and B', 'weeks 1 to 4 slides', 'weeks 1 to 4 quiz',
    'weeks 1 to 4, 20 MC', 'weeks 1 to 4, 20 items', 'weeks 1 to 4, 10 multiple choice and 5 essay', 'weeks 1 to 4, 5 true or false', 'weeks 1 to 4 and 5 essay items', 'weeks 1 to 4, 2 sections', 'weeks 1 to 4, 40 learners', 'weeks 1 to 4, 60 minutes',
    'weeks 1 to 4 questions', 'weeks 1 to 4 multiple choice questions', 'Q1W1-4', 'T1W1 to T1W4', 'Term 1 week 1 to Term 1 week 4', 'weeks 1, 2, 3, and 4', 'weeks 1 to 3 and 4 essay', 'weeks 1 to 2, 3 to 4',
  ],
  '1,2': ['weeks 1 and 2', 'weeks 1 + 2', 'weeks 1/2', 'weeks 1 & 2', 'weeks 1, 2 science', 'weeks 1 and 2 slides', 'weeks 1 and 2, 3 essay', 'weeks 1 and 2, 20 items', 'mga linggo 1 at 2 multiple choice', 'Quarter 1 Weeks 1–2, PT 2', 'weeks one and two', 'first two weeks', 'linggo 1 at 2'],
  '3,4': ['week 3 and 4', 'weeks 3 and 4 multiple choice', 'week 3 and 4 slides', 'weeks 3, 4', '3rd and 4th week multiple choice', 'weeks 3 and 4, 15 identification', 'ikatlo at ikaapat na linggo', 'week 3, 4 essay', 'week 3, 4 slides'],
  '2,3': ['weeks 2 and 3 essay', 'ikalawa at ikatlong linggo'],
  '2,3,4': ['week 2 to week 4', 'mga linggo 2, 3, at 4'],
  '1,2,3': ['first week to third week', 'the first 3 weeks', 'weeks 1-3', 'week 1, 2, 3 summative test for Science 7 Rizal', 'week 1, 2 and 3 essay', 'weeks 1, 2 & 3'],
  '1,2,4': ['weeks 1 to 4 except week 3', 'weeks 1 to 4 except 3', 'weeks 1-4, excluding week 3, 20 items', 'linggo 1 hanggang 4 maliban sa linggo 3', 'weeks 1, 2 and 4'],
  '1,4': ['weeks 1 to 4 except weeks 2 and 3', 'weeks 1 and 4'],
  '1,2,3,4,6': ['weeks 1 to 4 and 6', 'weeks 1 to 4, 6'],
  '1,2,3,5,6,7': ['weeks 1 to 3, 5 to 7', 'weeks 1-3, 5-7 test', 'linggo 1 hanggang 3, 5 hanggang 7', 'weeks 1 to 3 and 5 to 7 essay', 'weeks 1 to 3, 5 to 7, 20 items'],
  '1,2,3,5': ['weeks 1 to 3, 5 quiz', 'weeks 1 to 3, 5 summative test', 'weeks 1 to 3 and 5', 'weeks 1 to 3 and 5 multiple choice'],
  '1,2,4,5': ['weeks 1-2, 4-5, WW 2'],
  '1,3,4,5': ['week 1, 3 to 5 quiz', 'week 1 and 3 to 5, 10 items'],
  '1,3': ['week 1 and 3 multiple choice', 'weeks 1 and 3', 'week 1 and 3 quiz', 'week 1, 3'],
  '1,3,5': ['week 1, 3 and 5 essay', 'weeks 1, 3 and 5'],
  '1,2,5,6,7': ['weeks 1 to 2 and weeks 5 to 7'],
  '3,5': ['week 3 & week 5', 'weeks 3 and 5 multiple choice'],
  3: [
    'week 3', 'week three', 'W3', 'Week 3, 20 items', 'week 3, 20-item quiz', 'week 3 and 20 multiple choice', 'week 3 and 5 essay', 'week 3, 7 Rizal', 'week 3, 4 choices', 'week 3, 5 slides', 'week 3 and 2 quizzes of 10 items', 'week 3 and one essay', 'Week 3 at 7:30', 'week 3 10 items',
    'ikatlong linggo', 'ika-3 linggo', 'linggong 3', '3rd week', 'Term 1 Week 3', '1st quarter, week 3', 'week 3, June 29 to July 3', 'week 3 June 29', 'week 3 to show my class', 'week 3 (20 items)', 'week 3 may include heat',
    'Q1W3', 'week 3 plus 5 bonus items', 'week 3 to 5 students', 'week 3, 10 item quiz', 'week 3 - 20 items', 'week 3 - Mixtures', 'week 3 to 7-Rizal', 'week 3 to check my class',
  ],
  2: ['week 2-Cells', 'Term 1 week 2, record it in Term 2'],
  5: ['week 5 until Friday', 'week 5 hanggang Biyernes'],
  10: ['week 10, 10 items'],
  '': ['sa linggo, WW 2', 'week 13-17 July', 'week of July 13-17', 'week 13 to 17 July', 'this week', 'next 2 weeks', 'ww 2', 'week 20', '20 items, 4 choices', ''],
};
const CASES = Object.entries(TABLE).flatMap(([weeks, all]) => all.map((t) => [t, weeks]));

describe('the weeks of a request', () => {
  it.each(CASES)('%s → %s', (text, weeks) => expect(weeksAsked(text).join()).toBe(weeks));
  it('the same inside a whole sentence', () => {
    for (const [t, weeks] of CASES) if (weeks && !/^Make|^from/.test(t)) expect(weeksAsked(`Make a test for Science 7 Rizal on ${t}.`).join(), t).toBe(weeks);
  });
  it('a very long text is read quickly', () => {
    const t0 = performance.now();
    for (const x of ['weeks 1, ', 'first week to ', '1st and ', 'week 1 to ']) readRequest(x.repeat(6000));
    expect(performance.now() - t0).toBeLessThan(3000); // about 100 ms here; was 30 s
  });
  it('in words', () => expect([[1, 2, 3, 4], [1, 3], [5], []].map(weeksLabel)).toEqual(['Weeks 1 to 4', 'Weeks 1 and 3', 'Week 5', '']));
  it('as a list', () => expect([[1, 2, 3], [4], []].map(weeksList)).toEqual(['1, 2 and 3', '4', '']));
});

// One number may be a week or how many: it is not used, and the teacher is told what was.
const AMBIGUOUS = ['weeks 1 to 4, 5 true or false', 'weeks 1 and 2, 3 essay', 'week 3 and 5 essay', 'week 3, 7 Rizal', 'week 3, 5 slides', 'week 3 to 5 students', 'week 3 to 7-Rizal', 'week 20'];

describe('the same reading tells when it is not sure', () => {
  it.each([...AMBIGUOUS, 'weeks I to IV', 'week 1 to IV', 'weeks uno to kwatro', 'week 1 to kwatro', 'from week 1 onwards', 'all the weeks so far', 'the last 2 weeks', 'weeks 1 to 20', 'week 1 on atoms to week 4 on salt', 'weeks 3'])('not sure: %s', (t) => expect(unsure(t)).toBe(true));
  it('sure of every other wording of the table, and of what is not about weeks', () => {
    for (const [t] of CASES) if (!AMBIGUOUS.includes(t)) expect(unsure(t), t).toBe(false);
    for (const x of ['show', 'check', 'present', 'prepare', 'review', 'answer', 'assess', 'help my learners']) expect(unsure(`week 3 to ${x}`), x).toBe(false);
    for (const t of ['slides I need in two weeks', 'the quiz to give', 'a test on atoms, 20 items']) expect(unsure(t), t).toBe(false);
  });
});

describe('the terms of a request', () => {
  it('more than one is told apart', () => {
    for (const t of ['Term 1 week 3 to Term 2 week 2', 'week 3 of Term 1 to week 2 of Term 2', 'Q1W3 to Q2W2', 'Terms 1 and 2', 'Term 1 and 2 test', 'Term 1 to Term 2', '1st and 2nd quarter', 'first quarter to second quarter', 'unang markahan hanggang ikalawang markahan']) expect(several(t), t).toBe(true);
    for (const t of ['Term 1 week 3 to week 4', 'Term 1 weeks 1 and 2', 'Quarter 1, Term 1', 'Term 1, 20 items', 'WW 1 and WW 2', 'Term 1 - 2 quizzes', 'Term 1 week 2, record it in Term 2', 'T1W1 to T1W4']) expect(several(t), t).toBe(false);
  });
  it('the weeks have their own term', () => {
    for (const t of ['Q1W3', 'Quarter 1 Week 3', 'week 3 of Quarter 1', '1st quarter, week 3', 'For Quarter 2 grades: week 3 of Quarter 1']) expect(readRequest(t).terms, t).toEqual(['Quarter 1']);
    expect([periodsIn('Science Q1W3'), weeksIn('Science Q1W3'), periodsIn('T2W1')]).toEqual([['Quarter 1'], [3], ['Term 2']]);
  });
});

it('weeksIn reads a list of more than two weeks', () => {
  expect([weeksIn('Weeks 5, 6 and 7'), weeksIn('Weeks 1-2, 4, 5'), weeksIn('Week 3, 4 days'), weeksIn('Weeks 1, 2, and 3')]).toEqual([[5, 6, 7], [1, 2, 4, 5], [3], [1, 2, 3]]);
});
