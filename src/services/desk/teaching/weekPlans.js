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
 * classPace[classId] (deskStore): { for: 'science|7', anchors?: [{ term, week, monday }],
 *   strands?: { ['<school year>|Term 1|8']: 'Industrial Arts' } (asked again every term),
 *   follow?: 'guide' (not the teacher's own lesson list), picks?: { [monday]: [competency] } } (a multigrade class: { ['<monday>|5']: … })
 * preparedLessons['week|<monday>|science|7|<what is planned>'] (deskStore): { status, files, note, monday, term, week,
 *   sessions, comps (digest of its competencies), classIds, topic, at, workspaceId }
 */
import { CALENDARS, calendarPosition } from '../knowledge/schoolCalendar.js';
import { LESSON_PLANS_DIR, isUnder } from '../katuroFolders.js';
import { addDays, classDay, className, clock, lessonFor, mondayOf, weekday } from './teachingDay.js';
import { gradeLabel, gradesOf, subjectKey } from './learningAreas.js';
import { competencyLine, confirmedFor, indexLibrary, pickCompetencies, textKey, waitsForReview } from './competencyLibrary.js';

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
  const out = { term: at?.term ? `Term ${at.term}` : '', year: at?.year || '', week: 0, days, sessions: Math.min(5, days.length), behind: { weeks: 0, meetings: 0 } };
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

/**
 * The teacher's chosen competencies (texts, codes, each a list of ways to say one): all in one of these terms, else
 * each in the first term that has it (a list that goes on into the next term). → { items } | null
 */
export function findAll(lib, files, place, terms, wanted) {
  const by = terms.map((term) => wanted.map((ways) => ways.map((c) => pickCompetencies(lib, { ...place, term, chosen: [c] }, files)).find((r) => r.status === 'ok')));
  const found = by.find((xs) => xs.every(Boolean)) || wanted.map((_, i) => by.map((xs) => xs[i]).find(Boolean));
  if (!found.every(Boolean)) return null;
  const items = found.flatMap((r) => r.items);
  return { items: items.filter((c, i) => items.findIndex((x) => textKey(x.text) === textKey(c.text)) === i) };
}

/** Every competency of a term's list, in order (a list with no term when the class has none for it). */
export const optionsIn = (lib, place, term, files = null) => pickCompetencies(lib, { ...place, term, week: 0 }, files).options || [];

/** The strands of a term that go on at the same time (a class takes one); [] when they follow one another, also when one ends in the week the next one starts. */
function sideBySide(options) {
  const weeks = new Map();
  for (const e of options) if (e.topic && e.weeks.length) weeks.set(e.topic, [...(weeks.get(e.topic) || []), ...e.weeks]);
  const all = [...weeks.values()].map((ns) => ({ ns: new Set(ns), from: Math.min(...ns), to: Math.max(...ns) }));
  const follows = (a, b) => a.to === b.from && a.from < b.to;
  return all.some((a, i) => all.slice(i + 1).some((b) => !follows(a, b) && !follows(b, a) && [...a.ns].some((n) => b.ns.has(n)))) ? [...weeks.keys()] : [];
}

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
  return { ...each[0], from, listEmpty: each.every((p) => p.listEmpty), takes: each.flatMap((p) => p.takes), items: each.flatMap((p, i) => p.items.map((c) => ({ ...c, forGrade: grades[i] }))) };
}

/**
 * One grade's week: what is planned for it, or what it needs first.
 *   status: 'plan' { items } | 'no_classes' | 'no_guide' { terms? } | 'waiting' (a guide to confirm) | 'which_week' | 'past' (the guide's
 *           weeks are done) | 'set_weeks' (its guide names none) | 'choose' { why, options } | 'strand' { strands }
 *   takes: [{ grade, key, strands, strand }], the strands of a TLE guide that go on side by side this term and the class's own ('' not said yet)
 *   listEmpty: the teacher has an own lesson list, with nothing in it for this week
 *   from: 'list' (the teacher's own lesson list) | 'pick' (chosen for this week) | 'spread' (the teacher's own weeks) | 'guide'
 */
function onePlan(cls, grade, monday, { lib, files = null, log = {}, sequences = {}, classPace = {} }) {
  const pace = paceOf(classPace, cls);
  const place = { subject: cls.subject, grade };
  const w = classWeek(cls, monday, { log, pace });
  const is = (status, more = {}) => ({ cls, ...w, takes: [], status, ...more });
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
  // The strand is said again every term, and whenever the one said is not in the term's guide.
  const strands = subjectKey(cls.subject) === 'tle' ? sideBySide(optionsIn(lib, place, w.term, files)) : [];
  const strandKey = `${w.year}|${w.term}|${gradesOf(grade)[0]}`;
  const strand = strands.includes(pace.strands?.[strandKey]) ? pace.strands[strandKey] : '';
  const takes = strands.length ? [{ grade, key: strandKey, strands, strand }] : [];
  const guide = pickCompetencies(lib, { ...place, term: w.term, week: w.week, strand }, files);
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
    return r ? is('plan', { ...r, from: 'list' }) : is('choose', { why: 'own_list', missing: wanted.filter((way) => !findAll(lib, files, place, terms, [way])).map((way) => way.at(-1)), options: terms.map((t) => optionsIn(lib, place, t, files)).find((o) => o.length) || [] });
  }
  const listEmpty = Boolean(seq?.items?.length);
  if (strands.length && !strand) return is('strand', { takes, strands, listEmpty });
  // The week one strand ends and the next one starts: both are its lessons.
  if (guide.why === 'strands' && !strands.length) return is('plan', { takes, listEmpty, items: guide.options.filter((e) => e.weeks.includes(w.week)), from: guide.spread ? 'spread' : 'guide' });
  if (guide.status === 'ok') return is('plan', { takes, listEmpty, items: guide.items, from: guide.spread ? 'spread' : 'guide' });
  // An older guide in quarters: which quarter and week it is now, only the teacher can tell.
  if (guide.status === 'no_term') return guide.terms.some((t) => /^Quarter/.test(t)) && /^Term/.test(w.term) ? is('which_week', { quarters: true }) : is('no_guide', { terms: guide.terms.filter(Boolean) });
  if (guide.why === 'no_weeks') return own.some((e) => e.term === w.term) ? is('set_weeks', { options: guide.options }) : is('choose', { why: 'no_term', options: guide.options });
  const last = Math.max(0, ...guide.options.filter((e) => !strand || !e.topic || e.topic === strand).flatMap((e) => e.weeks));
  if (w.week > last) return /^Quarter/.test(w.term) ? is('which_week', { quarters: true }) : is('past', { takes, listEmpty, options: guide.options });
  return is('choose', { takes, listEmpty, why: 'no_week', options: guide.options });
}

