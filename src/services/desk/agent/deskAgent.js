/**
 * deskAgent.js — KaTuroDesk agent turn: plan → run tasks in parallel → save real files.
 *
 *   Teacher request
 *     → planner (1 Gemini call, JSON)          — or the offline keyword planner
 *     → task graph (runner.js, 3 at a time)    — READ / THINK / WRITE tools (tools.js)
 *     → outputs saved to "KaTuro Outputs/<date>/" (never overwrites; auto-renames); in the
 *       KaTuro folder: the robot's own folder, by class ("3. Slides/Science 7/")
 *     → reply + live checklist + Canvas artifacts
 *
 * Access is controlled by the teacher's plan (Free / Subscription) through the server's daily limits.
 */

import { callDeskLLM, AIUnavailableError } from './llm.js';
import { createNameMasker } from './privacy.js';
import { runTaskGraph, TASK_CONCURRENCY } from './runner.js';
import { TOOLS } from './registry.js';
import { buildFileIndex, buildPlannerSystem, buildPlannerPrompt, sanitizePlan, pathResolver, planOffline, extractPartialReply } from './planner.js';
import { fastRoute } from './fastRoute.js';
import { readDocument } from '../readers/index.js';
import {
  flattenFileTree,
  findEntryByPath,
  readFileBytes,
  writeFileToDirectory,
  createDirectoryInWorkspace,
  renderHtmlToPdf,
  convertHeicToJpeg,
  readerNameFor,
  saveWorkingCopy,
  sha256Hex,
  fileExists,
  trashInWorkspace,
  moveInWorkspace,
} from '../../localFileSystem.js';
import { queryDepEdCompetencies, DEPED_CURRICULUM_DATABASE } from '../../../data/depedMatatagCurriculum.js';
import { getTeacherSalutationName } from '../../teacherProfileUtils.js';
import { dataUrlBytes } from '../signature.js';
import { getPersona, timeOfDay } from '../personas.js';
import { formKnowledgeFor, talksAboutGrades } from '../knowledge/schoolForms.js';
import { gradingRulesBrief } from '../knowledge/gradingRules.js';
import { needsInfo } from './needsInfo.js';
import { NEEDS_PLAN, PLAIN_RULE, answerOf, isPlainQuestion, shownSoFar } from './plainQuestion.js';
import { firstMissingDetails, classInText, LESSON_DOCS } from './requiredDetails.js';
import { calendarContext, calendarFacts } from '../knowledge/schoolCalendar.js';
import { ruleCardsNow, ruleCardsText } from '../knowledge/ruleCards.js';
import { teacherInfo, signatoryList, teacherFactsForAI } from '../../teacherInfo.js';
import { GROUNDING_RULES } from './grounding.js';
import { defaultOutputFolder, isClassRecordPath, isKaturoHome, parseClassRecordFileName } from '../records/classRecords.js';
import { detectClassRecords, recordClassOf } from '../records/recordDetect.js';
import { hideKnownLearners } from '../records/knownLearners.js';
import { rosterNames } from '../records/learnerList.js';
import { TEMPLATES_DIR, isUnder } from '../katuroFolders.js';
import { applyAgentRules, chosenTemplateIn, classFolderOf, folderInUse, isLessonJob, isLessonTemplate, hasTopic, isLessonFile, isLessonName, lessonClassOf, lessonFileLabel, latestLessonPath, lessonAsked, lessonPathsFor, robotNotes, rulesBrief } from '../agents/agentRules.js';
import { agentOfTool, robotFolderOf, robotLLMOptions, classOfRobotFile } from '../agents/roster.js';
import { lessonFromDeps, lessonFromParsed, lessonSkills, lessonsOf } from '../agents/lessonHandoff.js';
import { gradeIn, gradeKey, periodsIn, subjectKey, weeksIn } from '../teaching/learningAreas.js';
import { readRequest, weeksAsked, weeksLabel, weeksList } from '../teaching/requestWeeks.js';
import { useDeskStore } from '../../../store/deskStore.js';

export const OUTPUT_ROOT = 'KaTuro Outputs';

const MIME_BY_EXT = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  csv: 'text/csv',
};

