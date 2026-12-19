/**
 * agentRules.js — each robot's rules (docs/AGENT_RULES_PLAN.md): where it gets its information,
 * the rules it follows, where it saves. The teacher sets them once (KaturoBot Automation → click a robot);
 * every job after that uses them, and what the teacher says in the chat still wins.
 *
 * Each robot saves in its output folder, by class (roster.robotFolderOf): 2. Lesson Plans/Science 7/.
 * Pure code: rules in, task arguments out.
 */
import { parseClassRecordFileName } from '../records/classRecords.js';
import { recordInfoOf } from '../records/recordDetect.js';
import { LESSON_PLANS_DIR, MATERIALS_DIR, TEMPLATES_DIR, RECORD_TEMPLATE_DIR, TEST_QUESTIONS_DIR, TEST_SHEETS_DIR, isUnder } from '../katuroFolders.js';
import { gradeNo, className as classLabel } from '../teaching/teachingDay.js';
import { folderClass, gradeIn, gradesOf, periodsIn, subjectIn, subjectKey, weeksIn } from '../teaching/learningAreas.js';
import { readRequest, weeksLabel } from '../teaching/requestWeeks.js';
import { agentById, robotFolder, robotFolderOf } from './roster.js';

/** Where a robot saves: its own folder (shown in its rules; not a choice). */
const ownFolder = (id) => ({ key: 'folder', type: 'info', label: 'Its folder', text: `${robotFolder(agentById(id)).replace(/\//g, ' › ')} › the class` });

/**
 * Each robot's rules, in three parts. Rule types:
 *   switch (on/off), number (min..max), choice (options [[value, label]]),
 *   locked (always on: shown, never changed), info (where it reads; text only),
 *   file (a file in the KaTuro folder the teacher browses for; '' = none chosen),
 *   classFiles (one such file for each of My classes: { classId: path }).
 * `teaching`: the value lives in My classes' settings (one setting, two places to change it).
 * `perClass`: the Test Maker's rules a class may change (Grade 7 A–D, Grade 10 A–E).
 */
