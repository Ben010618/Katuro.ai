import { describe, it, expect } from 'vitest';
import { AGENTS, ASSISTANT_TOOLS, agentOfTool, agentById, agentName } from './roster.js';
import { TOOL_NAMES } from '../agent/registry.js';
import {
  logPathFor, learnerKey, emptyLog, parseLog, withTestResult, skillMastery, needsHelp, classMastery, MASTERY_THRESHOLD,
  safeClassName, skillTally, withoutColumn,
} from './learnerLog.js';

describe('roster', () => {
  it('has seven agents with their own names and ids', () => {
    expect(AGENTS).toHaveLength(7);
    expect(new Set(AGENTS.map((a) => a.id)).size).toBe(7);
    expect(new Set(AGENTS.map((a) => a.name.en)).size).toBe(7);
    expect(AGENTS.every((a) => a.name.fil)).toBe(true);
  });

  it('gives every KaTuroDesk tool to exactly one agent or to the assistant', () => {
    const owned = [...AGENTS.flatMap((a) => a.tools), ...ASSISTANT_TOOLS];
    expect(new Set(owned).size).toBe(owned.length);
    expect([...owned].sort()).toEqual([...TOOL_NAMES].sort());
  });

  it('finds an agent by tool and id', () => {
    expect(agentName(agentOfTool('make_test'))).toBe('Test Maker');
    expect(agentName(agentOfTool('record_quiz_scores'))).toBe('Test Encoder');
    expect(agentName(agentOfTool('plan_intervention'))).toBe('Intervention Teacher');
    expect(agentOfTool('read_files')).toBeNull();
    expect(agentOfTool('__proto__')).toBeNull();
    expect(agentName(agentById('test-checker'))).toBe('Test Checker');
    expect(agentName(agentById('test-checker'), 'fil')).toBe('Tagawasto ng Pagsusulit');
    expect(agentName(null)).toBe('');
  });
});

const ANA = { name: 'Ana Cruz', lrn: '123456789012' };
const BEN = { name: 'Ben Reyes' };
const test1 = {
  id: 'ABC123',
  title: 'Mixtures quiz',
  date: '2026-12-01',
  column: 'ww3',
  skills: ['Mixtures', 'Mixtures', 'Solutions', 'Solutions'],
  learners: [
    { ...ANA, correct: [true, true, false, false] },
    { ...BEN, correct: [true, false, true, true] },
  ],
};