export function localDateStamp(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function schoolYearFor(d = new Date()) {
  const y = d.getFullYear();
  return d.getMonth() >= 5 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

/**
 * The teacher's profile as the agent sees it (Settings → Profile). Every value is ''
 * when not filled in, and blank values never reach a document.
 */
export function teacherFromProfile(profile = {}, user = {}) {
  const t = teacherInfo(profile, user);
  return {
    salutation: getTeacherSalutationName(profile, user),
    fullName: t.name,
    advisoryClass: t.advisoryClass,
    teachingLoad: t.teachingLoad,
    honorific: t.honorific,
    school: t.school,
    schoolId: t.schoolId,
    district: t.district,
    region: t.region,
    division: t.division,
    position: t.designation,
    // Sign-off blocks: only people whose names were filled in.
    signatures: signatoryList(profile, { user }).map((s) => ({ label: s.label, name: s.name, role: s.position })),
    // What the AI may say about the teacher/school/signatories (filled fields only).
    facts: teacherFactsForAI(profile, user),
  };
}

const baseRole = (teacher) => `You are a KaTuroDesk co-teacher assistant for ${teacher.salutation}, a DepEd (Philippines) teacher. You support Kindergarten to Grade 12 in all learning areas, following the MATATAG curriculum, PPST, and DepEd orders. Be straight to the point and genuinely helpful: give the answer first, keep replies short, and ask only one short question when you need something.`;

// Chat replies are shown formatted (DeskFormattedText); documents stay plain.
const CHAT_FORMAT = `Formatting of chat replies: short paragraphs separated by a blank line. For a list, write a short label line ending with ":" and then put EACH item on its own line starting with "- " (or "1. ", "2. " for steps); never put several items on one line. Emphasize sparingly: **bold** for the key facts the teacher must notice (results, totals, scores, file names, deadlines), *italics* for titles and terms, and <u>underline</u> only for a warning or an action the teacher must take. A few words at a time, never whole sentences. No # headings, no tables, no backticks.`;
const DOC_FORMAT = 'Do not use markdown symbols like #, ** or backticks; use plain sentences and simple "•" bullets when listing.';

/** Chat voice: the persona the teacher picked in Settings (Matt / Luna). */
export function personaFor(teacher, personaId, now = new Date()) {
  const p = getPersona(personaId);
  return `${baseRole(teacher)} ${CHAT_FORMAT}\n\n${p.style}\nIt is currently ${timeOfDay(now)} in the Philippines.\nThis personality applies to how you talk in chat only, never to the content of official documents.\n\n${GROUNDING_RULES}`;
}

/**
 * DepEd knowledge for this request only (school forms the teacher's words point to,
 * grading rules when grades come up). Sent in the prompt, not the system text, so the
 * fixed instructions stay identical between requests. '' when nothing is relevant.
 */
export function plannerKnowledge(prompt, history = [], schoolYear = '', now = new Date(), cards = []) {
  // A short follow-up ("Grade 5 Rizal po") keeps the topic of the teacher's previous message.
  const lastTeacher = [...history].reverse().find((m) => m.role === 'user')?.content || '';
  const text = `${prompt}\n${String(prompt).length < 60 ? lastTeacher : ''}`;
  // Where we are in the school year (one short line; '' outside a known calendar).
  const parts = [calendarContext(now), formKnowledgeFor(text)];
  if (talksAboutGrades(text)) parts.push(gradingRulesBrief(schoolYear));
  parts.push(calendarFacts(text, schoolYear, now));
  parts.push(ruleCardsText(text, cards));
  return parts.filter(Boolean).join('\n\n');
}

// Plans that change the teacher's own files, or spend a long AI generation, get a
// "Proceed?" when the planner was only medium-sure. Simple, clear jobs just run.
const CONFIRM_TOOLS = new Set(['make_test', 'edit_file', 'fill_table_from_files', 'copy_per_learner', 'fill_word_form', 'add_formula_columns', 'deped_format_docx', 'fill_pdf_form', 'edit_slides', 'organize_folder', 'transfer_data', 'encode_scores', 'fill_template', 'use_template', 'write_document', 'make_slides', 'make_spreadsheet', 'revise_document', 'make_remedial_package', 'change_calendar_event']);

/**
 * The planner's self-check (rule 11). Missing fields mean "high", so a planner reply
 * without them behaves exactly as before.
 */
export function readPlanCheck(plan, unmask = (x) => x) {
  const list = (v, max) => (Array.isArray(v) ? v : []).map((x) => unmask(String(x || '').trim())).filter(Boolean).slice(0, max);
  const confidence = ['high', 'medium', 'low'].includes(String(plan?.confidence || '').toLowerCase()) ? String(plan.confidence).toLowerCase() : 'high';
  return {
    confidence,
    understanding: unmask(String(plan?.understanding || '').trim()).slice(0, 300),
    missing: list(plan?.missing, 4),
    assumptions: list(plan?.assumptions, 4),
    choices: list(plan?.choices, 4).map((c) => c.slice(0, 60)),
  };
}

/** Added to the planner when the teacher is talking: the reply is read aloud, so it must be short. */
export const VOICE_RULE = 'The teacher is TALKING to you right now and your "reply" will be spoken aloud: answer in at most 2 short, plain sentences (about 30 words), the answer first, with no lists, headings, file paths or filler. If you need something, ask ONE short question. Do not greet again or repeat the teacher\'s words.';

/** Always asked first (unless already approved, e.g. a scheduled task): signing a document. */
const ALWAYS_CONFIRM = new Set(['place_signature', 'move_inbox_files']);

export function needsConfirmation(tasks) {
  return tasks.length > 3 || tasks.some((t) => CONFIRM_TOOLS.has(t.tool));
}

/**
 * Ask, confirm or run — one decision used by every chat turn AND by the teacher exam,
 * so the exam measures exactly what teachers get.
 * → { action: 'answer'|'run'|'ask'|'confirm', gap? }
 */
export function decideAction({ tasks = [], check = null, prompt = '', history = [], teacher = {}, records = [], confirmed = false, autoApprove = false }) {
  if (!tasks.length) return { action: 'answer' };
  if (confirmed) return { action: 'run' };
  // Required details, checked by code (no AI tokens).
  const gap = firstMissingDetails(tasks, { prompt, history, teacher, records });
  if (gap) return { action: 'ask', gap };
  if (check && (check.confidence === 'low' || check.missing.length)) return { action: 'ask' };
  if (!autoApprove && tasks.some((t) => ALWAYS_CONFIRM.has(t.tool))) return { action: 'confirm' };
  if (check && check.confidence === 'medium' && !autoApprove && needsConfirmation(tasks)) return { action: 'confirm' };
  return { action: 'run' };
}

/** Document voice: formal and neutral whatever the persona (remarks, slips, template fields). */
export function docPersonaFor(teacher) {
  return `${baseRole(teacher)} ${DOC_FORMAT} Write in formal, clear, professional DepEd English suitable for official school documents. No slang, jokes or emojis.\n\n${GROUNDING_RULES}`;
}

function curriculumHint(subject, gradeLevel, text = '') {
  if (!subject || !gradeLevel) return '';
  const subjKey = Object.keys(DEPED_CURRICULUM_DATABASE).find((k) => k.toLowerCase() === String(subject).toLowerCase());
  if (!subjKey || !DEPED_CURRICULUM_DATABASE[subjKey][gradeLevel]) return '';
  const quarter = (String(text).match(/\b(?:quarter|q)\s*([1-4])\b/i) || [])[1];
  const list = queryDepEdCompetencies({ subject: subjKey, gradeLevel, quarter: quarter ? `Quarter ${quarter}` : 'Quarter 1' }).slice(0, 12);
  if (!list.length) return '';
  return `Official MATATAG competencies for reference (${subjKey}, ${gradeLevel}${quarter ? `, Quarter ${quarter}` : ''}):\n${list.map((c) => `[${c.code}] ${c.text}`).join('\n')}`;
}

// ── Answer memory: the same question about the same unchanged files is answered instantly ──
const ANSWER_TTL_MS = 30 * 60 * 1000;
const ANSWER_MAX = 50;
const answerMemory = new Map();
const toldUnread = new Set(); // class records that could not be read, said in a chat without files

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

// ── The front door: one request, wired together ──────────────
const MAPEH = new Set(['mapeh', 'musicarts', 'pehealth', 'pe']); // one learning area, also named by its parts
const MAKERS = new Set(['make_lesson_plan', 'write_document', 'use_template', 'make_slides', 'make_test']);
/** A maker whose work belongs to a class (a letter or a report keeps its own place). */
const classWork = (t) => t.tool === 'make_slides' || t.tool === 'make_lesson_plan'
  || (t.tool === 'write_document' && LESSON_DOCS.has(t.args?.docType))
  || (t.tool === 'use_template' && isLessonTemplate(t.args));

/**
 * The makers of one request work as one team (in place, before they run):
 *  - one class: a lesson plan or slides the planner left without a subject and grade take the
 *    request's (another task's, else the class the teacher named), so they share the class's folders;
 *  - the teacher's references: files attached to the request are every maker's sources when the
 *    planner named none (the Doc Processing Head takes them in once, every robot gets them).
 */
export function wireMakers(tasks = [], attachedPaths = [], prompt = '') {
  const makers = tasks.filter((t) => MAKERS.has(t.tool));
  const known = makers.map((t) => t.args || {}).find((a) => a.subject && a.gradeLevel) || classInText(prompt);
  // References: not a class record or other sheet (data), not a template (it is filled, not read).
  const templates = new Set(tasks.map((t) => t.args?.templatePath).filter(Boolean));
  const refs = attachedPaths.filter((p) => !/\.(xlsx|xlsm|xls|csv)$/i.test(p) && !isUnder(p, TEMPLATES_DIR) && !templates.has(p));
  for (const t of makers) {
    const a = t.args || (t.args = {});
    if (known && classWork(t) && !a.subject && !a.gradeLevel) Object.assign(a, { subject: known.subject, gradeLevel: known.gradeLevel });
    const own = new Set([a.lessonPath, a.recordPath].filter(Boolean));
    const mine = refs.filter((p) => !own.has(p));
    if (mine.length && !(a.sourcePaths || []).length) a.sourcePaths = mine;
  }
  return tasks;
}

function answerKey({ prompt, personaId, workspace, tree, attachedPaths, activePath, history, voice = false }) {
  const stamp = (p) => {
    const e = findEntryByPath(tree, p);
    return `${p}@${e?.lastModified || ''}:${e?.size || ''}`;
  };
  const lastAssistant = [...history].reverse().find((m) => m.role === 'assistant')?.content || '';
  return hashString(JSON.stringify([
    String(prompt).trim().toLowerCase().replace(/\s+/g, ' '),
    personaId || '',
    workspace?.name || '',
    flattenFileTree(tree).length,
    [...attachedPaths].sort().map(stamp),
    activePath ? stamp(activePath) : '',
    hashString(lastAssistant),
    voice ? 'voice' : '',
  ]));
}

export function clearAnswerMemory() {
  toldUnread.clear();
  answerMemory.clear();
}

function cleanReply(text) {
  return String(text || '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/`([^`]+)`/g, '$1')
    // No emoji or pictographs in chat: the assistant should read as professional.
    .replace(/(?![©®™])\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\u{FE0F}|\u{200D}/gu, '')
    .replace(/(\S)[ \t]{2,}/g, '$1 ')
    .trim();
}

/**
 * Runs one teacher turn.
 * @returns {Promise<{ content, steps, artifacts, createdFiles, aiOffline }>}
 */
export async function runDeskAgentTurn({
  prompt,
  workspace,
  activeFile,
  activeArtifact,
  attachedPaths = [],
  history = [],
  user,
  profile,
  privacyMode = true,
  persona: personaId,
  fileIndex: folderIndex, // optional background index (services/desk/index): cached parses + file descriptions
  onUpdate,
  confirmedPlan = null, // { reply, tasks } the teacher approved with "Proceed": runs with no new AI call
  autoApprove = false, // scheduled tasks: approved when scheduled, so no "Proceed?" step
  ruleCards, // the admin's rule cards (loaded from Firestore when not given)
  eSignature = null, // the teacher's saved e-signature (PNG data URL, kept on this computer)
  voice = false, // the teacher is talking (wake phrase or Talk): the reply is spoken, so it stays short
}) {
  const teacher = teacherFromProfile(profile, user);
  const persona = personaFor(teacher, personaId);
  const docPersona = docPersonaFor(teacher);
  const masker = createNameMasker({ enabled: privacyMode });
  const handle = workspace?.handle;
  const tree = workspace?.files || [];
  const flat = flattenFileTree(tree);
  const today = new Date();
  const home = isKaturoHome(tree) || Boolean(handle?.katuroHome);
  // In the KaTuro folder each robot saves in its own folder, by class (roster.robotFolderOf).
  const outputPlace = (toolName, className = '') => defaultOutputFolder(toolName, { home, outputRoot: OUTPUT_ROOT, date: localDateStamp(today), className: home ? folderInUse(robotFolderOf(toolName), className, flat) : className });
  // The robots' rules (KaturoBot Automation) and the teacher's classes: what a job leaves out comes from them.
  const saved = useDeskStore.getState?.() || {};
  // A chosen lesson plan template that is no longer in the folder is set aside (and the teacher told).
  const template = chosenTemplateIn(saved.agentRules || {}, flat.map((f) => f.path));
  const ruleEnv = { stored: template.stored, teaching: saved.teachingSettings || {}, classes: saved.myClasses || [], home };
  let outputFolder = outputPlace('');
  const createdFiles = [];
  let changedFiles = false; // files moved this turn: the folder list is read again
  const parsedCache = new Map();

  let steps = [];
  const emit = (extra = {}) => onUpdate?.({ steps, ...extra });

  // The fingerprint of each file as this turn last read (or saved) it: saving an edited class
  // record is refused if it changed since (e.g. scores sent from the phone), see saveWorkingCopy.
  // Updated on every read and after this turn's own save, so a second tool in the same turn
  // that re-reads the record and saves again is not refused.
  const lastRead = new Map();
  const readBytes = async (path) => {
    const entry = findEntryByPath(tree, path);
    const bytes = await readFileBytes(handle, entry || path);
    lastRead.set(path, sha256Hex(bytes).catch(() => null));
    return bytes;
  };

  const ctx = {
    teacher,
    persona,
    docPersona,
    masker,
    memory: new Map(),
    activeArtifact,
    schoolYear: schoolYearFor(today),
    curriculumHint,
    readBytes,
    /** True when the classroom folder has this file. */
    hasFile: (path) => Boolean(findEntryByPath(tree, path)),
    /** Every file of the classroom folder (backups left out): [{ path, size, lastModified }]. */
    allFiles: () => flattenFileTree(tree).filter((f) => !f.path.startsWith('KaTuro Backups/')).map((f) => ({ path: f.path, size: f.size, lastModified: f.lastModified })),
    /** Paths of the files directly inside a folder of the classroom folder (case-insensitive). */
    listFiles(folder) {
      const dir = String(folder || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase();
      return flattenFileTree(tree).map((f) => f.path).filter((p) => {
        const at = p.lastIndexOf('/');
        return (at < 0 ? '' : p.slice(0, at).toLowerCase()) === dir;
      });
    },
    async readParsed(path, options) {
      const parsed = await ctx.readFile(path, options);
      // A class list or a score sheet: its learners are hidden before any of it goes to the AI.
      if (masker.enabled) masker.addKnown(rosterNames(parsed));
      return parsed;
    },
    async readFile(path, { full = true } = {}) {
      const entry = findEntryByPath(tree, path);
      if (folderIndex && entry) {
        try {
          return await folderIndex.ensure(path, entry, handle, { full });
        } catch {
          // fall back to a direct read below
        }
      }
      const key = `${path}|${entry?.lastModified || ''}`;
      if (!parsedCache.has(key)) {
        parsedCache.set(key, (async () => {
          const bytes = await readBytes(path);
          return readDocument({ bytes, name: readerNameFor(entry, path.split('/').pop()) });
        })());
      }
      return parsedCache.get(key);
    },
    // The one way to the AI for every tool: learners' names, LRNs and file names are hidden on the way out, and put back in the answer.
    llm: masker.guard((opts) => callDeskLLM({ kind: 'task', ...opts })),
    async saveOutput(fileName, bytes, format, folder = outputFolder) {
      if (!handle) throw new Error('Open a classroom folder first so I can save files.');
      const ext = fileName.split('.').pop().toLowerCase();
      const res = await writeFileToDirectory(handle, `${folder}/${fileName}`, bytes, MIME_BY_EXT[ext] || 'application/octet-stream', { overwrite: false });
      const file = { path: res.path, name: res.name, format: format || ext, size: bytes?.byteLength ?? bytes?.length ?? 0 };
      createdFiles.push(file);
      return file;
    },
    /** Safe-edit SOP for changes to an EXISTING teacher file: a backup first, then the file itself (in the KaTuro folder) or a working clone. */
    async saveWorkingCopy(originalPath, bytes, format) {
      if (!handle) throw new Error('Open a classroom folder first so I can save files.');
      const ext = originalPath.split('.').pop().toLowerCase();
      const baseHash = lastRead.has(originalPath) ? await lastRead.get(originalPath) : null;
      const res = await saveWorkingCopy(handle, originalPath, bytes, MIME_BY_EXT[ext] || 'application/octet-stream', new Date(), { baseHash });
      if (res.inPlace) lastRead.set(originalPath, sha256Hex(bytes).catch(() => null));
      const file = { path: res.path, name: res.name, format: format || ext, size: bytes?.byteLength ?? 0, backups: res.backups, originalPath, inPlace: res.inPlace };
      createdFiles.push(file);
      return file;
    },
    /** Live-updates the chat with a tool's answer while it streams in. */
    streamReply(text) {
      const clean = cleanReply(text);
      if (clean) emit({ reply: reply ? `${reply}\n\n${clean}` : clean });
    },
    /** True when the open folder is the KaTuro folder (the numbered folders): tests go in 4. Tests. */
    katuroHome: home,
    /**
     * KaTuro's own data file in a folder KaTuro just made (a test's manifest, its check file):
     * written as is, not listed as an output for the teacher.
     */
    async writeData(path, content, mimeType = 'application/json', { overwrite = true } = {}) {
      if (!handle) throw new Error('Open a classroom folder first so I can save files.');
      return writeFileToDirectory(handle, path, content, mimeType, { overwrite });
    },
    /** Takes back a file this turn just saved (best effort; the desktop app moves it to the Recycle Bin). */
    async removeOwnOutput(path) {
      const i = createdFiles.findIndex((f) => f.path === path);
      if (i >= 0) createdFiles.splice(i, 1);
      await trashInWorkspace(handle, path);
    },
    /** Moves a teacher's file into another folder (never overwrites). → its new path. */
    async moveFile(path, folder) {
      if (!handle) throw new Error('Open a classroom folder first.');
      const to = await moveInWorkspace(handle, path, folder);
      changedFiles = true;
      return to;
    },
    /** True when the file is on the disk now (not only in the folder list this turn started with). */
    exists: (path) => fileExists(handle, path),
    async makeDir(path) {
      if (!handle) throw new Error('Open a classroom folder first.');
      await createDirectoryInWorkspace(handle, path);
    },
    setOutputFolder(path) {
      outputFolder = path.replace(/^\/+|\/+$/g, '');
    },
    /** Where saveOutput puts files right now (e.g. "KaTuro Outputs/2026-10-08"). */
    getOutputFolder: () => outputFolder,
    htmlToPdf: (html, options) => renderHtmlToPdf(html, options),
    heicToJpeg: (bytes, quality) => convertHeicToJpeg(bytes, quality),
    /** The teacher's own e-signature as PNG bytes, or null. */
    eSignature: eSignature ? dataUrlBytes(eSignature) : null,
    async renderPdf(spec) {
      const { buildHtml } = await import('../generators/htmlFromSpec.js');
      const viaChromium = await renderHtmlToPdf(buildHtml(spec, { forPrint: true }), {
        pageSize: spec.paper,
        landscape: spec.orientation === 'landscape',
        cssPage: true,
      });
      if (viaChromium) return viaChromium;
      const { buildPdf } = await import('../generators/pdfFromSpec.js');
      return buildPdf(spec);
    },
  };

  // ── 1. Plan ───────────────────────────────────────────────
  steps = [{ id: 'plan', label: 'Understanding your request', status: 'running' }];
  emit();

  const activePath = activeFile?.kind === 'file' ? activeFile.path : null;
  let reply = '';
  let tasks;
  let problems = [];
  let aiOffline = null;

  // 1a. Obvious requests skip the planner (greetings answer instantly, with no AI call).
  const fast = fastRoute({ prompt, attachedPaths, activePath, persona: personaId, teacherName: teacher.salutation, now: today });
  if (fast?.local) {
    steps = [];
    return { content: fast.reply, steps, artifacts: [], createdFiles: [], aiOffline: null, fastPath: 'local' };
  }

  // 1b. Same question, same unchanged files → remembered answer.
  const memoKey = answerKey({ prompt, personaId, workspace, tree, attachedPaths, activePath, history, voice });
  const remembered = answerMemory.get(memoKey);
  if (!fast && !confirmedPlan && remembered && Date.now() - remembered.at < ANSWER_TTL_MS) {
    return { content: remembered.content, steps: [], artifacts: [], createdFiles: [], aiOffline: null, fastPath: 'memory' };
  }

  // The learners of the class records, before anything is sent: in the request, the files, their names and paths.
  const { unread } = await hideKnownLearners(masker, ctx.allFiles(), (p) => ctx.readParsed(p));
  masker.mask(prompt); // first, so the replies write a name as the teacher did
  const resolve = pathResolver(flat, attachedPaths, masker.plainPath);
  let sentUnread = false;
  let askedAi = false;

  let streamed = ''; // planner text as it streams in (used if the plan JSON can't be read)
  let check = null; // the planner's self-check (understanding, confidence, missing, choices)
  if (confirmedPlan) {
    reply = '';
    ({ tasks, problems } = sanitizePlan({ tasks: confirmedPlan.tasks }, flat, attachedPaths, resolve));
  } else if (fast) {
    reply = fast.reply;
    ({ tasks, problems } = sanitizePlan({ tasks: fast.tasks }, flat, attachedPaths, resolve));
  } else try {
    const onNote = () => emit({ steps: steps.map((s) => (s.id === 'plan' ? { ...s, label: 'Google is busy, so another Gemini model is answering' } : s)) });
    // A general question: a short request, answered word by word. One that needs the teacher's files after all is planned.
    if (isPlainQuestion(prompt, { attachedPaths, asked: lastReplyAsked(history) })) {
      askedAi = true;
      const answer = await masker.guard(callDeskLLM)({
        kind: 'plan',
        system: [persona, PLAIN_RULE, voice ? VOICE_RULE : '', `Today is ${today.toDateString()}.`, teacher.facts].filter(Boolean).join('\n\n'),
        history: history.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        prompt: [plannerKnowledge(prompt, history, ctx.schoolYear, today, ruleCards ?? ruleCardsNow()), `Teacher's message: ${prompt}`].filter(Boolean).join('\n\n'),
        maxTokens: 6000,
        temperature: 0.4,
        onNote,
        onText: (full) => {
          const shown = cleanReply(shownSoFar(full));
          if (shown) emit({ reply: shown });
        },
      }).catch((err) => { if (err instanceof AIUnavailableError) throw err; return ''; });
      if (answer && !answer.includes(NEEDS_PLAN)) reply = cleanReply(answerOf(answer));
    }
    if (reply) tasks = [];
    else {
    const fileIndex = buildFileIndex(tree, { attachedPaths, activePath, describe: folderIndex ? (p) => folderIndex.describe(p) : undefined });
    const cards = ruleCards ?? ruleCardsNow();
    askedAi = true;
    const plan = await masker.guard(callDeskLLM)({
      kind: 'plan',
      system: `${buildPlannerSystem({ persona, teacherName: teacher.salutation, today: today.toDateString(), focus: [prompt, ...history.slice(-2).map((m) => m.content)].join('\n') })}${voice ? `\n\n${VOICE_RULE}` : ''}\n\n${teacher.facts}`,
      history: history.slice(-8).map((m) => ({ role: m.role, content: m.content })),
      prompt: buildPlannerPrompt({
        prompt,
        workspaceName: workspace?.name,
        fileIndex,
        attachedPaths,
        activePath,
        activeArtifact,
        privacyOn: privacyMode,
        namedFiles: masker.enabled ? resolve.named(prompt) : [],
        knowledge: [plannerKnowledge(prompt, history, ctx.schoolYear, today, cards), rulesBrief(ruleEnv.stored, ruleEnv.teaching, ruleEnv.classes)].filter(Boolean).join('\n\n'),
        answeringQuestion: lastReplyAsked(history),
      }),
      json: true,
      // A general question is answered in full inside "reply" (e.g. "your best use cases").
      maxTokens: 8000,
      temperature: 0.2,
      onNote,
      // Show the planner's reply word by word while the rest of the plan streams in.
      onText: (full) => {
        streamed = full;
        const partial = extractPartialReply(full);
        if (partial) emit({ reply: cleanReply(partial) });
      },
    });
    reply = cleanReply(plan?.reply || '');
    let used;
    ({ tasks, problems, used } = sanitizePlan(plan, flat, attachedPaths, resolve));
    if (used.length) reply = [reply, `Using the file${used.length > 1 ? 's' : ''}: ${used.join('; ')}.`].filter(Boolean).join('\n\n');
    check = readPlanCheck(plan);
    }
  } catch (err) {
    // The plan JSON could not be read, but the answer text arrived: show the answer
    // (no tasks are run from a plan we could not read).
    const salvaged = !(err instanceof AIUnavailableError) && err?.rawText !== undefined
      ? cleanReply(masker.unmask(extractPartialReply(err.rawText) || extractPartialReply(streamed) || ''))
      : '';
    if (salvaged) {
      return {
        content: err.cutOff ? `${salvaged}…\n\n(My answer was cut short. Ask me to continue if you need the rest.)` : salvaged,
        steps: [],
        artifacts: [],
        createdFiles: [],
        aiOffline: null,
      };
    }
    if (!(err instanceof AIUnavailableError)) throw err;
    aiOffline = err.message;
    tasks = planOffline(prompt, { attachedPaths, activePath, flatFiles: flat });
    reply = tasks.length
      ? `${aiOffline} I can still do the number-crunching part offline, so here it is.`
      : `${aiOffline} Without the AI I can only run item analysis, class records, attendance checks, and PDF tools on files you select.`;
  }

  // ── 1c. Think before acting: required details (code), then ask when unsure, confirm big jobs ──
  // The front door first: one class and the attached references for every maker (kept in an approved plan too).
  for (const t of tasks) if (t.tool === 'use_template' && isLessonJob(t.tool, t.args || {}, ruleEnv.stored)) t.args = { ...t.args, asLesson: true };
  wireMakers(tasks, attachedPaths, prompt);
  // The class records: named so, or told by their Grade & Section and Learning Area cells (read once, cached).
  const records = await detectClassRecords(flat, (p) => ctx.readParsed(p)).catch(() => flat.map((f) => f.path).filter(isClassRecordPath));
  const decision = decideAction({ tasks, check, prompt, history, teacher, records, confirmed: Boolean(confirmedPlan), autoApprove });
  if (decision.action === 'ask' && decision.gap) {
    const content = `**Needs your input** — ${decision.gap.question}`; // the plan's "doing it now" reply is dropped: nothing runs yet
    return { content, steps: [], artifacts: [], createdFiles: [], aiOffline: null, choices: decision.gap.choices, asked: true };
  }
  if (decision.action === 'ask') {
    const ask = reply && /\?\s*$/.test(reply) ? reply : [reply, `**Needs your input** — ${check.missing.join('; ') || 'please tell me a bit more about what you need.'}`].filter(Boolean).join('\n\n');
    return { content: ask, steps: [], artifacts: [], createdFiles: [], aiOffline: null, choices: check.choices, asked: true };
  }
  if (decision.action === 'confirm') {
    const planLines = tasks.map((t) => `- ${t.label || t.tool}`);
    const content = [
      reply,
      check.understanding ? `**Here's what I understood:** ${check.understanding}` : '',
      `I'll do this:\n${planLines.join('\n')}`,
      check.assumptions.length ? `I'm assuming:\n${check.assumptions.map((a) => `- ${a}`).join('\n')}` : '',
      'Shall I go ahead?',
    ].filter(Boolean).join('\n\n');
    // The plan has the real names (the approved run hides them again).
    return { content, steps: [], artifacts: [], createdFiles: [], aiOffline: null, pendingPlan: { reply, tasks } };
  }

  steps = [{ id: 'plan', label: tasks.length ? `Planned ${tasks.length} task(s)` : 'Understood your request', status: 'done' }];
  emit({ reply });

  /**
   * A task's arguments with its robot's rules filled in (KaturoBot Automation), the class's latest
   * lesson plan (slides and tests) and a few files of the class's Materials folder. → { args }
   */
  async function withAgentRules(task, handed) {
    // A test's scores: its manifest tells its class and its class record (never a folder name alone).
    let env = ruleEnv;
    if (task.args?.quizPath && !task.args.targetPath) {
      try {
        const { parseQuiz } = await import('../bubble/quiz.js');
        const quiz = parseQuiz(new TextDecoder().decode(await ctx.readBytes(task.args.quizPath)));
        const known = quiz?.recordPath && ctx.hasFile(quiz.recordPath)
          && (await detectClassRecords([quiz.recordPath], (p) => ctx.readParsed(p))).length > 0;
        env = { ...ruleEnv, testManifest: { quiz, record: known ? quiz.recordPath : '' } };
      } catch { /* no manifest: the folder's name is used */ }
    }
    let warning = '';
    const ruled = applyAgentRules(task.tool, task.args || {}, env);
    const args = ruled.args;
    // The teacher's notes for this robot go with every job of it that takes instructions.
    const robot = agentOfTool(task.tool)?.id;
    const notes = robot === 'lesson-plan' && !isLessonJob(task.tool, args, ruleEnv.stored) ? '' : robotNotes(robot, ruleEnv.stored);
    if (notes && /"instructions"/.test(TOOLS[task.tool]?.args || '')) {
      args.instructions = [String(args.instructions || '').trim(), `The teacher's notes for this robot: ${notes}`].filter(Boolean).join('\n');
    }
    // The class's latest lesson plan, unless a robot this one waited for handed its lesson over.
    // A plan saved earlier in this turn counts too (a template DLL hands no lesson over).
    // With several weeks asked ("weeks 1 to 4"), every week's plan; one that was handed over or named has its own weeks.
    const about = [args.topic, task.args?.instructions].filter(Boolean).join(' . ');
    const ownWeeks = tasks.length > 1 && weeksAsked(about).length > 0; // "a quiz on week 1 and a quiz on week 2": two jobs
    const said = ownWeeks ? about : [about, prompt].filter(Boolean).join(' . ');
    // A re-test on skills named is made from those, not from the newest lesson plan.
    const named = ['make_slides', 'make_test'].includes(task.tool) ? lessonAsked(said, args, ruleEnv.classes) : null;
    const reTest = task.tool === 'make_test' && (args.fromPlan || args.skills?.length) && !named.weeks.length;
    let asked = ruled.findLessonIn && !reTest ? { ...named } : null;
    if (asked && !handed && asked.several && (asked.weeks.length || !hasTopic(args.topic, args, ruleEnv.classes))) {
      if (!attachedPaths.length) throw needsInfo('I can follow the lesson plans of one term at a time, and this names more than one. Which term and weeks should I use (for example "Term 1, weeks 3 to 10")? Or attach the lesson plans you want me to use.');
      asked = null; // the attached ones
    }
    let unsure = Boolean(asked?.unsure);
    if (asked && ownWeeks) {
      const jobs = tasks.flatMap(({ args: x = {} }) => [...weeksAsked([x.topic, x.title, x.instructions].filter(Boolean).join(' . ')), Number(x.week) || 0]);
      const all = readRequest(prompt);
      unsure = all.weeks.some((w) => !jobs.includes(w)) || (all.unsure && new Set(jobs.filter(Boolean)).size < 2);
    }
    // The lesson plans the teacher attached are followed like the ones found by week.
    const lessonFiles = new Set(named ? await lessonFilesIn(args.sourcePaths) : []);
    const attached = !named || handed || reTest ? [] : (args.sourcePaths || []).filter((p) => p !== args.lessonPath && attachedPaths.includes(p) && lessonFiles.has(p));
    const has = handed ? lessonsOf(handed).map((l) => l.title) : [args.lessonPath, ...attached].filter(Boolean).map((p) => p.split('/').pop());
    // No term said: the other weeks are of the term of the plans it has. Of two terms: never guessed.
    const hasTerms = termsOf(has);
    if (asked && !asked.term && hasTerms.length === 1) [asked.term] = hasTerms;
    // A plan of another term than the one asked has none of its weeks.
    const ofTerm = has.filter((x) => !asked?.term || !termsOf([x]).length || termsOf([x]).includes(asked.term));
    const otherTerm = has.length > 0 && !ofTerm.length;
    const hasWeeks = ofTerm.flatMap((x) => weeksIn(x.replace(/_+/g, ' ')));
    // The weeks the work covers: those of the plans it has, and of the plans found below.
    let covered = attached.length ? hasWeeks.filter((w) => asked?.weeks.includes(w)) : hasWeeks.length || !asked ? hasWeeks : ofTerm.length ? asked.weeks : [];
    if (has.length && asked) asked.weeks = attached.length || otherTerm || asked.weeks.some((w) => hasWeeks.includes(w)) ? asked.weeks.filter((w) => !hasWeeks.includes(w)) : [];
    if (asked?.weeks.length && !asked.term && hasTerms.length > 1) {
      warning = `Your lesson plans are of ${hasTerms.join(' and ')}, so I did not choose one for ${weeksLabel(asked.weeks)}: ${asked.weeks.length > 1 ? 'those weeks are' : 'that week is'} not covered. Tell me the term, or attach ${asked.weeks.length > 1 ? 'their plans' : 'its plan'} too.`;
    } else if (asked && (!has.length || asked.weeks.length)) {
      const made = createdFiles.map((f, i) => ({ path: f.path, lastModified: Date.now() + i }));
      const at = ruled.findLessonIn.lastIndexOf('/');
      const dir = `${ruled.findLessonIn.slice(0, at)}/${folderInUse(ruled.findLessonIn.slice(0, at), ruled.findLessonIn.slice(at + 1), flat)}`;
      const all = [...ctx.allFiles(), ...made];
      const { paths, missing } = lessonPathsFor(all, dir, { ...asked, week: asked.weeks[0] || 0 });
      const newest = paths[0] || latestLessonPath(all, dir);
      if (paths.length || has.length) {
        covered = [...covered, ...asked.weeks.filter((w) => !missing.includes(w))];
        if (paths.length && !has.length) [args.lessonPath] = paths;
        if (paths.length > 1 || has.length) args.lessonPaths = paths;
        if (missing.length) warning = `I found no lesson plan for ${[asked.term, weeksLabel(missing)].filter(Boolean).join(' ')} in ${dir}, so ${missing.length > 1 ? 'those weeks are' : 'that week is'} not covered. Make ${missing.length > 1 ? 'their lesson plans' : 'its lesson plan'} first, then ask me again.`;
      } else if (newest) {
        // The week's own plan is not there: another week's is never taken for it.
        const when = [asked.term, weeksLabel(asked.weeks)].filter(Boolean).join(' ');
        if (!hasTopic(args.topic, args, ruleEnv.classes)) throw needsInfo(`I found no lesson plan for ${when} in ${dir}. The newest one there is "${newest.split('/').pop()}". Make the lesson plan for ${when} first, or tell me the topic or the file to use.`);
        warning = `I found no lesson plan for ${when} in ${dir}, so I did not use one: this follows the topic only.`;
      }
    }
    if (attached.length) args.lessonPaths = [...new Set([...attached, ...(args.lessonPaths || []), args.lessonPath].filter(Boolean))];
    covered = [...new Set(covered)].sort((a, b) => a - b);
    const plan = has[0] || args.lessonPath?.split('/').pop();
    if (named?.vague && !handed && !reTest && !has.length) {
      warning = [warning, plan ? `I could not tell which week you meant, so I used ${plan.replace(/\.docx$/i, '')}. Tell me the week to change it.` : 'I could not tell which week you meant, and I used no lesson plan. Tell me the week (for example "week 3").'].filter(Boolean).join(' ');
    } else if (unsure) {
      warning = [warning, `${covered.length || plan ? `I used ${covered.length ? weeksLabel(covered) : `"${plan.replace(/\.docx$/i, '')}"`} only; tell me the weeks if you meant more` : 'I am not sure which weeks you mean; please tell me'} (for example "weeks 1 to 4").`].filter(Boolean).join(' ');
    }
    if (ruled.materials) {
      try {
        const { pickMaterials } = await import('../teaching/prepareLesson.js');
        // The job's own words (not the rule lines added to its instructions).
        const words = [task.args?.topic, task.args?.title, task.args?.instructions].filter(Boolean).join(' ');
        const picked = await pickMaterials(ruled.materials, { text: words }, workspace, ctx.readParsed);
        if (picked.length) args.sourcePaths = picked;
      } catch { /* the job goes on without them */ }
    }
    // Always said when the request names a week, from the lesson plans really used, so a week read wrongly is seen.
    let weeksLine = '';
    if (named && (named.weeks.length || named.vague)) {
      const sources = args.sourcePaths === task.args?.sourcePaths ? (args.sourcePaths || []).filter((p) => lessonFiles.has(p)) : await lessonFilesIn(args.sourcePaths);
      const from = (xs) => `lesson plan${xs.length > 1 ? 's' : ''}: ${xs.map(lessonFileLabel).join('; ')}.`;
      const mine = [...new Set([...attached, ...[args.lessonPath].filter(Boolean), ...sources])].filter((p) => attachedPaths.includes(p) && (lessonFiles.has(p) || p === args.lessonPath));
      const others = sources.filter((p) => !mine.includes(p) && p !== args.lessonPath && !args.lessonPaths?.includes(p));
      // Plans of two terms: each week with its term.
      const used = [...new Set([...has, ...[args.lessonPath, ...(args.lessonPaths || [])].filter(Boolean).map((p) => p.split('/').pop())])];
      const said = termsOf(used).length > 1 ? `${used.filter((x) => weeksIn(x.replace(/_+/g, ' ')).length).map(lessonFileLabel).join('; ')}` : weeksList(covered);
      weeksLine = [covered.length && `Weeks covered: ${said}.`, mine.length && `From the attached ${from(mine)}`, others.length && `Also read, the ${from(others)}`].filter(Boolean).join(' ')
        || (named.weeks.length && !plan ? `Weeks in your request: ${weeksList(named.weeks)} (no lesson plan of ${named.weeks.length > 1 ? 'those weeks' : 'that week'} was used).` : '');
    }
    // An attached plan of another class than the work is for: said, never dropped.
    if (attached.length) {
      const cls = recordClassOf(args.recordPath) || args;
      const forWork = { grade: gradeKey(cls.gradeLevel), subject: subjectKey(cls.subject) };
      for (const p of attached) {
        const of = lessonClassOf(p, (await ctx.readParsed(p).catch(() => null))?.text);
        if (!((of.grade && forWork.grade && !of.grade.split('+').some((g) => forWork.grade.split('+').includes(g))) || (of.subject && forWork.subject && of.subject !== forWork.subject && !(MAPEH.has(of.subject) && MAPEH.has(forWork.subject))))) continue;
        warning = [warning, `${attached.length > 1 ? `"${p.split('/').pop()}"` : 'This plan'} is for ${[of.grade && `Grade ${of.grade}`, of.subjectName].filter(Boolean).join(' ')}; ${task.tool === 'make_test' ? 'the test is' : 'the slides are'} for ${[cls.gradeLevel, cls.subject].filter(Boolean).join(' ')}.`].filter(Boolean).join(' ');
      }
    }
    return { args, warning, weeksLine };
  }

  const termsOf = (names) => [...new Set(names.flatMap((x) => periodsIn(x.replace(/_+/g, ' '))))];
  /** The lesson plans among files: named as one, or in 2. Lesson Plans with competencies or objectives in it ("Reading notes.docx" is not one). */
  async function lessonFilesIn(paths = []) {
    const is = await Promise.all(paths.map(async (p) => isLessonFile(p) && (isLessonName(p.split('/').pop())
      || lessonSkills(lessonFromParsed(await ctx.readParsed(p).catch(() => null), { path: p })).length > 0)));
    return paths.filter((_, i) => is[i]);
  }

  /**
   * A class record that cannot be read: its learners' names are not known, so they cannot be hidden. The words of the
   * teacher's files are then not sent when the record is the job's own class: its record, or the same grade (and
   * section, when both say one). Any other job is done, and it is said.
   */
  function checkUnread(args) {
    const files = [args.lessonPath, args.path, args.templatePath, args.rubricPath, ...[args.sourcePaths, args.lessonPaths, args.paths].flatMap((x) => (Array.isArray(x) ? x : []))].filter((p) => /\.(docx?|pdf|pptx?|txt|rtf|md)$/i.test(String(p || '')));
    if (!unread.length || !files.length) return;
    const own = recordClassOf(args.recordPath) || args;
    const grades = gradeKey(own.gradeLevel).split('+').filter(Boolean);
    const section = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const its = unread.find((p) => {
      if (args.recordPath) return p === args.recordPath;
      const of = parseClassRecordFileName(p);
      return grades.includes(gradeKey(of?.gradeLevel) || String(gradeIn(p.split('/').pop()) || '')) && (!section(own.section) || !section(of?.section) || section(own.section) === section(of.section));
    });
    if (its) throw needsInfo(`I could not read ${its.split('/').pop()} (it may be open in Excel, locked or damaged), so I cannot hide its learners' names. I did not send your files to the AI. Close or fix it, or move it out of 6. Score Sheets, then ask me again.`);
    sentUnread = true;
  }

  // ── 2. Run tasks (parallel where independent) ─────────────
  const artifacts = [];
  const lines = [];
  const extraReplies = [];
  const facts = []; // what each finished tool reported as data (the result's data, e.g. for tests and checks)
  const savedIn = new Map(); // task id → the first folder its work was saved in (the chat shows it)

  if (tasks.length) {
    const results = await runTaskGraph(
      tasks,
      async (task, deps, report) => {
        const tool = TOOLS[task.tool];
        const handed = lessonFromDeps(deps);
        const { args, warning, weeksLine } = await withAgentRules(task, handed);
        // The class folder: the job's own class, else the class of the lesson it was handed.
        const className = classFolderOf(args, ruleEnv.classes)
          || (handed ? classFolderOf({ subject: handed.subject, gradeLevel: handed.gradeLevel }, ruleEnv.classes) : '')
          || classOfRobotFile(args.lessonPath);
        const folder = typeof args.outputFolder === 'string'
          ? args.outputFolder.replace(/^\/+|\/+$/g, '')
          : home ? outputPlace(task.tool, className) : null;
        // A folder the tool names itself (make_test: the test's own folder) wins over the default.
        // Tools that build sub-folders from getOutputFolder() (copy_per_learner, organize_folder) stay inside it too.
        // Each robot's AI power: lite and fast, more power for the Presentation Maker (roster.aiTierOf).
        const taskCtx = { ...ctx, weeksLine, llm: async (opts) => { checkUnread(args); askedAi = true; return ctx.llm(robotLLMOptions(task.tool, opts)); } };
        if (folder) {
          Object.assign(taskCtx, {
            saveOutput: (n, b, f, own) => { if (!savedIn.has(task.id)) savedIn.set(task.id, own || folder); return ctx.saveOutput(n, b, f, own || folder); },
            getOutputFolder: () => folder,
          });
        }
        const done = await tool.run(args, taskCtx, report, deps);
        return warning ? { ...done, warnings: [...(done.warnings || []), warning] } : done;
      },
      {
        concurrency: TASK_CONCURRENCY,
        onChange: (list) => {
          // after: the steps this one waits for (the chat draws the robots' chain from it, live);
          // savedIn: the folder the step really saved its work in (none when it saved nothing there).
          steps = [steps[0], ...list.map((s) => ({ id: s.id, label: s.label, tool: s.tool, status: s.status, after: tasks.find((t) => t.id === s.id)?.dependsOn || [], ...(savedIn.has(s.id) ? { savedIn: savedIn.get(s.id) } : {}), detail: s.status === 'error' || s.status === 'skipped' ? s.error : s.detail, ...(s.code ? { code: s.code } : {}) }))];
          emit({ reply });
        },
      },
    );

    for (const t of tasks) {
      const r = results.get(t.id);
      if (r?.status === 'done') {
        if (r.result?.data && typeof r.result.data === 'object') facts.push(r.result.data);
        lines.push(`**Done** — ${t.label}: ${r.result?.summary || 'finished'}`);
        for (const w of r.result?.warnings || []) lines.push(`**Please check:** ${String(w).replace(/^please check:?\s+/i, '')}`);
        if (r.result?.reply) extraReplies.push(cleanReply(r.result.reply));
        for (const a of r.result?.artifacts || []) {
          artifacts.push({ id: `art-${Date.now()}-${artifacts.length}`, createdAt: Date.now(), sourceTool: t.tool, ...a });
        }
      } else if (r?.status === 'error' && r.code === 'NEEDS_INFO') {
        // Missing information is asked for, never guessed.
        lines.push(`**Needs your input** — ${t.label}: ${r.error}`);
      } else if (r?.status === 'error') {
        lines.push(`**Not finished** — ${t.label}: ${r.error}`);
      } else if (r?.status === 'skipped') {
        lines.push(`**Skipped** — ${t.label}: ${r.error}`);
      }
    }
  }

  // ── 3. Compose reply ──────────────────────────────────────
  const parts = [];
  let unreadLine = '';
  if (reply) parts.push(reply);
  if (problems.length) parts.push(problems.join(' '));
  if (extraReplies.length) parts.push(extraReplies.join('\n\n'));
  if (template.missing && tasks.some((t) => isLessonJob(t.tool, t.args || {}, saved.agentRules || {}))) {
    lines.push(`**Please check:** your lesson plan template (${template.missing}) is not in your KaTuro folder now, so it was not used. Choose it again in KaturoBot Automation → Lesson Plan Maker.`);
  }
  if (masker.lost) lines.push('**Please check:** the AI wrote a learner I could not match to a name, so it says "a learner" (or "an LRN", or only a number) there. Please put in the right one.');
  // With files in the job: every time. A plain chat: once, until KaTuroDesk is opened again.
  if (sentUnread || (askedAi && unread.some((p) => !toldUnread.has(p)))) {
    unreadLine = `**Please check:** I could not read ${unread.map((p) => p.split('/').pop()).join(', ')}, so the name of a learner who is only there ${sentUnread ? 'was' : 'is'} not hidden from the AI. Close or fix it, or move it out of 6. Score Sheets.`;
    unread.forEach((p) => toldUnread.add(p));
  }
  if (unreadLine && lines.length) lines.push(unreadLine);
  if (lines.length) parts.push(lines.join('\n'));
  if (createdFiles.length) {
    const folders = [...new Set(createdFiles.map((f) => f.path.split('/').slice(0, -1).join('/')))];
    parts.push(`Saved in: ${folders.join(', ')}`);
  }
  const content = parts.join('\n\n') || `Sorry ${teacher.salutation}, I wasn't able to do that. Could you rephrase it?`;

  // Remember plain answers (no files produced, nothing failed) for instant repeats.
  if (!fast && !aiOffline && !tasks.length && !problems.length && !masker.lost && reply) {
    if (answerMemory.size >= ANSWER_MAX) answerMemory.delete(answerMemory.keys().next().value);
    answerMemory.set(memoKey, { content, at: Date.now() });
  }

  return { content: unreadLine && !lines.length ? `${content}\n\n${unreadLine}` : content, steps, artifacts, createdFiles, changedFiles, aiOffline, facts, tools: [...new Set(tasks.map((t) => t.tool))], ...(check?.choices?.length && !tasks.length ? { choices: check.choices } : {}) };
}

/** True when the assistant's last message asked the teacher something. */
function lastReplyAsked(history = []) {
  const last = [...history].reverse().find((m) => m.role === 'assistant');
  const text = String(last?.content || '').trim();
  return Boolean(text) && (/\?\s*$/.test(text) || /\*\*Needs your input\*\*/.test(text));
}
