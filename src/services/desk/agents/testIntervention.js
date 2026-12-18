/**
 * testIntervention.js — the Intervention Teacher's work on one recorded test (numbered-workflow phase 7).
 * Pure code: the numbers are exact (no AI), the AI only writes the strategies and the materials.
 *
 *   analyzeTest()     the item analysis (depedGrading.analyzeItems), the class's mastery per skill and the
 *                     learners below the mastery line (learnerLog's own rules, on this test alone)
 *   lessonsFor()      the weak skills' lessons: lesson plans in 2. Lesson Plans whose competencies or
 *                     objectives name the skill (never a guess: no match, no lesson)
 *   aiRequest() / cleanAiPlan()   what the AI is asked (skills, numbers, lessons; never a learner's name)
 *   planSpec() / materialsSpec()  the Word files
 */
import { analyzeItems } from '../depedGrading.js';
import { testResults } from '../bubble/tests.js';
import { MASTERY_THRESHOLD, emptyLog, withTestResult, needsHelp, classMastery } from './learnerLog.js';
import { lessonFromParsed } from './lessonHandoff.js';
import { GROUNDING_RULES } from '../agent/grounding.js';

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const norm = (s) => clean(s).toLowerCase().replace(/[^a-z0-9ñ]+/g, ' ').trim();
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** The weak skills the plan and the AI work on (the weakest first). */
export const MAX_WEAK = 5;

/**
 * One recorded test, from its manifest and check file (KaTuroDesk's key).
 * → { checked, skills: [per item], analysis, mastery: [{ skill, correct, total, percent }], weak: [...mastery below the line],
 *     help: [{ name, lrn, skills: [{ skill, percent, correct, total }] }], groups: [{ skill, percent, learners: [{ name, lrn, percent, correct, total }] }] }
 */
export function analyzeTest({ quiz, key, sheets = {}, decisions = {}, threshold = MASTERY_THRESHOLD }) {
  const learners = key ? testResults(quiz, key, sheets, decisions) : [];
  const skills = Array.from({ length: quiz.items }, (_, i) => clean(Array.isArray(quiz.skills) ? quiz.skills[i] : '') || clean(quiz.title) || 'Test');
  const analysis = analyzeItems(
    learners.map((l) => ({ name: l.name, responses: l.correct.map((x) => (x ? 1 : 0)) })),
    skills.map((competency, i) => ({ number: i + 1, competency })),
    { lmcThreshold: threshold },
  );
  // The learner log's own rules (mastery per skill, at least 2 items, below the line), on this test alone.
  const one = withTestResult(emptyLog(quiz.className || ''), { id: 'this-test', title: quiz.title, skills, learners });
  const log = one.log || emptyLog('');
  const mastery = classMastery(log);
  const weak = mastery.filter((s) => s.percent < threshold);
  const help = needsHelp(log, { threshold }).map(({ name, lrn, skills: s }) => ({ name, lrn, skills: s.map(({ skill, percent, correct, total }) => ({ skill, percent, correct, total })) }));
  const groups = weak.map((w) => ({
    skill: w.skill,
    percent: w.percent,
    learners: help
      .flatMap((h) => h.skills.filter((s) => s.skill.toLowerCase() === w.skill.toLowerCase()).map((s) => ({ name: h.name, lrn: h.lrn, percent: s.percent, correct: s.correct, total: s.total })))
      .sort((a, b) => a.percent - b.percent || a.name.localeCompare(b.name)),
  }));
  return { checked: learners.length, skills, analysis, mastery, weak, help, groups };
}

/**
 * What the recorded results are, for "never twice": the key, the skills and every learner's items.
 * → a string to hash
 */
export function resultsFingerprintText(quiz, key, sheets, decisions) {
  const rows = (key ? testResults(quiz, key, sheets, decisions) : [])
    .map((l) => `${l.lrn || l.name.toLowerCase()}:${l.correct.map((x) => (x ? 1 : 0)).join('')}`)
    .sort();
  return JSON.stringify({ key, skills: quiz.skills || [], items: quiz.items, rows });
}

/**
 * The lesson plans that teach each weak skill: a competency or objective of the plan (its text without
 * the code, as the Test Maker tagged the items) is the skill. → Map(skill lower-case → [{ path, title }])
 *   lessons: [{ path, parsed }] (the files of 2. Lesson Plans, read)
 */