// ── The week ─────────────────────────────────────────────────────────────

/** Short and the same every time: what a plan is made from. */
const digest = (text) => { let h = 5381; for (const ch of text) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0; return h.toString(36); };
const prefixOf = (monday, p) => `week|${monday}|${paceFor(p.cls)}|`;
/** What a lesson plan teaches, in short: its term, week and competencies. */
export const compsOf = (p) => digest([p.term, p.week, ...p.items.map((c) => textKey(c.text)).sort()].join('|'));
const keyOf = (monday, p) => prefixOf(monday, p) + (p.status === 'plan'
  ? `${compsOf(p)}-${p.sessions}`
  : `${p.status}|${p.term}|${p.week}|${p.takes.map((x) => x.strand).join('+')}${p.status === 'choose' ? `|${p.cls.id}` : ''}`);

/** "Lesson Plan - Grade 7 Rizal - Science - Term 1 Week 3": named as a lesson plan, so the slides and the test find it. */
export const lessonPlanName = ({ subject, gradeLevel, section = '', term, week }) => `Lesson Plan - ${[gradeLevel, section].map((x) => String(x ?? '').trim()).filter(Boolean).join(' ')} - ${subject} - ${term} Week ${week}`
  .replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();

const READY_FOR = 200 * 86400000; // a lesson plan of that name from an older school year is not this week's
/** The newest lesson plan of each name. files: [{ path, lastModified }] → { name in small letters: [file], newest first } */
function plansByName(files) {
  const out = new Map();
  for (const f of files) {
    if (!/\.docx$/i.test(f.path) || !isUnder(f.path, LESSON_PLANS_DIR)) continue;
    const name = f.path.split('/').pop().toLowerCase();
    if (!out.has(name)) out.set(name, []);
    out.get(name).push(f);
  }
  for (const xs of out.values()) xs.sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0));
  return out;
}

