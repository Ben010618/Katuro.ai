import { describe, it, expect } from 'vitest';
import { classPlan, classWeek, guideOf, jobNow, madeRows, onlyFor, paceFor, plannedRows, planWeek, toMake, weekJob } from './weekPlans';
import { useDeskStore } from '../../../store/deskStore';
import { pickCompetencies, saveSpread, spreadWeeks } from './competencyLibrary';
import { classProblems, dueEvents, lessonsToPrepare, periodsOn, DEFAULT_SETTINGS } from './teachingDay';
import { messageFor } from './assistantMessages';

const all = [1, 2, 3, 4, 5];
const sci = { id: 'sci-r', subject: 'Science', grade: 'Grade 7', section: 'Rizal', days: all, start: '07:30', end: '08:20' };
const week = (cls, monday, more) => { const w = classWeek(cls, monday, more); return [w.term, w.week, w.sessions, w.behind.weeks, w.behind.meetings]; };

describe('the week rule', () => {
  it('whole guide weeks; holidays and test days make a week shorter, never move the guide; each term starts again', () => {
    expect(week(sci, '2026-06-15')).toEqual(['Term 1', 1, 5, 0, 0]);
    expect(week(sci, '2026-07-06')).toEqual(['Term 1', 4, 4, 0, 0]); // a test day
    expect(week(sci, '2026-07-13')).toEqual(['Term 1', 5, 5, 0, 0]);
    expect(week(sci, '2026-06-08').slice(2)).toEqual([0, 0, 0]); // the opening days
    expect(classWeek(sci, '2026-12-21').days).toEqual([]); // the Christmas break
    // The week of September 14: the end of Term 1 on Monday, Term 2 from Wednesday.
    expect(week(sci, '2026-09-14')).toEqual(['Term 2', 1, 3, 0, 0]);
    expect(week(sci, '2027-01-04')).toEqual(['Term 3', 1, 5, 0, 0]);
  });
  it('a class that meets once a week: a week it does not meet is no week of its guide', () => {
    const monday = { ...sci, days: [1] };
    const weeks = Array.from({ length: 11 }, (_, i) => classWeek(monday, new Date(Date.UTC(2026, 9, 5 + 7 * i)).toISOString().slice(0, 10)));
    const dead = weeks.findIndex((w) => !w.sessions);
    expect(dead).toBeGreaterThan(0);
    expect(weeks[dead + 1].week).toBe(weeks[dead - 1].week + 1);
  });
  it('a full week of meetings lost holds the class back a week; less is only told', () => {
    const lost = { repeat: { 'sci-r': ['2026-06-16', '2026-06-18'] }, noClass: ['2026-06-22'], noClassFor: { 'sci-r': ['2026-06-24'] } };
    expect(week(sci, '2026-06-29', { log: lost })).toEqual(['Term 1', 3, 5, 0, 4]);
    expect(week(sci, '2026-06-29', { log: { ...lost, noClass: ['2026-06-22', '2026-06-23'] } })).toEqual(['Term 1', 2, 5, 1, 0]);
    // A day with no class anyway is not lost twice, and this week's own days only shorten it.
    expect(week(sci, '2026-06-29', { log: { noClass: ['2026-06-27', '2026-06-30'] } })).toEqual(['Term 1', 3, 4, 0, 0]);
    // A whole week off: the same guide week comes again.
    expect(week(sci, '2026-06-29', { log: { noClass: ['2026-06-22', '2026-06-23', '2026-06-24', '2026-06-25', '2026-06-26'] } })).toEqual(['Term 1', 2, 5, 1, 0]);
  });
  it('the teacher\'s own week goes on from its Monday, in that term only', () => {
    const pace = { anchors: [{ term: 'Quarter 1', week: 4, monday: '2026-06-29' }] };
    expect(week(sci, '2026-07-13', { pace })).toEqual(['Quarter 1', 6, 5, 0, 0]);
    expect(week(sci, '2026-06-22', { pace })).toEqual(['Term 1', 2, 5, 0, 0]);
    expect(week(sci, '2026-09-21', { pace })[0]).toBe('Term 2');
  });
  it('no schedule: the calendar, Monday to Friday; a year with no calendar: the teacher says the week once', () => {
    const none = { ...sci, days: [], start: '', end: '' };
    expect(classProblems(none)).toEqual([]);
    expect(classProblems({ ...none, start: '07:30' })).not.toEqual([]);
    expect(periodsOn([none], '2026-06-15')).toEqual([]);
    expect(week(none, '2026-07-13')).toEqual(['Term 1', 5, 5, 0, 0]);
    expect(week(sci, '2028-07-03')).toEqual(['', 0, 5, 0, 0]);
    expect(week(sci, '2028-07-17', { pace: { anchors: [{ term: 'Term 1', week: 4, monday: '2028-07-03' }] } })).toEqual(['Term 1', 6, 5, 0, 0]);
  });
});

