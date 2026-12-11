/**
 * essayTools.js — the Test Checker reads essays against a rubric.
 *
 *   "Check these essays with my rubric" → check_essays: each learner's essay (Word, PDF, text, or a
 *   photo/scan of handwriting) is scored on each rubric criterion by the AI, with a short reason;
 *   code keeps every score inside its criterion's points and adds the totals. The result is an
 *   Excel sheet of SUGGESTED scores and feedback for the teacher to read and change. Nothing is
 *   recorded in a class record.
 *
 * A typed essay's text goes to the AI with the learners' names masked (the file names are the
 * learners' names). The rubric is the teacher's (criteria said, or a rubric file), else a common
 * DepEd-style one.
 */

import { needsInfo, slug } from './tools.js';
import { GROUNDING_RULES } from './grounding.js';
import { visionPartsFor } from './visionPrep.js';
import { runPool } from './pool.js';

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const fileName = (p) => String(p).split('/').pop();
export const MAX_ESSAYS = 40;
const ESSAY_FILE = /\.(docx|pdf|txt|md|rtf|jpe?g|png|webp|heic|heif)$/i;
export const DEFAULT_RUBRIC = [
  { name: 'Content and ideas', points: 10, description: 'Answers the question; ideas are correct, relevant and supported with examples.' },
  { name: 'Organization', points: 5, description: 'Clear beginning, body and ending; ideas follow a logical order.' },
  { name: 'Language and mechanics', points: 5, description: 'Correct grammar, spelling, punctuation and word choice for the grade level.' },
];

/** The rubric, checked: 1 to 8 criteria, each with a name and 1 to 100 points. → [] when it is not usable. */
export function cleanRubric(raw) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.criteria) ? raw.criteria : [];
  const seen = new Set();
  const out = [];
  for (const c of list) {
    const name = clean(c?.name ?? c?.criterion).slice(0, 60);
    const points = Math.round(Number(c?.points ?? c?.max));
    if (!name || !Number.isFinite(points) || points < 1 || points > 100 || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ name, points, description: clean(c?.description).slice(0, 300) });
  }
  return out.slice(0, 8);
}

// Words in an essay's file name that are not the learner's name ("Essay 1", "Final Output", "Grade 7", "No. 2").
// "No", "Gr", "G", "Sec" only before a number, so a name like "Noel Sec Cruz" stays whole.
const NOT_NAME = /\b(?:essays?|sanaysay|outputs?|activity|final|copy|draft|answers?|sagot|number|grade|baitang|section|seksyon)\b\.?|\b(?:no|gr|g|sec)\.?\s*\d{1,3}\b|\b\d+\b/gi;
const nameWords = (p) => p.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;

/** The parts of an essay's file name that may be the learner's name (split at " - ", without "Essay 1", "Grade 7"…). */
export function nameParts(path) {
  const base = fileName(path).replace(/\.[^.]+$/, '').replace(/_+/g, ' ');
  return base.split(/\s+[-–]\s+/)
    .map((part) => clean(part.replace(NOT_NAME, ' ').replace(/\(\s*[^\p{L})]*\)/gu, ' ').replace(/(^|\s)\.(?=\s|$)/g, ' ')).replace(/^[-–,.\s]+|[-–,\s]+$/g, ''))
    .filter((p) => /\p{L}{2,}/u.test(p));
}

/** The row label among a file's name parts: "Dela Cruz, Juan", else the part with the most words (a name over a one-word section). */
const pickName = (parts) => parts.find((p) => p.includes(',')) || [...parts].sort((a, b) => nameWords(b) - nameWords(a))[0];

/**
 * Each essay's learner from the file names of the whole batch: the parts every file shares (a section,
 * a title) are dropped first. → [{ name, parts }]; every part goes to the masker, so a wrong guess never leaks a name.
 */
export function learnersOf(paths) {
  const all = paths.map(nameParts);
  const shared = paths.length > 1 ? new Set(all[0].map((p) => p.toLowerCase()).filter((p) => all.every((parts) => parts.some((x) => x.toLowerCase() === p)))) : new Set();
  return paths.map((path, i) => {
    const own = all[i].filter((p) => !shared.has(p.toLowerCase()));
    // The label comes from the file's own parts when one looks like a name; else from all of them
    // (one learner's essays: "Juan Dela Cruz - Pre-test", "Juan Dela Cruz - Post-test").
    const nameLike = own.filter((p) => p.includes(',') || nameWords(p) >= 2);
    const name = pickName(nameLike.length ? nameLike : all[i]) || clean(fileName(path).replace(/\.[^.]+$/, ''));
    return { name, parts: all[i] }; // every part, shared ones too, goes to the masker
  });
}

/** One essay's learner (a batch of one): "Dela Cruz, Juan - Essay 1.docx", "Essay - Juan Dela Cruz.docx" → the name. */
export const learnerFromFile = (path) => learnersOf([path])[0].name;

