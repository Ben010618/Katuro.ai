/**
 * lessonHandoff.js — what the Lesson Plan Maker hands to the Presentation Maker and the Test Maker:
 * the lesson's title, learning area, grade, competencies and objectives (by code, from the DLL/DLP
 * it just wrote or from a lesson plan file).
 *
 *   make_lesson_plan, write_document (dll/dlp) → result.data.lesson
 *   make_slides / make_test  → the lesson from a task they depend on (one request: "a DLL, then slides
 *                              and a test"), or from lessonPath (a lesson plan file, later)
 *
 * The Test Maker tags each item with one of the lesson's competencies, so the learner log (and the
 * Intervention Teacher) follow the lesson's own skills.
 */

import { needsInfo } from '../agent/needsInfo.js';
import { gradeKey, periodsIn, weeksIn } from '../teaching/learningAreas.js';

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const GRADE_TAG = / \(Grade [1-6]\)$/;
const MAX_SKILLS = 12; // a week of two areas or two grades has more than eight
const COMPETENCY_ROW = /learning\s+competenc|competenc(y|ies)\s*\/\s*objectives|mga\s+kasanayan/i;
const OBJECTIVE_HEAD = /^(?:[ivx]+\.\s*)?(?:objectives?|layunin|learning\s+objectives?|learning\s+competenc(?:y|ies)(?:\s*\/\s*objectives)?)\s*:?\s*$/i;
// The part after the objectives: "II. Content", "Content:", "Subject Matter" (a whole heading, not "Content Standard: …").
// Roman numerals in capitals only: "i. describe…", "ii. separate…" are objectives, not the next part.
const NEXT_PART = /^(?:II|III|IV|V|VI|VII)\.\s+\S/;
const NEXT_WORD = /^(?:content|nilalaman|subject\s+matter|learning\s+resources|procedures?|pamamaraan)\s*:?\s*$/i;
const NEXT_HEAD = { test: (t) => NEXT_PART.test(t) || NEXT_WORD.test(t) };
// Sections inside the objectives: "A. Content Standards", "C. Learning Competency (code)", "D. Objectives".
const STANDARD = /^(?:[a-e]\.\s*)?(?:content|performance)\s+standards?\b/i;
const COMPETENCY = /^(?:[a-e]\.\s*)?(?:most\s+essential\s+)?learning\s+competenc(?:y|ies)(?:\s*\/\s*objectives)?\b/i;
const OBJECTIVES = /^(?:[a-e]\.\s*)?(?:specific\s+|learning\s+)?(?:objectives?|layunin)\b/i;
// "(S7MT-Ia-1)", "S7MT-Ic-d-2", "[EN7LC-I-a-1]": a competency code (at least two dashes), kept out of a skill's label.
const CODE = /[([]?\b[A-Z]{1,6}\d{1,2}[A-Z]{0,6}(?:-[A-Za-z0-9.]+){2,}\b[)\]]?/g;
// A list marker: "-", "•", "1.", "2)", "a.", "(b)", "iii.". Not the "2D" of "2D shapes" or the "3" of "3 states of matter".
const MARKER = /^(?:[-•*]|\(?\d{1,2}[.)]|\(?(?:[a-z]|ii|iii|iv|vi|vii|viii|ix)[.)])\s+/i;

/** A short skill label from a competency line: no list marker, no "Monday:", no code, at most 120 characters. The grade of a multigrade class's ("(Grade 5)") stays. */
export function skillLabel(line) {
  const grade = clean(line).match(GRADE_TAG)?.[0] || '';
  return clean(clean(line).replace(GRADE_TAG, '').replace(MARKER, '').replace(/^(?:monday|tuesday|wednesday|thursday|friday|day\s*\d+)\s*[:-]\s*/i, '').replace(CODE, ' ').replace(/\s+([.,;:])/g, '$1').replace(/[.;:,]+$/, '')).slice(0, 120 - grade.length) + grade;
}
/** A multigrade class's lesson, for a test of one of its grades: that grade's competencies only. */
export function lessonOfGrade(lesson, gradeLevel) {
  if (lesson?.lessons) return joinLessons(lesson.lessons.map((l) => lessonOfGrade(l, gradeLevel)));
  const grade = gradeKey(gradeLevel);
  const of = (x) => x.match(GRADE_TAG)?.[0] || '';
  if (!grade || !lesson?.competencies?.some((x) => of(x) === ` (Grade ${grade})`)) return lesson;
  return {
    ...lesson, only: `Grade ${grade}`, competencies: lesson.competencies.filter((x) => !of(x) || of(x) === ` (Grade ${grade})`),
    objectives: (lesson.objectives || []).filter((x) => { const m = x.match(/^Grade ([1-6])\b/i); return !m || m[1] === grade; }),
  };
}

