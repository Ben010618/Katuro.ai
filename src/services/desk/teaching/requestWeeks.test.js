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
  '3,4': ['week 3 and 4', 'weeks 3 and 4 multiple choice', 'week 3 and 4 slides', 'weeks 3, 4', '3rd and 4th week multiple choice', 'weeks 3 and 4, 15 identification', 'ikatlo at ikaapat na linggo'],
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
    'Q1W3', 'week 3 plus 5 bonus items', 'week 3 to 5 students', 'week 3, 10 item quiz', 'week 3 - 20 items', 'week 3 - Mixtures', 'week 3 to 7-Rizal', 'week 3 to check my class', 'week 3, 4 essay', 'week 3, 4 slides',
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
  it('an ordinal week with a number right after it: that number is how many', () => {
    const rows = { 3: ['Make a quiz for the 3rd week', 'Quiz sa ikatlong linggo'], '1,2,3': ['Test on the first 3 weeks'], '1,2': ['Test on first and second week'], 2: ['Make slides for the second week'], '1,2,3,4': ['Test on the 1st to 4th week', 'Summative test ika-1 hanggang ika-4 na linggo', 'pagsusulit unang linggo hanggang ikaapat na linggo'] };
    for (const [weeks, all] of Object.entries(rows)) for (const x of all) for (const end of ['', ' 20 items', ' 30 items', ' 10 slides', ' 50-item exam', ' 20 aytem', ' 5 essay']) expect([weeksAsked(x + end).join(), unsure(x + end)], x + end).toEqual([weeks, false]);
  });
  it('in words', () => expect([[1, 2, 3, 4], [1, 3], [5], []].map(weeksLabel)).toEqual(['Weeks 1 to 4', 'Weeks 1 and 3', 'Week 5', '']));
  it('as a list', () => expect([[1, 2, 3], [4], []].map(weeksList)).toEqual(['1, 2 and 3', '4', '']));
});

// One number may be a week or how many: the teacher is told what was used.
const AMBIGUOUS = ['weeks 1 to 3 and 5 multiple choice', 'weeks 1 to 3 and 4 essay', 'weeks 1 to 4, 5 true or false', 'weeks 1 and 2, 3 essay', 'week 3 and 5 essay', 'week 3, 7 Rizal', 'week 3, 5 slides', 'week 3, 4 essay', 'week 3, 4 slides', 'week 3 to 5 students', 'week 3 to 7-Rizal', 'week 20'];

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

it('a week in the words that was not understood is told apart from no week at all', () => {
  for (const t of ['a quiz on every week so far', 'lahat ng linggo', 'huling dalawang linggo', 'this week', 'weeks uno to kwatro', 'week 13-17 July']) expect([readRequest(t).vague, weeksAsked(t)], t).toEqual([true, []]);
  for (const t of ['a quiz on atoms', 'WW 2', 'week 3', 'Q1W3']) expect(readRequest(t).vague, t).toBe(false);
  expect([weeksAsked('week nos. 1 to 4'), unsure('week 3 and every week before it')]).toEqual([[1, 2, 3, 4], true]);
});

/**
 * Every way to say the weeks, with every way a request goes on after them: the weeks are exactly right, or the request
 * is marked (and the reply says what was used). Nothing is wrong in silence.
 */
