/**
 * weekPlans.js: the week's lesson plans of a teacher with several subjects, grades and sections, by code (no AI).
 *
 *   classWeek   which week of the guide a class is in, and how many sessions it has that week
 *   planWeek    every class of My classes for one week → one row per lesson plan (sections with the same
 *               competencies and sessions share one), and one for every class that needs the teacher first
 *
 * The week rule: a class goes through its guide by whole weeks. Week 1 is the first week of the term's lessons
 * (schoolCalendar.js) in which the class meets; a holiday makes a week shorter but does not move the guide. The
 * meetings the teacher marked "Not finished" or "No class" add up: a full week of them holds the class back a week.
 * The teacher's "Stay on Week 3" / "Go to Week 5" sets the week from that Monday on (classPace.anchors). A class with
 * no schedule follows the calendar, Monday to Friday.
 *
 * classPace[classId] (deskStore): { for: 'science|7', anchors?: [{ term, week, monday }], strand?: 'Industrial Arts',
 *   follow?: 'guide' (not the teacher's own lesson list), picks?: { [monday]: [competency] } } (a multigrade class: { ['<monday>|5']: … })
 * preparedLessons['week|<monday>|science|7|<what is planned>'] (deskStore): { status, files, note, monday, term, week,
 *   sessions, comps (digest of its competencies), classIds, topic, at, workspaceId }
 */
import { CALENDARS, calendarPosition } from '../knowledge/schoolCalendar.js';
import { LESSON_PLANS_DIR, isUnder } from '../katuroFolders.js';
import { addDays, classDay, className, clock, lessonFor, mondayOf, weekday } from './teachingDay.js';
import { gradeLabel, gradesOf, subjectKey } from './learningAreas.js';
import { competencyLine, confirmedFor, pickCompetencies, textKey, waitsForReview } from './competencyLibrary.js';

const MAX_WEEKS = 45;
const unique = (xs) => [...new Set(xs)];

/** "science|7" ("science|5+6" for a multigrade class): a class's pace is kept only while its subject and grade stay the same. */
export const paceFor = (cls) => `${subjectKey(cls.subject)}|${gradesOf(cls.grade).join('+')}`;
export const paceOf = (classPace, cls) => (classPace?.[cls.id]?.for === paceFor(cls) ? classPace[cls.id] : {});

// ── The week rule ────────────────────────────────────────────────────────

const withDays = (cls) => (cls.days?.length ? cls : { ...cls, days: [1, 2, 3, 4, 5] });
const lessonOn = (cls, iso, log) => { const d = classDay(cls, iso, log); return d.meets && !d.special; };
/** The days of a week on which a class has a lesson: not a holiday, a test day, a break. */
const lessonDays = (cls, monday, log) => [0, 1, 2, 3, 4, 5].map((i) => addDays(monday, i)).filter((d) => lessonOn(cls, d, log));

/** The term whose lessons a week has. → { term: 1, year, first: its first Monday } | { none: true } (a break, test or opening week) | null (a school year KaTuro has no calendar of) */
function termOfWeek(monday) {
  const days = [0, 1, 2, 3, 4].map((i) => calendarPosition(addDays(monday, i)));
  const pos = days.find((p) => p?.block === 'instructional');
  if (!pos) return days.some(Boolean) ? { none: true } : null;
  return { term: pos.term, year: pos.schoolYear, first: mondayOf(CALENDARS[pos.schoolYear].terms.find((t) => t.term === pos.term).instructional[0]) };
}

/**
 * A class's week. → { term ('Term 1' | 'Quarter 1' | ''), week (0: only the teacher can tell), days: [iso], sessions, behind: { weeks, meetings } }
 * behind: what the marked meetings before this week add up to since the week was last set.
 */