export function lessonsFor(weak, lessons) {
  const read = lessons.map(({ path, parsed }) => lessonFromParsed(parsed, { path })).filter(Boolean);
  const out = new Map();
  for (const w of weak) {
    const k = norm(w.skill);
    const found = read
      .filter((l) => [...(l.competencies || []), ...(l.objectives || [])].some((c) => norm(c) === k))
      .map((l) => ({ path: l.path, title: l.title }));
    if (found.length) out.set(w.skill.toLowerCase(), found.slice(0, 3));
  }
  return out;
}

/** The class's grade and subject, from the test's class ("Grade 7 - Rizal - Science"). */
function classParts(className) {
  const parts = clean(className).split(/\s+-\s+/);
  return { grade: /^grade\s+\d+/i.test(parts[0] || '') ? parts[0] : '', subject: parts.length > 2 ? parts.slice(2).join(' - ') : '' };
}

/** A skill's line in a prompt: at most this long. */
const MAX_LINE = 200;
const skillId = (i) => `S${i + 1}`;

/**
 * The AI's job: per weak skill (S1…S5, the AI answers by id), strategies, a group activity and a short
 * remediation worksheet. Only the skills, the class's numbers (percent, counts), the grade, the subject
 * and the lessons' titles are sent, through `mask` (the chat's name masker: a learner's name in a title
 * or a skill becomes "Learner 01"); never the learners themselves.
 */
export function aiRequest({ quiz, result, lessons, threshold = MASTERY_THRESHOLD, mask = (x) => x }) {
  const { grade, subject } = classParts(quiz.className);
  const lines = result.groups.slice(0, MAX_WEAK).map((g, i) => {
    const l = lessons.get(g.skill.toLowerCase());
    const line = `${skillId(i)}. ${mask(g.skill)}: class mastery ${g.percent}%, ${plural(g.learners.length, 'learner')} below ${threshold}%${l ? ` (lesson: ${l.map((x) => mask(x.title)).join('; ')})` : ''}`;
    return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE - 1)}…` : line;
  });
  return {
    system: `You are KaTuro's Intervention Teacher, a DepEd (Philippines) teacher planning remediation (MATATAG curriculum).\n${GROUNDING_RULES}`,
    prompt: [
      `A test "${mask(clean(quiz.title))}"${subject ? ` in ${subject}` : ''}${grade ? ` for ${grade}` : ''} was checked: ${result.checked} learners. The competencies below (S1, S2, …) are below ${threshold}% mastery.`,
      ...lines,
      '\nFor EACH competency write: 2 to 4 teaching strategies for re-teaching it; one small-group activity for the learners below the line; and a short remediation worksheet (a title, one line of instructions for the learner, and 5 practice items with no answers shown).',
      'Return ONLY JSON: {"skills": [{"id": the competency\'s id (S1, S2, …), "strategies": [string], "groupActivity": string, "worksheet": {"title": string, "instructions": string, "items": [string]}}]}.',
    ].join('\n'),
    json: true,
    maxTokens: 1500 + lines.length * 700,
  };
}

/**
 * The AI's answers per skill, checked: an answer is for one of `skills` by its id (S1… in their order) or,
 * failing that, by the skill's exact text; others are dropped, the first answer per skill counts.
 *   pick(answer) → the cleaned value, or null to drop it
 * → Map(skill lower-case → value). Shared by the Intervention Teacher's plans (automatic and asked for).
 */
export function bySkill(raw, skills, pick) {
  const byId = new Map(skills.map((sk, i) => [skillId(i).toLowerCase(), sk.toLowerCase()]));
  const byText = new Set(skills.map((sk) => sk.toLowerCase()));
  const out = new Map();
  for (const a of Array.isArray(raw?.skills) ? raw.skills : []) {
    const id = clean(a?.id).toLowerCase();
    const text = clean(a?.skill).toLowerCase();
    const skill = byId.get(id) || (byText.has(text) ? text : '');
    if (!skill || out.has(skill)) continue;
    const value = pick(a);
    if (value) out.set(skill, value);
  }
  return out;
}

/** The AI's reply, checked: only the asked skills, short texts. → Map(skill lower-case → { strategies, groupActivity, worksheet }) */
export function cleanAiPlan(raw, skills) {
  const list = (x, max, len) => (Array.isArray(x) ? x.map((v) => clean(v).slice(0, len)).filter(Boolean).slice(0, max) : []);
  return bySkill(raw, skills, (a) => {
    const strategies = list(a.strategies, 4, 300);
    const groupActivity = clean(a.groupActivity).slice(0, 500);
    const w = a.worksheet || {};
    const worksheet = { title: clean(w.title).slice(0, 120), instructions: clean(w.instructions).slice(0, 300), items: list(w.items, 8, 300) };
    return strategies.length || groupActivity || worksheet.items.length ? { strategies, groupActivity, worksheet } : null;
  });
}