export const AGENT_RULES = {
  'doc-processing': {
    info: [
      { key: 'inbox', type: 'info', label: 'Your new files', text: 'Papers, memos and forms you drop loose in 1. Learning Materials (not in a folder inside it).' },
    ],
    rules: [
      { key: 'askMove', type: 'locked', label: 'Asks before moving any file', text: 'You see where each file goes first.' },
      { key: 'memoDates', type: 'locked', label: 'Memo deadlines go to your calendar', text: 'After you check the dates it found.' },
    ],
    saves: [
      { key: 'sorted', type: 'info', label: 'The folder each file belongs in', text: 'Learning Materials, School Papers, 2. Lesson Plans, 3. Slides, 4. Tests or 6. Score Sheets.' },
      ownFolder('doc-processing'),
    ],
  },
  'lesson-plan': {
    info: [
      { key: 'guide', type: 'info', label: 'Your Competency library', text: 'For a week\'s lesson plan: the competencies you confirmed, from your guides in 1. Learning Materials › Competency library. Lessons prepared from your schedule follow My classes.' },
      { key: 'materials', type: 'switch', label: "The class's Materials folder", text: '1. Learning Materials › Learning Materials › <class> › Materials, if you keep your books, modules and LAS there.', default: true },
    ],
    rules: [
      { key: 'planFormat', type: 'choice', label: 'When you just say "lesson plan"', text: 'For a topic. A lesson plan for a week is made as in the form above.', teaching: 'planFormat', default: 'dlp', options: [['dlp', 'A lesson plan (DLP) for each lesson'], ['dll', 'A Daily Lesson Log (DLL) for the week']] },
      { key: 'template', type: 'file', label: 'Your lesson plan template', text: 'The Word file every lesson plan fills. None chosen: ILAW for a week\'s lesson plan; for the others, a template in 2. Lesson Plans › Lessonplan templates that fits, else the DepEd layout.', accept: /\.docx$/i, default: '' },
      { key: 'objectives', type: 'number', label: 'Objectives per lesson', text: 'Measurable, with Bloom\'s verbs.', default: 3, min: 1, max: 5 },
      { key: 'language', type: 'choice', label: 'Language', default: 'subject', options: [['subject', 'By subject (Filipino, AP and EsP in Filipino)'], ['en', 'English'], ['fil', 'Filipino']] },
      { key: 'pdf', type: 'switch', label: 'Also save a PDF', default: false },
    ],
    saves: [
      ownFolder('lesson-plan'),
      { key: 'templates', type: 'locked', label: 'Your templates are copied, never changed' },
    ],
  },
  powerpoint: {
    info: [
      { key: 'weekLesson', type: 'switch', label: "The class's latest lesson plan", text: "The newest DLL or DLP in the Lesson Plan Maker's folder for the class.", default: true },
      { key: 'materials', type: 'switch', label: "The class's Materials folder", default: true },
    ],
    rules: [
      { key: 'slideCount', type: 'number', label: 'Slides per lesson', teaching: 'slideCount', default: 10, min: 5, max: 25 },
      { key: 'objectivesSlide', type: 'locked', label: 'Starts with the objectives', text: 'In words your learners understand.' },
      { key: 'animation', type: 'choice', label: 'Animation', default: 'fade', options: [['fade', 'Slides fade in'], ['bullets', 'One bullet at a time'], ['none', 'No animation']] },
      { key: 'handout', type: 'switch', label: 'Also make a printable handout', default: false },
    ],
    saves: [
      ownFolder('powerpoint'),
    ],
  },
  'test-maker': {
    info: [
      { key: 'weekLesson', type: 'switch', label: "The class's latest lesson plan", text: 'Its competencies become the skills of the items.', default: true },
      { key: 'record', type: 'info', label: "The class's E-Class Record", text: 'Learner names and LRN for the bubble sheets.' },
    ],
    rules: [
      { key: 'mcItems', type: 'number', label: 'Multiple choice items', default: 20, min: 0, max: 100, perClass: true },
      { key: 'mcChoices', type: 'choice', label: 'Multiple choice letters', default: 4, options: [[4, 'A, B, C, D'], [5, 'A, B, C, D, E']], perClass: true },
      { key: 'tfItems', type: 'number', label: 'True or false items', default: 0, min: 0, max: 50, perClass: true },
      { key: 'matchItems', type: 'number', label: 'Matching type items', text: 'Two more choices than items (up to J).', default: 0, min: 0, max: 8, perClass: true },
      { key: 'idItems', type: 'number', label: 'Identification items', text: 'Written on the test paper; checked by you.', default: 0, min: 0, max: 30, perClass: true },
      { key: 'essayItems', type: 'number', label: 'Essay questions', text: 'Written on the test paper; the Test Checker suggests scores.', default: 0, min: 0, max: 5, perClass: true },
      { key: 'essayPoints', type: 'number', label: 'Points per essay', default: 10, min: 2, max: 30, perClass: true },
      { key: 'mix', type: 'choice', label: 'Easy · average · difficult', default: '60-30-10', options: [['60-30-10', '60% · 30% · 10%'], ['50-30-20', '50% · 30% · 20%'], ['40-40-20', '40% · 40% · 20%']] },
      { key: 'tos', type: 'switch', label: 'Table of Specifications (TOS)', default: true },
      { key: 'paper', type: 'locked', label: 'Paper: A4' },
    ],
    saves: [
      // One name for both parts: "Grade 10 Dao - Quiz 1" (the subject only when that section has more than one).
      { key: 'folder', type: 'info', label: 'The test paper and TOS', text: `${TEST_QUESTIONS_DIR.replace(/\//g, ' › ')} › the test` },
      { key: 'sheetsFolder', type: 'info', label: 'The bubble sheets and answer key', text: `${TEST_SHEETS_DIR.replace(/\//g, ' › ')} › the test (the Test Checker and the KaTuro App read them there)` },
    ],
  },
  'test-checker': {
    info: [
      { key: 'papers', type: 'info', label: 'Bubble sheets, photos and essays', text: 'Scanned with the KaTuro App (it snaps each sheet by itself), or the files in a folder.' },
      { key: 'scans', type: 'info', label: 'A stack from the copier or scanner', text: 'Scan it into 5. Checked Papers › Scans (PDF, one sheet per page). "Sort my scanned papers" puts each page in its test by its code.' },
      { key: 'rubric', type: 'info', label: 'Essay rubric', text: 'A rubric file in the essays\' folder, else Content 10 · Organization 5 · Language 5.' },
    ],
    rules: [
      { key: 'suggest', type: 'locked', label: 'Essay scores are suggestions', text: 'Nothing is recorded until you say yes.' },
      { key: 'names', type: 'locked', label: 'Learner names are hidden from the AI' },
    ],
    saves: [
      ownFolder('test-checker'),
    ],
  },
  'test-encoder': {
    info: [
      { key: 'scores', type: 'info', label: "The Test Checker's scores", text: 'Or scores you type or say.' },
    ],
    rules: [
      // Phase 6: the KaTuro App's scanned results only (scanRecorder.js). `optional`: the robot stays "Ready".
      { key: 'whenRecord', type: 'choice', label: 'When scanned scores are recorded', text: 'Results scanned with the KaTuro App. A score already in the record is never replaced.', default: 'now', optional: true, options: [['now', 'Right away'], ['time', 'At a set time (add it under Runs by itself)'], ['ask', 'Ask me first']] },
      { key: 'ask', type: 'locked', label: 'Asks before writing other scores', text: 'Scores you type or say, and the Test Checker\'s photo checks: you review them, then Apply.' },
      { key: 'backup', type: 'locked', label: 'Backs up the record first' },
      { key: 'names', type: 'locked', label: 'Never guesses a learner', text: 'An unclear name stops and asks you.' },
    ],
    saves: [
      { key: 'template', type: 'file', label: 'Your class record template', text: 'The Excel file "Make one" copies for a class. None chosen: the ready Class Record Template (DepEd Order No. 15, s. 2026) in 6. Score Sheets › Class Record Template.', accept: /\.xlsx$/i, default: '' },
      { key: 'sheets', type: 'classFiles', label: "Each class's score sheet", text: 'Browse for the file each class\'s scores go into (e.g. Grade 10 - Dao Record Sheet), or make one from your class record template. None chosen: you pick one when recording.', accept: /\.xlsx$/i, default: {} },
      { key: 'record', type: 'info', label: 'Or your E-Class Record in 6. Score Sheets' },
      ownFolder('test-encoder'),
    ],
  },
  intervention: {
    info: [
      { key: 'progress', type: 'info', label: 'Learner progress', text: '7. Intervention Plans › Learner Progress: every recorded test, by skill.' },
    ],
    rules: [
      // Phase 7 (interventionAuto.js). `optional`: the robot stays "Ready".
      { key: 'autoRun', type: 'switch', label: 'Runs by itself after scores are recorded', text: 'The item analysis, the learners who need help, the competencies to re-teach, then the plan and learning materials (AI), in 7. Intervention Plans › the test\'s name.', default: true, optional: true },
      { key: 'line', type: 'locked', label: 'Mastery line: 75% per skill' },
      { key: 'retest', type: 'locked', label: 'Re-test: the same skills, only the learners below the line' },
    ],
    saves: [
      ownFolder('intervention'),
    ],
  },
};