describe('learner log', () => {
  it('names the file after the class, inside Records/Learner Progress', () => {
    expect(logPathFor('Grade 7 - Rizal - Science')).toBe('7. Intervention Plans/Learner Progress/Grade 7 - Rizal - Science.json');
    expect(logPathFor('a/b:c')).toBe('7. Intervention Plans/Learner Progress/a-b-c.json');
    expect(logPathFor('..')).toBeNull();
    expect(logPathFor('')).toBeNull();
  });

  it('keys a learner by LRN, else by name', () => {
    expect(learnerKey(ANA)).toBe('123456789012');
    expect(learnerKey({ name: '  Ben   REYES ' })).toBe('name:ben reyes');
    expect(learnerKey({ name: 'X', lrn: '123' })).toBe('name:x');
    expect(learnerKey({})).toBeNull();
  });

  it('records a test and works out mastery by skill', () => {
    const { log } = withTestResult(emptyLog('G7'), test1);
    expect(skillMastery(log, '123456789012').map(({ skill, correct, total, percent }) => ({ skill, correct, total, percent }))).toEqual([
      { skill: 'Solutions', correct: 0, total: 2, percent: 0 },
      { skill: 'Mixtures', correct: 2, total: 2, percent: 100 },
    ]);
    expect(skillMastery(log, '123456789012')[0].trend).toEqual([{ id: 'ABC123', title: 'Mixtures quiz', date: '2026-12-01', correct: 0, total: 2, percent: 0 }]);
    expect(classMastery(log).map((s) => [s.skill, s.percent])).toEqual([['Solutions', 50], ['Mixtures', 75]]);
  });

  it('lists learners below 75% on a skill, and only with enough items', () => {
    const { log } = withTestResult(emptyLog('G7'), test1);
    expect(MASTERY_THRESHOLD).toBe(75);
    const help = needsHelp(log);
    expect(help.map((h) => h.name)).toEqual(['Ana Cruz', 'Ben Reyes']);
    expect(help[0].skills.map((s) => s.skill)).toEqual(['Solutions']);
    expect(help[1].skills.map(({ skill, correct, total, percent }) => ({ skill, correct, total, percent }))).toEqual([{ skill: 'Mixtures', correct: 1, total: 2, percent: 50 }]);
    expect(needsHelp(log, { minItems: 3 })).toEqual([]);
  });

  it('never counts the same test twice; a passed re-test shows the progress and ends the help', () => {
    let { log } = withTestResult(emptyLog('G7'), test1);
    ({ log } = withTestResult(log, test1));
    expect(log.tests).toHaveLength(1);
    ({ log } = withTestResult(log, { ...test1, id: 'RETEST', title: 'Re-test', skills: ['solutions', 'Solutions'], learners: [{ ...ANA, correct: [true, true] }] }));
    const solutions = skillMastery(log, '123456789012').find((s) => s.skill === 'Solutions');
    expect(solutions).toMatchObject({ correct: 2, total: 2, percent: 100 });
    expect(solutions.trend.map((t) => t.percent)).toEqual([0, 100]);
    expect(needsHelp(log).map((h) => h.name)).toEqual(['Ben Reyes']);
  });

  it('a latest test with one item on a skill counts together with the earlier ones', () => {
    let { log } = withTestResult(emptyLog('G7'), test1);
    ({ log } = withTestResult(log, { id: 'Q2', title: 'Q2', skills: ['Solutions'], learners: [{ ...ANA, correct: [true] }] }));
    expect(skillMastery(log, '123456789012').find((s) => s.skill === 'Solutions')).toMatchObject({ correct: 1, total: 3, percent: 33 });
  });

  it('leaves unanswered items out and names untagged items after the test', () => {
    const { log } = withTestResult(emptyLog('G7'), { id: 'Q', title: 'Quiz 1', skills: ['', ''], learners: [{ ...BEN, correct: [true, null] }] });
    expect(skillMastery(log, 'name:ben reyes')).toMatchObject([{ skill: 'Quiz 1', correct: 1, total: 1, percent: 100 }]);
  });

  it('refuses a test without an id or items, or with a learner twice', () => {
    expect(withTestResult(emptyLog('G7'), { ...test1, id: '' }).error).toBeTruthy();
    expect(withTestResult(emptyLog('G7'), { ...test1, skills: [] }).error).toBeTruthy();
    expect(withTestResult(emptyLog('G7'), { ...test1, learners: [test1.learners[0], test1.learners[0]] }).error).toMatch(/twice/);
  });

  it('reads a saved log back, and anything else as an empty log', () => {
    const { log } = withTestResult(emptyLog('G7'), test1);
    expect(parseLog(JSON.stringify(log))).toEqual(log);
    expect(parseLog('not json', 'G7')).toEqual(emptyLog('G7'));
    expect(parseLog('{"kind":"other"}', 'G7')).toEqual(emptyLog('G7'));
    const bad = parseLog(JSON.stringify({ kind: 'katuro-learner-log', learners: JSON.parse('{"__proto__":{"name":"x"}}'), tests: [{ id: 'T', skills: ['a'], results: { k: [1, 'x', 0] } }, { id: '' }] }));
    expect(Object.keys(bad.learners)).toEqual([]);
    expect(bad.tests).toEqual([{ id: 'T', title: '', date: '', column: '', columnKey: '', skills: ['a'], results: { k: [1] } }]);
  });

  it('a long test id survives saving and reading back: recording again still replaces it', () => {
    const id = `ABC123:${'4. Tests/Grade 7 - Rizal - Science/Quarter 1 Summative Test - Mixtures and Solutions'}`;
    let { log } = withTestResult(emptyLog('G7'), { ...test1, id });
    log = parseLog(JSON.stringify(log));
    ({ log } = withTestResult(log, { ...test1, id }));
    expect(log.tests).toHaveLength(1);
  });

  it('one tally for skills (log and report): grouped ignoring case, untagged under the title, unanswered left out', () => {
    expect(skillTally(['Mix', ' mix ', '', 'Sol'], [[1, 0, 1, null], [1, 1, 'x', 0]], 'Quiz 1')).toEqual([
      { skill: 'Sol', correct: 0, total: 1, percent: 0 },
      { skill: 'Mix', correct: 3, total: 4, percent: 75 },
      { skill: 'Quiz 1', correct: 1, total: 1, percent: 100 },
    ]);
    expect(safeClassName(' a/b:c. ')).toBe('a-b-c');
  });

  it('a re-test taken by a few learners does not stand for the whole class', () => {
    let { log } = withTestResult(emptyLog('G7'), test1); // Solutions: Ana 0/2, Ben 2/2
    ({ log } = withTestResult(log, { id: 'R', title: 'Re-test', skills: ['Solutions', 'Solutions'], learners: [{ ...ANA, correct: [true, false] }] }));
    // Ana's latest (1/2) + Ben's (2/2) = 3/4, not the re-test's 50% alone.
    expect(classMastery(log).find((s) => s.skill === 'Solutions')).toMatchObject({ correct: 3, total: 4, percent: 75 });
  });

  it('an undone column takes its tests out of the log', () => {
    let { log } = withTestResult(emptyLog('G7'), { ...test1, columnKey: 'WW3' });
    ({ log } = withTestResult(log, { ...test1, id: 'OTHER', columnKey: 'ww4' }));
    expect(withoutColumn(log, 'ww3').tests.map((t) => t.id)).toEqual(['OTHER']);
    expect(withoutColumn(log, '').tests).toHaveLength(2);
    for (const n of [1, 10]) ({ log } = withTestResult(log, { ...test1, id: `T${n}`, columnKey: `Term 1!ww${n}` }));
    expect(withoutColumn(log, 'Term 1!ww1').tests.map((t) => t.id)).toEqual(['S7Q2WK', 'OTHER', 'T10'].map((x, i) => (i ? x : log.tests[0].id)));
  });
});

