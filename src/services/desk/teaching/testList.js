/**
 * testList.js: the Test Maker's list, one entry for every tap of its + button (by code, no AI).
 *
 * An entry is ONE test for one section's one subject (its class record in 6. Score Sheets, whose learners get the
 * bubble sheets), on one lesson plan (what is in it is what the test asks):
 *   { id, workspaceId, recordPath, lesson: path | 'plan:<id>' (one of the Lesson Plan Maker's list, not made yet),
 *     title, column: 'ww1' | 'Term 2!ww1' (a record with a sheet per term), columnLabel, sheet, parts: { mcItems, mcChoices, tfItems, … }, status, note, files, at }
 * The store keeps it (deskStore testList); pages/desk/agents/robotRuns.js makes the tests.
 */
import { gradesOf, subjectKey } from './learningAreas.js';
import { missingIn, planTitle } from './planList.js';
import { isLessonFile, lessonClassOf } from '../agents/agentRules.js';
import { LESSON_PLANS_DIR, TEST_SHEETS_DIR, isUnder } from '../katuroFolders.js';
import { testName } from '../bubble/quiz.js';
import { checkClassList, classNameOfRecord, readinessText } from '../records/classRecords.js';
import { recordClassOf } from '../records/recordDetect.js';
import { readClassRecord, recordsByTerm, scoreColumns } from '../records/recordSheet.js';

export const MAX_TESTS = 30;
const PLAN = 'plan:';
const nameOf = (p) => String(p || '').split('/').pop();

/** "Quiz 2": after the last quiz of this section, in the list or made before. cls = { gradeLevel, section, subject } */
export function nextTitle(cls, tests = [], paths = []) {
  const heads = cls ? [true, false].map((withSubject) => `${TEST_SHEETS_DIR}/${testName(cls, 'Quiz', { withSubject })} `.toLowerCase()) : [];
  const numbers = [
    ...tests.map((t) => /^quiz (\d+)$/i.exec(t.title)?.[1]),
    ...paths.map((p) => p.toLowerCase()).flatMap((p) => heads.filter((h) => p.startsWith(h)).map((h) => /^\d+/.exec(p.slice(h.length))?.[0])),
  ].filter(Boolean).map(Number);
  return `Quiz ${Math.max(0, ...numbers) + 1}`;
}

/**
 * One class record as the list needs it; parsed = readDocument(...) of it, after detectClassRecord(s) read its class
 * → { path, name, cls, ready, why, note, learners (how many), columns (scoreColumns),
 *     askTerm (the current term has no names yet: the teacher chooses the column) }
 */
export function recordOf(path, parsed) {
  const name = nameOf(path);
  const cls = recordClassOf(path);
  const readable = Boolean(parsed?.sheets?.length) && !parsed.notWorkbook;
  const current = readable ? readClassRecord(parsed) : { error: 'I could not read this file (it may be open in Excel, locked or damaged).' };
  const rec = (current.error && readable && recordsByTerm(parsed).records[0]) || current;
  const why = rec.error ? `${name}: ${rec.error}` : rec.ready ? '' : readinessText(name, checkClassList(rec.learners), { max: 3 });
  return {
    path, name, why, ready: !why,
    cls: cls || { gradeLevel: '', section: classNameOfRecord(path), subject: '' },
    // The file's name and its own cells say two sections: told.
    note: [current !== rec && current.error, cls?.inside && `The file's name says "${cls.section}", but inside the file the section is "${cls.inside}". The test uses "${cls.section}". Please correct the one that is wrong.`].filter(Boolean).join(' '),
    askTerm: current !== rec,
    learners: (rec.learners || []).length,
    columns: why ? [] : scoreColumns(parsed),
  };
}

/** { column, columnLabel, sheet } of a record's column (its id). */
export const columnOf = (record, id) => {
  const c = record?.columns.find((x) => x.id === id);
  return { column: id, columnLabel: c?.name || '', sheet: c?.sheet || '' };
};

/** The first Written Work column with no scores that no other test uses, in the current term, else a later one, else ''. used: columns (ids) of other tests. */
const freeColumn = (record, used) => (record?.askTerm ? [] : record?.columns || []).find((c) => (c.sheet === record.columns[0].sheet || c.sheet.localeCompare(record.columns[0].sheet) > 0) && c.key.startsWith('ww') && !c.filled && !used.includes(c.id) && !used.includes(c.key))?.id || '';

/**
 * What + adds, or what another section changes: that class record, its next title and free column. The lesson plan
 * stays when the grade and subject are the same (one lesson plan is for every section).
 *   records: [{ path, cls, columns }]   env: { tests, paths, usedColumns: { [recordPath]: [column id] } }
 */
export function forRecord(record, entry, records, { tests = [], paths = [], usedColumns = {} } = {}) {
  const before = records.find((r) => r.path === entry.recordPath);
  const others = tests.filter((t) => t.id !== entry.id && t.recordPath === record?.path);
  const column = freeColumn(record, [...others.map((t) => t.column), ...(usedColumns[record?.path] || [])]);
  const place = (r) => `${subjectKey(r?.cls.subject)}|${gradesOf(r?.cls.gradeLevel).join('+')}`;
  const keeps = before && record && place(before) === place(record);
  return { recordPath: record?.path || '', title: nextTitle(record?.cls, others, paths), ...columnOf(record, column), lesson: keeps ? entry.lesson : '' };
}

