/**
 * interventionTools.js — the Intervention Teacher.
 *
 *   "Who needs intervention in Grade 7 - Rizal - Science?" / "Make an intervention plan"
 *     → the class's learner log (7. Intervention Plans/Learner Progress/<class>.json, written each time a
 *       test's scores are recorded) → the learners below 75% mastery on a skill, grouped by skill
 *     → Intervention Plans/<class>/Intervention Plan - <class>.docx (its own folder): class mastery by skill, then per
 *       weak skill an activity, its learners, their progress and a re-test line to fill in.
 *
 * Only the skills (and the class's grade and subject) go to the AI, for the activities; learner
 * names never do. Nothing is guessed: with several classes, KaTuro asks which one.
 */

import { robotFolderOf } from '../agents/roster.js';
import { normalizeDocumentSpec } from '../docSpec.js';
import { classNameOfRecord, parseClassRecordFileName } from '../records/classRecords.js';
import { LOG_DIR, MASTERY_THRESHOLD, parseLog, needsHelp, classMastery, safeClassName } from '../agents/learnerLog.js';
import { needsInfo, headerFor, teacherSignatures, baseMeta } from './tools.js';
import { GROUNDING_RULES } from './grounding.js';

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** Beside the Word plan: the plan's skills and learners, for a re-test from the plan (make_test fromPlan). */
export const planFileName = (className) => `KaTuro intervention plan - ${safeClassName(className)}.json`;

/** The class's newest intervention plan (skills and their learners) among the folder's files, or null. */
export async function readPlan(className, ctx) {
  const want = safeClassName(className).toLowerCase();
  const name = planFileName(className).toLowerCase();
  const paths = ctx.allFiles().map((f) => f.path).filter((p) => p.split('/').pop().toLowerCase() === name);
  let latest = null;
  for (const p of paths) {
    try {
      const plan = JSON.parse(new TextDecoder().decode(await ctx.readBytes(p)));
      if (safeClassName(plan?.className).toLowerCase() !== want || !Array.isArray(plan.skills)) continue;
      if (!latest || String(plan.madeAt || '') > String(latest.madeAt || '')) latest = plan;
    } catch { /* not a plan */ }
  }
  return latest;
}
const FALLBACK_ACTIVITY = 'Reteach the skill in a small group with worked examples, then guided practice and a short exit check.';

/** The classes that have a learner log in the folder. → [{ className, path }] */
export function loggedClasses(paths = []) {
  const dir = `${LOG_DIR.toLowerCase()}/`;
  return paths
    .filter((p) => String(p).toLowerCase().startsWith(dir) && /\.json$/i.test(p) && !String(p).slice(dir.length).includes('/'))
    .map((p) => ({ className: p.split('/').pop().replace(/\.json$/i, ''), path: p }))
    .sort((a, b) => a.className.localeCompare(b.className));
}

/** The class to plan for: the one asked for, or the only one with a log. → { className, path } or throws needsInfo. */
export function chooseClass({ className, recordPath, paths }) {
  const logs = loggedClasses(paths);
  const asked = clean(recordPath ? classNameOfRecord(recordPath) : className).toLowerCase();
  if (asked) {
    const exact = logs.find((l) => l.className.toLowerCase() === asked);
    if (exact) return exact;
    const partial = logs.filter((l) => l.className.toLowerCase().includes(asked));
    if (partial.length === 1) return partial[0];
  }
  if (!logs.length) {
    throw needsInfo('No test scores are recorded in a class record yet, so there is no learner progress to look at. Make a test for a class, check it, and record the scores; then ask me again.');
  }
  if (!asked && logs.length === 1) return logs[0];
  throw needsInfo(`${asked ? `I could not tell which class "${clean(recordPath ? classNameOfRecord(recordPath) : className)}" is. ` : ''}Which class? Classes with recorded tests: ${logs.slice(0, 8).map((l) => l.className).join('; ')}.`);
}