describe('robot notes, schedules and the chosen lesson plan template', () => {
  it('keeps a template only when it is a Word file in the KaTuro folder', async () => {
    const { AGENT_RULES: R, cleanValue: clean } = await import('./agentRules.js');
    const rule = R['lesson-plan'].rules.find((r) => r.key === 'template');
    expect(clean(rule, '2. Lesson Plans/Lessonplan templates/School DLP.docx')).toBe('2. Lesson Plans/Lessonplan templates/School DLP.docx');
    expect(clean(rule, '2. Lesson Plans\\Lessonplan templates\\School DLP.docx')).toBe('2. Lesson Plans/Lessonplan templates/School DLP.docx');
    expect(clean(rule, '../outside.docx')).toBe('');
    expect(clean(rule, '2. Lesson Plans/Lessonplan templates/Plan.xlsx')).toBe('');
    expect(clean(rule, 42)).toBe('');
    expect(R['lesson-plan'].rules.some((r) => r.key === 'format')).toBe(false); // "Layout" is gone
  });

  it('gives the planner the chosen template and each robot\'s notes', async () => {
    const { rulesBrief: brief, robotNotes } = await import('./agentRules.js');
    const stored = {
      'lesson-plan': { values: { template: '2. Lesson Plans/Lessonplan templates/School format.docx' }, notes: 'Use simple English.' },
      'test-maker': { values: {}, notes: '  No "all of the above".  ' },
      intervention: { values: {}, notes: 'not a robot with notes' },
    };
    const text = brief(stored, {});
    expect(text).toMatch(/use_template with templatePath "2\. Lesson Plans\/Lessonplan templates\/School format\.docx"/);
    expect(text).toMatch(/notes for the Lesson Plan Maker.*Use simple English\./);
    expect(text).toMatch(/notes for the Test Maker.*No "all of the above"\./);
    expect(text).not.toMatch(/not a robot with notes/);
    expect(robotNotes('test-maker', stored)).toBe('No "all of the above".');
    expect(robotNotes('intervention', stored)).toBe('');
  });

  it('treats the chosen template as a lesson plan whatever its name', async () => {
    const { applyAgentRules: apply } = await import('./agentRules.js');
    const stored = { 'lesson-plan': { values: { template: '2. Lesson Plans/Lessonplan templates/School format.docx' } } };
    const out = apply('use_template', { templatePath: '2. Lesson Plans/Lessonplan templates/School format.docx', instructions: 'Cells, Science 7' }, { stored });
    expect(out.args.instructions).toMatch(/The template decides everything/);
    const other = apply('use_template', { templatePath: '2. Lesson Plans/Lessonplan templates/Letter.docx', instructions: 'A letter to parents' }, { stored });
    expect(other.args.instructions).toBe('A letter to parents');
  });
});