/**
 * The AI's scores, checked: one score per criterion, a multiple of 0.5 from 0 to its points; a missing
 * or unclear score is left blank and flagged. → { scores: [{ criterion, points, score, reason }], total, max, feedback, flags }
 */
export function cleanEssayScores(raw, rubric) {
  const given = Array.isArray(raw?.scores) ? raw.scores : [];
  const flags = [];
  const scores = rubric.map((c) => {
    const hit = given.find((g) => clean(g?.criterion).toLowerCase() === c.name.toLowerCase());
    const n = Number(hit?.score);
    const ok = hit && hit.score !== null && hit.score !== '' && Number.isFinite(n);
    if (!ok) flags.push(`no score for ${c.name}`);
    const score = ok ? Math.min(c.points, Math.max(0, Math.round(n * 2) / 2)) : null;
    if (ok && (n < 0 || n > c.points)) flags.push(`${c.name} score kept within 0 to ${c.points}`);
    return { criterion: c.name, points: c.points, score, reason: clean(hit?.reason).slice(0, 240) };
  });
  const total = scores.every((s) => s.score !== null) ? scores.reduce((a, s) => a + s.score, 0) : null;
  if (raw?.unreadable) flags.push('the essay could not be read clearly');
  return { scores, total, max: rubric.reduce((a, c) => a + c.points, 0), feedback: clean(raw?.feedback).slice(0, 500), flags };
}

/** The essays to check: the paths given, or the readable files directly inside the folder. */
function essayPaths({ paths, folder, rubricPath }, ctx) {
  // The rubric is not an essay, even when it sits in the essays' folder.
  const list = (Array.isArray(paths) && paths.length ? paths : folder ? ctx.listFiles(folder) : []).filter((p) => ESSAY_FILE.test(p) && p !== rubricPath);
  if (!list.length) throw needsInfo('Which essays should I check? Tick the essay files (Word, PDF or photos, one per learner, named after the learner) or name their folder.');
  if (list.length > MAX_ESSAYS) throw needsInfo(`That is ${list.length} essays. I can check up to ${MAX_ESSAYS} at a time; pick a smaller set or a subfolder.`);
  return list;
}

/** The rubric: the criteria the teacher said, the rubric file, or the common one. → { rubric, source } */
async function chooseRubric({ criteria, rubricPath }, ctx, report) {
  const said = cleanRubric(criteria);
  if (said.length) return { rubric: said, source: 'your criteria' };
  if (clean(rubricPath)) {
    report(`Reading the rubric in ${fileName(rubricPath)}…`);
    const parsed = await ctx.readParsed(rubricPath);
    const visionParts = parsed?.needsVision && parsed.vision ? await visionPartsFor(parsed, () => ctx.readBytes(rubricPath)) : [];
    const raw = await ctx.llm({
      system: `You read a teacher's essay rubric. ${GROUNDING_RULES}`,
      prompt: `Return ONLY JSON: {"criteria": [{"name": string, "points": number (the highest score for it), "description": string (what full marks look like)}]} with the rubric's own criteria and points, nothing added.\n\n${ctx.masker.mask(String(parsed?.text || '').slice(0, 8000))}`,
      parts: visionParts,
      json: true,
      maxTokens: 1500,
    });
    const rubric = cleanRubric(ctx.masker.unmask(raw));
    if (!rubric.length) throw needsInfo(`I could not find criteria with points in ${fileName(rubricPath)}. Tell me the criteria and their points (for example: Content 10, Organization 5, Language 5).`);
    return { rubric, source: fileName(rubricPath) };
  }
  return { rubric: DEFAULT_RUBRIC, source: 'a common rubric (Content 10, Organization 5, Language 5)' };
}

async function scoreEssay(path, { rubric, question, gradeLevel }, ctx) {
  const parsed = await ctx.readParsed(path);
  const text = clean(parsed?.text);
  const visionParts = parsed?.needsVision && parsed.vision ? await visionPartsFor(parsed, () => ctx.readBytes(path)) : [];
  if (text.length < 20 && !visionParts.length) return { ...cleanEssayScores({ unreadable: true }, rubric), unreadable: true };
  const raw = await ctx.llm({
    system: `You are a fair, kind DepEd (Philippines) teacher checking a learner's essay with a rubric. Score only what is written; do not guess what the learner meant. ${GROUNDING_RULES}`,
    prompt: [
      question ? `Essay question: ${ctx.masker.mask(question)}` : '',
      gradeLevel ? `Grade level: ${gradeLevel}` : '',
      'Rubric:',
      ...rubric.map((c) => `- ${c.name} (0 to ${c.points} points)${c.description ? `: ${c.description}` : ''}`),
      `\nReturn ONLY JSON: {"scores": [{"criterion": the criterion name exactly as above, "score": number (whole or .5), "reason": one short sentence quoting or pointing to the essay}], "feedback": 2 short sentences to the learner (one strength, one thing to improve), "unreadable": true only if the essay cannot be read}.`,
      visionParts.length ? '\nThe essay is in the attached photo/scan.' : `\nThe essay:\n${ctx.masker.mask(text.slice(0, 12000))}`,
    ].filter(Boolean).join('\n'),
    parts: visionParts,
    json: true,
    maxTokens: 1200,
  });
  return cleanEssayScores(ctx.masker.unmask(raw), rubric);
}

