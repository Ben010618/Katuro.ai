/**
 * learnerLog.js — how every learner of a class does on every skill, test after test.
 * One file per class in the teacher's folder (7. Intervention Plans/Learner Progress/<class>.json); nothing
 * leaves the computer. The Test Checker and Test Encoder write to it, the Intervention Teacher
 * and the Dashboard read it.
 * See docs/AGENTS_PLAN.md. Pure code.
 */
import { PROGRESS_DIR } from '../katuroFolders.js';

export const LOG_DIR = PROGRESS_DIR;
export const LOG_KIND = 'katuro-learner-log';
/** A learner below this on a skill needs intervention (decided 2026-12-10). */
export const MASTERY_THRESHOLD = 75;
/** One item says too little: a skill counts once a learner has answered this many of its items. */
export const MIN_SKILL_ITEMS = 2;
const MAX_TESTS = 300;
const MAX_ITEMS = 200;
const MAX_SKILL = 120;
const MAX_ID = 80;

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** 'ww3', or 'term 2!ww10' in a record with a sheet per term. */
const columnKeyOf = (key) => clean(key).toLowerCase().slice(0, 40);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = (o) => o && typeof o === 'object' && !Array.isArray(o);
const cleanId = (id) => clean(id).slice(0, MAX_ID);
const pct = (s) => Math.round((s.correct / s.total) * 100);

