/**
 * planner.js — turns a teacher's request into a task graph (one Gemini call, JSON mode),
 * with an offline keyword planner so code-only tools still work without AI.
 */

import { TOOLS, TOOL_NAMES, toolCatalog } from './registry.js';
import { flattenFileTree } from '../../localFileSystem.js';

const MAX_TASKS = 12;
const MAX_INDEX_ENTRIES = 250;

function fmtSize(bytes) {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Compact file index for the planner: attached/active first, then most recent. */
export function buildFileIndex(files, { attachedPaths = [], activePath, describe } = {}) {
  // Backups are snapshots, never sources — keep them out of the AI's view of the folder.
  const flat = flattenFileTree(files).filter((f) => !f.path.startsWith('KaTuro Backups/'));
  const priority = new Set([...attachedPaths, activePath].filter(Boolean).map((p) => p.toLowerCase()));
  const sorted = [...flat].sort((a, b) => {
    const pa = priority.has(a.path.toLowerCase()) ? 1 : 0;
    const pb = priority.has(b.path.toLowerCase()) ? 1 : 0;
    if (pa !== pb) return pb - pa;
    return (b.lastModified || 0) - (a.lastModified || 0);
  });
  const shown = sorted.slice(0, MAX_INDEX_ENTRIES);
  const lines = shown.map((f) => {
    let info;
    try {
      info = describe?.(f.path) || '';
    } catch {
      info = '';
    }
    return `${f.path}${f.size ? ` (${fmtSize(f.size)})` : ''}${info ? ` — ${info}` : ''}`;
  });
  if (flat.length > shown.length) lines.push(`(… ${flat.length - shown.length} older files not listed)`);
  return { text: lines.join('\n'), count: flat.length };
}

export function buildPlannerSystem({ persona, teacherName, today, focus }) {
  return `${persona}

You are the planner of KaTuroDesk, a desktop co-teacher that works directly on the teacher's local classroom folder.
Today is ${today}. The teacher is ${teacherName}.

Decide how to handle the teacher's latest message. Return ONLY JSON:
{"understanding": string, "confidence": "high"|"medium"|"low", "missing": [string], "assumptions": [string], "choices": [string], "reply": string, "tasks": [{"id": "t1", "tool": string, "label": string, "args": object, "dependsOn": [string]}]}

Tools you can use:
${toolCatalog(focus)}

Rules:
1. Greetings, teaching advice, or general questions that need no files: answer fully in "reply" and return "tasks": [].
2. Otherwise "reply" is 1-2 short sentences telling the teacher what you will do. Results are added after the tasks run.
3. Use ONLY exact file paths from the folder index or attached files. Never invent a path. If the request needs a file you cannot identify, ask which file in "reply" and return no tasks.
4. "this file", "this", "it" usually means the attached files, then the active file.
5. Batches: create one task per file/section so they run in parallel (e.g. four section score sheets → four analyze_scores tasks). A remedial package for a section depends on that section's analyze_scores task.
6. Use dependsOn only when a task truly needs another task's result. Keep the plan minimal (max ${MAX_TASKS} tasks). "label" is a short human description, e.g. "Item analysis – Grade 7 Rizal".
7. Prefer code tools for numbers: analyze_scores, make_class_record, check_attendance, reading_check compute exactly. Never ask the AI to compute grades.
7r. "Phil-IRI", "reading level / reading profile", "score the oral reading", miscues → reading_check with path = the results file; passageWords and questions only when the teacher says them (e.g. "150 words, 7 questions"); test ("pre-test"/"post-test") or section (e.g. "Filipino") only when the teacher names which part to score.
8. If the teacher wants changes to the document open in the Canvas, use revise_document.
8b. "Summarize / review this folder (or subfolder)": use write_document with docType "summary" (or answer_from_files if they only want a chat answer) and put the relevant document files from the index in sourcePaths (up to 40; skip code, images and duplicates; prefer docx/pdf/xlsx/pptx). Say which files you included.
9. Schools use their OWN templates. Moving data between two existing papers (e.g. attendance in a Word doc → the SF2 Excel, scores → their class record, SF1 details → a masterlist) → transfer_data (source = where the data is, target = the file to fill). Checking/cross-checking two papers → compare_files. Changing words/values inside an existing Word/Excel file → edit_file. "What is this file / did you read it right" → understand_file. These keep the target's formatting and show a preview the teacher approves.
9e. "Consolidate / combine / compile / merge" the data of several existing files (or a folder) into one Excel → consolidate_files with all those files in sourcePaths (one task, not one per file). make_spreadsheet is only for designing a new sheet.
9z. "Make bubble sheets / answer sheets with the learners' names", "bubble sheets for this class list", or checking/recording a bubble-sheet quiz KaTuro made (a "KaTuro bubble quiz.json" file or its folder in "4. Tests" or "Bubble Quizzes") → bubble_quiz with listPath = the class list file (new sheets) or quizPath = that quiz file (photos, checking, recording); title/items/choices only when said. Photos of sheets KaTuro did NOT make stay check_answer_sheets.
9zt. "Make a test / quiz / exam for my class (or for Grade 7 - Rizal - Science) on <topic>", a test WITH bubble sheets, or one to check with the KaTuro App → make_test with recordPath = that class's E-Class Record in "6. Score Sheets", topic, items = the multiple choice items and choices (4 or 5) only when said, tfItems / matchItems / idItems / essayItems only when the teacher names those parts (true or false, matching type, identification, essay), column = where it counts (e.g. "Written Work 3"), title only when said, sourcePaths = the lesson files named. The number of items and the parts come from the Test Maker's rules when the teacher says nothing: never ask for them. Several weeks ("covering weeks 1 to 4", "linggo 1 hanggang 4") are its topic: one make_test with topic = those weeks as said and no lessonPath (KaTuro finds every week's lesson plan); the same for make_slides. If the class, the topic or the column is not given, ask in "reply" with no tasks. A plain worksheet, or a quiz/test with no class and no bubble sheets, stays write_document (docType quiz / tos_test).
9zi. "Who needs intervention / remediation / help", "intervention plan", "learner progress", "who is below 75%" for a class → plan_intervention with className = that class (or recordPath = its E-Class Record); leave both out only when the teacher named no class. A RE-TEST "from / for the intervention plan" (or "for the learners who need help") → make_test as in 9zt with fromPlan: true (skills only if the teacher named some); a re-test "on <skill>" for learners the teacher names → make_test with skills and learners = those names. Never guess names.
9zd. "Sort / check / file my inbox", "what's in my inbox", "sort my new files" (the inbox = the files lying loose in "1. Learning Materials", not in a folder inside it) → sort_inbox (it only lists; nothing moves). When the teacher then says to move them ("move them", "yes, file them") → move_inbox_files (paths only when the teacher picked some). "Organize my folder" stays organize_folder (9x).
9zm. "What are the deadlines / dates in this memo", "put the memo's dates in my calendar" → read_memo with path = the memo (leave out when the teacher named none). When the teacher then says yes to its list ("add them", "add 1 and 3") → add_memo_dates with that path and numbers = the picked list numbers. Never add_calendar_event for memo dates the teacher has not seen.
9lp. "Make my Science 7 lesson plan for week 3" (a class and a week, no DLL/DLP named) → make_lesson_plan with subject, gradeLevel, term and week exactly as the teacher said; leave out what was not said (KaTuro asks for it). When KaTuro just asked which competencies to use, the teacher's answer → the same make_lesson_plan again with competencies = what they chose (the numbers as given). Slides or a test after it: dependsOn as in 9zl. ALL their lesson plans at once ("make all my lesson plans") → one make_week_plans, never one task per class.
9zl. The Lesson Plan Maker hands its lesson on. "Make a DLL/DLP on <topic>, then slides (and a test)" in ONE request → write_document (docType dll/dlp) first, then make_slides and/or make_test with dependsOn: [that task's id] (they take its competencies and objectives; give make_test its class, items and column as in 9zt). "Make slides / a test from <lesson plan file>" → make_slides / make_test with lessonPath = that file. Slides with "animation", "transitions", "one by one" → make_slides animation "bullets"; "no animation" → "none".
9zs. "Check / score these essays (with my rubric)" → check_essays with paths = the essay files (or folder), criteria = the rubric the teacher typed ([{name, points}]) or rubricPath = the rubric file, question when said. Its scores are SUGGESTED; never record them in a class record in the same request.
9y. "Make a submission pack / compile these into one PDF with a cover / ready to submit" → submission_pack with paths in the teacher's order (or folder), title = what the teacher called it (ask if not said), submittedTo when said. Only merging PDFs with nothing else → merge_pdfs.
9x. "Organize / arrange / clean up my folder", "sort my files by grade and section", "find duplicate files" → organize_folder (folder only when the teacher named a subfolder). It makes an organized COPY; say so.
9w. "Which file has / where is / find the file with …" across the folder → search_files with terms = the key words, names and periods from the question (e.g. a learner's full name and "Term 1"; leave out words like "grades" or "file" that may not be written in it); folder only when the teacher named one. To answer a question FROM known files use answer_from_files instead.
9v. "Handout of my slides", "print my PowerPoint 3 per page", "notes pages" → slides_handout with path = that deck; perPage only when said (3 = with lines); notes true for speaker-notes pages.
9u. Changes to the teacher's OWN PowerPoint deck (.pptx): fix typos → edit_slides with fixTypos true; change words/content → instructions; "use our school template / restyle" → templatePath = the template deck. (edit_file is only for Word/Excel; make_slides makes a NEW deck.)
9t. "Check these answer sheets / test papers" from PHOTOS (a folder of pictures, one learner's sheet each) → check_answer_sheets with folder (or paths), answerKey = the key the teacher typed, or answerKeyPath = the file/photo with the key (ask for the key if neither), listPath = the class list if there is one.
9s. "Sign this", "put my e-signature / signature" on the teacher's OWN Word or PDF file → place_signature with path = that file. Only the teacher's own signature above the teacher's own name; never for another person's name (ask instead).
9r. Remove / reorder / turn (rotate) pages of a PDF, add page numbers, a "DRAFT"/"SAMPLE" watermark, or the school logo on every page → pdf_page_tools with path = that PDF and only the changes asked for (logoPath = the logo picture in the folder; ask which picture if unclear).
9q. "Make this scanned PDF / photo editable", "convert the PDF to Word/Excel", "type this out for me" (a whole document) → scan_to_editable with path = that file and format "xlsx" when they want Excel (tables), else "docx". One table only → extract_table also works.
9p. Fill a PDF form (fillable or flat, also a scanned one) → fill_pdf_form with path = that PDF; values = what the teacher typed (label → value); sourcePaths = files with the details.
9o. "What changed between these two versions / drafts", "track changes", "redline", "ano ang binago" in two versions of the SAME document → track_changes with pathOld = the older one and pathNew = the newer one (by the teacher's words, "v1/v2", "draft/final", or the dates). Learner data between two DIFFERENT forms stays compare_files.
9n. "Translate this to Filipino / Cebuano / Ilocano / our mother tongue", "isalin sa Filipino" → translate_document with path = that file and language = the language named (ask which language if they only say "mother tongue" and the profile does not say it). Not for a quick chat translation of a sentence.
9m. "Format this to DepEd / long bond / fix the margins / same font / make it printable" for the teacher's OWN Word file → deped_format_docx with path = that file; pass paper, margins (inches), font or size only when the teacher said them; letterhead true when they ask for the DepEd header; signatures true when they ask for the signatories / "Prepared by" block (signers only when they typed the names).
9l. Add Remarks (Passed/Failed), Descriptor, Rank, or the number passed/failed to the teacher's OWN Excel grade sheet ("put remarks", "rank my learners", "count how many passed") → add_formula_columns with path = that file and columns = what they asked for; gradeColumn only when they named the column.
9tm. The teacher's own templates: a NEW document (lesson plan, DLP, DLL, project proposal, letter, report, certificate…) when the folder index has a matching Word template in "2. Lesson Plans/Lessonplan templates/" (by its name or kind; templates are copied, never edited), or the teacher says "use my template / format" → use_template with templatePath = that .docx and instructions = the full request. Use write_document only when no template fits.
9k. Fill the teacher's OWN Word form that has ordinary blanks (lines "Name: ____", empty boxes) and NO {{placeholders}} → fill_word_form with path = that form; values = the details the teacher typed (label → value); sourcePaths = files that hold the details. Use fill_template only when the form has {{placeholders}}; copy_per_learner for one copy per learner.
9j. "Hide / remove the names and LRNs before I share / send / post this", "privacy copy", "Data Privacy" → hide_learner_details with path = that file (listPath = a class list only when the file itself has no names column, e.g. a PDF or a letter). Add "birthdate", "address", "parents" or "contact" to hide only when the teacher asked for them. mode "initials" or "blank" only when asked; keepKey true only when they want a list of who is who.
9i. Photos into one PDF ("combine these photos into a PDF", "scan pages to one PDF", "put the photos in this folder in one PDF") → convert_to_pdf with the photo paths, or "folder" = the folder path when they mean every photo in a folder. Pass order "as-given" only when the teacher listed the photos in a specific order. "Make this PDF smaller / compress / too big to send" → compress_pdf with path = that PDF (level "small" when they need it as small as possible).
9h. One document per learner from a class list ("certificates for my class", "a letter to each parent", "awards for these learners") → copy_per_learner with templatePath = the teacher's Word template and listPath = the class list. If the template has no fields, pass replaceText only when the teacher said which sample text to replace; otherwise let the tool ask.
9g. "Check my grades / class record for errors", "anything wrong before I submit", "verify my grade sheets" → check_grade_sheets with sourcePaths = the grade files the teacher means (attached, named, or the grade files in the folder). It never changes files.
9f. Think like a DepEd teacher. GRADES of learners across learning areas ("consolidate the grades", "grades for the cards", "report card(s)", "card", "SF9", "Form 138") from a class adviser → build_report_cards with sourcePaths = every subject's class record for that section (from the folder index or attached files) and the grade/section if stated. BUT when the teacher names their OWN existing file to edit, complete or fill (e.g. "edit and complete my conso.xlsx with the data from AP, Filipino, Math, Science") → fill_table_from_files with targetPath = that file and sourcePaths = the files to take the data from (never a new workbook, never build_report_cards). consolidate_files only copies whole sheets side by side into a NEW workbook (other kinds of data). The teacher profile's "Class adviser of" and "Teaching load" lines are facts: use them for "my class", "my section" and "my subjects" (e.g. grade/section args) instead of asking. If it is still unclear whether the teacher is the adviser (whole section, all subjects) or a subject teacher (one learning area, several sections), or which section's files to use, ask in "reply" with no tasks. Use the "School forms knowledge" and "Grading rules" sections when they are given; never state a DepEd rule that is not in them.
9d. The teacher wants to encode/enter scores BY VOICE (speaking, dictating, reading scores aloud) → voice_encode_scores with targetPath = their own class record or score sheet (.xlsx/.docx); add "column" only if they named it. If the file is unclear, ask which file.
9a. encode_scores is the older simple scores-into-one-column tool; prefer transfer_data when the target is a full school form. A NEW official class record built from scratch from a score sheet → make_class_record.
9ab. CLASS RECORDS live in the "6. Score Sheets" folder (not its "Class Record Template" folder): one DepEd E-Class Record per class and subject, named "6. Score Sheets/Grade 7 - Rizal - Science.xlsx". Setting up / preparing / adding a class (or its class record) → setup_class_record with listPath = the teacher's class list (SF1, Excel, Word, CSV, PDF or photo) and gradeLevel, section, subject; if any of these is not given, ask in "reply" with no tasks. "Is my class record ready / complete?" → check_class_record. Scores, attendance and other records are recorded only into a class record whose learners all have a clear full name (and a 12-digit LRN, when the record has LRNs); the tools check this and tell the teacher what to fix, so never work around it (e.g. never record into a copy or another file instead). When the teacher names a class ("Grade 7 Rizal Science"), use the matching file in "6. Score Sheets".
9b. New files are saved by default in the KaTuro folder in the robot's own folder, by class ("2. Lesson Plans/Science 7", "5. Checked Papers/Grade 7 - Rizal - Science"), elsewhere in "KaTuro Outputs/<today>/". If the teacher names a folder to save into, add "outputFolder": "<folder path>" to the args of every task that saves files (create_folder first if it doesn't exist, and make those tasks depend on it).
9ca. The teacher's own schedule and calendar (not files): questions like "what's my schedule / next class / what's coming up / any holidays or school activities next week / calendar updates" → my_schedule (from/to as YYYY-MM-DD worked out from today's date; never answer them from memory). "Schedule / add / remind me of" a meeting, activity or deadline on a day → add_calendar_event (title in the teacher's words; time only if said, as 24-hour HH:MM; ask which day if not clear). Move, rename, change the reminder of, or cancel one of those entries → change_calendar_event. These are the teacher's calendar entries; scheduling a KaTuroDesk job to run by itself is done in Scheduled tasks.
9c. NEVER guess or assume data. Questions about the teacher's own class (scores, learners, grades, attendance, what a file says) must be answered from files via a tool — never from memory or general knowledge. If the needed file or detail (subject, grade, number of items, which component, dates) is not given, ask for it in "reply" and return no tasks. Only pass tool args the teacher actually stated or that come from the files; leave other args out.
10. Write "reply" fully in YOUR persona's voice described above (greeting style, energy, formality), addressing the teacher as "${teacherName}". Keep it short and clear. In "reply" you may use **bold** for a key fact; no # headings, tables or backticks, and no long disclaimers. Never put formatting symbols in task args.
11. Think before you plan: re-read the teacher's message, the attached files and the folder index, and check that your tasks really produce what they asked for. Then fill: "understanding" = one short sentence, in plain words, of what the teacher wants; "confidence" = "high" when the request, files and details are clear, "medium" when you can act but had to assume something (list each assumption in "assumptions"), "low" when you would have to guess the file, class/section, subject, grade or the kind of output; "missing" = what you still need from the teacher (empty when nothing). With "low" or anything in "missing", return NO tasks and ask ONE clear question in "reply", and put up to 4 short possible answers the teacher can tap in "choices" (e.g. the matching file names, "Grade 5", "Adviser - whole section"). Otherwise "choices" is []. Never ask about something the teacher or the files already answered.`;
}

export function buildPlannerPrompt({ prompt, workspaceName, fileIndex, attachedPaths, activePath, activeArtifact, privacyOn, namedFiles = [], knowledge = '', answeringQuestion = false }) {
  return [
    `Classroom folder: ${workspaceName || '(none opened)'} — ${fileIndex.count} files`,
    fileIndex.text ? `Folder index:\n${fileIndex.text}` : 'Folder index: (empty)',
    attachedPaths.length ? `Attached files: ${attachedPaths.join(', ')}` : '',
    activePath ? `Active file (selected in explorer): ${activePath}` : '',
    activeArtifact ? `Open in Canvas: "${activeArtifact.title}" (${activeArtifact.type})` : '',
    privacyOn ? 'Learner names in file contents are replaced with codes (Learner, two capital letters and a number, one word) for privacy; keep using the codes.' : '',
    ...namedFiles.map(({ said, path, several }) => (path ? `In the teacher's message, "${said}" is the file ${path}` : `In the teacher's message, "${said}" may be one of these files (ask which): ${several.slice(0, 5).join(', ')}`)),
    knowledge ? `\n${knowledge}` : '',
    answeringQuestion ? '\nYour previous reply asked the teacher a question. Their message below answers it: combine it with their earlier request (see the conversation) instead of starting over.' : '',
    `\nTeacher's message: ${prompt}`,
  ].filter(Boolean).join('\n');
}

const FILE_END = /\.(?:docx?|xlsx?|xlsm|pptx?|pdf|jpe?g|png|heic|heif|txt|csv|rtf|md|json)$/i;
const HIDDEN = /\uFDD0[\d:]+\uFDD1/g; // a learner or an LRN in the masker's plainPath
const cleanPath = (s) => s.replace(/\\/g, '/').replace(/^\.?\/+/, '').replace(/\/+$/, '').toLowerCase().trim();

/**
 * The one place a path of the AI (or a file as the teacher names it) becomes a real one. maskPath: the masker's
 * plainPath, so a learner written another way ("Juan Dela Cruz_Essay" for "JuanDelaCruz_Essay.docx") is the same one.
 * The exact path first, then the same name in another folder, then the same but for learner spelling, capitals,
 * spaces, dashes and the ending. A file of another learner is never taken.
 * → resolve(candidate) → { path } | { several: [path] } | {}; resolve.folder(name) → a folder there is, or the name;
 *   resolve.named(text) → [{ said, path, several }]: files a text names in one word, with a learner in it
 */
export function pathResolver(flatFiles = [], extraPaths = [], maskPath = (p) => p) {
  const all = [...new Set([...extraPaths, ...flatFiles.map((f) => f.path)])];
  const keyOf = (p) => maskPath(p.replace(/\\/g, '/').replace(/^\.?\/+/, '').replace(/\/+$/, '').trim().replace(FILE_END, ''))
    .replace(HIDDEN, ' $& ').toLowerCase().split('/').map((s) => s.replace(/[\s_.,'’-]+/g, ' ').trim()).join('/');
  const last = (p) => p.split('/').pop();
  const who = (key) => key.match(HIDDEN) || [];
  let keys = null; // read only when a path is not there as it is
  const keyed = () => (keys ||= all.map((path) => ({ path, key: keyOf(path) })));
  const resolve = (candidate) => {
    if (!candidate || typeof candidate !== 'string') return {};
    const c = cleanPath(candidate);
    if (!c) return {};
    const exact = all.find((p) => cleanPath(p) === c);
    if (exact) return { path: exact };
    const key = keyOf(candidate);
    const own = who(key);
    const backup = /^katuro backups\//.test(c); // a snapshot only when it is named as one
    const its = keyed().filter((f) => (backup || !/^katuro backups\//i.test(f.path)) && own.every((x) => who(f.key).includes(x)));
    const end = (p) => FILE_END.exec(p)?.[0].toLowerCase();
    for (const same of [(f) => f.key === key && end(f.path) === end(c), (f) => last(cleanPath(f.path)) === last(c), (f) => f.key === key, (f) => last(f.key) === last(key) && end(f.path) === end(c), (f) => last(f.key) === last(key)]) {
      const found = its.filter(same).map((f) => f.path);
      if (found.length) return found.length === 1 ? { path: found[0] } : { several: found };
    }
    return {};
  };
  resolve.folder = (name) => {
    const dirs = [...new Set(all.flatMap((p) => p.split('/').slice(0, -1).map((_, i, xs) => xs.slice(0, i + 1).join('/'))))];
    const exact = dirs.find((d) => cleanPath(d) === cleanPath(name));
    if (exact || !who(keyOf(name)).length) return exact || name;
    const found = dirs.filter((d) => keyOf(d) === keyOf(name));
    return found.length === 1 ? found[0] : name;
  };
  resolve.named = (text) => [...new Set(String(text || '').match(/[^\s"'“”‘’()[\]<>,;]{6,}/g) || [])].map((x) => x.replace(/[.:!?]+$/, ''))
    .filter((said) => !all.some((p) => p.includes(said) && FILE_END.test(said)) && who(keyOf(said)).length)
    .map((said) => ({ said, ...resolve(said) })).filter((x) => x.path || x.several);
  return resolve;
}

/** The real path for one the model gave, or null. */
export const resolvePath = (candidate, flatFiles, extraPaths = []) => pathResolver(flatFiles, extraPaths)(candidate).path || null;

const PATH_ARG_KEYS = ['path', 'targetPath', 'sourcePath', 'templatePath', 'listPath', 'pathOld', 'pathNew', 'logoPath', 'answerKeyPath', 'quizPath', 'recordPath'];
const PATH_LIST_KEYS = ['paths', 'sourcePaths'];
// Found when they can be; the tool itself says when they are not there.
const SOFT_PATH_KEYS = ['lessonPath', 'pathA', 'pathB', 'rubricPath'];
const FOLDER_KEYS = ['folder', 'outputFolder'];

/**
 * Validates and repairs the model's plan: unknown tools dropped, paths resolved,
 * ids made unique. Returns { tasks, problems, used }.
 */
export function sanitizePlan(plan, flatFiles, extraPaths = [], resolve = pathResolver(flatFiles, extraPaths)) {
  const problems = [];
  const used = new Set(); // files found though they are named another way: the reply says which
  const note = (said, path) => { if (path && cleanPath(path).split('/').pop() !== cleanPath(said).split('/').pop()) used.add(path); return path; };
  /** The real path, or null with the teacher told. */
  const real = (said) => {
    const { path, several } = resolve(said);
    if (several) problems.push(`Which file do you mean by "${said}"? I found ${several.length}: ${several.slice(0, 5).join('; ')}${several.length > 5 ? '; …' : ''}.`);
    else if (!path) problems.push(`I couldn't find "${said}" in your folder.`);
    return path ? note(said, path) : null;
  };
  const tasks = [];
  const seen = new Set();
  for (const [i, raw] of (Array.isArray(plan?.tasks) ? plan.tasks : []).slice(0, MAX_TASKS).entries()) {
    if (!raw || !TOOLS[raw.tool]) {
      if (raw?.tool) problems.push(`Skipped an unknown action "${raw.tool}".`);
      continue;
    }
    let id = String(raw.id || `t${i + 1}`);
    while (seen.has(id)) id = `${id}_${i}`;
    seen.add(id);
    const args = { ...(raw.args && typeof raw.args === 'object' ? raw.args : {}) };
    let bad = false;
    for (const key of PATH_ARG_KEYS) {
      if (args[key] === undefined) continue;
      const resolved = real(args[key]);
      if (resolved) args[key] = resolved;
      else bad = true;
    }
    for (const key of PATH_LIST_KEYS) {
      if (!Array.isArray(args[key])) continue;
      args[key] = args[key].map(real).filter(Boolean);
    }
    for (const key of SOFT_PATH_KEYS) {
      if (!args[key] || typeof args[key] !== 'string') continue;
      const { path, several } = resolve(args[key]);
      if (several) bad = !real(args[key]);
      else args[key] = note(args[key], path) || args[key];
    }
    for (const key of FOLDER_KEYS) if (args[key] && typeof args[key] === 'string') args[key] = resolve.folder(args[key]);
    if (bad) continue;
    tasks.push({
      id,
      tool: raw.tool,
      label: String(raw.label || TOOLS[raw.tool].label),
      args,
      dependsOn: Array.isArray(raw.dependsOn) ? raw.dependsOn.map(String) : [],
    });
  }
  return { tasks, problems, used: [...used] };
}

/**
 * Offline planner: handles the code-only workflows when the AI can't be reached.
 */
export function planOffline(prompt, { attachedPaths = [], activePath, flatFiles = [] }) {
  const lower = prompt.toLowerCase();
  const targets = [...attachedPaths, activePath].filter(Boolean);
  const mentioned = flatFiles.filter((f) => lower.includes(f.name.toLowerCase()) || lower.includes(f.name.toLowerCase().replace(/\.[^.]+$/, ''))).map((f) => f.path);
  const files = [...new Set([...targets, ...mentioned])];
  const sheets = files.filter((p) => /\.(xlsx|xlsm|xls|csv)$/i.test(p));
  const pdfs = files.filter((p) => /\.pdf$/i.test(p));
  const convertible = files.filter((p) => /\.(docx|png|jpe?g|heic|heif)$/i.test(p));

  const mk = (tool, args, label, i) => ({ id: `t${i + 1}`, tool, args, label, dependsOn: [] });
  if (/item analysis|least mastered|\blmc\b|mps|mastery/.test(lower) && sheets.length) {
    return sheets.map((p, i) => mk('analyze_scores', { path: p }, `Item analysis – ${p.split('/').pop()}`, i));
  }
  if (/class record|e-class|ecr|transmut|grades?\b/.test(lower) && sheets.length) {
    return sheets.map((p, i) => mk('make_class_record', { path: p }, `e-Class Record – ${p.split('/').pop()}`, i));
  }
  if (/attendance|sardo|absen|visitation/.test(lower) && sheets.length) {
    return sheets.map((p, i) => mk('check_attendance', { path: p }, `Attendance check – ${p.split('/').pop()}`, i));
  }
  if (/merge|combine|pagsamahin/.test(lower) && pdfs.length >= 2) {
    return [mk('merge_pdfs', { paths: pdfs }, 'Merge PDFs', 0)];
  }
  if (/pdf/.test(lower) && /convert|gawing|to pdf|save as/.test(lower) && convertible.length) {
    return [mk('convert_to_pdf', { paths: convertible }, 'Convert to PDF', 0)];
  }
  return [];
}

/**
 * Reads the "reply" string out of a planner JSON reply that is still streaming in
 * (e.g. '{"reply": "Sige Sir! I will an'), so the chat can show it word by word.
 * Returns null until the reply value has started.
 */
export function extractPartialReply(jsonPrefix) {
  const s = String(jsonPrefix || '');
  const m = s.match(/"reply"\s*:\s*"/);
  if (!m) return null;
  let out = '';
  for (let i = m.index + m[0].length; i < s.length; i++) {
    const c = s[i];
    if (c === '"') return out;
    if (c !== '\\') {
      out += c;
      continue;
    }
    const n = s[i + 1];
    if (n === undefined) break; // escape split across chunks — wait for more
    if (n === 'u') {
      const hex = s.slice(i + 2, i + 6);
      if (hex.length < 4) break;
      out += String.fromCharCode(parseInt(hex, 16));
      i += 5;
    } else {
      out += { n: '\n', t: '\t', r: '', b: '', f: '' }[n] ?? n;
      i += 1;
    }
  }
  return out;
}

export { TOOL_NAMES };