export const ESSAY_TOOLS = {
  check_essays: {
    label: 'Check essays with a rubric',
    description: "The Test Checker: check learners' essays (Word, PDF, text, or photos/scans of handwritten essays; one file per learner, named after the learner) against a rubric: a SUGGESTED score per criterion with a short reason, the total and short feedback, in an Excel sheet for the teacher to read and change. Nothing is recorded. criteria = the rubric the teacher said ([{name, points}]), or rubricPath = a rubric file; neither = a common rubric (Content 10, Organization 5, Language 5). question = the essay question when said.",
    args: '{ "paths"?: [string], "folder"?: string, "rubricPath"?: string, "criteria"?: [{ "name": string, "points": number, "description"?: string }], "question"?: string, "gradeLevel"?: string, "title"?: string }',
    async run({ paths = [], folder = '', rubricPath = '', criteria = [], question = '', gradeLevel = '', title = '' } = {}, ctx, report) {
      const files = essayPaths({ paths, folder, rubricPath }, ctx);
      const { rubric, source } = await chooseRubric({ criteria, rubricPath }, ctx, report);
      const who = learnersOf(files);
      const learners = who.map((w) => w.name);
      // Every part of the file names that may be a name is masked (a wrong guess costs a word, never a name).
      ctx.masker?.addNames?.([...new Set(who.flatMap((w) => [w.name, ...w.parts]))]);

      let done = 0;
      report(`Checking ${files.length} essay(s) with ${source}…`);
      // One essay that cannot be read is flagged; the AI being unavailable stops them all.
      const results = await runPool(files, 3, async (path) => {
        let r;
        try {
          r = await scoreEssay(path, { rubric, question, gradeLevel }, ctx);
        } catch (err) {
          if (err?.code === 'AI_UNAVAILABLE') throw err;
          r = { ...cleanEssayScores({}, rubric), flags: [`not checked: ${err?.message || err}`] };
        }
        done += 1;
        report(`Checked ${done} of ${files.length} essays…`);
        return r;
      });

      const max = rubric.reduce((a, c) => a + c.points, 0);
      const sheetTitle = clean(title) || 'Essay scores';
      const { normalizeSheetSpec } = await import('../docSpec.js');
      const spec = normalizeSheetSpec({
        title: sheetTitle,
        sheets: [
          {
            name: 'Suggested scores',
            columns: [{ header: 'Learner', width: 28 }, ...rubric.map((c) => ({ header: `${c.name} (${c.points})`, width: 14 })), { header: `Total (${max})`, width: 10 }, { header: 'Feedback', width: 60 }, { header: 'Check', width: 30 }, { header: 'File', width: 30 }],
            rows: results.map((r, i) => [learners[i], ...r.scores.map((s) => s.score), r.total, r.feedback, r.flags.join('; '), fileName(files[i])]),
          },
          {
            name: 'Reasons',
            columns: [{ header: 'Learner', width: 28 }, { header: 'Criterion', width: 22 }, { header: 'Score', width: 8 }, { header: 'Why', width: 80 }],
            rows: results.flatMap((r, i) => r.scores.map((s) => [learners[i], s.criterion, s.score, s.reason])),
          },
          { name: 'Rubric', columns: [{ header: 'Criterion', width: 24 }, { header: 'Points', width: 8 }, { header: 'Full marks', width: 80 }], rows: rubric.map((c) => [c.name, c.points, c.description]) },
        ],
      });
      const { buildSheetWorkbook } = await import('../generators/xlsxWriters.js');
      const file = await ctx.saveOutput(`${slug(sheetTitle)}.xlsx`, await buildSheetWorkbook(spec), 'xlsx');

      const scored = results.filter((r) => r.total !== null);
      const avg = scored.length ? Math.round((scored.reduce((a, r) => a + r.total, 0) / scored.length) * 10) / 10 : null;
      const toCheck = results.filter((r) => r.flags.length).length;
      return {
        summary: `Checked ${files.length} essay(s) with ${source}${avg !== null ? `; average ${avg} of ${max}` : ''}${toCheck ? `; ${toCheck} need${toCheck === 1 ? 's' : ''} your look (see the Check column)` : ''}. These are SUGGESTED scores: read the essays and change any score before you record them. Nothing was recorded. Saved ${file.name}.`,
        artifacts: [{ type: 'sheet', title: sheetTitle, subtitle: `${files.length} essay(s) · suggested scores`, spec, files: [file], editable: false }],
        data: { essays: files.length, max, average: avg },
      };
    },
  },
};