export function classWeek(cls, monday, { log = {}, pace = {} } = {}) {
  const own = withDays(cls);
  const days = lessonDays(own, monday, log);
  const at = termOfWeek(monday);
  const out = { term: at?.term ? `Term ${at.term}` : '', week: 0, days, sessions: Math.min(5, days.length), behind: { weeks: 0, meetings: 0 } };
  if (at?.none) return { ...out, days: [], sessions: 0 };
  const a = (pace.anchors || []).filter((x) => x.monday <= monday).at(-1);
  const then = a ? termOfWeek(a.monday) : undefined;
  // What the teacher set holds for its term (of a year with no calendar: until the guide's weeks are done).
  const anchor = then !== undefined && then?.term === at?.term && then?.year === at?.year && a.monday >= addDays(monday, -7 * MAX_WEEKS) ? a : null;
  if (!anchor && !at) return out;
  let weeks = 0;
  let lost = 0;
  const repeat = new Set(log.repeat?.[cls.id] || []);
  for (let w = anchor ? anchor.monday : at.first; w < monday; w = addDays(w, 7)) {
    const planned = lessonDays(own, w);
    if (planned.length) weeks += 1;
    lost += planned.filter((d) => repeat.has(d) || !lessonOn(own, d, log)).length;
  }
  const per = own.days.length;
  const behind = { weeks: Math.floor(lost / per), meetings: lost % per };
  return { ...out, term: anchor ? anchor.term : out.term, week: Math.max(1, (anchor ? anchor.week : 1) + weeks - behind.weeks), behind };
}

// ── What a class needs that week ─────────────────────────────────────────

/** The teacher's chosen competencies (texts, codes, each a list of ways to say one), all found in one term. → { term, items } | null */
function findAll(lib, files, place, terms, wanted) {
  for (const term of terms) {
    const found = wanted.map((ways) => ways.map((c) => pickCompetencies(lib, { ...place, term, chosen: [c] }, files)).find((r) => r.status === 'ok'));
    if (found.every(Boolean)) {
      const items = found.flatMap((r) => r.items);
      return { term, items: items.filter((c, i) => items.findIndex((x) => textKey(x.text) === textKey(c.text)) === i) };
    }
  }
  return null;
}

/** Every competency of a term's list, in order (a list with no term when the class has none for it). */
export const optionsIn = (lib, place, term, files = null) => pickCompetencies(lib, { ...place, term, week: 0 }, files).options || [];

/** Where a week's chosen competencies are kept: by the Monday, and by the grade in a multigrade class. */
export const pickKey = (monday, cls, grade) => (gradesOf(cls.grade).length > 1 ? `${monday}|${gradesOf(grade)[0]}` : monday);

/**
 * One class's week. A multigrade class ("Grade 5 and 6") has one plan with the competencies of every grade, each
 * from its own guide (item.forGrade); while one grade needs something first, nothing is planned (forGrade: "Grade 6").
 */
export function classPlan(cls, monday, ctx) {
  const grades = gradesOf(cls.grade);
  if (grades.length < 2) return onePlan(cls, cls.grade, monday, ctx);
  const each = grades.map((g) => onePlan(cls, gradeLabel(g), monday, ctx));
  const stop = each.findIndex((p) => p.status !== 'plan');
  if (stop >= 0) return { ...each[stop], forGrade: gradeLabel(grades[stop]) };
  const from = ['pick', 'list', 'spread'].find((x) => each.some((p) => p.from === x)) || 'guide';
  return { ...each[0], from, items: each.flatMap((p, i) => p.items.map((c) => ({ ...c, forGrade: grades[i] }))) };
}

/**
 * One grade's week: what is planned for it, or what it needs first.
 *   status: 'plan' { items } | 'no_classes' | 'no_guide' { terms? } | 'waiting' (a guide to confirm) | 'which_week' | 'past' (the guide's
 *           weeks are done) | 'set_weeks' (its guide names none) | 'choose' { why, options } | 'strand' { strands }
 *   from: 'list' (the teacher's own lesson list) | 'pick' (chosen for this week) | 'spread' (the teacher's own weeks) | 'guide'
 */
