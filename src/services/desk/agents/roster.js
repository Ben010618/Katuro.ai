/**
 * roster.js — the teacher's admin team: seven agents named after what they do (Test Checker,
 * Test Encoder…), each owning a few KaTuroDesk tools and Routines cards. The teacher talks to their assistant (Matt, Luna, Grey or Lola Carmen);
 * the agents are the assistant's team, shown on each step of a job. See docs/AGENTS_PLAN.md.
 * Pure data.
 */

import { safeClassName } from './learnerLog.js';

export const AGENTS = [
  {
    id: 'doc-processing',
    folder: 'Documents', // its outputs' folder in the KaTuro folder, one folder per class inside
    name: { en: 'Doc Processing Head', fil: 'Tagaproseso ng Dokumento' },
    job: 'Sorts your Inbox, finds the deadlines in memos, and reads, converts, fills and packs your school papers.',
    icon: 'FileStack',
    color: '#7c3aed',
    tools: [
      'understand_file', 'scan_to_editable', 'extract_table', 'transfer_data', 'compare_files', 'edit_file',
      'track_changes', 'translate_document', 'deped_format_docx', 'place_signature', 'fill_pdf_form',
      'fill_word_form', 'fill_template', 'copy_per_learner', 'submission_pack', 'convert_to_pdf',
      'pdf_page_tools', 'hide_learner_details', 'compress_pdf', 'merge_pdfs', 'split_pdf',
      'organize_folder', 'make_spreadsheet', 'create_folder', 'sort_inbox', 'move_inbox_files', 'read_memo', 'add_memo_dates',
    ],
    cards: ['do.toPdf', 'do.submissionPack', 'do.fileInbox'],
  },
  {
    id: 'lesson-plan',
    folder: 'Lesson Plans', // its outputs' folder in the KaTuro folder, one folder per class inside
    power: 'standard', // the slides and the test follow its lesson plan: the standard model, not lite
    name: { en: 'Lesson Plan Maker', fil: 'Gumagawa ng Banghay-Aralin' },
    job: 'Writes your DLL and lesson plans, aligned with MATATAG, and hands their objectives to the slides and the test.',
    icon: 'NotebookPen',
    color: '#2563eb',
    tools: ['write_document', 'revise_document', 'use_template'],
    cards: ['do.dll'],
  },
  {
    id: 'powerpoint',
    folder: 'Slides', // its outputs' folder in the KaTuro folder, one folder per class inside
    name: { en: 'PowerPoint Maker', fil: 'Gumagawa ng PowerPoint' },
    job: 'Turns your lessons into PowerPoint slides with teacher notes, animations and handouts.',
    icon: 'Presentation',
    color: '#16a34a',
    tools: ['make_slides', 'edit_slides', 'slides_handout'],
    cards: ['do.slides'],
    power: 'power', // the robot given the most AI power: the newest pro model (see aiTierOf)
  },
  {
    id: 'test-maker',
    folder: 'Tests', // its outputs' folder in the KaTuro folder, one folder per class inside
    name: { en: 'Test Maker', fil: 'Gumagawa ng Pagsusulit' },
    job: 'Makes tests, answer keys and bubble sheets, with a skill from your lesson on every item.',
    icon: 'ClipboardList',
    color: '#c026d3',
    tools: ['make_test', 'bubble_quiz'],
    cards: ['do.test'],
  },
  {
    id: 'test-checker',
    folder: 'Checked Papers', // its outputs' folder in the KaTuro folder, one folder per class inside
    name: { en: 'Test Checker', fil: 'Tagawasto ng Pagsusulit' },
    job: 'Checks answer sheets from photos, suggests essay scores with your rubric, and does the item analysis.',
    icon: 'ScanLine',
    color: '#ea580c',
    tools: ['check_answer_sheets', 'analyze_scores', 'reading_check', 'check_essays'],
    cards: ['do.itemAnalysis', 'do.reading', 'do.checkPapers'],
  },
  {
    id: 'test-encoder',
    folder: 'Score Sheets', // its outputs' folder in the KaTuro folder, one folder per class inside
    name: { en: 'Test Encoder', fil: 'Tagatala ng Iskor' },
    job: 'Puts scores into your E-Class Records, only after you say yes, and checks grades.',
    icon: 'PencilLine',
    color: '#0d9488',
    tools: [
      'setup_class_record', 'check_class_record', 'make_class_record', 'encode_scores', 'record_quiz_scores',
      'voice_encode_scores', 'check_grade_sheets', 'add_formula_columns', 'consolidate_files',
      'fill_table_from_files', 'build_report_cards',
    ],
    cards: ['do.classGrades', 'do.reportCards', 'do.typeScores', 'do.consolidate', 'do.checkGrades'],
  },
  {
    id: 'intervention',
    folder: 'Intervention Plans', // its outputs' folder in the KaTuro folder, one folder per class inside
    name: { en: 'Intervention Teacher', fil: 'Guro sa Interbensyon' },
    job: 'Finds learners below 75% on a skill, plans their intervention, and tracks their progress.',
    icon: 'HeartHandshake',
    color: '#e11d48',
    tools: ['plan_intervention', 'make_remedial_package', 'check_attendance'],
    cards: ['do.intervention', 'do.attendance'],
  },
];