const EDITABLE = new Set(['switch', 'number', 'choice', 'file', 'classFiles']);
const rulesOf = (agentId) => {
  const r = AGENT_RULES[agentId];
  return r ? [...r.info, ...r.rules, ...r.saves] : [];
};
// Rules to set up once; a file to browse for is optional (the robot works without it).
const SETUP = new Set(['switch', 'number', 'choice']);
/** True when a robot has rules the teacher sets up once (else it is always "Ready"). An optional rule has a good default. */
export const hasEditableRules = (agentId) => rulesOf(agentId).some((r) => SETUP.has(r.type) && !r.optional);

/**
 * A ready template in 6. Score Sheets › Class Record Template (the Class Record Template, an older Score Sheet
 * Template, any file the teacher keeps there): copied for a class, never written into.
 */
export const isScoreSheetTemplate = (p) => isUnder(String(p || '').replace(/\\/g, '/'), RECORD_TEMPLATE_DIR);

/** A path in the KaTuro folder of the right kind ("2. Lesson Plans/Lessonplan templates/DLP.docx"), else ''. */
function cleanPath(value, accept) {
  const p = typeof value === 'string' ? value.replace(/\\/g, '/').replace(/^\/+/, '').trim() : '';
  return p && !/^[a-z]:/i.test(p) && !p.split('/').includes('..') && accept.test(p) ? p : '';
}

/** One value, checked against its rule (a wrong or missing value is the default). */
export function cleanValue(rule, value) {
  if (rule.type === 'switch') return typeof value === 'boolean' ? value : rule.default;
  if (rule.type === 'number') {
    const n = Math.round(Number(value));
    return value !== '' && value !== null && Number.isFinite(n) ? Math.min(rule.max, Math.max(rule.min, n)) : rule.default;
  }
  if (rule.type === 'choice') return rule.options.some(([v]) => v === value) ? value : rule.default;
  if (rule.type === 'file') return cleanPath(value, rule.accept) || rule.default;
  if (rule.type === 'classFiles') {
    const out = {};
    for (const [id, p] of Object.entries(value && typeof value === 'object' ? value : {})) {
      const ok = cleanPath(p, rule.accept);
      if (ok && id && !isScoreSheetTemplate(ok)) out[id] = ok; // the template is copied, never filled
    }
    return out;
  }
  return undefined;
}

// ── The teacher's notes and schedules (KaturoBot Automation → a robot) ───────────

/** The robots with a notes box and their own schedules. */
export const ROBOTS_WITH_SCHEDULES = Object.freeze(['lesson-plan', 'powerpoint', 'test-maker', 'test-checker', 'test-encoder']);
export const NOTES_MAX = 1000;
/** The teacher's notes for a robot (reminders, a guide, what to keep in mind), '' when none. */
export const robotNotes = (agentId, stored = {}) => (ROBOTS_WITH_SCHEDULES.includes(agentId)
  ? String(stored?.[agentId]?.notes || '').trim().slice(0, NOTES_MAX)
  : '');

/**
 * A robot's rules as the jobs use them: defaults, then the teacher's saved values, then
 * (Test Maker) the class's own. stored = the store's agentRules; teaching = My classes' settings.
 */
export function resolveRules(agentId, stored = {}, { teaching = {}, classId = null } = {}) {
  const saved = stored?.[agentId] || {};
  const own = classId ? saved.byClass?.[classId] || {} : {};
  const out = {};
  for (const rule of rulesOf(agentId)) {
    if (!EDITABLE.has(rule.type)) continue;
    let v = rule.teaching && teaching?.[rule.teaching] !== undefined ? teaching[rule.teaching] : saved.values?.[rule.key];
    if (rule.perClass && own[rule.key] !== undefined) v = own[rule.key];
    out[rule.key] = cleanValue(rule, v);
  }
  return out;
}

/** True when the teacher has saved this robot's rules (or it has none to set). */
export const rulesReady = (agentId, stored = {}) => !hasEditableRules(agentId) || Boolean(stored?.[agentId]?.saved);

// ── The class and week folders ─────────────────────────────

const safe = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();

/**
 * The class a job is for, from its subject and grade (or a class record's), matched to My classes
 * when it can be (their spelling wins). id (for a class's own rules) only when it is one class:
 * the only match, or the one whose section is given. → { subject, grade, id? } or null.
 */