/** The AI's activities, checked: one short activity per asked skill (others are dropped). → Map(skill lower-case → text) */
export function cleanActivities(raw, skills) {
  const wanted = new Set(skills.map((s) => s.toLowerCase()));
  const out = new Map();
  for (const a of Array.isArray(raw?.skills) ? raw.skills : []) {
    const skill = clean(a?.skill).toLowerCase();
    const activity = clean(a?.activity).slice(0, 400);
    if (wanted.has(skill) && activity && !out.has(skill)) out.set(skill, activity);
  }
  return out;
}

/** "0% → 50% → 100%" (each test on the skill, oldest first). */
const trendText = (trend) => trend.map((t) => `${t.percent}%`).join(' → ');

export const INTERVENTION_TOOLS = {
  plan_intervention: {
    label: 'Plan intervention',
    description: "The Intervention Teacher: find the learners of ONE class who need intervention (below 75% mastery on a skill in the tests recorded so far, from the class's learner progress kept in 7. Intervention Plans/Learner Progress) and make a Word Intervention Plan in Intervention Plans/<class>: the class's mastery by skill, then per weak skill a remedial activity, its learners with their mastery and progress (a re-test result shows), and a re-test line. Use for \"who needs intervention / remediation / help\", \"intervention plan\", \"learner progress\", \"who is below 75%\". className = the class (its class record's name, e.g. \"Grade 7 - Rizal - Science\") or recordPath = its E-Class Record.",
    args: '{ "className"?: string, "recordPath"?: string, "threshold"?: number }',
    async run({ className = '', recordPath = '', threshold = MASTERY_THRESHOLD }, ctx, report) {
      const paths = ctx.allFiles().map((f) => f.path);
      const chosen = chooseClass({ className, recordPath, paths });
      report(`Reading the learner progress of ${chosen.className}…`);
      const log = parseLog(new TextDecoder().decode(await ctx.readBytes(chosen.path)), chosen.className);
      if (!log.tests.length) throw needsInfo(`${chosen.className} has no recorded tests yet. Record a test's scores first.`);
      const limit = Number.isFinite(Number(threshold)) && threshold > 0 && threshold <= 100 ? Number(threshold) : MASTERY_THRESHOLD;
      const help = needsHelp(log, { threshold: limit });
      const skillsOfClass = classMastery(log);
      const tests = `${log.tests.length} recorded test${log.tests.length === 1 ? '' : 's'}`;

      if (!help.length) {
        return {
          summary: `Good news: no learner in ${chosen.className} is below ${limit}% on a skill (${tests}). ${skillsOfClass.length ? `Class mastery: ${skillsOfClass.map((s) => `${s.skill} ${s.percent}%`).join(', ')}.` : ''}`.trim(),
          data: { className: chosen.className, needsHelp: 0 },
        };
      }

      // Learners grouped by the skill they need help on.
      const bySkill = new Map();
      for (const h of help) {
        for (const s of h.skills) {
          const k = s.skill.toLowerCase();
          const g = bySkill.get(k) || { skill: s.skill, learners: [] };
          g.learners.push({ name: h.name, ...s });
          bySkill.set(k, g);
        }
      }
      const groups = [...bySkill.values()].sort((a, b) => b.learners.length - a.learners.length || a.skill.localeCompare(b.skill));
      for (const g of groups) g.learners.sort((a, b) => a.name.localeCompare(b.name));

      // One activity per weak skill (AI; only the skills, the grade and the subject are sent).
      report('Planning the activities…');
      const cls = parseClassRecordFileName(`${chosen.className}.xlsx`) || {};
      let activities = new Map();
      try {
        const raw = await ctx.llm({
          system: `You are KaTuro, a DepEd (Philippines) teacher planning remediation (MATATAG curriculum).\n${GROUNDING_RULES}`,
          prompt: [
            `Plan one short remedial activity for each skill below${cls.subject ? ` in ${cls.subject}` : ''}${cls.gradeLevel ? ` for ${cls.gradeLevel}` : ''}. Learners are below ${limit}% mastery on these skills.`,
            ...groups.map((g) => `- ${ctx.masker.mask(g.skill)}`),
            '\nReturn ONLY JSON: {"skills": [{"skill": the skill exactly as written above, "activity": what the teacher does with the learners in 2 or 3 sentences (small group, concrete materials, guided then independent practice)}]}.',
          ].join('\n'),
          json: true,
          maxTokens: 1500 + groups.length * 250,
        });
        activities = cleanActivities(ctx.masker.unmask(raw), groups.map((g) => g.skill));
      } catch (err) {
        console.warn('Intervention activities were not written by the AI:', err);
      }

      // The plan (Word).
      report('Writing the intervention plan…');
      const { buildDocx } = await import('../generators/docxFromSpec.js');
      const spec = normalizeDocumentSpec({
        title: `Intervention Plan - ${chosen.className}`,
        header: headerFor(ctx),
        meta: baseMeta(ctx, [{ label: 'Class', value: chosen.className }, { label: 'Based on', value: tests }, { label: 'Needs help', value: `below ${limit}% on a skill` }]),
        blocks: [
          { type: 'heading', level: 2, text: 'Class mastery by skill' },
          { type: 'table', columns: ['Skill', 'Class mastery', 'Status'], rows: skillsOfClass.map((s) => [s.skill, `${s.percent}%`, s.percent < limit ? 'Needs reteaching' : 'Mastered']) },
          ...groups.flatMap((g) => [
            { type: 'heading', level: 2, text: `Skill: ${g.skill} (${g.learners.length} learner${g.learners.length === 1 ? '' : 's'})` },
            { type: 'paragraph', text: `**Activity:** ${activities.get(g.skill.toLowerCase()) || FALLBACK_ACTIVITY}` },
            {
              type: 'table',
              columns: ['Learner', 'Mastery', 'Progress', 'Re-test date', 'Re-test result'],
              rows: g.learners.map((l) => [l.name, `${l.percent}% (${l.correct}/${l.total})`, trendText(l.trend), '', '']),
              widths: [3, 1.4, 1.6, 1.3, 1.3],
            },
          ]),
          { type: 'paragraph', text: `**Re-test:** ask your assistant, for example "Make a 5-item re-test from the intervention plan of ${chosen.className}". Only these learners get sheets, on these skills. When its scores are recorded, each learner's progress updates in the next plan.` },
        ],
        signatures: teacherSignatures(ctx),
      });
      const name = `Intervention Plan - ${safeClassName(chosen.className)}.docx`;
      const folder = ctx.katuroHome ? robotFolderOf('plan_intervention', safeClassName(chosen.className)) : undefined;
      const file = await ctx.saveOutput(name, await buildDocx(spec), 'docx', folder);
      // The plan's learners, for "a re-test for the learners in the plan" (replaced by each new plan).
      const planData = { className: chosen.className, madeAt: new Date().toISOString(), threshold: limit, skills: groups.map((g) => ({ skill: g.skill, learners: g.learners.map((l) => l.name) })) };
      await ctx.writeData(`${file.path.split('/').slice(0, -1).join('/')}/${planFileName(chosen.className)}`, JSON.stringify(planData, null, 2), 'application/json', { overwrite: true });

      const top = groups.slice(0, 4).map((g) => `${g.skill} (${g.learners.length})`).join(', ');
      return {
        summary: `${help.length} learner${help.length === 1 ? '' : 's'} in ${chosen.className} need${help.length === 1 ? 's' : ''} help, below ${limit}% on: ${top}${groups.length > 4 ? ', …' : ''}. The intervention plan is in ${file.path}. Next: "Make a 5-item re-test from the intervention plan" gives sheets to just these learners.`,
        artifacts: [{ type: 'files', title: `Intervention plan: ${chosen.className}`, subtitle: `${help.length} learner(s) · ${groups.length} skill(s)`, files: [file] }],
        data: { className: chosen.className, needsHelp: help.length, skills: planData.skills },
      };
    },
  },
};