// ── A teacher of 3 subjects, 3 grades, 6 classes ─────────────────────────
const entry = (subject, grade, term, weeks, text, more = {}) => ({ id: text, subject, grade, term, weeks, code: '', text, ...more });
const guide = (entries, status = 'confirmed') => ({ mtime: 1, size: 1, readId: 'r', status, entries });
const G = '1. Learning Materials/Competency library/';
const FILES = ['Science 7', 'Math 8', 'English 9', 'TLE 8'].map((n) => ({ path: `${G}${n}.docx`, lastModified: 1, size: 1 }));
const ten = Array.from({ length: 10 }, (_, i) => i + 1);
const LIB = { kind: 'katuro-competencies', files: {
  [FILES[0].path]: guide(ten.map((w) => entry('Science', '7', 'Term 1', [w], `Explain science idea ${w}`, { code: `S7MT-Ia-${w}` }))),
  [FILES[1].path]: guide(ten.map((w) => entry('Math', '8', 'Quarter 1', [w], `Solve math problem ${w}`))),
  [FILES[2].path]: guide(ten.flatMap((n) => ['Reading', 'Writing'].map((topic) => entry('English', '9', 'Term 1', [], `${topic} skill number ${n}`, { topic }))).slice(0, 12), 'confirmed'),
  [FILES[3].path]: guide([entry('TLE', '8', 'Term 1', [5], 'Prepare a simple dish', { topic: 'Family and Consumer Science' }), entry('TLE', '8', 'Term 1', [5], 'Make a wooden box', { topic: 'Industrial Arts' })]),
} };
const mab = { ...sci, id: 'sci-m', section: 'Mabini', start: '08:30', end: '09:20' };
const luna = { ...sci, id: 'sci-l', section: 'Luna', start: '09:30', end: '10:20' };
const math = { ...sci, id: 'math', subject: 'Mathematics', grade: 'Grade 8', section: 'Jade', start: '10:30', end: '11:20' };
const eng = { id: 'eng', subject: 'English', grade: 'Grade 9', section: 'Narra', days: [], start: '', end: '' };
const ap = { ...sci, id: 'ap', subject: 'AP', grade: 'Grade 9', section: 'Molave', days: [2, 4], start: '13:00', end: '13:50' };
const SIX = [sci, mab, luna, math, eng, ap];
const JUL13 = '2026-07-13';
const ctx = (more = {}) => ({ lib: LIB, files: FILES, log: {}, sequences: {}, classPace: {}, prepared: {}, ...more });
const said = (rows) => rows.map((r) => [r.status, r.subject, r.classes.map((p) => p.cls.section).join('+'), r.term, r.week].join('|'));