function onePlan(cls, grade, monday, { lib, files = null, log = {}, sequences = {}, classPace = {} }) {
  const pace = paceOf(classPace, cls);
  const place = { subject: cls.subject, grade };
  const w = classWeek(cls, monday, { log, pace });
  const is = (status, more = {}) => ({ cls, ...w, status, ...more });
  if (!w.days.length) return is('no_classes');
  const { own, waiting } = confirmedFor(lib, place, files);
  if (!own.length) return is(waitsForReview(lib, place, waiting) ? 'waiting' : 'no_guide');
  if (!w.week) return is('which_week');
  const termsOf = (entries) => unique([w.term, ...entries.map((e) => e.term).filter(Boolean)]);
  const terms = termsOf(own);

  const picks = pace.picks?.[pickKey(monday, cls, grade)];
  if (picks?.length) {
    const r = findAll(lib, files, place, terms, picks.map((c) => [c]));
    if (r) return is('plan', { ...r, from: 'pick' });
  }
  const guide = pickCompetencies(lib, { ...place, term: w.term, week: w.week, strand: pace.strand }, files);
  // The teacher's own lesson list (My classes › Lessons) wins; when it has nothing for this week, the guide goes on.
  const seq = pace.follow === 'guide' ? null : sequences[cls.id];
  const mine = seq ? w.days.map((d) => lessonFor(withDays(cls), d, seq, log)).filter((l) => l.kind === 'lesson').map((l) => l.item) : [];
  const ways = unique(mine).map((it) => [it.code, it.text].filter(Boolean));
  const inGrade = (way, g) => findAll(lib, files, { ...place, grade: g }, termsOf(confirmedFor(lib, { ...place, grade: g }, files).own), [way]);
  // A multigrade class's list has the lessons of all its grades: each grade takes its own, and its guide when it has none.
  const all = gradesOf(cls.grade).map((g) => gradeLabel(g));
  const known = all.length > 1 && ways.every((way) => all.some((g) => inGrade(way, g)));
  const wanted = known ? ways.filter((way) => inGrade(way, grade)) : ways;
  if (wanted.length) {
    const r = findAll(lib, files, place, terms, wanted);
    return r ? is('plan', { ...r, from: 'list' }) : is('choose', { why: 'own_list', missing: unique(mine.map((it) => it.text)), options: terms.map((t) => optionsIn(lib, place, t, files)).find((o) => o.length) || [] });
  }
  if (guide.status === 'ok') return is('plan', { items: guide.items, from: guide.spread ? 'spread' : 'guide' });
  // An older guide in quarters: which quarter and week it is now, only the teacher can tell.
  if (guide.status === 'no_term') return guide.terms.some((t) => /^Quarter/.test(t)) && /^Term/.test(w.term) ? is('which_week', { quarters: true }) : is('no_guide', { terms: guide.terms.filter(Boolean) });
  if (guide.why === 'strands') return is('strand', { strands: unique(guide.options.filter((e) => e.weeks.includes(w.week)).map((e) => e.topic).filter(Boolean)), options: guide.options });
  if (guide.why === 'no_weeks') return own.some((e) => e.term === w.term) ? is('set_weeks', { options: guide.options }) : is('choose', { why: 'no_term', options: guide.options });
  const last = Math.max(0, ...guide.options.filter((e) => !pace.strand || e.topic === pace.strand).flatMap((e) => e.weeks));
  if (w.week > last) return /^Quarter/.test(w.term) ? is('which_week', { quarters: true }) : is('past', { options: guide.options });
  return is('choose', { why: 'no_week', options: guide.options });
}

// ── The week ─────────────────────────────────────────────────────────────

/** Short and the same every time: what a plan is made from. */
const digest = (text) => { let h = 5381; for (const ch of text) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0; return h.toString(36); };
const prefixOf = (monday, p) => `week|${monday}|${paceFor(p.cls)}|`;
const compsOf = (p) => digest([p.term, p.week, ...p.items.map((c) => textKey(c.text)).sort()].join('|'));
const keyOf = (monday, p) => prefixOf(monday, p) + (p.status === 'plan'
  ? `${compsOf(p)}-${p.sessions}`
  : `${p.status}|${p.term}|${p.week}${p.status === 'choose' ? `|${p.cls.id}` : ''}`);

/** "Lesson Plan - Grade 7 Rizal - Science - Term 1 Week 3": named as a lesson plan, so the slides and the test find it. */
export const lessonPlanName = ({ subject, gradeLevel, section = '', term, week }) => `Lesson Plan - ${[gradeLevel, section].map((x) => String(x ?? '').trim()).filter(Boolean).join(' ')} - ${subject} - ${term} Week ${week}`
  .replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();