describe('week phrases and endings, all combined', () => {
  const EN = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];
  const TH = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
  const FIL = ['unang', 'ikalawang', 'ikatlong', 'ikaapat na', 'ikalimang', 'ikaanim na', 'ikapitong', 'ikawalong'];
  const ONE = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
  const BARE = ['isa', 'dalawa', 'tatlo', 'apat', 'lima', 'anim', 'pito', 'walo'];
  const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const PHRASES = [];
  const add = (weeks, ...all) => all.forEach((x) => PHRASES.push([x, weeks.join()]));
  for (const n of [1, 3, 5, 8]) add([n], `week ${n}`, `W${n}`, `Week ${ONE[n - 1]}`, `the ${TH[n - 1]} week`, `the ${EN[n - 1]} week`, `linggo ${n}`, `${FIL[n - 1]} linggo`, `ika-${n} na linggo`, `Q1W${n}`, `Term 1 Week ${n}`, `week ${n} of Term 1`, `week no. ${n}`);
  for (const [a, b] of [[1, 2], [1, 4], [3, 5], [5, 8]]) {
    add(span(a, b), `weeks ${a} to ${b}`, `weeks ${a}-${b}`, `week ${a} to ${b}`, `week ${a} to week ${b}`, `weeks ${a} through ${b}`, `weeks ${ONE[a - 1]} to ${ONE[b - 1]}`, `W${a}-W${b}`, `Q1W${a}-${b}`, `T1W${a} to T1W${b}`, `the ${TH[a - 1]} to ${TH[b - 1]} week`, `the ${EN[a - 1]} week to the ${EN[b - 1]} week`,
      `between weeks ${a} and ${b}`, `linggo ${a} hanggang ${b}`, `mga linggo ${a} hanggang ${b}`, `linggo ${BARE[a - 1]} hanggang ${BARE[b - 1]}`, `ika-${a} hanggang ika-${b} na linggo`, `${FIL[a - 1]} linggo hanggang ${FIL[b - 1]} linggo`, `Term 1 weeks ${a} to ${b}`, `weeks ${a} to ${b} of Quarter 1`);
  }
  for (const n of [2, 3, 4]) add(span(1, n), `the first ${n} weeks`, `the first ${ONE[n - 1]} weeks`, `unang ${n} linggo`);
  for (const [a, b] of [[1, 2], [3, 4], [2, 5]]) add([a, b], `weeks ${a} and ${b}`, `weeks ${a} & ${b}`, `weeks ${a} + ${b}`, `weeks ${a}/${b}`, `weeks ${a}, ${b}`, `week ${a} and ${b}`, `week ${a} and week ${b}`, `the ${TH[a - 1]} and ${TH[b - 1]} week`, `linggo ${a} at ${b}`, `mga linggo ${a} at ${b}`, `${FIL[a - 1]} at ${FIL[b - 1]} linggo`);
  add([1, 2, 3], 'weeks 1, 2 and 3', 'weeks 1, 2, and 3', 'week 1, 2, 3', 'linggo 1, 2 at 3', 'week 1, week 2 and week 3');
  add([1, 3, 5], 'weeks 1, 3 and 5', 'week 1, 3 and 5');
  add([1, 2, 3, 5, 6, 7], 'weeks 1 to 3, 5 to 7', 'weeks 1-3 and 5-7', 'linggo 1 hanggang 3, 5 hanggang 7');
  add([1, 2, 4], 'weeks 1 to 4 except week 3', 'linggo 1 hanggang 4 maliban sa linggo 3');

  const ENDINGS = [''];
  const counts = ['20 items', '10 items', '5 items', '2 items', '50-item exam', '10-item quiz', '10 slides', '40 slides', '5 slides', '15 multiple choice', '20 MC', '5 essay', '5 true or false', '10 identification', '30 questions', '100 points', '60 minutes', '45 learners', '20 aytem', '3 sections', '2 pages'];
  for (let n = 1; n <= 12; n += 1) counts.push(`${n} videos`, `${n} multiple choice`, `${n} matching`);
  for (const x of counts) ENDINGS.push(` ${x}`, `, ${x}`, `. ${x}`, ` with ${x}`, ` (${x})`, ` - ${x}`, ` / ${x}`);
  for (const x of ['20 items', '5 bonus items', '20 multiple choice', '5 essay questions', '40 learners']) ENDINGS.push(` and ${x}`);
  for (const x of ['WW 2', 'PT 1', 'Quiz 2', 'Written Work 3', 'Quarterly Assessment', 'Rizal', 'Grade 7 Rizal', '7-Rizal', 'Science 7', 'Term 1', 'July 13', 'June 29 to July 3', '13-17 July', 'record it in WW 2', 'due in 2 days']) ENDINGS.push(` ${x}`, `, ${x}`, ` - ${x}`, ` for ${x}`);
  for (const x of ['quiz', 'test', 'slides', 'summative test', 'multiple choice', 'multiple choice, 20 items', 'true or false', 'essay test', 'identification', 'matching type', 'bubble sheets', 'group activity', 'sections A and B', 'po', 'please', 'to check', 'to present', 'until Friday', 'with 5 items each', 'para sa 7 Rizal', 'on atoms, 20 items']) ENDINGS.push(` ${x}`);
  const STARTS = ['', 'Make a 20-item summative test for Science 7 Rizal covering ', 'Quiz 1, '];

  it('the weeks are exactly right, or marked', () => {
    const wrong = [];
    let n = 0;
    let marked = 0;
    for (const start of STARTS) for (const [phrase, weeks] of PHRASES) for (const end of ENDINGS) {
      const r = readRequest(start + phrase + end);
      n += 1;
      if (r.unsure) marked += 1;
      else if (r.weeks.join() !== weeks) wrong.push(`${start}${phrase}${end} → ${r.weeks.join()} (${weeks})`);
    }
    if (globalThis.process?.env.KT_TIMES) console.log(wrong.length, 'wrong');
    expect(wrong.filter((_, i) => i % Math.ceil(wrong.length / 40) === 0)).toEqual([]);
    expect(n).toBeGreaterThan(100000);
    expect(marked / n).toBeLessThan(0.25); // the endings have many true doubles (", 5 videos"); marking everything would be no reading at all
    if (globalThis.process?.env.KT_TIMES) console.log('combined', n, 'marked', marked);
  });
});