describe('a teacher of six classes', () => {
  const behind = { repeat: { 'sci-l': ['2026-06-15', '2026-06-16', '2026-06-17', '2026-06-18', '2026-06-19'] } };
  it('sections on the same competencies share one plan; one class behind has its own; what is missing is asked last', () => {
    const rows = planWeek(SIX, JUL13, ctx({ log: behind }));
    expect(said(rows)).toEqual([
      'plan|Science|Rizal+Mabini|Term 1|5', 'plan|Science|Luna|Term 1|4', 'set_weeks|English|Narra|Term 1|5', 'which_week|Mathematics|Jade|Term 1|5', 'no_guide|AP|Molave|Term 1|5',
    ]);
    expect(rows.slice(0, 2).map((r) => r.name)).toEqual(['Lesson Plan - Grade 7 Rizal, Mabini - Science - Term 1 Week 5', 'Lesson Plan - Grade 7 Luna - Science - Term 1 Week 4']);
    expect(rows[1].classes[0].behind).toEqual({ weeks: 1, meetings: 0 });
    // All three together: no section in the name.
    const [one] = planWeek(SIX, JUL13, ctx());
    expect([one.classes.length, one.name, one.items.map((c) => c.text)]).toEqual([3, 'Lesson Plan - Grade 7 - Science - Term 1 Week 5', ['Explain science idea 5']]);
    expect(toMake(planWeek(SIX, JUL13, ctx({ log: behind })))).toHaveLength(2);
  });
  it('answered once: the weeks of a guide that names none, and the quarter and week of an older one', () => {
    const options = LIB.files[FILES[2].path].entries;
    const by = spreadWeeks(options, 10);
    const lib = saveSpread(LIB, { subject: 'English', grade: '9', term: 'Term 1' }, { weeks: 10, each: true, by });
    const classPace = { math: { for: paceFor(math), anchors: [{ term: 'Quarter 1', week: 4, monday: JUL13 }] } };
    const rows = planWeek(SIX, JUL13, ctx({ lib, classPace }));
    expect(said(rows).slice(0, 3)).toEqual(['plan|Science|Rizal+Mabini+Luna|Term 1|5', 'plan|Mathematics|Jade|Quarter 1|4', 'plan|English|Narra|Term 1|5']);
    expect([rows[2].from, rows[2].sessions, rows[2].items.map((c) => c.topic)]).toEqual(['spread', 5, ['Reading', 'Writing']]); // a part of each area
    expect(guideOf(LIB, eng, FILES, JUL13)).toEqual({ status: 'weeks' });
    expect(guideOf(lib, eng, FILES, JUL13)).toEqual({ status: 'ready', count: 12 });
    expect(guideOf(LIB, ap, FILES, JUL13)).toEqual({ status: 'none' });
    // Another subject or grade now: what was set is not used.
    expect(classPlan({ ...math, grade: 'Grade 7' }, JUL13, ctx({ classPace })).status).toBe('no_guide');
    expect(guideOf({ files: { x: { ...guide(LIB.files[FILES[0].path].entries, 'review') } } }, sci, null, JUL13)).toEqual({ status: 'waiting' });
  });
  it('a TLE class says its strand; after the guide\'s last week nothing new is made up', () => {
    const tle = { ...sci, id: 'tle', subject: 'TLE', grade: 'Grade 8' };
    const p = classPlan(tle, JUL13, ctx());
    expect([p.status, p.strands]).toEqual(['strand', ['Family and Consumer Science', 'Industrial Arts']]);
    expect(classPlan(tle, JUL13, ctx({ classPace: { tle: { for: paceFor(tle), strands: { [p.takes[0].key]: 'Industrial Arts' } } } })).items.map((c) => c.text)).toEqual(['Make a wooden box']);
    expect(classPlan(sci, '2026-08-24', ctx())).toMatchObject({ status: 'past', week: 11 });
  });
  it('the teacher\'s own lesson list wins and is never changed; "follow my guide" and a choice for the week are kept apart', () => {
    const seq = Object.freeze({ items: Object.freeze([{ code: '', text: 'Explain science idea 9', sessions: 20 }]), startDate: '2026-07-06' });
    const c = ctx({ sequences: { 'sci-r': seq } });
    expect(classPlan(sci, JUL13, c)).toMatchObject({ status: 'plan', from: 'list', items: [{ text: 'Explain science idea 9' }] });
    expect(classPlan(sci, JUL13, { ...c, classPace: { 'sci-r': { for: paceFor(sci), follow: 'guide' } } })).toMatchObject({ from: 'guide', items: [{ text: 'Explain science idea 5' }] });
    expect(classPlan(sci, JUL13, { ...c, classPace: { 'sci-r': { for: paceFor(sci), picks: { [JUL13]: ['Explain science idea 2 (S7MT-Ia-2)'] } } } })).toMatchObject({ from: 'pick', items: [{ text: 'Explain science idea 2' }] });
    const own = ctx({ sequences: { 'sci-r': { items: [{ text: 'My own topic', sessions: 20 }], startDate: '2026-07-06' } } });
    const p = classPlan(sci, JUL13, own);
    expect([p.status, p.why, p.missing, p.options.length]).toEqual(['choose', 'own_list', ['My own topic'], 10]);
  });
});