const unique = (list) => [...new Map(list.map(skillLabel).filter((x) => x.length > 3).map((x) => [x.toLowerCase(), x])).values()];

/** From a DLL's table: its "C. Learning Competencies/Objectives" rows (per day: competency, then objectives). */
function fromTable(table) {
  const rows = table.filter((r) => Array.isArray(r) && COMPETENCY_ROW.test(String(r[0] || '')));
  const cells = rows.flatMap((r) => r.slice(1)).map((c) => String(c ?? '')).filter((c) => clean(c) && !/^same as/i.test(clean(c)));
  if (!cells.length) return null;
  const lines = cells.map((c) => c.split(/\n+/).map(clean).filter(Boolean));
  // Several competencies in one cell are "• …" lines (make_lesson_plan); else the first line is the competency.
  const count = (l) => (/^•/.test(l[0]) ? l.filter((x) => /^•/.test(x)).length : 1);
  return { competencies: unique(lines.flatMap((l) => l.slice(0, count(l)))), objectives: unique(lines.flatMap((l) => l.slice(count(l)))) };
}

/**
 * From plain lines (a DLP): under "I. Objectives" up to the next part. The content and performance
 * standards are left out; the lines of "Learning Competency" are the competencies; the rest are objectives.
 */
function fromLines(lines) {
  const start = lines.findIndex((l) => OBJECTIVE_HEAD.test(clean(l)));
  if (start < 0) return null;
  const competencies = [];
  const objectives = [];
  let part = COMPETENCY.test(clean(lines[start])) ? 'competency' : 'objective';
  const add = (text) => {
    const t = clean(text);
    if (!t) return;
    // A lead-in ("At the end of the lesson, learners can:") starts the objectives.
    if (/:\s*$/.test(t)) {
      if (part === 'competency') part = 'objective';
      return;
    }
    if (part === 'competency') competencies.push(t);
    else if (part === 'objective') objectives.push(t);
  };
  for (const l of lines.slice(start + 1)) {
    const t = clean(l);
    if (!t) continue;
    if (NEXT_HEAD.test(t)) break;
    // A section heading, maybe with its text after a colon ("Learning Competency: Distinguish …").
    const section = STANDARD.test(t) ? 'standard' : COMPETENCY.test(t) ? 'competency' : OBJECTIVES.test(t) ? 'objective' : null;
    if (section) {
      part = section;
      const after = t.includes(':') ? t.slice(t.indexOf(':') + 1) : '';
      if (after) add(after);
      continue;
    }
    add(t);
    if (competencies.length + objectives.length >= 16) break;
  }
  const found = { competencies: unique(competencies), objectives: unique(objectives) };
  return found.competencies.length || found.objectives.length ? found : null;
}

/** The lesson in a DocumentSpec KaTuro just wrote (DLL or DLP). → lesson or null */
export function lessonFromSpec(spec, { path = '' } = {}) {
  if (!spec || !Array.isArray(spec.blocks)) return null;
  const meta = Object.fromEntries((spec.meta || []).map((m) => [String(m.label || '').toLowerCase(), clean(m.value)]));
  let found = null;
  for (const b of spec.blocks) {
    if (b.type === 'table' && Array.isArray(b.rows)) found = fromTable(b.rows);
    if (found) break;
  }
  if (!found) {
    const lines = spec.blocks.flatMap((b) => {
      if (b.type === 'heading' || b.type === 'paragraph') return [b.text];
      if (b.type === 'list' || b.type === 'bullets') return b.items || [];
      if (b.type === 'table') return (b.rows || []).map((r) => (Array.isArray(r) ? r.join(' ') : ''));
      return [];
    }).map((x) => String(x ?? '').replace(/\*\*/g, ''));
    found = fromLines(lines);
  }
  if (!found) return null;
  return { title: clean(spec.title), subject: meta['learning area'] || meta.subject || '', gradeLevel: meta['grade level'] || '', path, ...found };
}

/** The lesson in a lesson plan file KaTuro read (Word tables or text). → lesson or null */
export function lessonFromParsed(parsed, { path = '' } = {}) {
  const tables = Array.isArray(parsed?.tables) ? parsed.tables : [];
  let found = null;
  for (const t of tables) {
    found = fromTable(Array.isArray(t) ? t : t?.rows || []);
    if (found) break;
  }
  if (!found) found = fromLines(String(parsed?.text || '').split(/\n/));
  if (!found) return null;
  const name = String(path).split('/').pop().replace(/\.[^.]+$/, '');
  return { title: clean(name), subject: '', gradeLevel: '', path, ...found };
}

