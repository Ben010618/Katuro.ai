/**
 * lessonHandoff.js — what the Lesson Plan Maker hands to the PowerPoint Maker and the Test Maker:
 * the lesson's title, learning area, grade, competencies and objectives (by code, from the DLL/DLP
 * it just wrote or from a lesson plan file).
 *
 *   write_document (dll/dlp) → result.data.lesson
 *   make_slides / make_test  → the lesson from a task they depend on (one request: "a DLL, then slides
 *                              and a test"), or from lessonPath (a lesson plan file, later)
 *
 * The Test Maker tags each item with one of the lesson's competencies, so the learner log (and the
 * Intervention Teacher) follow the lesson's own skills.
 */

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const MAX_SKILLS = 8;
const COMPETENCY_ROW = /learning\s+competenc|competenc(y|ies)\s*\/\s*objectives|mga\s+kasanayan/i;
const OBJECTIVE_HEAD = /^(?:[ivx]+\.\s*)?(?:objectives?|layunin|learning\s+objectives?|learning\s+competenc(?:y|ies)(?:\s*\/\s*objectives)?)\s*:?\s*$/i;
const NEXT_HEAD = /^(?:[ivx]+\.\s*)?(?:content|nilalaman|subject\s+matter|learning\s+resources|procedures?|pamamaraan)\b/i;
// "(S7MT-Ia-1)", "S7MT-Ia-1", "[EN7LC-I-a-1]": a competency code, kept out of a skill's label.
const CODE = /[([]?\b[A-Z]{1,4}\d{1,2}[A-Z]{0,4}-[IVX0-9]+[a-z]?(?:-[a-z0-9.]+)*\b[)\]]?/g;

/** A short skill label from a competency line: no code, no "Day 1:", at most 120 characters. */
export function skillLabel(line) {
  return clean(String(line).replace(CODE, ' ').replace(/^(?:monday|tuesday|wednesday|thursday|friday|day\s*\d+)\s*[:-]\s*/i, '').replace(/^[-•*\d.)\s]+/, '').replace(/\s+([.,;:])/g, '$1').replace(/[.;:,]+$/, '')).slice(0, 120);
}

const unique = (list) => [...new Map(list.map(skillLabel).filter((x) => x.length > 3).map((x) => [x.toLowerCase(), x])).values()];

/** From a DLL's table: the "C. Learning Competencies/Objectives" row (per day: competency, then objectives). */
function fromTable(rows) {
  const row = rows.find((r) => Array.isArray(r) && COMPETENCY_ROW.test(String(r[0] || '')));
  if (!row) return null;
  const cells = row.slice(1).map((c) => String(c ?? '')).filter((c) => clean(c) && !/^same as/i.test(clean(c)));
  if (!cells.length) return null;
  const lines = cells.map((c) => c.split(/\n+/).map(clean).filter(Boolean));
  return { competencies: unique(lines.map((l) => l[0])), objectives: unique(lines.flatMap((l) => l.slice(1))) };
}

/** From plain lines: those under an "Objectives" / "Learning Competency" heading, up to the next part. */
function fromLines(lines) {
  const start = lines.findIndex((l) => OBJECTIVE_HEAD.test(clean(l)));
  if (start < 0) return null;
  const out = [];
  for (const l of lines.slice(start + 1)) {
    const t = clean(l);
    if (!t) continue;
    if (NEXT_HEAD.test(t)) break;
    if (/^(?:a|b)\.\s*(?:content|performance)\s+standards?/i.test(t) || /:\s*$/.test(t)) continue; // a standard, or a lead-in ("learners can:")
    out.push(t);
    if (out.length >= 12) break;
  }
  const items = unique(out);
  return items.length ? { competencies: [], objectives: items } : null;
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

/** The skills a test on the lesson is tagged with: its competencies, else its objectives (at most 8). */
export function lessonSkills(lesson) {
  const list = lesson?.competencies?.length ? lesson.competencies : lesson?.objectives || [];
  return list.slice(0, MAX_SKILLS);
}

/** The lesson a task got from a task it depends on (write_document's data.lesson). → lesson or null */
export function lessonFromDeps(deps) {
  for (const r of Object.values(deps || {})) if (r?.data?.lesson) return r.data.lesson;
  return null;
}

/** The lesson for make_slides / make_test: from a task this one depends on, else from lessonPath. → lesson or null */
export async function findLesson({ lessonPath = '', deps, ctx }) {
  const handed = lessonFromDeps(deps);
  if (handed) return handed;
  if (!clean(lessonPath)) return null;
  return lessonFromParsed(await ctx.readParsed(lessonPath), { path: lessonPath });
}

/** The prompt lines that carry the lesson to the next agent. */
export function lessonBrief(lesson, mask = (s) => s) {
  if (!lesson) return '';
  return [
    `This follows the lesson plan "${mask(lesson.title)}".`,
    lesson.competencies?.length ? `Learning competencies: ${lesson.competencies.map(mask).join('; ')}.` : '',
    lesson.objectives?.length ? `Objectives: ${lesson.objectives.map(mask).join('; ')}.` : '',
  ].filter(Boolean).join('\n');
}
