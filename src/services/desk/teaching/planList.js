/**
 * planList.js: the Lesson Plan Maker's list, one entry for every tap of its + button (by code, no AI).
 *
 * An entry is ONE lesson plan for one subject and grade, used in all the sections of that grade (no section is named):
 *   { id, workspaceId, subject, grade, term, week: '8', sessions: '4',
 *     template: path | 'ilaw', competencies: [line] (chosen by the teacher; [] = the guide's for that week),
 *     status: '' | 'queued' | 'making' | 'made' | 'needs' | 'failed', note, files: [path], at }
 * The store keeps it (deskStore lessonPlans); pages/desk/agents/robotRuns.js makes the lesson plans, each
 * handed to the next robot (the Presentation Maker).
 */
import { gradeLabel, gradesOf, subjectKey } from './learningAreas.js';
import { competencyLine, confirmedFor, pickCompetencies, textKey, waitsForReview } from './competencyLibrary.js';

export const ILAW = 'ilaw';
export const MAX_PLANS = 30;
const MAX_WEEK = 45;
const str = (v) => String(v ?? '').trim();

/** "Lesson Plan - Grade 7 - Science - Term 1 Week 3": named as a lesson plan, so the slides and the test find it. */
export const lessonPlanName = ({ subject, gradeLevel, section = '', term, week }) => `Lesson Plan - ${[gradeLevel, section].map(str).filter(Boolean).join(' ')} - ${subject} - ${term} Week ${week}`
  .replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();

// ── The classes an entry is for ──────────────────────────────────────────

const same = (c, { subject, grade }) => subjectKey(c.subject) === subjectKey(subject) && gradesOf(c.grade).join('+') === gradesOf(grade).join('+');
/** The classes of My classes with this subject and grade: they share one lesson plan. */
const classesOf = (plan, classes = []) => (subjectKey(plan.subject) && gradesOf(plan.grade).length ? classes.filter((c) => same(c, plan)) : []);
const sessionsOf = (cs) => String(Math.min(5, Math.max(0, ...cs.map((c) => c.days?.length || 0)) || 5));

/** What changes with another subject or grade: its sessions, and no competency chosen before. */
export const forClass = (subject, grade, classes = []) => ({ subject, grade, sessions: sessionsOf(classesOf({ subject, grade }, classes)), competencies: [] });

/**
 * The entry a tap on + adds: the first subject and grade of My classes that is not in the list yet (Grade 9 after
 * Grade 10), else the last entry's next week. Its term is the last entry's.
 */
export function newPlan(plans = [], classes = [], { id, workspaceId = '', template = ILAW } = {}) {
  const last = plans.at(-1);
  const blank = { id, workspaceId, subject: '', grade: '', term: last?.term || '', week: '', sessions: '5', template, competencies: [], status: '', note: '', files: [], at: 0 };
  const next = classes.find((c) => subjectKey(c.subject) && gradesOf(c.grade).length && !plans.some((p) => same(c, p)));
  if (next) return { ...blank, ...forClass(next.subject, gradeLabel(next.grade), classes), week: last?.week || '' };
  if (!last) return blank;
  return { ...blank, subject: last.subject, grade: last.grade, sessions: last.sessions, template: last.template, ...nextWeek(last) };
}

const fresh = { competencies: [], status: '', note: '', files: [] };
/** The same entry, one week later, to be made. */
export const nextWeek = (plan) => ({ ...fresh, week: plan.week ? String(Math.min(MAX_WEEK, Number(plan.week) + 1)) : '' });
/** A change by the teacher: what was made is for the old entry, so this one is to be made. */
export const edited = (plan, patch) => ({ ...plan, ...patch, status: '', note: '', files: [] });

// ── Its competencies, from the confirmed library ─────────────────────────

/** What the teacher still has to fill in, in words ('' when nothing). */
export function missingIn(plan) {
  const week = Number(plan.week);
  const gaps = [!str(plan.subject) && 'subject', !gradesOf(plan.grade).length && 'grade level', !plan.term && 'term or quarter', !(Number.isInteger(week) && week >= 1 && week <= MAX_WEEK) && 'week'].filter(Boolean);
  return gaps.length > 1 ? `${gaps.slice(0, -1).join(', ')} and ${gaps.at(-1)}` : gaps[0] || '';
}

const WHY = { no_weeks: 'Your guide does not say the week of these.', no_week: 'Your guide has no competency for this week.', strands: 'This week has more than one strand.', not_found: 'A competency chosen before is no longer in your guide.' };

/**
 * The competencies an entry teaches. A multigrade class ("Grade 5 and 6") has every grade's, each from its own guide.
 *   → { status: 'ok' | 'fill' | 'ask' | 'none' | 'waiting' | 'no_term', items, options (every competency of the term, to choose from), why (in words) }
 */