const ORDER = ['plan', 'choose', 'strand', 'set_weeks', 'which_week', 'waiting', 'past', 'no_guide', 'no_classes'];
/** The week's rows, before what is made already. ctx: { lib, files, log, sequences, classPace } */
export function plannedRows(classes, monday, ctx) {
  const quick = { ...ctx, lib: indexLibrary(ctx.lib, ctx.files) };
  const rows = new Map();
  for (const cls of classes || []) {
    if (!subjectKey(cls.subject) || !gradesOf(cls.grade).length) continue;
    const p = classPlan(cls, monday, quick);
    const key = keyOf(monday, p);
    if (rows.has(key)) rows.get(key).classes.push(p);
    else rows.set(key, { ...p, key, monday, subject: cls.subject, grade: gradeLabel(cls.grade), classes: [p] });
  }
  const all = [...rows.values()];
  for (const row of all) {
    delete row.cls;
    if (row.status !== 'plan') continue;
    row.from = row.classes.map((p) => p.from).find((x) => x !== 'guide') || 'guide'; // by the guide only when it is so for all of them
    const prefix = prefixOf(monday, row.classes[0]);
    const sections = row.classes.map((p) => p.cls.section).filter(Boolean);
    // The sections are in the name only when it would not tell the plan apart: one class, or another plan for that grade.
    const others = all.some((r) => r !== row && r.status === 'plan' && r.key.startsWith(prefix));
    row.section = row.classes.length === 1 || others ? sections.join(', ') : '';
    row.sections = sections;
    row.name = lessonPlanName({ subject: row.subject, gradeLevel: row.grade, section: row.section, term: row.term, week: row.week });
    row.comps = compsOf(row);
  }
  return all.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
}

/**
 * The same rows with what is made already (light: again on every step of the queue). ctx: { prepared (this folder's
 * preparedLessons), files, running: { [key]: 'making' | 'queued' } }
 *   made: 'ready' | 'making' | 'queued' | 'failed' | 'changed' (made for other competencies) | 'none' |
 *         'check' (a lesson plan of that name is there, but what it teaches is not known to be this: never handed on)
 */