describe('the chosen template and the score sheets, end to end', () => {
  it('marks the chosen template as a lesson plan everywhere (name, kind, wiring)', async () => {
    const { isLessonJob, isLessonTemplate, lessonTemplateKind } = await import('./agentRules.js');
    const stored = { 'lesson-plan': { values: { template: '2. Lesson Plans/Lessonplan templates/School format.docx' } } };
    const args = { templatePath: '2. Lesson Plans/Lessonplan templates/School format.docx', instructions: "Tomorrow's plan for Science 7 on cells" };
    expect(isLessonJob('use_template', args, stored)).toBe(true);
    expect(isLessonTemplate(args)).toBe(false); // the name alone says nothing…
    expect(lessonTemplateKind({ ...args, asLesson: true })).toBe('dlp'); // …the mark set at plan time does
    expect(isLessonJob('use_template', { templatePath: '2. Lesson Plans/Lessonplan templates/Letter.docx', instructions: 'A letter' }, stored)).toBe(false);
  });

  it('sets aside a chosen template that is gone, and keeps an old "Always the DepEd layout"', async () => {
    const { chosenTemplateIn, rulesBrief: brief, cleanValue: clean, AGENT_RULES: R } = await import('./agentRules.js');
    const stored = { 'lesson-plan': { values: { template: '2. Lesson Plans/Lessonplan templates/Old.docx' } } };
    const gone = chosenTemplateIn(stored, ['2. Lesson Plans/Lessonplan templates/New.docx']);
    expect(gone.missing).toBe('2. Lesson Plans/Lessonplan templates/Old.docx');
    expect(brief(gone.stored, {})).not.toMatch(/Old\.docx/);
    expect(chosenTemplateIn(stored, ['2. lesson plans/lessonplan templates/old.docx']).missing).toBe('');
    expect(brief({ 'lesson-plan': { values: { format: 'deped' } } }, {})).toMatch(/always write_document \(the DepEd layout\)/);
    const rule = R['lesson-plan'].rules.find((r) => r.key === 'template');
    expect(clean(rule, 'C:/Users/x.docx')).toBe('');
  });

  it("puts a test's scores into its class's chosen score sheet", async () => {
    const { applyAgentRules: apply, classOfTestPath, rulesBrief: brief, hasEditableRules } = await import('./agentRules.js');
    const classes = [{ id: 'c1', subject: 'Science', grade: 'Grade 10', section: 'Dao' }, { id: 'c2', subject: 'Science', grade: 'Grade 10', section: 'Molave' }];
    const stored = { 'test-encoder': { values: { sheets: { c1: '6. Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet.xlsx', c2: '../x.xlsx' } } } };
    const quizPath = '4. Tests/Grade 10 - Dao - Science/Quiz 1/KaTuro bubble quiz.json';
    expect(classOfTestPath(quizPath, classes)).toMatchObject({ id: 'c1' });
    // A test in two parts (1.35): its name tells the class; the subject only when that section has several.
    expect(classOfTestPath(`4. Tests/Test BubbleSheets/Grade 10 Dao - Quiz 1/KaTuro bubble quiz.json`, classes)).toMatchObject({ id: 'c1' });
    expect(classOfTestPath(`4. Tests/Test Questions/Grade 10 Molave - Quiz 1/Quiz 1 - Test.docx`, classes)).toMatchObject({ id: 'c2' });
    const two = [...classes, { id: 'c3', subject: 'Math', grade: 'Grade 10', section: 'Dao' }];
    expect(classOfTestPath(`4. Tests/Test BubbleSheets/Grade 10 Dao - Math - Quiz 1/KaTuro bubble quiz.json`, two)).toMatchObject({ id: 'c3' });
    expect(classOfTestPath(`4. Tests/Test BubbleSheets/Grade 10 Dao - Science - Quiz 1/KaTuro bubble quiz.json`, two)).toMatchObject({ id: 'c1' });
    expect(classOfTestPath(`4. Tests/Test BubbleSheets/Grade 10 Dao - Quiz 1/KaTuro bubble quiz.json`, two)).toBeNull(); // which subject: not guessed
    expect(classOfTestPath(`4. Tests/Test BubbleSheets/Grade 10 - Dao - Science - Quiz 1/KaTuro bubble quiz.json`, classes)).toMatchObject({ id: 'c1' });
    expect(classOfTestPath(`4. Tests/Test BubbleSheets/Grade 9 Dao - Quiz 1/KaTuro bubble quiz.json`, classes)).toBeNull();
    expect(apply('record_quiz_scores', { quizPath: `4. Tests/Test BubbleSheets/Grade 10 Dao - Quiz 1/KaTuro bubble quiz.json` }, { stored, classes }).args.targetPath).toBe('6. Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet.xlsx');
    const out = apply('record_quiz_scores', { quizPath }, { stored, classes });
    expect(out.args.targetPath).toBe('6. Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet.xlsx');
    // The teacher's own pick wins; another class (an unsafe path) gets nothing.
    expect(apply('record_quiz_scores', { quizPath, targetPath: '6. Score Sheets/X.xlsx' }, { stored, classes }).args.targetPath).toBe('6. Score Sheets/X.xlsx');
    expect(apply('record_quiz_scores', { quizPath: '4. Tests/Grade 10 - Molave - Science/Q/KaTuro bubble quiz.json' }, { stored, classes }).args.targetPath).toBeUndefined();
    expect(brief(stored, {}, classes)).toMatch(/Scores of Science 10 – Dao go into "6\. Score Sheets\/Grade 10 - Dao - Science\/Grade 10 - Dao Record Sheet\.xlsx"/);
    expect(hasEditableRules('test-encoder')).toBe(false); // the score sheets are optional: still "Ready"
  });

  it("a test of another subject never gets a class's score sheet: the manifest comes first, a subject in the name must match", async () => {
    const { applyAgentRules: apply, classOfTestPath, classOfTest, testSheetOf } = await import('./agentRules.js');
    const science = '6. Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet.xlsx';
    const mathRecord = '6. Score Sheets/Grade 10 - Dao - Math.xlsx';
    const only = [{ id: 'c1', subject: 'Science', grade: 'Grade 10', section: 'Dao' }]; // My classes: Science only
    const stored = { 'test-encoder': { values: { sheets: { c1: science } } } };
    // A Math test named so: not the Science class; no target is set.
    const mathPath = '4. Tests/Test BubbleSheets/Grade 10 Dao - Math - Quiz 1/KaTuro bubble quiz.json';
    expect(classOfTestPath(mathPath, only)).toBeNull();
    expect(apply('record_quiz_scores', { quizPath: mathPath }, { stored, classes: only }).args.targetPath).toBeUndefined();
    // No subject in the name, but the manifest says Math: its own class record, never the Science sheet.
    const plainPath = '4. Tests/Test BubbleSheets/Grade 10 Dao - Quiz 1/KaTuro bubble quiz.json';
    const quiz = { className: 'Grade 10 - Dao - Math', recordPath: mathRecord };
    expect(classOfTest(plainPath, quiz, only)?.id).toBeUndefined();
    expect(apply('record_quiz_scores', { quizPath: plainPath }, { stored, classes: only, testManifest: { quiz, record: mathRecord } }).args.targetPath).toBe(mathRecord);
    // A record the manifest names that is not a class record here: nothing is set.
    expect(apply('record_quiz_scores', { quizPath: plainPath }, { stored, classes: only, testManifest: { quiz, record: '' } }).args.targetPath).toBeUndefined();
    // The manifest of a Science test: its class's chosen sheet.
    expect(apply('record_quiz_scores', { quizPath: plainPath }, { stored, classes: only, testManifest: { quiz: { className: 'Grade 10 - Dao - Science' }, record: '' } }).args.targetPath).toBe(science);
    // BubbleCheck's pick (chosenSheet): the Math test's own record (found by its cells), not the Science sheet.
    const targets = [science, mathRecord];
    expect(testSheetOf({ quizPath: plainPath, quiz, record: mathRecord, targets, classes: only, stored })).toBe(mathRecord);
    expect(testSheetOf({ quizPath: mathPath, quiz: null, record: '', targets, classes: only, stored })).toBe('');
    expect(testSheetOf({ quizPath: plainPath, quiz: { className: 'Grade 10 - Dao - Science' }, record: '', targets, classes: only, stored })).toBe(science);
    expect(testSheetOf({ quizPath: plainPath, quiz: { className: 'Grade 10 - Dao - Science' }, record: '', targets: [mathRecord], classes: only, stored })).toBe('');
  });
});

describe('classOf: the exact subject first', () => {
  it('"Filipino" takes the Filipino class, never "Filipino sa Piling Larang" in the same section', async () => {
    const { classOf } = await import('./agentRules.js');
    const classes = [
      { id: 'fspl', subject: 'Filipino sa Piling Larang', grade: '12', section: 'Dao' },
      { id: 'fil', subject: 'Filipino', grade: '12', section: 'Dao' },
    ];
    expect(classOf({ subject: 'Filipino', gradeLevel: 'Grade 12', section: 'Dao' }, classes)).toMatchObject({ subject: 'Filipino', id: 'fil' });
    expect(classOf({ subject: 'Filipino sa Piling Larang', gradeLevel: 'Grade 12', section: 'Dao' }, classes)).toMatchObject({ id: 'fspl' });
    // A shortened subject still finds its class when no class has it exactly.
    expect(classOf({ subject: 'Math', gradeLevel: 'Grade 7', section: 'Rizal' }, [{ id: 'm', subject: 'Mathematics', grade: '7', section: 'Rizal' }])).toMatchObject({ id: 'm' });
  });
});