export function classOf({ subject = '', gradeLevel = '', section = '' } = {}, classes = []) {
  const s = String(subject || '').trim().toLowerCase();
  const g = gradeNo(gradeLevel);
  if (!s) return null;
  const same = (c) => String(c.subject || '').trim().toLowerCase();
  const key = subjectKey(subject);
  // "Kinder", "Kindergarten", "K" are one grade.
  const grade = (x) => (/^(k|kinder(garten)?)$/i.test(gradeNo(x)) ? 'kinder' : gradeNo(x).toLowerCase());
  const gradeOk = (c) => !g || grade(c.grade) === grade(gradeLevel);
  // The same subject first, however it is written ("AP", "Araling Panlipunan"): "Filipino" never takes
  // "Filipino sa Piling Larang" when both are classes.
  const exact = classes.filter((c) => same(c) && (same(c) === s || subjectKey(c.subject) === key) && gradeOk(c));
  const like = exact.length ? exact
    : classes.filter((c) => same(c) && (same(c).startsWith(s) || s.startsWith(same(c))) && gradeOk(c));
  // One grade of a multigrade class ("Grade 5 and 6"): its lessons are that class's.
  const hits = like.length ? like : classes.filter((c) => g && subjectKey(c.subject) === key && gradesOf(c.grade).length > 1 && gradesOf(c.grade).includes(g));
  const grades = new Set(hits.map((c) => gradeNo(c.grade)));
  if (hits.length && grades.size === 1) {
    const sec = String(section || '').trim().toLowerCase();
    // A section given must be the class's own section (another section never gets this class's rules).
    const one = sec ? hits.find((c) => String(c.section || '').trim().toLowerCase() === sec) : hits.length === 1 ? hits[0] : null;
    return { subject: hits[0].subject.trim(), grade: gradeNo(hits[0].grade), ...(one ? { id: one.id } : {}) };
  }
  return g ? { subject: String(subject).trim(), grade: g } : null;
}

/** "Math 7" (one folder for all sections: they share their lessons). */
export const classFolderName = (cls) => safe(`${cls.subject} ${cls.grade}`);

/**
 * The folder a class already has in a robot's folder, under another way to write its subject ("Math 7" there,
 * "Mathematics 7" now), so one class never gets two. files: [{ path }]. → the folder's name, or the same one
 */
export function folderInUse(base, name, files = []) {
  const want = folderClass(name);
  if (!base || !want) return name;
  const dir = `${base.toLowerCase()}/`;
  const there = new Set(files.map((f) => f.path).filter((p) => p.toLowerCase().startsWith(dir) && p.slice(dir.length).includes('/')).map((p) => p.slice(dir.length).split('/')[0]));
  if ([...there].some((x) => x.toLowerCase() === name.toLowerCase())) return name;
  return [...there].sort().find((x) => { const c = folderClass(x); return c?.subject === want.subject && c.grade === want.grade; }) || name;
}

/** A class's places: the Lesson Plan Maker's folder for it, and the teacher's own Materials folder (read only). */
export function lessonPlaces(cls) {
  return { lessons: robotFolderOf('write_document', classFolderName(cls)), materials: `${MATERIALS_DIR}/${classFolderName(cls)}/Materials` };
}

/**
 * True for a lesson plan's name or words: DLL, DLP, lesson plan/log, daily lesson, banghay. The one
 * test behind the lookup (latestLessonPath), the file names (tools lessonFileBase) and templates.
 * KaTuro's own file names use "_" for spaces (DLL_Science_7_Week_3.docx).
 */
// Names run together still count ("LessonPlan.docx", "LessonLogTemplate.docx", "DLPTemplate.docx");
// "Lesson Logistics" does not.
const LESSON_NAME = /\b(dl[lp]|lesson ?plans?|lesson ?log(?!istic)|daily lesson|banghay)/i;
export const isLessonName = (name) => LESSON_NAME.test(String(name || '').replace(/[_-]+/g, ' '));
/** True for a lesson plan's file: by its name, or in 2. Lesson Plans (not a template). */
export const isLessonFile = (path) => /\.(?:docx|pdf)$/i.test(path) && !isUnder(path, TEMPLATES_DIR) && (isLessonName(path.split('/').pop()) || isUnder(path, LESSON_PLANS_DIR));
/** The class a lesson plan is for: by its name, its class folder, else its own "Grade Level" and "Learning Area" lines. → { grade, subject (key), subjectName }, each '' when not said */
export function lessonClassOf(path, text = '') {
  const parts = path.split('/');
  const name = parts.pop().replace(/\.[^.]+$/, '').replace(/_+/g, ' ');
  const folder = folderClass(parts.pop() || '') || {};
  const line = (re) => (String(text || '').slice(0, 3000).match(re) || [])[1] || '';
  const subjectName = subjectIn(name) || (folder.subject ? subjectIn(folder.subject) || folder.subject : '') || subjectIn(line(/(?:learning area|subject)\s*[:|\t]\s*([^\n|\t]+)/i));
  return { grade: String(gradeIn(name) || folder.grade || gradeIn(line(/(grade level\s*[:|\t]\s*[^\n|\t]+)/i).replace(/level|[:|\t]/gi, ' ')) || ''), subject: subjectKey(subjectName), subjectName };
}
/** A lesson plan in short, by its file's name: "Term 1 Week 7", else the name. */
export function lessonFileLabel(path) {
  const name = path.split('/').pop().replace(/\.[^.]+$/, '');
  const said = name.replace(/_+/g, ' ');
  const weeks = weeksIn(said);
  return weeks.length ? [periodsIn(said)[0], weeksLabel(weeks)].filter(Boolean).join(' ') : name;
}
/** A daily lesson LOG (DLL), not a detailed plan (DLP), by its name. */
const isLessonLogName = (name) => /\b(dll|lesson ?log(?!istic))/i.test(String(name || '').replace(/[_-]+/g, ' '));