/** The assistant's own everyday tools (no agent): finding, reading, answering, the schedule. */
export const ASSISTANT_TOOLS = ['search_files', 'read_files', 'answer_from_files', 'my_schedule', 'add_calendar_event', 'change_calendar_event'];

const byTool = new Map(AGENTS.flatMap((a) => a.tools.map((t) => [t, a])));
const byCard = new Map(AGENTS.flatMap((a) => a.cards.map((c) => [c, a])));
const byId = new Map(AGENTS.map((a) => [a.id, a]));

/** How the team works together (the team screen draws these lanes). */
export const LANES = [
  { id: 'front', title: 'Front door', ids: ['doc-processing'] },
  { id: 'materials', title: 'Learning materials', ids: ['lesson-plan', 'powerpoint', 'test-maker'] },
  { id: 'assessment', title: 'Assessment and help', ids: ['test-checker', 'test-encoder', 'intervention'] },
];

/** The agent that owns a tool, or null (the assistant's own tools, unknown names). */
export const agentOfTool = (tool) => byTool.get(tool) || null;
/** The agent that owns a Routines card type ("do.itemAnalysis"), or null. */
export const agentOfCard = (type) => byCard.get(type) || null;
export const agentById = (id) => byId.get(id) || null;

/**
 * AI power per robot (KaturoBot Automation). The PowerPoint Maker gets the most power (tier 'power':
 * the server's newest pro model, a longer reply); the Lesson Plan Maker the standard model (the
 * slides and test follow its lesson plan); every other robot works lite and fast (tier 'fast').
 * The assistant's own tools keep their usual model (null).
 */
export const aiTierOf = (tool) => {
  const agent = byTool.get(tool);
  return agent ? agent.power || 'fast' : null;
};

const hasImages = (parts) => Array.isArray(parts) && parts.some((p) => p && (p.inlineData || p.inline_data || p.fileData));

/**
 * A robot's AI call options: its tier, unless the call picks its own. Photos (answer sheets, essays)
 * stay on the standard model, because a wrong reading means a wrong score.
 */
export function robotLLMOptions(tool, opts = {}) {
  const tier = aiTierOf(tool);
  if (!tier || opts.tier) return opts;
  if (tier === 'power') return { ...opts, tier, maxTokens: Math.max(opts.maxTokens || 4096, 8192) };
  return hasImages(opts.parts) ? opts : { ...opts, tier };
}

/**
 * Each robot's output folder, named after what is in it (Lesson Plans, Slides, Tests, Checked
 * Papers, Score Sheets, Intervention Plans, Documents), side by side in the KaTuro folder. Inside:
 * one folder per class ("Slides/Science 7"); work with no class stays in the folder itself.
 */
export const robotFolder = (agent) => (agent ? agent.folder : '');
export const ROBOT_FOLDERS = AGENTS.map(robotFolder);
/** The folder a tool's new files go in: "Slides/Science 7", or '' for the assistant's own tools. */
export function robotFolderOf(tool, className = '') {
  const base = robotFolder(byTool.get(tool));
  const cls = safeClassName(className);
  return base && cls ? `${base}/${cls}` : base;
}
/** The class folder a robot's file sits in ("Lesson Plans/Science 7/DLL.docx" → "Science 7"), or ''. */
export function classOfRobotFile(path) {
  const parts = String(path || '').split('/');
  return parts.length >= 3 && ROBOT_FOLDERS.some((f) => f.toLowerCase() === parts[0].toLowerCase()) ? parts[1] : '';
}
/** True for a path inside a robot's folder (robots' work, not the teacher's own files). */
export const inRobotFolder = (path) => {
  const p = String(path || '').toLowerCase();
  return ROBOT_FOLDERS.some((f) => p === f.toLowerCase() || p.startsWith(`${f.toLowerCase()}/`));
};

/** The agent's name in the teacher's language: "Test Checker", or "Tagawasto ng Pagsusulit" in Filipino. */
export const agentName = (agent, lang = 'en') => (agent ? agent.name[lang] || agent.name.en : '');