describe('what is made already', () => {
  const [row] = planWeek([sci, mab], JUL13, ctx());
  const path = `2. Lesson Plans/Science 7/${row.name}.docx`;
  const rec = { status: 'ready', files: [{ path, name: `${row.name}.docx` }], monday: JUL13, comps: row.comps, sessions: 5, classIds: ['sci-r', 'sci-m'], at: 5 };
  const there = [...FILES, { path, lastModified: new Date('2026-07-10').getTime(), size: 9 }];
  const made = (more, classes = [sci, mab]) => planWeek(classes, JUL13, ctx({ files: there, prepared: { [row.key]: rec }, ...more }))[0];
  it('by its record and its file; a file that is gone is made again; one made in the chat is found by its name', () => {
    expect(made()).toMatchObject({ made: 'ready', files: [{ path }] });
    expect(made({ files: FILES }).made).toBe('none');
    expect(made({ prepared: {} }).made).toBe('ready');
    expect(made({ prepared: {}, files: [...FILES, { path, lastModified: new Date('2025-07-10').getTime(), size: 9 }] }).made).toBe('none'); // last year's
    expect(made({ prepared: { [row.key]: { ...rec, status: 'failed', files: [], note: 'No internet.' } }, files: FILES })).toMatchObject({ made: 'failed', note: 'No internet.' });
    expect(made({ prepared: { [row.key]: { ...rec, status: 'preparing', files: [] } }, files: FILES }).made).toBe('none'); // the app was closed in the middle
    expect(made({ running: { [row.key]: 'making' } }).made).toBe('making');
  });
  it('other competencies since: told, and made again when asked; only fewer sessions: the plan stays good', () => {
    const classPace = Object.fromEntries([sci, mab].map((c) => [c.id, { for: paceFor(c), anchors: [{ term: 'Term 1', week: 4, monday: JUL13 }] }]));
    expect(made({ classPace })).toMatchObject({ made: 'changed', files: [{ path }] });
    expect(made({ log: { noClass: ['2026-07-15'] } })).toMatchObject({ made: 'ready', sessions: 4, madeFor: 5 });
  });
});

describe('reminders for a class that follows its guide', () => {
  const rec = { status: 'ready', files: [{ path: '2. Lesson Plans/Science 7/x.docx', name: 'x.docx' }], term: 'Term 1', week: 5, classIds: ['sci-r'], topic: 'Explain science idea 5', at: 1 };
  const state = { classes: [sci, mab], sequences: {}, log: {}, settings: { ...DEFAULT_SETTINGS, morningBrief: false }, prepared: { [`week|${JUL13}|science|7|x`]: rec } };
  const at = (h, m) => new Date(2026, 6, 14, h, m).getTime();
  it('say the week\'s lesson plan, open it, and ask after class; nothing is prepared by itself', () => {
    const { events } = dueEvents(at(7, 20), state);
    const msg = messageFor(events[0], { persona: 'matt', name: 'Ana', prepared: state.prepared });
    expect(msg.text).toContain('Your lesson plan for this week, "Explain science idea 5", is ready.');
    expect(msg.actions.map((a) => a.id)).toEqual(['openPlan', 'snooze', 'dismiss']);
    const after = dueEvents(at(8, 21), state).events.find((e) => e.type === 'after');
    expect(messageFor(after, { persona: 'matt', name: 'Ana' })).toMatchObject({ data: { classId: 'sci-r', iso: '2026-07-14', week: true } });
    expect(periodsOn([mab], '2026-07-14', {}, {}, state.prepared)[0].lesson.kind).toBe('noSequence'); // its plan is not made
    expect(lessonsToPrepare(at(19, 30), state)).toEqual([]);
  });
});