const READY_FOR = 200 * 86400000; // a lesson plan of that name from an older school year is not this week's
/** A lesson plan file already there under this name, the newest one, or null. files: [{ path, lastModified }] */
function fileNamed(name, files, monday, taken) {
  const want = `${name}.docx`.toLowerCase();
  const since = new Date(`${monday}T12:00:00`).getTime() - READY_FOR;
  return files.filter((f) => isUnder(f.path, LESSON_PLANS_DIR) && f.path.split('/').pop().toLowerCase() === want && (f.lastModified || 0) > since && !taken.has(f.path))
    .sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0))[0] || null;
}

const ORDER = ['plan', 'choose', 'strand', 'set_weeks', 'which_week', 'waiting', 'past', 'no_guide', 'no_classes'];
/**
 * The week's lesson plans of all classes. ctx: { lib, files ([{ path, lastModified, size }]), log, sequences, classPace,
 *   prepared (this folder's preparedLessons), running: { [key]: 'making' | 'queued' } }
 * → [{ key, status, classes: [classPlan], subject, grade, term, week, sessions, items?, name?, section?, made?: 'ready' | 'making' |
 *      'queued' | 'failed' | 'changed' | 'none', files?, note?, madeFor? (its sessions, when they are fewer or more now) }], the ones that can be made first
 */
export function planWeek(classes, monday, ctx) {
  const rows = new Map();
  for (const cls of classes || []) {
    if (!subjectKey(cls.subject) || !gradesOf(cls.grade).length) continue;
    const p = classPlan(cls, monday, ctx);
    const key = keyOf(monday, p);
    if (rows.has(key)) rows.get(key).classes.push(p);
    else rows.set(key, { ...p, key, monday, subject: cls.subject, grade: gradeLabel(cls.grade), classes: [p] });
  }
  const all = [...rows.values()];
  const { prepared = {}, files = [], running = {} } = ctx;
  const here = new Set((files || []).map((f) => f.path));
  for (const row of all) {
    delete row.cls;
    if (row.status !== 'plan') continue;
    const prefix = prefixOf(monday, row.classes[0]);
    const sections = row.classes.map((p) => p.cls.section).filter(Boolean);
    // The sections are in the name only when it would not tell the plan apart: one class, or another plan for that grade.
    const others = all.some((r) => r !== row && r.status === 'plan' && r.key.startsWith(prefix));
    row.section = row.classes.length === 1 || others ? sections.join(', ') : '';
    row.sections = sections;
    row.name = lessonPlanName({ subject: row.subject, gradeLevel: row.grade, section: row.section, term: row.term, week: row.week });
    row.comps = compsOf(row);
    const there = (rec) => rec?.status === 'ready' && rec.files?.some((f) => here.has(f.path));
    const rec = prepared[row.key];
    const ids = row.classes.map((p) => p.cls.id);
    const old = Object.entries(prepared).filter(([k, r]) => k !== row.key && k.startsWith(prefix) && there(r) && r.classIds?.some((id) => ids.includes(id))).map(([, r]) => r).sort((a, b) => (b.comps === row.comps) - (a.comps === row.comps) || b.at - a.at)[0];
    const taken = new Set(Object.entries(prepared).filter(([k]) => k !== row.key && k.startsWith('week|')).flatMap(([, r]) => (r.files || []).map((f) => f.path)));
    const named = all.some((r) => r !== row && r.name === row.name) ? null : fileNamed(row.name, files || [], monday, taken);
    if (running[row.key]) row.made = running[row.key];
    else if (there(rec)) Object.assign(row, { made: 'ready', files: rec.files.filter((f) => here.has(f.path)), note: rec.note });
    // Only the number of sessions changed (a "No class" in the middle of the week): the plan stays good.
    else if (old?.comps === row.comps) Object.assign(row, { made: 'ready', files: old.files.filter((f) => here.has(f.path)), note: old.note, madeFor: old.sessions });
    else if (old) Object.assign(row, { made: 'changed', files: old.files.filter((f) => here.has(f.path)) });
    else if (named) Object.assign(row, { made: 'ready', files: [{ path: named.path, name: named.path.split('/').pop(), format: 'docx' }] });
    else if (rec?.status === 'failed') Object.assign(row, { made: 'failed', note: rec.note });
    else row.made = 'none';
  }
  return all.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
}