/** The class's mastery per skill as a table (both intervention plans). */
export const masteryTable = (mastery, threshold, status = ['Re-teach', 'Mastered']) => ({
  type: 'table',
  columns: ['Competency / skill', 'Class mastery', 'Status'],
  rows: mastery.map((m) => [m.skill, `${m.percent}%`, m.percent < threshold ? status[0] : status[1]]),
});

export const AI_PENDING_NOTE = 'The strategies and the learning materials will be written when the AI is available. KaTuroDesk tries again by itself.';

/**
 * The intervention plan (Word): the numbers, then per competency to re-teach its lessons, strategies
 * (AI) and its group of learners. ai: cleanAiPlan's Map, or null while the AI is not available.
 *   doc: { header, meta, signatures } (the teacher's profile, tools.js headerFor/baseMeta/teacherSignatures)
 */
export function planSpec({ testName, result, lessons, ai, doc, threshold = MASTERY_THRESHOLD }) {
  const a = result.analysis;
  const groups = result.groups.slice(0, MAX_WEAK);
  const blocks = [
    { type: 'paragraph', text: `**Checked:** ${result.checked} learners   **MPS:** ${a.mps}% (${a.masteryLevel})   **Need help:** ${result.help.length} (below ${threshold}% on a competency)` },
    { type: 'heading', level: 2, text: 'Class mastery by competency' },
    masteryTable(result.mastery, threshold),
    { type: 'heading', level: 2, text: 'Least mastered items' },
    a.leastMastered.length
      ? { type: 'table', columns: ['Item', 'Competency', '% correct'], rows: a.leastMastered.map((it) => [String(it.number), it.competency, `${it.percentCorrect}%`]) }
      : { type: 'paragraph', text: `No item is below ${threshold}% correct.` },
  ];
  if (!groups.length) {
    blocks.push({ type: 'paragraph', text: `Every competency of this test is at ${threshold}% or above: no re-teaching is needed.` });
  } else {
    if (!ai) blocks.push({ type: 'paragraph', text: `**Note:** ${AI_PENDING_NOTE}` });
    for (const g of groups) {
      const plan = ai?.get(g.skill.toLowerCase());
      const taught = lessons.get(g.skill.toLowerCase());
      blocks.push(
        { type: 'heading', level: 2, text: `Re-teach: ${g.skill} (class ${g.percent}%)` },
        { type: 'paragraph', text: taught ? `**Lesson:** ${taught.map((l) => `${l.title} (${l.path})`).join('; ')}` : '**Lesson:** no lesson plan in 2. Lesson Plans names this competency.' },
      );
      if (plan?.strategies.length) blocks.push({ type: 'paragraph', text: '**Strategies:**' }, { type: 'bullets', items: plan.strategies });
      if (plan?.groupActivity) blocks.push({ type: 'paragraph', text: `**Group activity:** ${plan.groupActivity}` });
      blocks.push(g.learners.length
        ? { type: 'table', columns: ['Learner', 'Mastery', 'Re-test date', 'Re-test result'], rows: g.learners.map((l) => [l.name, `${l.percent}% (${l.correct}/${l.total})`, '', '']), widths: [3.4, 1.6, 1.4, 1.4] }
        : { type: 'paragraph', text: 'No learner is below the line on this competency alone (it has too few items for each learner); re-teach it to the class.' });
    }
  }
  return {
    title: `Intervention Plan - ${testName}`,
    header: doc.header,
    meta: doc.meta,
    blocks,
    signatures: doc.signatures,
  };
}

/** The learning materials (Word): one remediation worksheet per competency to re-teach (AI). null when there is none. */
export function materialsSpec({ testName, result, ai, doc }) {
  const sheets = result.groups.slice(0, MAX_WEAK).map((g) => ({ g, plan: ai?.get(g.skill.toLowerCase()) })).filter((x) => x.plan?.worksheet.items.length);
  if (!sheets.length) return null;
  return {
    title: `Learning Materials - ${testName}`,
    header: doc.header,
    meta: doc.meta,
    blocks: sheets.flatMap(({ g, plan }) => [
      { type: 'heading', level: 2, text: plan.worksheet.title || `Practice: ${g.skill}` },
      { type: 'paragraph', text: `**Competency:** ${g.skill}` },
      { type: 'paragraph', text: 'Name: ____________________   Date: __________' },
      ...(plan.worksheet.instructions ? [{ type: 'paragraph', text: `**Instructions:** ${plan.worksheet.instructions}` }] : []),
      { type: 'questions', items: plan.worksheet.items },
    ]),
    signatures: [],
  };
}