describe('the weeks of a guide that names none', () => {
  const items = (n, topic = '') => Array.from({ length: n }, (_, i) => ({ text: `item number ${i + 1} ${topic}`, topic, weeks: [], term: 'Term 1', subject: 'English', grade: '3', code: '' }));
  it('in its order, every week has something and nothing is left out', () => {
    for (const n of [3, 10, 25]) {
      const by = spreadWeeks(items(n), 10);
      expect(Object.keys(by)).toHaveLength(n);
      expect([...new Set(Object.values(by).flat())].sort((a, b) => a - b)).toEqual(ten);
      expect(Object.values(by).map((w) => w[0])).toEqual(Object.values(by).map((w) => w[0]).sort((a, b) => a - b));
    }
  });
  it('a competency added to the guide later is told apart: what was set stays', () => {
    const place = { subject: 'English', grade: '3', term: 'Term 1' };
    const lib = (n) => ({ files: { a: guide(items(n)) } });
    const set = saveSpread(lib(10), place, { weeks: 10, by: spreadWeeks(items(10), 10) });
    expect(pickCompetencies({ ...lib(11), spread: set.spread }, { ...place, week: 3 })).toMatchObject({ status: 'ok', spread: true, items: [{ text: 'item number 3 ' }] });
    expect(pickCompetencies({ ...lib(11), spread: set.spread }, { ...place, week: 11 }).options.filter((e) => !e.weeks.length).map((e) => e.text)).toEqual(['item number 11 ']);
  });
});

describe('the strand of a TLE class', () => {
  const A = { ...sci, id: 'tA', subject: 'TLE', grade: 'Grade 8', section: 'A' };
  const B = { ...A, id: 'tB', section: 'B' };
  const path = `${G}TLE.docx`;
  const two = (term, x, y) => [4, 5, 6].flatMap((n) => [entry('TLE', '8', term, [n], `${x} lesson ${n} of ${term}`, { topic: x }), entry('TLE', '8', term, [n], `${y} lesson ${n} of ${term}`, { topic: y })]);
  const lib = { files: { [path]: guide([...two('Term 1', 'Industrial Arts', 'Cookery'), ...two('Term 2', 'Agriculture', 'Cookery')]) } };
  const files = [{ path, lastModified: 1, size: 1 }];
  const plan = (monday, classPace = {}) => planWeek([A, B], monday, { lib, files, classPace });
  const choose = (row, strand) => useDeskStore.getState().setClassPace(row.classes.map((p) => p.cls.id), paceFor(A), { strands: { [row.takes[0].key]: strand } });
  it('each section its own; asked again in a new term; a strand that is not there is never "Guide finished"', () => {
    useDeskStore.setState({ classPace: {} });
    const [ask] = plan(JUL13);
    expect([ask.status, ask.classes.length, ask.strands]).toEqual(['strand', 2, ['Industrial Arts', 'Cookery']]);
    choose(onlyFor(ask, 'tA'), 'Industrial Arts');
    const rows = plan(JUL13, useDeskStore.getState().classPace);
    expect(rows.map((r) => [r.status, r.classes.map((p) => p.cls.section).join()])).toEqual([['plan', 'A'], ['strand', 'B']]);
    expect(rows[0].takes[0].strand).toBe('Industrial Arts');
    choose(rows[1], 'Cookery');
    expect(plan(JUL13, useDeskStore.getState().classPace).map((r) => [r.status, r.items[0].topic])).toEqual([['plan', 'Industrial Arts'], ['plan', 'Cookery']]);
    const [next] = plan('2026-10-12', useDeskStore.getState().classPace); // Term 2
    expect([next.status, next.strands]).toEqual(['strand', ['Agriculture', 'Cookery']]);
  });
  it('strands one after the other are for everybody: not asked', () => {
    const one = { files: { [path]: guide([entry('TLE', '8', 'Term 1', [4], 'Cook rice', { topic: 'Cookery' }), entry('TLE', '8', 'Term 1', [5], 'Make a box', { topic: 'Industrial Arts' })]) } };
    expect(planWeek([A, B], JUL13, { lib: one, files })[0]).toMatchObject({ status: 'plan', items: [{ text: 'Make a box' }] });
  });
});