/** A class name as a file or folder name (the learner log, a robot's class folder). */
export function safeClassName(className) {
  return clean(className).replace(/[\\/:*?"<>|]+/g, '-').replace(/^\.+|\.+$/g, '').slice(0, 80).trim();
}

/** The log file of a class ("Grade 7 - Rizal - Science" → 7. Intervention Plans/Learner Progress/Grade 7 - Rizal - Science.json). */
export function logPathFor(className) {
  const name = safeClassName(className);
  return name ? `${LOG_DIR}/${name}.json` : null;
}

/** A learner's key: the 12-digit LRN, or the name (case and spacing ignored) when there is none. */
export function learnerKey({ name, lrn } = {}) {
  const l = clean(lrn).replace(/\s/g, '');
  if (/^\d{12}$/.test(l)) return l;
  const n = clean(name).toLowerCase();
  return n ? `name:${n}` : null;
}

/**
 * Items right and answered per skill, from rows of answers (1 right, 0 wrong, anything else not
 * answered), weakest first. Skills are grouped ignoring case and spacing; an item without a skill
 * counts under `fallback` (the test's title). Shared by the learner log and the test report.
 *   skills: [skill per item]   rows: [[1, 0, null, …] per learner]
 * → [{ skill, correct, total, percent }]
 */
export function skillTally(skills, rows, fallback = 'Test') {
  const bySkill = new Map();
  skills.forEach((name, i) => {
    const skill = clean(name) || clean(fallback) || 'Test';
    const k = skill.toLowerCase();
    const s = bySkill.get(k) || { skill, correct: 0, total: 0 };
    for (const row of rows) {
      const v = Array.isArray(row) ? row[i] : null;
      if (v === 0 || v === 1) { s.correct += v; s.total += 1; }
    }
    bySkill.set(k, s);
  });
  return [...bySkill.values()]
    .filter((s) => s.total)
    .map((s) => ({ ...s, percent: pct(s) }))
    .sort((a, b) => a.percent - b.percent || a.skill.localeCompare(b.skill));
}

export const emptyLog = (className) => ({ kind: LOG_KIND, version: 1, className: clean(className), learners: {}, tests: [] });

/** A saved log, checked and cleaned; or an empty log for the class when the text is missing or not a log. */
export function parseLog(text, className = '') {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return emptyLog(className);
  }
  if (!plain(raw) || raw.kind !== LOG_KIND) return emptyLog(className);
  const log = emptyLog(raw.className || className);
  for (const [k, l] of Object.entries(plain(raw.learners) ? raw.learners : {})) {
    if (k === '__proto__' || !plain(l)) continue;
    log.learners[k] = { name: clean(l.name).slice(0, 120), lrn: clean(l.lrn).slice(0, 12) };
  }
  for (const t of (Array.isArray(raw.tests) ? raw.tests : []).slice(-MAX_TESTS)) {
    const test = cleanTest(t);
    if (test) log.tests.push(test);
  }
  return log;
}

function cleanTest(t) {
  if (!plain(t) || !cleanId(t.id)) return null;
  const items = Math.min(MAX_ITEMS, Array.isArray(t.skills) ? t.skills.length : 0);
  if (!items) return null;
  const results = {};
  for (const [k, row] of Object.entries(plain(t.results) ? t.results : {})) {
    if (k === '__proto__' || !Array.isArray(row)) continue;
    results[k] = row.slice(0, items).map((v) => (v === 1 || v === 0 ? v : null));
  }
  return {
    id: cleanId(t.id),
    title: clean(t.title).slice(0, 120),
    date: clean(t.date).slice(0, 30),
    column: clean(t.column).slice(0, 40),
    columnKey: columnKeyOf(t.columnKey),
    skills: t.skills.slice(0, items).map((s) => clean(s).slice(0, MAX_SKILL)),
    results,
  };
}

/**
 * The log with one checked test in it. Recording the same test (same id) again replaces it,
 * so a test is never counted twice.
 *   test: { id, title, date?, column? (its label), columnKey? ("ww3"), skills: [per item, '' when untagged],
 *           learners: [{ name, lrn?, correct: [true | false | null per item] }] }
 * → { log } or { error }
 */
export function withTestResult(log, test) {
  const id = cleanId(test?.id);
  if (!id) return { error: 'The test has no id.' };
  const title = clean(test.title);
  const skills = (Array.isArray(test.skills) ? test.skills : []).slice(0, MAX_ITEMS).map((s) => clean(s).slice(0, MAX_SKILL) || title || 'Test');
  if (!skills.length) return { error: 'The test has no items.' };
  const learners = { ...log.learners };
  const results = {};
  for (const l of Array.isArray(test.learners) ? test.learners : []) {
    const key = learnerKey(l);
    if (!key || !Array.isArray(l.correct)) continue;
    if (own(results, key)) return { error: `${clean(l.name) || key} is in the test twice.` };
    learners[key] = { name: clean(l.name), lrn: clean(l.lrn).replace(/\s/g, '') };
    results[key] = skills.map((_, i) => (l.correct[i] === true ? 1 : l.correct[i] === false ? 0 : null));
  }
  const entry = { id, title, date: clean(test.date), column: clean(test.column).slice(0, 40), columnKey: columnKeyOf(test.columnKey), skills, results };
  const tests = [...log.tests.filter((t) => t.id !== id), entry].slice(-MAX_TESTS);
  return { log: { ...log, learners, tests } };
}

/** The log without the tests recorded in a record column ("ww3"): its scores were taken back (undone). */
export function withoutColumn(log, columnKey) {
  const c = columnKeyOf(columnKey);
  return c ? { ...log, tests: log.tests.filter((t) => t.columnKey !== c) } : log;
}

/**
 * One learner's mastery of every skill, weakest first. A skill's mastery is the learner's latest
 * test on it (so a passed re-test shows progress), or every test together when the latest has
 * fewer than `minItems` items on that skill. `trend` is each test on the skill, oldest first.
 * → [{ skill, correct, total, percent, trend: [{ id, title, date, correct, total, percent }] }]
 */
export function skillMastery(log, key, { minItems = MIN_SKILL_ITEMS } = {}) {
  const bySkill = new Map();
  for (const t of log.tests) {
    const row = t.results[key];
    if (!row) continue;
    for (const s of skillTally(t.skills, [row], t.title)) {
      const k = s.skill.toLowerCase();
      const entry = bySkill.get(k) || { skill: s.skill, trend: [] };
      entry.trend.push({ id: t.id, title: t.title, date: t.date, correct: s.correct, total: s.total, percent: s.percent });
      bySkill.set(k, entry);
    }
  }
  return [...bySkill.values()]
    .map(({ skill, trend }) => {
      const latest = trend[trend.length - 1];
      const all = trend.reduce((a, x) => ({ correct: a.correct + x.correct, total: a.total + x.total }), { correct: 0, total: 0 });
      const basis = latest.total >= minItems ? latest : all;
      return { skill, correct: basis.correct, total: basis.total, percent: pct(basis), trend };
    })
    .sort((a, b) => a.percent - b.percent || a.skill.localeCompare(b.skill));
}

/**
 * The learners who need intervention: below the threshold on a skill they have answered at
 * least `minItems` items of. Most weak skills first, then the lowest.
 * → [{ key, name, lrn, skills: [{ skill, correct, total, percent, trend }] }]
 */
export function needsHelp(log, { threshold = MASTERY_THRESHOLD, minItems = MIN_SKILL_ITEMS } = {}) {
  const out = [];
  for (const [key, l] of Object.entries(log.learners)) {
    const weak = skillMastery(log, key, { minItems }).filter((s) => s.total >= minItems && s.percent < threshold);
    if (weak.length) out.push({ key, name: l.name, lrn: l.lrn, skills: weak });
  }
  return out.sort((a, b) => b.skills.length - a.skills.length || a.skills[0].percent - b.skills[0].percent || a.name.localeCompare(b.name));
}

/**
 * The class's mastery of every skill, weakest first: every learner's own mastery (their latest
 * test on the skill) added together, so a re-test taken by a few learners does not stand for the
 * whole class.
 */
export function classMastery(log) {
  const totals = new Map();
  for (const key of Object.keys(log.learners)) {
    for (const s of skillMastery(log, key)) {
      const k = s.skill.toLowerCase();
      const t = totals.get(k) || { skill: s.skill, correct: 0, total: 0 };
      t.correct += s.correct;
      t.total += s.total;
      totals.set(k, t);
    }
  }
  return [...totals.values()]
    .map((s) => ({ ...s, percent: pct(s) }))
    .sort((a, b) => a.percent - b.percent || a.skill.localeCompare(b.skill));
}