export function planCompetencies(lib, files, plan) {
  const gap = missingIn(plan);
  if (gap) return { status: 'fill', items: [], options: [], why: `Choose the ${gap}.` };
  const grades = gradesOf(plan.grade);
  const many = grades.length > 1;
  const items = [];
  const options = [];
  let stop = null;
  for (const g of grades) {
    const place = { subject: plan.subject, grade: g, term: plan.term, week: Number(plan.week) };
    const cls = `${plan.subject} ${g}`;
    const tag = (c) => (many ? { ...c, forGrade: g } : c);
    const all = pickCompetencies(lib, { ...place, week: 0 }, files);
    if (all.status === 'none') {
      const waits = waitsForReview(lib, place, all.waiting);
      stop ||= waits ? { status: 'waiting', why: `Check and confirm your guide for ${cls} in the Competency library below.` } : { status: 'none', why: `Add the curriculum guide or Budget of Work for ${cls} to the Competency library below. Nothing is made up.` };
      continue;
    }
    if (all.status === 'no_term') { stop ||= { status: 'no_term', why: `Your guide has ${cls} for ${all.terms.filter(Boolean).join(', ')}, not ${plan.term}.` }; continue; }
    const its = (all.options || []).map(tag);
    options.push(...its);
    const lines = new Set(its.map((c) => textKey(competencyLine(c))));
    const mine = plan.competencies.filter((c) => lines.has(textKey(c)));
    const got = mine.length ? { status: 'ok', items: its.filter((c) => mine.some((m) => textKey(m) === textKey(competencyLine(c)))) } : pickCompetencies(lib, place, files);
    if (got.status === 'ok') items.push(...got.items.map(tag));
    else stop ||= { status: 'ask', why: `${WHY[got.why] || WHY.no_week} Choose the ones to teach${many ? ` in Grade ${g}` : ''}.` };
  }
  const gone = plan.competencies.some((c) => !options.some((o) => textKey(competencyLine(o)) === textKey(c)));
  if (!stop && gone) stop = { status: 'ask', why: `${WHY.not_found} Please choose again.` };
  return stop ? { ...stop, items: [], options } : { status: 'ok', items, options, why: '' };
}

// ── What the robots get ──────────────────────────────────────────────────

/** "Grade 10, Science, Quarter 2 Week 8" */
export const planTitle = (plan) => [plan.grade, plan.subject, [plan.term, plan.week && `Week ${plan.week}`].filter(Boolean).join(' ')].filter(Boolean).join(', ') || 'New lesson plan';

/** The jobs of one entry: the lesson plan, then (the next robot) its slides, which wait for it and follow it. */
export function planTasks(plan, items, { classes = [], slides = true } = {}) {
  const folder = classesOf(plan, classes).find((c) => c.materialsFolder)?.materialsFolder;
  const lesson = {
    id: 'plan', tool: 'make_lesson_plan', label: `Lesson plan for ${planTitle(plan)}`,
    args: {
      subject: str(plan.subject), gradeLevel: plan.grade, term: plan.term, week: Number(plan.week), sessions: Number(plan.sessions) || 5,
      competencies: items.map(competencyLine), // exactly the ones shown
      ...(plan.template && plan.template !== ILAW ? { templatePath: plan.template } : { format: ILAW }),
      ...(folder ? { materialsFolder: folder } : {}),
    },
  };
  return slides ? [lesson, { id: 'slides', tool: 'make_slides', label: `Slides for ${planTitle(plan)}`, dependsOn: ['plan'], args: { subject: str(plan.subject), gradeLevel: plan.grade, topic: items.map((c) => c.text).join('; ').slice(0, 300) } }] : [lesson];
}

/** The entries a run makes: every one not made yet. */
export const toMake = (plans = []) => plans.filter((p) => p.status !== 'made');

// ── What My classes shows ────────────────────────────────────────────────

/** A class's guide, for My classes. → { status: 'ready', count } | { status: 'waiting' | 'none', forGrade? } */
export function guideOf(lib, cls, files) {
  const grades = gradesOf(cls.grade);
  if (grades.length > 1) {
    const each = grades.map((g) => guideOf(lib, { ...cls, grade: gradeLabel(g) }, files));
    const stop = each.findIndex((x) => x.status !== 'ready');
    return stop < 0 ? { status: 'ready', count: each.reduce((n, x) => n + x.count, 0) } : { ...each[stop], forGrade: gradeLabel(grades[stop]) };
  }
  const { own, waiting } = confirmedFor(lib, cls, files);
  if (!own.length) return { status: waitsForReview(lib, cls, waiting) ? 'waiting' : 'none' };
  return { status: 'ready', count: new Set(own.map((e) => textKey(e.text))).size };
}