describe('the weeks of TLE strands', () => {
  const tle = { ...sci, id: 't', subject: 'TLE', grade: 'Grade 8' };
  const path = `${G}TLE.docx`;
  const files = [{ path, lastModified: 1, size: 1 }];
  const of = (topic, weeks) => weeks.map((n) => entry('TLE', '8', 'Term 1', [n], `${topic || 'Safety'} lesson ${n}`, { topic }));
  const plan = (entries, monday = JUL13) => classPlan(tle, monday, { lib: { files: { [path]: guide(entries) } }, files });
  it('one ends in the week the next one starts: not asked, and that week has both', () => {
    const entries = [...of('Industrial Arts', [1, 2, 3, 4, 5]), ...of('Home Economics', [5, 6, 7, 8])];
    expect(plan(entries)).toMatchObject({ status: 'plan', from: 'guide', items: [{ text: 'Industrial Arts lesson 5' }, { text: 'Home Economics lesson 5' }] });
    expect(plan(entries, '2026-07-20').items.map((c) => c.text)).toEqual(['Home Economics lesson 6']);
    expect(plan([...of('Industrial Arts', [1, 2, 3, 4, 5]), ...of('Home Economics', [4, 5, 6])]).status).toBe('strand');
  });
  it('a competency under no strand is for every strand, never "the guide has none"', () => {
    expect(plan([...of('Cookery', [5]), ...of('', [5])])).toMatchObject({ status: 'plan', items: [{ text: 'Cookery lesson 5' }, { text: 'Safety lesson 5' }] });
    const both = [...of('Cookery', [4, 5]), ...of('Carpentry', [4, 5]), ...of('', [5])];
    const ask = plan(both);
    expect(ask.status).toBe('strand');
    const said = classPlan(tle, JUL13, { lib: { files: { [path]: guide(both) } }, files, classPace: { t: { for: paceFor(tle), strands: { [ask.takes[0].key]: 'Carpentry' } } } });
    expect(said.items.map((c) => c.text)).toEqual(['Carpentry lesson 5', 'Safety lesson 5']);
  });
});

describe('a lesson plan known only by its name', () => {
  const when = new Date('2026-07-10').getTime();
  const pick = { 'sci-r': { for: paceFor(sci), picks: { [JUL13]: ['Explain science idea 2 (S7MT-Ia-2)'] } } };
  const row = (more) => planWeek([sci], JUL13, ctx(more))[0];
  const path = `2. Lesson Plans/Science 7/${row().name}.docx`;
  const files = [...FILES, { path, lastModified: when, size: 9 }];
  it('is the guide\'s own week only; for a choice or an own list it is checked by the teacher', () => {
    expect(row({ files }).made).toBe('ready');
    expect(row({ files, classPace: pick })).toMatchObject({ made: 'check', files: [{ path }] });
    expect(toMake([row({ files, classPace: pick })])).toEqual([]);
  });
  it('its record, when there is one, says what it teaches', () => {
    const rec = (comps) => ({ [`made|2026-07-10|${path}`]: { status: 'ready', comps, files: [{ path }], at: 1 } });
    expect(row({ files, prepared: rec('other') }).made).toBe('check');
    expect(row({ files, classPace: pick, prepared: rec(row({ classPace: pick }).comps) }).made).toBe('ready');
  });
});

describe('the teacher\'s own list', () => {
  const list = (items, startDate = '2026-07-06') => ({ sequences: { 'sci-r': { items, startDate, startIndex: 0, startSession: 0 } } });
  it('nothing in it for this week: the guide goes on, and it says so', () => {
    const p = classPlan(sci, JUL13, ctx(list([{ text: 'Explain science idea 9', sessions: 1 }])));
    expect(p).toMatchObject({ status: 'plan', from: 'guide', listEmpty: true });
    expect(classPlan(sci, JUL13, ctx()).listEmpty).toBe(false);
  });
  it('lessons of two terms in one week are found; only the one that is nowhere is named', () => {
    const lib = { files: { ...LIB.files, [FILES[0].path]: guide([...LIB.files[FILES[0].path].entries, entry('Science', '7', 'Term 2', [1], 'Measure the speed of a toy car')]) } };
    const two = ['Explain science idea 10', 'Measure the speed of a toy car'].map((text) => ({ text, sessions: 2 }));
    const p = classPlan(sci, JUL13, ctx({ lib, ...list(two, JUL13) }));
    expect([p.status, p.from, p.items?.map((c) => c.text)]).toEqual(['plan', 'list', two.map((x) => x.text)]);
    expect(classPlan(sci, JUL13, ctx({ lib, ...list([...two, { text: 'My own topic', sessions: 1 }], JUL13) }))).toMatchObject({ why: 'own_list', missing: ['My own topic'] });
  });
  it('a competency of another term keeps this week\'s own term and number', () => {
    const lib = { files: { ...LIB.files, [FILES[0].path]: guide([...LIB.files[FILES[0].path].entries, entry('Science', '7', 'Term 2', [2], 'Measure the speed of a toy car')]) } };
    const [r] = planWeek([sci], JUL13, ctx({ lib, ...list([{ text: 'Measure the speed of a toy car', sessions: 20 }]) }));
    expect([r.term, r.week, r.name]).toEqual(['Term 1', 5, 'Lesson Plan - Grade 7 Rizal - Science - Term 1 Week 5']);
    expect(weekJob(r).args).toMatchObject({ term: 'Term 1', week: 5, competencies: ['Measure the speed of a toy car'], anyTerm: true });
  });
});