/** The week's rows from what KaTuroDesk has saved (deskStore's state) and the confirmed library: the panel and the chat show the same. wsId: the open folder's. */
export const weekRows = (s, monday, { lib, files, wsId }) => planWeek(s.myClasses, monday, {
  lib, files, log: s.teachingLog, sequences: s.lessonSequences, classPace: s.classPace,
  prepared: Object.fromEntries(Object.entries(s.preparedLessons || {}).filter(([, r]) => r.workspaceId === wsId)),
  running: { ...Object.fromEntries((s.weekRun?.queued || []).map((k) => [k, 'queued'])), ...(s.weekRun?.now ? { [s.weekRun.now]: 'making' } : {}) },
});
/** What a class needs from the teacher first, in short. */
export const NEEDS = { choose: 'Please choose', strand: 'Which strand?', set_weeks: 'Set the weeks once', which_week: 'Which week is it?', waiting: 'Confirm its guide', past: 'Guide finished', no_guide: 'No guide yet', no_classes: 'No classes this week' };
/** The Monday of the week to plan: on Saturday and Sunday, the week that comes. */
export const weekToPlan = (today) => ([0, 6].includes(weekday(today)) ? addDays(mondayOf(today), 7) : mondayOf(today));
/** A row's class in words: "Science 7 · Rizal, Mabini". */
export const rowTitle = (row) => [className({ subject: row.subject, grade: row.grade }), row.classes.map((p) => p.cls.section).filter(Boolean).join(', ')].filter(Boolean).join(' · ');

/** The rows "Make all lesson plans" makes: not made yet, failed, or changed since. */
export const toMake = (rows) => rows.filter((r) => r.status === 'plan' && ['none', 'failed', 'changed'].includes(r.made));

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const scheduleOf = (cls) => (cls.days?.length && cls.start ? `${cls.days.map((d) => DAY[d]).join(', ')}, ${clock(cls.start)} to ${clock(cls.end)}` : '');
/** A row as a job of the assistant's queue (prepareLesson.js): the Lesson Plan Maker's arguments, and what its record keeps. */
export function weekJob(row) {
  const times = row.classes.map((p) => [p.cls.section, scheduleOf(p.cls)]).filter(([, t]) => t);
  return {
    kind: 'week',
    key: row.key,
    cls: row.classes[0].cls,
    label: `Lesson plan for ${row.grade}${row.sections.length ? ` ${row.sections.join(', ')}` : ''}, ${row.subject}, ${row.term}, Week ${row.week}`,
    args: {
      subject: row.subject, gradeLevel: row.grade, section: row.section, sections: row.sections.join(', '), term: row.term, week: row.week, sessions: row.sessions,
      schedule: times.map(([s, t]) => (s && row.classes.length > 1 ? `${s}: ${t}` : t)).join('; '),
      competencies: row.items.map(competencyLine), // exactly the ones shown
      ...(row.classes[0].cls.materialsFolder ? { materialsFolder: row.classes[0].cls.materialsFolder } : {}),
    },
    record: { monday: row.monday, term: row.term, week: row.week, sessions: row.sessions, comps: row.comps, classIds: row.classes.map((p) => p.cls.id), topic: row.items[0].text },
  };
}

// ── What My classes shows ────────────────────────────────────────────────

/** A class's guide, for My classes. → { status: 'ready', count } | { status: 'waiting' | 'none' | 'weeks' } */
export function guideOf(lib, cls, files, monday) {
  const grades = gradesOf(cls.grade);
  if (grades.length > 1) {
    const each = grades.map((g) => guideOf(lib, { ...cls, grade: gradeLabel(g) }, files, monday));
    const stop = each.findIndex((x) => x.status !== 'ready');
    return stop < 0 ? { status: 'ready', count: each.reduce((n, x) => n + x.count, 0) } : { ...each[stop], forGrade: gradeLabel(grades[stop]) };
  }
  const { own, waiting } = confirmedFor(lib, cls, files);
  if (!own.length) return { status: waitsForReview(lib, cls, waiting) ? 'waiting' : 'none' };
  const term = classWeek(cls, monday).term;
  const here = term ? pickCompetencies(lib, { ...cls, term, week: 0 }, files) : null;
  return here?.why === 'no_weeks' && own.some((e) => e.term === term) ? { status: 'weeks' } : { status: 'ready', count: new Set(own.map((e) => textKey(e.text))).size };
}
