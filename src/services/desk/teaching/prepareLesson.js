/**
 * prepareLesson.js — prepares one lesson (or one week's DLL) in the background: the
 * lesson plan and the slides, written by the same tools as the chat, saved in each robot's own
 * folder ("2. Lesson Plans/Science 7", "3. Slides/Science 7"). Never
 * touches the teacher's files.
 */
import { runDeskAgentTurn } from '../../deskAgentAI.js';
import { flattenFileTree } from '../../localFileSystem.js';
import { searchFile, termPattern } from '../agent/fileSearch.js';
import { MATERIALS_DIR } from '../katuroFolders.js';
import { folderClass, gradeIn, gradeKey, subjectKey } from './learningAreas.js';
import { className, lessonFor, addDays, weekday, mondayOf, gradeNo } from './teachingDay.js';

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const shortTopic = (t) => String(t || '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().split(' ').slice(0, 7).join(' ');
const STOP = new Set(['the', 'and', 'with', 'from', 'their', 'that', 'this', 'into', 'based', 'some', 'using', 'such', 'other', 'learners', 'describe', 'identify', 'explain', 'demonstrate', 'understanding', 'different']);

export { mondayOf };

/** What the tools are asked to write (no learner names: none are needed). */
export function lessonInstructions(job, { minutes = 50 } = {}) {
  const { item, session, sessions } = job.lesson;
  const sections = job.sections.map((c) => c.section).filter(Boolean);
  return [
    `Lesson for ${job.cls.grade} ${job.cls.subject}${sections.length ? ` (section${sections.length > 1 ? 's' : ''} ${sections.join(', ')})` : ''}, ${DAY[weekday(job.iso)]} ${job.iso}, about ${minutes} minutes.`,
    `Learning competency${item.code ? ` (${item.code})` : ''}: ${item.text}`,
    item.contentStandard ? `Content standard: ${item.contentStandard}` : '',
    item.performanceStandard ? `Performance standard: ${item.performanceStandard}` : '',
    sessions > 1 ? `This is meeting ${session} of ${sessions} for this competency: plan only this meeting's part, building on the earlier meetings${session === sessions ? ', and end the competency with a short assessment' : ''}.` : 'This competency takes this one meeting.',
    'Use the DepEd lesson flow (review, motivation, discussion, activity, application, generalization, evaluation). Use the source files when they are given; do not invent facts about the class or the learners.',
  ].filter(Boolean).join('\n');
}

/** The week's meetings of a class, for its DLL. */
export function weekPlan(cls, monday, sequences, log) {
  const out = [];
  for (let i = 0; i < 5; i += 1) {
    const iso = addDays(monday, i);
    const l = lessonFor(cls, iso, sequences[cls.id], log);
    if (l.kind === 'lesson') out.push(`${DAY[weekday(iso)]} ${iso}: ${l.item.code ? `${l.item.code} ` : ''}${l.item.text} (meeting ${l.session} of ${l.sessions})`);
    else if (l.kind === 'special') out.push(`${DAY[weekday(iso)]} ${iso}: ${l.special.title} (no new lesson)`);
    else if (l.kind === 'none' && (cls.days || []).includes(weekday(iso))) out.push(`${DAY[weekday(iso)]} ${iso}: no class (${l.reason})`);
  }
  return out;
}

/** The tasks for one job (run as an approved plan: no planner call, no "Proceed?"). */
export function buildLessonTasks(job, settings, sourcePaths = []) {
  // No folder named: each robot saves in its own folder for the class.
  const common = { subject: job.cls.subject, gradeLevel: job.cls.grade };
  if (job.kind === 'dll') {
    return [{ id: 'dll', tool: 'write_document', label: `DLL – ${className(job.cls)}`, args: { ...common, docType: 'dll', title: `DLL – ${job.cls.subject} ${gradeNo(job.cls.grade)} – week of ${job.monday}`, instructions: `Daily Lesson Log for ${job.cls.grade} ${job.cls.subject}, week of ${job.monday}. Fill each day exactly as listed:\n${job.week.join('\n')}`, sourcePaths, formats: ['docx'] } }];
  }
  const instructions = lessonInstructions(job, { minutes: job.minutes });
  const title = shortTopic(job.lesson.item.text);
  const tasks = [];
  if (settings.planFormat !== 'dll') tasks.push({ id: 'plan', tool: 'write_document', label: `Lesson plan – ${title}`, args: { ...common, docType: 'dlp', title: `Lesson Plan – ${title}`, instructions, sourcePaths, formats: ['docx'] } });
  if (settings.slides !== false) tasks.push({ id: 'slides', tool: 'make_slides', label: `Slides – ${title}`, args: { ...common, topic: job.lesson.item.text, instructions, sourcePaths, slideCount: Math.min(25, Math.max(5, Number(settings.slideCount) || 10)) } });
  if (settings.worksheet) tasks.push({ id: 'worksheet', tool: 'write_document', label: `Worksheet – ${title}`, args: { ...common, docType: 'worksheet', title: `Worksheet – ${title}`, instructions, sourcePaths, formats: ['docx'] } });
  return tasks;
}

// A class in a file's name, also as modules are named: "EDITED-SCI-10_Q2_Module15", "Math 7 LAS", "Grade 10 AP".
const CLASS_IN_NAME = /(?:^|[^a-z])(math(?:ematics)?|sci(?:ence)?|eng(?:lish)?|fil(?:ipino)?|ap|araling panlipunan|esp|gmrc|tle|epp|mapeh)[\s_-]*(?:grade|g)?[\s_-]*(\d{1,2})(?!\d)/i;

/**
 * True when a file lying loose in Learning Materials may be for the class of `dir` (".../Science 10/Materials"): its
 * name says that class, or no class at all. Another class's module is never taken.
 */
function looseFor(dir, path) {
  const parts = dir.split('/');
  const cls = folderClass(parts.at(-1).toLowerCase() === 'materials' ? parts.at(-2) : parts.at(-1)) || {};
  const name = path.split('/').pop().replace(/\.[^.]+$/, '');
  const [, subject = '', number = ''] = name.match(CLASS_IN_NAME) || [];
  const grade = gradeKey(number) || gradeIn(name.replace(/[_-]+/g, ' '));
  return (!grade || !cls.grade || grade === gradeKey(cls.grade)) && (!subject || !cls.subject || subjectKey(subject) === subjectKey(cls.subject));
}

/**
 * Up to three files of the class's materials folder that match the lesson's words. With none there: the files lying
 * loose in Learning Materials that are for this class (a teacher drops the modules in, without a folder per class).
 */
export async function pickMaterials(folder, item, workspace, readParsed) {
  const dir = String(folder || '').replace(/^\/+|\/+$/g, '').toLowerCase();
  if (!dir || !readParsed) return [];
  const readable = flattenFileTree(workspace?.files || []).filter((f) => /\.(docx|pdf|pptx|txt|md)$/i.test(f.path));
  const shared = MATERIALS_DIR.toLowerCase();
  const own = readable.filter((f) => f.path.toLowerCase().startsWith(`${dir}/`));
  const files = (own.length || !dir.startsWith(`${shared}/`) ? own
    : readable.filter((f) => f.path.toLowerCase().startsWith(`${shared}/`) && !f.path.slice(shared.length + 1).includes('/') && looseFor(dir, f.path))).slice(0, 40);
  const words = [...new Set(String(`${item.text} ${item.domain || ''}`).toLowerCase().match(/[a-zñ]{5,}/g) || [])].filter((w) => !STOP.has(w)).slice(0, 8);
  if (!words.length) return [];
  const patterns = words.map(termPattern);
  const scored = [];
  for (const f of files) {
    try {
      const hit = searchFile(await readParsed(f.path), f.path, patterns);
      if (hit && hit.matched.size >= Math.min(2, words.length)) scored.push({ path: f.path, score: hit.score });
    } catch {
      // an unreadable file is simply not used
    }
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, 3).map((s) => s.path);
}

/** One turn of the same robots as the chat, with the plan already approved: no planner, no "Proceed?". */
const runTasks = (prompt, tasks, deps) => runDeskAgentTurn({
  prompt,
  workspace: deps.workspace,
  history: [],
  user: deps.user,
  profile: deps.profile,
  privacyMode: deps.privacyMode !== false,
  persona: deps.persona,
  eSignature: deps.eSignature,
  fileIndex: deps.fileIndex,
  confirmedPlan: { reply: '', tasks },
  autoApprove: true,
  onUpdate: () => {},
});
const filesOf = (result) => (result.createdFiles || []).filter((f) => !/KaTuro Backups\//.test(f.path)).map((f) => ({ path: f.path, name: f.name, format: f.format }));

/**
 * One week's lesson plan (weekPlans.weekJob): the competencies and sections are known, the Lesson Plan Maker writes it.
 * → { status, files, note, paused? } (paused: the AI cannot be reached or its limit is used up, so the next ones would fail too)
 */
async function prepareWeekPlan(job, deps) {
  const result = await runTasks(`${job.label}.`, [{ id: 'week', tool: 'make_lesson_plan', label: job.label, args: job.args }], deps);
  const files = filesOf(result);
  const step = (result.steps || []).find((s) => s.tool === 'make_lesson_plan');
  if (!files.length) return { status: 'failed', files, note: step?.detail || 'The lesson plan could not be made. Please try again.', ...(step?.code === 'AI_UNAVAILABLE' ? { paused: true } : {}) };
  const checks = result.content.split('\n').filter((l) => l.startsWith('**Please check:**')).map((l) => l.replace('**Please check:** ', ''));
  return { status: 'ready', files, note: checks.join(' ') };
}

/**
 * Prepares one job. deps: { workspace, user, profile, persona, privacyMode, fileIndex, settings, readParsed, eSignature }
 * → { status: 'ready'|'failed', files: [{ path, name, format }], note }
 */
export async function prepareLesson(job, deps) {
  if (job.kind === 'week') return prepareWeekPlan(job, deps);
  const settings = deps.settings || {};
  const item = job.kind === 'dll' ? { text: job.week.join(' ') } : job.lesson.item;
  const sources = await pickMaterials(job.cls.materialsFolder, item, deps.workspace, deps.readParsed);
  const tasks = buildLessonTasks(job, settings, sources);
  if (!tasks.length) return { status: 'ready', files: [], note: 'Nothing to prepare (slides and lesson plan are both turned off).' };
  const result = await runTasks(`Prepare ${job.kind === 'dll' ? 'the weekly DLL' : 'the lesson'} for ${className(job.cls)}`, tasks, deps);
  const files = filesOf(result);
  const failed = (result.steps || []).filter((s) => s.status === 'error');
  const fromFiles = sources.length ? `Used your materials: ${sources.map((p) => p.split('/').pop()).join(', ')}.` : job.cls.materialsFolder ? 'No matching file in your materials folder; the content is general.' : 'No materials folder set; the content is general.';
  if (!files.length) return { status: 'failed', files, note: failed[0]?.detail || 'The lesson could not be prepared. Please try again.' };
  return { status: 'ready', files, note: `${fromFiles}${failed.length ? ` ${failed.length} part(s) could not be made: ${failed.map((s) => s.label).join(', ')}.` : ''}` };
}