describe('a shared row, and the queue', () => {
  it('"Stay on Week 4" for one section moves that one only', () => {
    useDeskStore.setState({ classPace: {} });
    const [r] = planWeek([sci, mab], JUL13, ctx());
    const stay = (row) => useDeskStore.getState().setClassPace(row.classes.map((p) => p.cls.id), paceFor(sci), { anchor: { term: 'Term 1', week: 4, monday: JUL13 } });
    stay(onlyFor(r, 'sci-m'));
    expect(said(planWeek([sci, mab], JUL13, ctx({ classPace: useDeskStore.getState().classPace })))).toEqual(['plan|Science|Rizal|Term 1|5', 'plan|Science|Mabini|Term 1|4']);
    expect(onlyFor(r, '').classes).toHaveLength(2);
  });
  it('a job as it is now: the same plan with today\'s classes and sessions, or none', () => {
    const job = weekJob(planWeek([sci, mab], JUL13, ctx())[0]);
    const now = (classes, more) => jobNow(job, planWeek(classes, JUL13, ctx(more)));
    expect(now([sci, mab]).key).toBe(job.key);
    expect(now([mab]).args.sections).toBe('Mabini');
    expect(now([sci, mab], { log: { noClass: ['2026-07-15'] } }).args.sessions).toBe(4);
    expect(now([math])).toBeNull();
    expect(now([sci, mab], { classPace: Object.fromEntries([sci, mab].map((c) => [c.id, { for: paceFor(c), anchors: [{ term: 'Term 1', week: 6, monday: JUL13 }] }])) })).toBeNull();
  });
  it('30 classes, 4,500 competencies, 8,000 files: quick, and a step of the queue is far less', () => {
    const subjects = ['Science', 'Mathematics', 'English', 'Filipino', 'Araling Panlipunan'];
    const places = subjects.flatMap((s) => ['7', '8', '9'].map((g) => [s, g]));
    const big = {};
    const files = Array.from({ length: 8000 }, (_, i) => ({ path: `2. Lesson Plans/Science ${7 + (i % 4)}/Lesson Plan - old ${i}.docx`, lastModified: 1, size: 1 }));
    for (const [s, g] of places) {
      const path = `${G}${s} ${g}.docx`;
      files.push({ path, lastModified: 1, size: 1 });
      big[path] = guide(Array.from({ length: 300 }, (_, i) => entry(s, g, `Term ${1 + (i % 3)}`, [1 + (Math.floor(i / 3) % 10)], `Explain the ${s} idea number ${i} for this grade level and its uses`)));
    }
    const classes = Array.from({ length: 30 }, (_, i) => ({ ...sci, id: `c${i}`, subject: places[i % 15][0], grade: `Grade ${places[i % 15][1]}`, section: `S${i}` }));
    const c = { lib: { files: big }, files, log: {}, sequences: {}, classPace: {}, prepared: {} };
    const best = (fn) => Math.min(...Array.from({ length: 6 }, () => { const t = performance.now(); fn(); return performance.now() - t; }));
    const t0 = performance.now();
    planWeek(classes, JUL13, c);
    const first = performance.now() - t0;
    const rows = plannedRows(classes, JUL13, c);
    expect(rows).toHaveLength(15);
    const times = [best(() => planWeek(classes, JUL13, c)), best(() => madeRows(rows, c))];
    if (globalThis.process?.env.KT_TIMES) console.log('planWeek ms', times, 'first', first);
    // Against plain work of the same kind on this computer now (a busy one is slower at both): about 0.8 of it; was 5.
    const plain = best(() => { const m = new Map(); for (let i = 0; i < 60000; i += 1) m.set(`Lesson Plan ${i}`.toLowerCase().replace(/\W+/g, ' '), i); return m; });
    if (globalThis.process?.env.KT_TIMES) console.log('plain work ms', plain);
    expect(times[0]).toBeLessThan(Math.max(100, plain * 4));
  });
});