export function madeRows(rows, { prepared = {}, files = [], running = {} }) {
  const here = new Set((files || []).map((f) => f.path));
  const names = plansByName(files || []);
  const records = Object.entries(prepared);
  const teaches = new Map(); // a file's path → what it was made from, by its newest record
  for (const [, r] of records.filter(([, x]) => x.comps && x.status === 'ready').sort((a, b) => a[1].at - b[1].at)) for (const f of r.files || []) teaches.set(f.path, r.comps);
  const there = (rec) => rec?.status === 'ready' && rec.files?.some((f) => here.has(f.path));
  return rows.map((planned) => {
    if (planned.status !== 'plan') return planned;
    const row = { ...planned };
    const prefix = prefixOf(row.monday, row.classes[0]);
    const rec = prepared[row.key];
    const ids = row.classes.map((p) => p.cls.id);
    const filesOf = (r) => r.files.filter((f) => here.has(f.path));
    const old = records.filter(([k, r]) => k !== row.key && k.startsWith(prefix) && there(r) && r.classIds?.some((id) => ids.includes(id))).map(([, r]) => r).sort((a, b) => (b.comps === row.comps) - (a.comps === row.comps) || b.at - a.at)[0];
    const taken = new Set(records.filter(([k]) => k !== row.key && k.startsWith('week|')).flatMap(([, r]) => (r.files || []).map((f) => f.path)));
    const since = new Date(`${row.monday}T12:00:00`).getTime() - READY_FOR;
    const named = rows.some((r) => r !== planned && r.name === row.name) ? null
      : (names.get(`${row.name}.docx`.toLowerCase()) || []).find((f) => (f.lastModified || 0) > since && !taken.has(f.path));
    if (running[row.key]) row.made = running[row.key];
    else if (there(rec)) Object.assign(row, { made: 'ready', files: filesOf(rec), note: rec.note });
    // Only the number of sessions changed (a "No class" in the middle of the week): the plan stays good.
    else if (old?.comps === row.comps) Object.assign(row, { made: 'ready', files: filesOf(old), note: old.note, madeFor: old.sessions });
    else if (old) Object.assign(row, { made: 'changed', files: filesOf(old) });
    else if (named) {
      // A name tells the class and the week, not the competencies: known by its record, else only for the guide's own.
      const known = teaches.get(named.path);
      const fits = known ? known === row.comps : row.from === 'guide';
      Object.assign(row, { made: fits ? 'ready' : 'check', files: [{ path: named.path, name: named.path.split('/').pop(), format: 'docx' }] });
    } else if (rec?.status === 'failed') Object.assign(row, { made: 'failed', note: rec.note });
    else row.made = 'none';
    return row;
  });
}

/**
 * The week's lesson plans of all classes: plannedRows, then madeRows. The ones that can be made come first.
 * → [{ key, status, classes: [classPlan], subject, grade, term, week, sessions, items?, name?, section?, made?, files?,
 *      note?, madeFor? (its sessions, when they are fewer or more now) }]
 */
export const planWeek = (classes, monday, ctx) => madeRows(plannedRows(classes, monday, ctx), ctx);

/** This folder's records and the queue's state, for madeRows. s: deskStore's state; wsId: the open folder's. */
export const madeNow = (s, wsId) => ({
  prepared: Object.fromEntries(Object.entries(s.preparedLessons || {}).filter(([, r]) => r.workspaceId === wsId)),
  running: { ...Object.fromEntries((s.weekRun?.queued || []).map((k) => [k, 'queued'])), ...(s.weekRun?.now ? { [s.weekRun.now]: 'making' } : {}) },
});
/** The week's rows from what KaTuroDesk has saved (deskStore's state) and the confirmed library: the chat, the queue and the panel show the same. */
export const weekRows = (s, monday, { lib, files, wsId }) => planWeek(s.myClasses, monday, {
  lib, files, log: s.teachingLog, sequences: s.lessonSequences, classPace: s.classPace, ...madeNow(s, wsId),
});
/**
 * A job of the queue as it is now: the same lesson plan, with today's classes and sessions. null when its class was
 * removed, or its week or competencies are others now.
 */
export function jobNow(job, rows) {
  const plans = rows.filter((r) => r.status === 'plan');
  const same = plans.find((r) => r.key === job.key);
  if (same) return weekJob(same);
  const { comps, classIds } = job.record;
  const row = plans.find((r) => r.comps === comps && r.classes.some((p) => classIds.includes(p.cls.id)));
  return row && ['none', 'failed', 'changed'].includes(row.made) ? weekJob(row) : null;
}
/** A row for one of its classes only, or all of them (id ''): what the teacher changes is for these. */
export const onlyFor = (row, id) => (id && row.classes.some((p) => p.cls.id === id) ? { ...row, classes: row.classes.filter((p) => p.cls.id === id) } : row);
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
      anyTerm: true, // the teacher's own list or choice may be of another term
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