/** A section named in a text, as a whole word; a very short one ("A") only where a section is ("Grade 7 A", "section A"). */
const says = (text, name) => Boolean(name) && new RegExp(`${String(name).length > 2 ? '(?<![\\p{L}\\p{N}])' : '(?:section|\\d|,)\\s*-?\\s*'}${String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(text);
/** What the teacher's words say about which lesson plan: { weeks (every one named), week (the first), several, unsure, vague (requestWeeks), term, section, sections (all of that class's) }. A bare number is not a week. */
export function lessonAsked(text, args = {}, classes = []) {
  const { subject = '', gradeLevel = '', section = '' } = recordClass(args.recordPath) || args; // a test's class is its record's
  const { weeks, terms, ...read } = readRequest(text);
  const sections = classes.filter((c) => c.section && subjectKey(c.subject) === subjectKey(subject) && gradeNo(c.grade) === gradeNo(gradeLevel)).map((c) => c.section);
  return { weeks, week: weeks[0] || 0, ...read, term: terms[0] || periodsIn(text)[0] || '', section: section || sections.find((x) => says(text, x)) || '', sections };
}
/** True when a job's topic says what it is about, not only its class and week ("Science 7 Week 5 quiz" does not). */
export function hasTopic(topic, { subject = '' } = {}, classes = []) {
  let t = ` ${String(topic || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  for (const x of [subject, subjectIn(topic), ...classes.flatMap((c) => [c.subject, c.section])]) {
    const w = String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (w) t = t.split(` ${w} `).join('  ');
  }
  return t.split(/\s+/).some((w) => /\p{L}{3,}/u.test(w) && !/^(?:the|for|and|from|this|next|last|week|weeks|term|quarter|grade|class|classes|section|lesson|lessons|plan|plans|slides?|quiz|test|exam|dll|dlp|topic|about|covering|covers?|covered|summative|formative|periodical|quarterly|assessment|exams?|tests?|quizzes|review|reviewer|items?|until|through|thru|hanggang|mga|linggong|ika|linggo|markahan|baitang|para|ngayong|our|one|two|three|four|first|second|third|fourth|math|session|sessions|competency|competencies)$/.test(w));
}
/** A lesson plan's name against what was asked: the week, then the term, then the section (a plan for all sections before another section's). */
const fits = (name, { week, term, section, sections = [] }) => {
  const own = name.replace(/_+/g, ' ');
  return [
    week ? Number(weeksIn(own).includes(week)) : 0,
    term ? Number(periodsIn(own).includes(term)) : 0,
    !section ? 0 : says(own, section) ? 2 : sections.some((x) => says(own, x)) ? 0 : 1,
  ];
};
/**
 * The lesson plan (DLL or DLP) right in a folder: the one of the week, term and section asked for (lessonAsked), else
 * the newest, or ''. A week or term that was said is never answered with another one's plan: then ''.
 * Files: paths or { path, lastModified }.
 */
export function latestLessonPath(files = [], folder = '', asked = {}) {
  const dir = `${folder.toLowerCase()}/`;
  const plans = files
    .map((f) => (typeof f === 'string' ? { path: f, at: 0 } : { path: f.path, at: Number(f.lastModified) || 0 }))
    .filter(({ path: p }) => p.toLowerCase().startsWith(dir) && !p.slice(dir.length).includes('/') && /\.docx$/i.test(p))
    .filter(({ path: p }) => isLessonName(p.split('/').pop()))
    .filter(({ path: p }) => {
      const name = p.split('/').pop().replace(/_+/g, ' ');
      const terms = periodsIn(name);
      return (!asked.week || weeksIn(name).includes(asked.week)) && (!asked.term || terms.includes(asked.term) || !terms.length); // a name with no term may be of any
    });
  const fit = new Map(plans.map((p) => [p, fits(p.path.split('/').pop(), asked)]));
  const better = (a, b) => fit.get(a).map((x, i) => x - fit.get(b)[i]).find(Boolean) || 0;
  plans.sort((a, b) => better(a, b) || a.at - b.at || (a.path < b.path ? -1 : 1));
  return plans.pop()?.path || '';
}

/**
 * The lesson plans of every week asked for (lessonAsked), in order; one plan may have two of the weeks. With no term
 * said, all are of one term: the one with the most of these weeks, then the newest. → { paths, missing: [week] }
 */
export function lessonPathsFor(files, folder, asked) {
  const weeks = asked.weeks || [];
  if (weeks.length < 2) {
    const one = latestLessonPath(files, folder, asked);
    return { paths: one ? [one] : [], missing: one ? [] : weeks };
  }
  const of = (term) => weeks.map((week) => latestLessonPath(files, folder, { ...asked, term, week }));
  let found = of(asked.term || '');
  const terms = new Set(found.flatMap((p) => periodsIn(p.split('/').pop().replace(/_+/g, ' '))));
  if (terms.size > 1) found = [...terms].map((t) => of(t)).reduce((a, b) => (b.filter(Boolean).length > a.filter(Boolean).length ? b : a));
  return { paths: [...new Set(found.filter(Boolean))], missing: weeks.filter((_, i) => !found[i]) };
}

/**
 * The class a job is for, as its folder name: a class record's name ("Grade 7 - Rizal - Science")
 * when the job names one, else the class from its subject and grade ("Science 7"), else ''.
 */
export function classFolderOf(args = {}, classes = []) {
  for (const k of ['recordPath', 'path', 'targetPath', 'sourcePath', 'listPath']) {
    const rec = recordClass(args[k]);
    if (rec) return `${rec.gradeLevel} - ${rec.section} - ${rec.subject}`;
  }
  // A class named in words counts only as a full class name ("Grade 7 - Rizal - Science"), so one
  // class never gets two folders ("Grade 7 Rizal" beside it).
  const named = recordClass(args.className);
  if (named) return `${named.gradeLevel} - ${named.section} - ${named.subject}`;
  const cls = classOf(args, classes);
  return cls ? classFolderName(cls) : '';
}

// ── Rules into a job's arguments ───────────────────────────

const LANGUAGE = {
  en: 'Write it in English.',
  fil: 'Write it in Filipino.',
  subject: 'Write it in Filipino for Filipino, Araling Panlipunan and EsP/GMRC; in English for the other subjects.',
};
const LESSON_TYPES = new Set(['dll', 'dlp']);
const has = (v) => v !== undefined && v !== null && v !== '';
/** A template job is a lesson plan only when its template or words say so (not a letter or certificate). */
/** A use_template job that makes a lesson plan: by the template's name or the job's words. */
export const isLessonTemplate = (args = {}) => args.asLesson === true || isLessonName(`${String(args.templatePath || '').split('/').pop()} ${args.instructions || ''}`);
/** That lesson plan's kind: 'dll' (a log), 'dlp', or '' when the job is not a lesson plan. */
export const lessonTemplateKind = (args = {}) => {
  if (!isLessonTemplate(args)) return '';
  // The template's own name decides ("DLP_Template.docx" + "from the attached DLL" is a DLP);
  // the job's words only when the name says nothing ("My Format.docx" + "DLP for Science 7").
  const name = String(args.templatePath || '').split('/').pop();
  return isLessonLogName(isLessonName(name) ? name : String(args.instructions || '')) ? 'dll' : 'dlp';
};

/**
 * The job's arguments with the robot's rules filled in where the teacher (or the planner) said
 * nothing, and the places it uses. What is already in args always wins.
 *   env: { stored (agentRules), teaching, classes (My classes), home (KaTuro folder) }
 * → { args, materials?, findLessonIn? }
 */
export function applyAgentRules(tool, args = {}, env = {}) {
  const { stored = {}, teaching = {}, classes = [], home = false } = env;
  const out = { ...args };
  const extra = {};
  const placesFor = (cls) => (home && cls ? lessonPlaces(cls) : null);

  if (isLessonJob(tool, args, stored)) {
    const cls = classOf(args, classes);
    const r = resolveRules('lesson-plan', stored, { teaching });
    // Objectives and language go to both: the DepEd layout (write_document) and the teacher's template.
    out.instructions = [String(args.instructions || '').trim(), `Write ${r.objectives} measurable objective(s) per lesson, each with one Bloom's verb.`, LANGUAGE[r.language]].filter(Boolean).join('\n');
    if (tool === 'write_document' && r.pdf && !Array.isArray(args.formats)) out.formats = ['docx', 'pdf'];
    const places = placesFor(cls);
    if (places && r.materials && !(args.sourcePaths || []).length) extra.materials = places.materials;
    if (tool === 'make_lesson_plan') {
      if (r.pdf && !Array.isArray(args.formats)) out.formats = ['docx', 'pdf'];
      // The teacher's chosen template, unless the teacher asked for ILAW or named another one.
      if (r.template && !has(args.templatePath) && args.format !== 'ilaw') out.templatePath = r.template;
      // A week has as many sessions as the class meets (My classes).
      const own = classes.find((c) => c.id && c.id === cls?.id);
      if (own?.days?.length && !has(args.sessions)) out.sessions = own.days.length;
      if (own?.section && !has(args.section)) out.section = own.section;
      // Its materials are looked up with the week's competencies, once they are known.
      if (extra.materials && !has(args.materialsFolder)) out.materialsFolder = extra.materials;
      delete extra.materials;
    }
  } else if (tool === 'make_slides') {
    const cls = classOf(args, classes);
    const r = resolveRules('powerpoint', stored, { teaching });
    if (!has(args.slideCount)) out.slideCount = r.slideCount;
    if (!has(args.animation)) out.animation = r.animation;
    if (!has(args.handout)) out.handout = r.handout;
    const places = placesFor(cls);
    if (places && r.weekLesson) extra.findLessonIn = places.lessons;
    if (places && r.materials && !(args.sourcePaths || []).length) extra.materials = places.materials;
  } else if (SCORE_TOOLS.has(tool) && !has(args.targetPath)) {
    // The class's own score sheet (Test Encoder → Each class's score sheet), when the teacher chose one;
    // a test's class is told by its manifest first (env.testManifest: { quiz, record }), then its folder's name.
    const cls = args.quizPath ? null : classOf(args, classes);
    const sheet = args.quizPath
      ? testSheetOf({ quizPath: args.quizPath, quiz: env.testManifest?.quiz, record: env.testManifest?.record, classes, stored, teaching })
      : (cls?.id ? resolveRules('test-encoder', stored, { teaching }).sheets[cls.id] : '');
    if (sheet) out.targetPath = sheet;
  } else if (tool === 'make_test') {
    const rec = recordClass(args.recordPath);
    const cls = classOf(rec || args, classes);
    const r = resolveRules('test-maker', stored, { teaching, classId: cls?.id || null });
    // The parts: the teacher's when any is named ("a 15-item true or false quiz" is only that), else the rules'.
    const COUNTS = { items: 'mcItems', tfItems: 'tfItems', matchItems: 'matchItems', idItems: 'idItems', essayItems: 'essayItems' };
    const named = Object.keys(COUNTS).some((k) => has(args[k]));
    for (const [arg, rule] of Object.entries(COUNTS)) if (!has(args[arg])) out[arg] = named ? 0 : r[rule];
    if (!has(args.choices)) out.choices = r.mcChoices;
    for (const k of ['essayPoints', 'mix', 'tos']) if (!has(args[k])) out[k] = r[k];
    const places = placesFor(cls);
    if (places && r.weekLesson) extra.findLessonIn = places.lessons;
  }
  return { args: out, ...extra };
}

/**
 * A class record → { gradeLevel, section, subject }: from its Grade & Section and Learning Area cells when
 * they were read (recordDetect.js), else from its file name ("Grade 7 - Rizal - Science.xlsx"), or null.
 * The first part must be a grade ("SF2 - October - 2026.xlsx" is not a class).
 */
const GRADE_PART = /^(grade\s*\d{1,2}|kinder(garten)?)$/i;
function recordClass(path) {
  const byCells = recordInfoOf(path);
  const rec = byCells || parseClassRecordFileName(String(path || '').split('/').pop().replace(/\.[a-z0-9]{2,5}$/i, ''));
  return rec && GRADE_PART.test(rec.gradeLevel) ? rec : null;
}

const SCORE_TOOLS = new Set(['record_quiz_scores', 'voice_encode_scores', 'encode_scores']);

/**
 * The My classes entry a test belongs to, as { id, subject, grade }, or null when it is not one class.
 * From its folder: "4. Tests/Test BubbleSheets/Grade 10 Dao - Science - Quiz 1/…" (the subject only
 * when that section has more than one), or a test made before the two parts,
 * "4. Tests/Grade 10 - Dao - Science/Quiz 1/…".
 */
export function classOfTestPath(path, classes = []) {
  const parts = String(path || '').replace(/\\/g, '/').split('/');
  if (parts.length < 3) return null;
  const twoParts = parts.length > 3 && /^test (bubblesheets|questions)$/i.test(parts[1].trim());
  if (twoParts) return classOfTestName(parts[2], classes);
  const rec = parseClassRecordFileName(parts[1]);
  return rec && GRADE_PART.test(rec.gradeLevel) ? classOf({ subject: rec.subject, gradeLevel: rec.gradeLevel, section: rec.section }, classes) : null;
}

const HEAD = /^(grade\s*\d{1,2}|kinder(garten)?)\s+(.+)$/i;
const low = (x) => String(x || '').trim().toLowerCase();
const gradeKey = (x) => (/^(k|kinder(garten)?)$/i.test(gradeNo(x)) ? 'kinder' : String(Number(gradeNo(x)) || low(gradeNo(x))));

/** "Grade 10 Dao - Science - Quiz 1" / "Grade 10 Dao - Quiz 1" → its My classes entry (one section, and its subject when it has several). */
function classOfTestName(name, classes = []) {
  const bits = String(name || '').split(' - ').map((b) => b.trim());
  // A test named from a class written "Grade 10 - Dao - Science" (no record behind it).
  const old = bits.length > 3 ? parseClassRecordFileName(bits.slice(0, 3).join(' - ')) : null;
  if (old && GRADE_PART.test(old.gradeLevel)) return classOf({ subject: old.subject, gradeLevel: old.gradeLevel, section: old.section }, classes);
  const head = HEAD.exec(bits[0] || '');
  if (!head || bits.length < 2) return null;
  const grade = gradeKey(head[1]);
  const section = low(head[3]);
  const inSection = classes.filter((c) => low(c.section) === section && low(c.subject));
  const exact = inSection.filter((c) => gradeKey(c.grade) === grade);
  // One grade of a multigrade class ("Grade 5 and 6 Narra").
  const mine = exact.length ? exact : inSection.filter((c) => gradesOf(c.grade).length > 1 && gradesOf(c.grade).includes(grade));
  const subject = bits.length > 2 ? low(bits[1]) : '';
  // A subject in the name: only that subject's class (another subject never gets this test's scores).
  // No subject: the section's one class (the caller asks the test's manifest first).
  const hit = subject ? mine.find((c) => low(c.subject) === subject || subjectKey(c.subject) === subjectKey(subject)) : mine.length === 1 ? mine[0] : null;
  return hit ? { subject: hit.subject.trim(), grade: gradeNo(hit.grade), ...(hit.id ? { id: hit.id } : {}) } : null;
}

/**
 * A test's My classes entry: by its manifest first (KaTuro bubble quiz.json: its class record's cells or
 * name, else its className "Grade 10 - Dao - Science"), then by its folder's name (classOfTestPath).
 */
export function classOfTest(quizPath, quiz = null, classes = []) {
  const named = parseClassRecordFileName(String(quiz?.className || ''));
  const rec = (quiz?.recordPath && recordClass(quiz.recordPath)) || (named && GRADE_PART.test(named.gradeLevel) ? named : null);
  if (rec) return classOf({ subject: rec.subject, gradeLevel: rec.gradeLevel, section: rec.section }, classes);
  return classOfTestPath(quizPath, classes);
}

/**
 * Where a test's scores go by default: its class's chosen score sheet (Test Encoder → Each class's score
 * sheet; one of targets when given), else record (the manifest's recordPath when it is a detected class
 * record, or the record found by its cells), else ''.
 */
export function testSheetOf({ quizPath = '', quiz = null, record = '', targets = null, classes = [], stored = {}, teaching } = {}) {
  const cls = classOfTest(quizPath, quiz, classes);
  const sheet = cls?.id ? resolveRules('test-encoder', stored, { teaching }).sheets[cls.id] : '';
  return (sheet && (!targets || targets.includes(sheet)) ? sheet : '') || record || '';
}

/**
 * A lesson plan job: a DLL/DLP written in the DepEd layout, or made from a lesson template. The
 * teacher's chosen template (Lesson Plan Maker → Your lesson plan template) is one whatever its name.
 */
export function isLessonJob(tool, args = {}, stored = {}) {
  if (tool === 'write_document') return LESSON_TYPES.has(args.docType);
  if (tool === 'make_lesson_plan') return true;
  if (tool !== 'use_template') return false;
  const chosen = resolveRules('lesson-plan', stored).template;
  return Boolean(chosen && sameFile(args.templatePath, chosen)) || isLessonTemplate(args);
}

/**
 * The lesson plan template for this turn: the chosen one when it is still in the folder, else ''
 * (and missing = the chosen path, so the teacher is told). paths: the folder's file paths.
 */
export function chosenTemplateIn(stored = {}, paths = []) {
  const chosen = resolveRules('lesson-plan', stored).template;
  if (!chosen) return { stored, missing: '' };
  if (paths.some((p) => sameFile(p, chosen))) return { stored, missing: '' };
  const lp = stored['lesson-plan'] || {};
  return { stored: { ...stored, 'lesson-plan': { ...lp, values: { ...(lp.values || {}), template: '' } } }, missing: chosen };
}

const sameFile = (a, b) => String(a || '').replace(/\\/g, '/').toLowerCase() === String(b || '').replace(/\\/g, '/').toLowerCase();

/** The rules the planner should know (it plans; the tools fill the numbers in). '' when nothing is saved. */
export function rulesBrief(stored = {}, teaching = {}, classes = []) {
  const lp = resolveRules('lesson-plan', stored, { teaching });
  const pp = resolveRules('powerpoint', stored, { teaching });
  const tm = resolveRules('test-maker', stored, { teaching });
  const parts = [
    tm.mcItems && `${tm.mcItems} multiple choice (A to ${tm.mcChoices === 5 ? 'E' : 'D'})`,
    tm.tfItems && `${tm.tfItems} true or false`,
    tm.matchItems && `${tm.matchItems} matching type`,
    tm.idItems && `${tm.idItems} identification`,
    tm.essayItems && `${tm.essayItems} essay`,
  ].filter(Boolean);
  return [
    "The teacher's robot rules (KaturoBot Automation). Use them whenever the teacher does not say otherwise, and do not ask for what they answer; the tools fill these numbers in by themselves:",
    `- Lesson plans: "lesson plan" alone means ${lp.planFormat === 'dll' ? 'a DLL for the week' : 'a DLP'}; ${lp.template ? `always use_template with templatePath "${lp.template}" (the teacher's chosen template) and instructions = the full request, unless the teacher names another template` : stored?.['lesson-plan']?.values?.format === 'deped' ? 'always write_document (the DepEd layout), never use_template' : `the teacher's template in "${TEMPLATES_DIR}" when one fits (use_template), else write_document`}.`,
    `- A lesson plan for a class and a WEEK ("Science 7 lesson plan for week 3"), with no DLL or DLP named → make_lesson_plan, never write_document or use_template; leave its template out (it uses ${lp.template ? 'the chosen one' : 'ILAW'}).`,
    `- Slides: ${pp.slideCount} slides, ${pp.animation === 'none' ? 'no animation' : pp.animation === 'bullets' ? 'one bullet at a time' : 'fade in'}${pp.handout ? '; make_slides adds a printable handout by itself (no slides_handout task)' : ''}.`,
    `- Tests: ${parts.join(', ') || 'multiple choice'}${tm.tos ? ', with a Table of Specifications' : ''}. Leave the item counts out of make_test unless the teacher gives them.`,
    ...Object.entries(resolveRules('test-encoder', stored, { teaching }).sheets).map(([id, p]) => {
      const c = classes.find((x) => x.id === id);
      return c ? `- Scores of ${classLabel(c)} go into "${p}" (targetPath of record_quiz_scores, encode_scores and voice_encode_scores), unless the teacher names another file.` : '';
    }).filter(Boolean),
    ...ROBOTS_WITH_SCHEDULES.map((id) => {
      const notes = robotNotes(id, stored);
      return notes ? `- The teacher's notes for the ${agentById(id).name.en} (follow them in its tasks): ${notes.replace(/\s+/g, ' ')}` : '';
    }).filter(Boolean),
  ].join('\n');
}
