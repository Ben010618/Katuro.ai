/**
 * katuroFolders.js — the KaTuro folder follows the teacher's workflow, 1 to 7 (KaTuroDesk 1.35):
 *
 *   1. Learning Materials\      the Doc Processing Head; files dropped loose here are its inbox
 *        Competency library\     the competencies the teacher uses (curriculum guide, Budget of Work…)
 *        Learning Materials\     modules, books, LAS; what the Doc Processing Head makes
 *   2. Lesson Plans\            the Lesson Plan Maker
 *        Lessonplan templates\   the teacher's own templates: copied, never edited
 *   3. Slides\                  the Presentation Maker
 *   4. Tests\                   the Test Maker
 *        Test Questions\         "Grade 10 Dao - Science - Quiz 1": the test paper (A4)
 *        Test BubbleSheets\      the same name: the bubble sheets and the check
 *        Answer Keys\            the same name: the answer key
 *        TOS\                    the same name: the Table of Specifications
 *   5. Checked Papers\          the Test Checker (Scans\: the copier's stack, sorted by code)
 *   6. Score Sheets\            the Test Encoder: the classes' records (Class Record Template\: the ready one)
 *   7. Intervention Plans\      the Intervention Teacher (Learner Progress\: each class's learner log)
 *
 * The older folders (Lessons, Records, Templates, Inbox, Documents, and the unnumbered output
 * folders) are moved in by KaTuroDesk on start (electron/defaultFolders.cjs, the same MOVES):
 * files are moved, never deleted. newPathOf() tells where an older path is now, for saved
 * settings, the file index and older phones. Pure data; no imports.
 */

export const LEARNING_DIR = '1. Learning Materials';
export const COMPETENCY_DIR = `${LEARNING_DIR}/Competency library`;
export const MATERIALS_DIR = `${LEARNING_DIR}/Learning Materials`;
export const LESSON_PLANS_DIR = '2. Lesson Plans';
export const TEMPLATES_DIR = `${LESSON_PLANS_DIR}/Lessonplan templates`;
export const SLIDES_DIR = '3. Slides';
export const TESTS_DIR = '4. Tests';
/** A test in four parts, under one name ("Grade 10 Dao - Science - Quiz 1"): the paper … */
export const TEST_QUESTIONS_DIR = `${TESTS_DIR}/Test Questions`;
/** … the printable bubble sheets (with what the Test Checker and the phone read) … */
export const TEST_SHEETS_DIR = `${TESTS_DIR}/Test BubbleSheets`;
/** … the answer key, and the Table of Specifications. */
export const TEST_KEYS_DIR = `${TESTS_DIR}/Answer Keys`;
export const TEST_TOS_DIR = `${TESTS_DIR}/TOS`;
export const CHECKED_DIR = '5. Checked Papers';
export const SCANS_DIR = `${CHECKED_DIR}/Scans`;
export const SCORES_DIR = '6. Score Sheets';
export const RECORD_TEMPLATE_DIR = `${SCORES_DIR}/Class Record Template`;
export const INTERVENTION_DIR = '7. Intervention Plans';
export const PROGRESS_DIR = `${INTERVENTION_DIR}/Learner Progress`;
/** The teacher's templates (a lesson plan template, the Score Sheet Template): copied, never edited. */
export const TEMPLATE_FOLDERS = Object.freeze([TEMPLATES_DIR, RECORD_TEMPLATE_DIR]);
/** Memos, letters and certificates the Doc Processing Head files from the inbox. */
export const PAPERS_DIR = `${LEARNING_DIR}/School Papers`;

/** The KaTuro folder's main folders, in the teacher's order (made on every start). */
export const NUMBERED_FOLDERS = Object.freeze([LEARNING_DIR, LESSON_PLANS_DIR, SLIDES_DIR, TESTS_DIR, CHECKED_DIR, SCORES_DIR, INTERVENTION_DIR]);
/** KaTuro's own folders inside them. */
export const NUMBERED_SUB_FOLDERS = Object.freeze([COMPETENCY_DIR, MATERIALS_DIR, TEMPLATES_DIR, TEST_QUESTIONS_DIR, TEST_SHEETS_DIR, TEST_KEYS_DIR, TEST_TOS_DIR, SCANS_DIR, RECORD_TEMPLATE_DIR, PROGRESS_DIR]);

/**
 * Where older versions kept things → where they are now. The more exact places come first (they
 * move before their whole folder does). Mirrored in electron/defaultFolders.cjs (a test keeps them equal).
 */
export const MOVES = Object.freeze([
  ['Lessons/Doc Processing Head', MATERIALS_DIR],
  ['Lessons/Lesson Plan Maker', LESSON_PLANS_DIR],
  ['Lessons/PowerPoint Maker', SLIDES_DIR],
  ['Lessons/Test Maker', TESTS_DIR],
  ['Lessons/Tests', TESTS_DIR],
  ['Records/Test Checker', CHECKED_DIR],
  ['Records/Test Encoder', SCORES_DIR],
  ['Records/Intervention Teacher', INTERVENTION_DIR],
  ['Records/Learner Progress', PROGRESS_DIR],
  ['Records/School Papers', PAPERS_DIR],
  ['Interventions', INTERVENTION_DIR],
  ['Score Sheets/Score Sheet Template.xlsx', `${RECORD_TEMPLATE_DIR}/Score Sheet Template.xlsx`],
  ['Lessons', MATERIALS_DIR],
  ['Inbox', LEARNING_DIR],
  ['Documents', MATERIALS_DIR],
  ['Records', SCORES_DIR],
  ['Templates', TEMPLATES_DIR],
  ['Lesson Plans', LESSON_PLANS_DIR],
  ['Slides', SLIDES_DIR],
  ['Tests', TESTS_DIR],
  ['Checked Papers', CHECKED_DIR],
  ['Score Sheets', SCORES_DIR],
  ['Intervention Plans', INTERVENTION_DIR],
].map((m) => Object.freeze(m)));

// The longest older place first, so "Records/Learner Progress" wins over "Records".
const BY_LENGTH = [...MOVES].sort((a, b) => b[0].length - a[0].length);

/**
 * An older path in the KaTuro folder ("Records/Grade 7 - Rizal - Science.xlsx") → where it is now
 * ("6. Score Sheets/Grade 7 - Rizal - Science.xlsx"). Any letter case; backslashes allowed. A path
 * that was not in an older folder comes back as it was.
 */
export function newPathOf(path) {
  const p = String(path ?? '');
  const clean = p.replace(/\\/g, '/').replace(/^\/+/, '');
  const low = clean.toLowerCase();
  for (const [from, to] of BY_LENGTH) {
    const f = from.toLowerCase();
    if (low === f || low.startsWith(`${f}/`)) return to + clean.slice(from.length);
  }
  return p;
}

/** True for a path (any letter case) that is `folder` itself or inside it. */
export const isUnder = (path, folder) => {
  const p = String(path || '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  const f = folder.toLowerCase();
  return p === f || p.startsWith(`${f}/`);
};