/** The skills a test on the lesson is tagged with: its competencies, else its objectives (at most 12, or max). */
export function lessonSkills(lesson, max = MAX_SKILLS) {
  const list = lesson?.competencies?.length ? lesson.competencies : lesson?.objectives || [];
  return list.slice(0, max);
}

/** Several lesson plans as one ("weeks 1 to 4"); one stays as it is. → { title, lessons, paths, competencies, objectives, … } or null */
export function joinLessons(lessons) {
  if (lessons.length < 2) return lessons[0] || null;
  const all = (k) => [...new Map(lessons.flatMap((l) => l[k] || []).map((x) => [x.toLowerCase(), x])).values()];
  const first = (k) => lessons.map((l) => l[k]).find(Boolean) || '';
  return { title: lessons.map((l) => l.title).join('; '), subject: first('subject'), gradeLevel: first('gradeLevel'), path: lessons[0].path, lessons, competencies: all('competencies'), objectives: all('objectives') };
}
/** Every lesson of a joined one, or the one. */
export const lessonsOf = (lesson) => lesson?.lessons || (lesson ? [lesson] : []);

/**
 * The skills of a test with room for `max`: every lesson's, in order. When there are more, each lesson gives one in
 * turn, so no week is left out before another has two. → { skills, left: the ones with no room }
 */
export function skillsFor(lesson, max) {
  const lists = lessonsOf(lesson).map((l) => lessonSkills(l, Infinity));
  const all = [...new Map(lists.flat().map((x) => [x.toLowerCase(), x])).values()];
  const turns = Array.from({ length: Math.max(0, ...lists.map((l) => l.length)) }, (_, i) => lists.map((l) => l[i])).flat().filter(Boolean).map((x) => x.toLowerCase());
  const taken = new Set([...new Set(turns)].slice(0, max));
  return { skills: all.filter((x) => taken.has(x.toLowerCase())), left: all.filter((x) => !taken.has(x.toLowerCase())) };
}

/** ", following 2 lesson plans: A; B", for a maker's reply. */
export const followedText = (lesson) => (lesson ? `, following ${lesson.lessons ? `${lesson.lessons.length} lesson plans: ` : ''}${lesson.title}` : '');

/** The lesson a task got from the tasks it depends on (write_document's data.lesson), all of them. → lesson or null */
export const lessonFromDeps = (deps) => joinLessons(Object.values(deps || {}).map((r) => r?.data?.lesson).filter(Boolean));

/** The lesson for make_slides / make_test: from the tasks this one depends on, else from lessonPath; lessonPaths: the other weeks' plans (deskAgent). → lesson or null */
export async function findLesson({ lessonPath = '', lessonPaths = [], deps, ctx }) {
  const handed = lessonsOf(lessonFromDeps(deps));
  const paths = [...new Set([...(handed.length ? [] : [lessonPath]), ...lessonPaths].filter((p) => clean(p) && !handed.some((l) => l.path === p)))];
  const read = await Promise.all(paths.map((p) => lessonOfFile(p, ctx)));
  const at = (l) => { const t = l.title.replace(/_+/g, ' '); return (periodsIn(t)[0] || '').replace(/\D/g, '') * 100 + (weeksIn(t)[0] || 0); }; // by term, then week
  return joinLessons(lessonPaths.length ? [...handed, ...read].sort((a, b) => at(a) - at(b)) : [...handed, ...read]);
}
async function lessonOfFile(lessonPath, ctx) {
  let parsed;
  try {
    parsed = await ctx.readParsed(lessonPath);
  } catch {
    throw needsInfo(`I could not open the lesson plan "${String(lessonPath).split('/').pop()}". Which file is it?`);
  }
  // A lesson plan whose objectives KaTuro cannot find is still read as the source.
  return lessonFromParsed(parsed, { path: lessonPath })
    || { title: clean(String(lessonPath).split('/').pop().replace(/\.[^.]+$/, '')), subject: '', gradeLevel: '', path: lessonPath, competencies: [], objectives: [] };
}

/** The prompt lines that carry the lesson to the next agent. */
export function lessonBrief(lesson, mask = (s) => s) {
  if (!lesson) return '';
  if (lesson.lessons) return [`This follows ${lesson.lessons.length} lesson plans, in this order. Cover every one of them.`, ...lesson.lessons.map((l, i) => `${i + 1}. ${lessonBrief(l, mask)}`)].join('\n');
  return [
    `This follows the lesson plan "${mask(lesson.title)}".`,
    lesson.only ? `It is for a multigrade class: use only its ${lesson.only} part.` : '',
    lesson.competencies?.length ? `Learning competencies: ${lesson.competencies.map(mask).join('; ')}.` : '',
    lesson.objectives?.length ? `Objectives: ${lesson.objectives.map(mask).join('; ')}.` : '',
  ].filter(Boolean).join('\n');
}