/**
 * The lesson plans to choose from: the ones of the section's grade and subject first (newest first), those of the
 * Lesson Plan Maker's list that are not made yet, and the rest. → { mine: [{ value, label }], waiting, others }
 */
export function lessonChoices(files = [], plans = [], cls = null) {
  const fits = (subject, grades) => Boolean(cls) && subject === subjectKey(cls.subject) && grades.some((g) => gradesOf(cls.gradeLevel).includes(g));
  const list = files.filter((f) => isUnder(f.path, LESSON_PLANS_DIR) && isLessonFile(f.path) && !nameOf(f.path).startsWith('~$'));
  const word = new Set(list.filter((f) => /\.docx$/i.test(f.path)).map((f) => f.path.slice(0, -5).toLowerCase()));
  const out = { mine: [], others: [] };
  // The PDF of a Word lesson plan is the same one.
  const own = list.filter((f) => /\.docx$/i.test(f.path) || !word.has(f.path.slice(0, -4).toLowerCase()));
  for (const f of own.sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0))) {
    const c = lessonClassOf(f.path);
    out[fits(c.subject, gradesOf(c.grade)) ? 'mine' : 'others'].push({ value: f.path, label: nameOf(f.path).replace(/\.(docx|pdf)$/i, '').replace(/_+/g, ' ') });
  }
  const waiting = plans.filter((p) => p.status !== 'made' && !missingIn(p) && fits(subjectKey(p.subject), gradesOf(p.grade))).map((p) => ({ value: PLAN + p.id, label: planTitle(p) }));
  return { ...out, waiting };
}

/** The lesson plan's file of an entry. → { path } or { why } */
export function lessonOf(test, files = [], plans = []) {
  const there = (path) => files.some((f) => f.path === path);
  if (!test.lesson.startsWith(PLAN)) return there(test.lesson) ? { path: test.lesson } : { why: 'Its lesson plan is no longer in your folder. Choose the lesson plan again.' };
  const plan = plans.find((p) => PLAN + p.id === test.lesson);
  if (!plan) return { why: "Its lesson plan is no longer in the Lesson Plan Maker's list. Choose the lesson plan again." };
  const path = plan.status === 'made' && plan.files.find((p) => isUnder(p, LESSON_PLANS_DIR) && /\.docx$/i.test(p));
  return path && there(path) ? { path } : { why: `Its lesson plan (${planTitle(plan)}) is not made yet. Run the Lesson Plan Maker first.` };
}

/** How many of the items are on the bubble sheet (at most 100). */
export const sheetItems = (parts = {}) => ['mcItems', 'tfItems', 'matchItems'].reduce((n, k) => n + (Number(parts[k]) || 0), 0);

/** What the teacher still has to choose, in words ('' when nothing). record: the entry's class record, when it was read. */
export function missingInTest(test, record = null) {
  if (!test.recordPath) return 'Choose the section the test is for.';
  if (record && !record.ready) return record.why;
  if (!test.lesson) return 'Choose the lesson plan the test is about.';
  if (!test.title.trim()) return 'Type the title of the test.';
  if (!test.column) return 'Choose where its scores go.';
  const column = record?.columns.find((c) => c.id === test.column);
  if (record && !column) return 'Its score column is no longer in the score sheet. Choose where its scores go.';
  const n = sheetItems(test.parts);
  if (!n) return 'Add multiple choice, true or false or matching items: the bubble sheet needs at least one.';
  if (n > 100) return `A bubble sheet holds up to 100 items; this test has ${n}.`;
  // Scores already there are out of another number: the new ones could never go in.
  return column?.filled && column.hps !== null && column.hps !== n ? `${column.name}${column.sheet ? ` (${column.sheet})` : ''} already has scores out of ${column.hps}, but this test has ${n} items. Choose another column, or make the test ${column.hps} items.` : '';
}

/** "Grade 10 Dao, Science, Quiz 1" */
export const testTitle = (test, cls = null) => [cls && [cls.gradeLevel, cls.section].filter(Boolean).join(' '), cls?.subject, test.title.trim()].filter(Boolean).join(', ') || 'New test';

/**
 * The job of one entry: the test paper, the bubble sheets, the answer key and the TOS. Its label leaves the title out:
 * a "Week 5" in it would be read as a wish for another week's lesson plan.
 */
export const testTasks = (test, lessonPath, cls) => [{
  id: 'test', tool: 'make_test', label: `Test for ${testTitle({ title: '' }, cls)}`,
  args: {
    recordPath: test.recordPath, lessonPath, title: test.title.trim(), column: test.columnLabel || test.column, ...(test.sheet ? { sheet: test.sheet } : {}), items: test.parts.mcItems, choices: test.parts.mcChoices,
    tfItems: test.parts.tfItems, matchItems: test.parts.matchItems, idItems: test.parts.idItems, essayItems: test.parts.essayItems, essayPoints: test.parts.essayPoints, mix: test.parts.mix,
  },
}];
