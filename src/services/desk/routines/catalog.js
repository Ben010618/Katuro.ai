/**
 * catalog.js — every card a KaTuro Routine can use (Routine Builder, see docs/ROUTINES.md).
 *
 * A routine is picture cards wired left to right:
 *   when (purple)  what starts it          — gives "start"
 *   get  (blue)    what it reads            — a sheet, a class record, a folder, a test
 *   do   (green)   one of KaTuroDesk's own tools, run exactly as from the chat
 *   ask  (yellow)  waits for the teacher's OK (required before anything changes a record)
 *   save (orange)  where results go
 *
 * SECURITY (docs/ROUTINES.md): a card's settings are plain values checked against the fields
 * below (a number, a choice, a file inside the open folder, a short text). Nothing a teacher or
 * an imported routine types is ever run as code, there is no "run a program", "web request" or
 * "webhook" card, and every file goes through the agent's own path checks (planner.sanitizePlan).
 *
 * Plugs (what flows along a wire):
 *   start    a routine started (When cards)
 *   sheet    an Excel/CSV sheet (or a photo/scan of a table)
 *   record   an E-Class Record in Records
 *   folder   a folder of files (photos, scans, sheets) — or new files that just arrived
 *   docs     documents KaTuro made
 *   any      (Ask me first / Save / Alert accept every plug)
 */

export const KINDS = ['when', 'get', 'do', 'ask', 'save'];
export const PLUGS = ['start', 'sheet', 'record', 'folder', 'docs'];
export const MAX_CARDS = 20;
export const MAX_TEXT = 300;

export const KIND_STYLE = {
  when: { color: 'violet', label: { en: 'When', fil: 'Kailan' } },
  get: { color: 'sky', label: { en: 'Get', fil: 'Kunin' } },
  do: { color: 'emerald', label: { en: 'Do', fil: 'Gawin' } },
  ask: { color: 'amber', label: { en: 'Ask me first', fil: 'Itanong muna sa akin' } },
  save: { color: 'orange', label: { en: 'Save / send', fil: 'I-save / ipadala' } },
};

export const PLUG_LABEL = {
  start: { en: 'start', fil: 'simula' },
  sheet: { en: 'a sheet', fil: 'isang sheet' },
  record: { en: 'a class record', fil: 'isang class record' },
  folder: { en: 'a folder of files', fil: 'isang folder ng mga file' },
  docs: { en: 'documents', fil: 'mga dokumento' },
};

const WEEKDAY_OPTIONS = [0, 1, 2, 3, 4, 5, 6];
const SHEET = /\.(xlsx|xlsm|xls|csv|tsv)$/i;
const RECORD = /^Records\/.+\.(xlsx|xlsm)$/i;
const DOCS = /\.(docx|pdf|pptx|xlsx)$/i;
const PHOTO_OR_SCAN = /\.(jpe?g|png|webp|heic|heif|pdf)$/i;
const TO_PDF = /\.(docx|jpe?g|png|heic|heif)$/i;

/* Field kinds: text · number · choice · days · time · date · file · folder · offset.
 * file/folder fields hold a path INSIDE the open folder (checked by routine.js cleanPath). */
const F = {
  text: (key, en, fil, extra = {}) => ({ key, kind: 'text', label: { en, fil }, max: MAX_TEXT, ...extra }),
  number: (key, en, fil, min, max, extra = {}) => ({ key, kind: 'number', label: { en, fil }, min, max, int: true, ...extra }),
  choice: (key, en, fil, options, extra = {}) => ({ key, kind: 'choice', label: { en, fil }, options, ...extra }),
  file: (key, en, fil, accept, extra = {}) => ({ key, kind: 'file', label: { en, fil }, accept, ...extra }),
  folder: (key, en, fil, extra = {}) => ({ key, kind: 'folder', label: { en, fil }, ...extra }),
};

const TERM_CHOICES = [
  { value: '', label: { en: '(not said)', fil: '(hindi sinabi)' } },
  { value: 'Term 1', label: { en: 'Term 1', fil: 'Term 1' } },
  { value: 'Term 2', label: { en: 'Term 2', fil: 'Term 2' } },
  { value: 'Term 3', label: { en: 'Term 3', fil: 'Term 3' } },
];
const WEIGHT_CHOICES = [
  { value: '', label: { en: 'From the subject', fil: 'Ayon sa asignatura' } },
  { value: 'languages', label: { en: 'Languages, AP, EsP', fil: 'Wika, AP, EsP' } },
  { value: 'scienceMath', label: { en: 'Science, Math', fil: 'Science, Math' } },
  { value: 'mapehEpp', label: { en: 'MAPEH, EPP/TLE', fil: 'MAPEH, EPP/TLE' } },
];

/** One input path (first file of the plug) and all of them. */
const one = (input) => input?.paths?.[0] || '';
const all = (input) => (input?.paths || []).slice(0, 40);
/**
 * The lesson plan the robots before this one worked from, or ''. Only the Lesson Plan Maker's own
 * lesson plan (a card with makesLesson) travels down the wire, never any other Word file
 * (Lesson Plan Maker → PowerPoint Maker → Test Maker: the test still follows the lesson plan).
 */
export const lessonOf = (input) => (input?.plug === 'docs' && input.lesson ? input.lesson : '');

/** A robot that works from the lesson plan before it, or else from a topic typed on its card. */
const lessonOrTopic = (label) => ({
  needs: (s, plug, before = {}) => (!clean(s.topic) && !before.lesson ? { en: 'type the topic, or join it after the Lesson Plan Maker', fil: 'i-type ang paksa, o ikabit ito pagkatapos ng Lesson Plan Maker' } : null),
  ready: (s, input) => (clean(s.topic) || lessonOf(input) ? '' : `There was no lesson plan from the Lesson Plan Maker before it, and no topic. Type the topic on "${label}".`),
});
/** A folder plug: either { folder } (a folder) or new files (paths). */
const folderArgs = (input) => (input?.folder ? { folder: input.folder } : { paths: all(input) });
const clean = (v) => String(v ?? '').trim();
const opt = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null));

export const CARDS = [
  // ── When ──────────────────────────────────────────────
  {
    type: 'when.manual', kind: 'when', icon: 'Play', accepts: [], gives: 'start',
    label: { en: 'When I press Play', fil: 'Kapag pinindot ko ang Play' },
    help: { en: 'Runs only when you press Play.', fil: 'Tatakbo lang kapag pinindot mo ang Play.' },
    fields: [],
  },
  {
    type: 'when.schedule', kind: 'when', icon: 'CalendarClock', accepts: [], gives: 'start',
    label: { en: 'On a schedule', fil: 'Ayon sa iskedyul' },
    help: { en: 'Every day, every school day, on chosen days of the week, or once a month.', fil: 'Araw-araw, tuwing may pasok, sa piling araw ng linggo, o minsan isang buwan.' },
    fields: [
      F.choice('repeat', 'How often', 'Gaano kadalas', [
        { value: 'weekly', label: { en: 'On chosen days', fil: 'Sa piling araw' } },
        { value: 'weekdays', label: { en: 'Every school day (Mon–Fri)', fil: 'Tuwing may pasok (Lun–Biy)' } },
        { value: 'daily', label: { en: 'Every day', fil: 'Araw-araw' } },
        { value: 'monthly', label: { en: 'Once a month', fil: 'Minsan isang buwan' } },
      ], { required: true, default: 'weekly' }),
      { key: 'weekdays', kind: 'days', label: { en: 'Days', fil: 'Mga araw' }, options: WEEKDAY_OPTIONS, default: [5], showIf: { repeat: 'weekly' }, required: true },
      F.number('dayOfMonth', 'Day of the month', 'Araw ng buwan', 1, 31, { default: 28, showIf: { repeat: 'monthly' }, required: true }),
      { key: 'time', kind: 'time', label: { en: 'Time', fil: 'Oras' }, default: '15:00', required: true },
    ],
  },
  {
    type: 'when.deped', kind: 'when', icon: 'CalendarDays', accepts: [], gives: 'start',
    label: { en: 'On a DepEd calendar date', fil: 'Sa petsa ng DepEd calendar' },
    help: { en: 'Before or after an event in the DepEd school calendar (DO 9, s. 2026), every time it comes.', fil: 'Bago o pagkatapos ng isang petsa sa DepEd school calendar (DO 9, s. 2026), tuwing darating ito.' },
    fields: [
      F.choice('event', 'Which date', 'Aling petsa', [
        { value: 'termExam', label: { en: 'A Term Examination', fil: 'Term Examination' } },
        { value: 'termEnd', label: { en: 'The end of a term', fil: 'Katapusan ng term' } },
        { value: 'termStart', label: { en: 'The start of a term', fil: 'Simula ng term' } },
        { value: 'bosyStart', label: { en: 'Start of BOSY testing (CRLA, RMA, Phil-IRI)', fil: 'Simula ng BOSY testing (CRLA, RMA, Phil-IRI)' } },
        { value: 'mosyStart', label: { en: 'Start of MOSY testing', fil: 'Simula ng MOSY testing' } },
        { value: 'eosyStart', label: { en: 'Start of EOSY testing', fil: 'Simula ng EOSY testing' } },
      ], { required: true, default: 'termEnd' }),
      { key: 'offsetDays', kind: 'offset', label: { en: 'Days before (−) or after (+)', fil: 'Ilang araw bago (−) o pagkatapos (+)' }, min: -30, max: 30, int: true, default: -3 },
      { key: 'time', kind: 'time', label: { en: 'Time', fil: 'Oras' }, default: '07:00', required: true },
    ],
  },
  {
    type: 'when.date', kind: 'when', icon: 'CalendarCheck', accepts: [], gives: 'start',
    label: { en: 'On a date', fil: 'Sa isang petsa' },
    help: { en: 'On a day you choose, at a time: once, or every year on that day (a deadline, a school event, the first day of classes).', fil: 'Sa araw na pipiliin mo, sa isang oras: minsan, o taon-taon sa araw na iyon (deadline, okasyon sa paaralan, unang araw ng klase).' },
    fields: [
      { key: 'date', kind: 'date', label: { en: 'Date', fil: 'Petsa' }, required: true },
      { key: 'time', kind: 'time', label: { en: 'Time', fil: 'Oras' }, default: '07:00', required: true },
      F.choice('repeat', 'How often', 'Gaano kadalas', [
        { value: 'once', label: { en: 'Once', fil: 'Minsan lang' } },
        { value: 'yearly', label: { en: 'Every year on this day', fil: 'Taon-taon sa araw na ito' } },
      ], { required: true, default: 'once' }),
    ],
  },
  {
    // A computer has no GPS: a place is known by its Wi-Fi (the name stays on this computer).
    type: 'when.place', kind: 'when', icon: 'MapPin', accepts: [], gives: 'start',
    label: { en: 'When I am at a place', fil: 'Kapag nasa isang lugar ako' },
    help: { en: 'Once a day, the first time KaTuroDesk is on that place\'s Wi-Fi (e.g. the school Wi-Fi), on the days you choose, not before the time you choose. Switched on while you are there, it runs right away.', fil: 'Minsan isang araw, sa unang pagkakataong nakakonekta ang KaTuroDesk sa Wi-Fi ng lugar (hal. Wi-Fi ng paaralan), sa mga araw na pipiliin mo, hindi bago ang oras na pipiliin mo. Kapag pinaandar habang nandoon ka, tatakbo agad.' },
    fields: [
      { key: 'wifi', kind: 'wifi', label: { en: 'The place\'s Wi-Fi name', fil: 'Pangalan ng Wi-Fi ng lugar' }, required: true },
      { key: 'days', kind: 'days', label: { en: 'Days', fil: 'Mga araw' }, options: WEEKDAY_OPTIONS, default: [1, 2, 3, 4, 5], required: true },
      { key: 'after', kind: 'time', label: { en: 'Not before', fil: 'Hindi bago ang' }, default: '06:00', required: true },
    ],
  },
  {
    type: 'when.newFiles', kind: 'when', icon: 'FolderInput', accepts: [], gives: 'folder',
    label: { en: 'When new files arrive in a folder', fil: 'Kapag may bagong file sa isang folder' },
    help: { en: 'Photos from the KaTuro App, scans, or files you drop in. Checked every minute while KaTuroDesk is open.', fil: 'Mga litrato mula sa KaTuro App, scan, o file na inilagay mo. Sinusuri bawat minuto habang bukas ang KaTuroDesk.' },
    fields: [
      F.folder('folder', 'Folder', 'Folder', { required: true }),
      F.choice('what', 'Which files', 'Aling mga file', [
        { value: 'photos', label: { en: 'Photos and scans', fil: 'Mga litrato at scan' } },
        { value: 'sheets', label: { en: 'Excel / CSV sheets', fil: 'Mga Excel / CSV sheet' } },
        { value: 'any', label: { en: 'Any file', fil: 'Kahit anong file' } },
      ], { required: true, default: 'photos' }),
    ],
    match: { photos: PHOTO_OR_SCAN, sheets: SHEET, any: /./ },
  },

  // ── Get ───────────────────────────────────────────────
  {
    type: 'get.sheet', kind: 'get', icon: 'Sheet', accepts: ['start'], gives: 'sheet',
    label: { en: 'A sheet', fil: 'Isang sheet' },
    help: { en: 'An Excel or CSV file: scores, attendance (SF2), reading results.', fil: 'Isang Excel o CSV file: iskor, attendance (SF2), resulta ng pagbasa.' },
    fields: [F.file('path', 'File', 'File', SHEET, { required: true })],
  },
  {
    type: 'get.record', kind: 'get', icon: 'BookOpenCheck', accepts: ['start'], gives: 'record',
    label: { en: 'My class record', fil: 'Ang class record ko' },
    help: { en: 'An E-Class Record in Records (one per class and subject).', fil: 'Isang E-Class Record sa Records (isa bawat klase at asignatura).' },
    fields: [F.file('path', 'Class record', 'Class record', RECORD, { required: true, records: true })],
  },
  {
    type: 'get.folder', kind: 'get', icon: 'FolderOpen', accepts: ['start'], gives: 'folder',
    label: { en: 'A folder', fil: 'Isang folder' },
    help: { en: 'All the files in one folder (photos of papers, scans, sheets).', fil: 'Lahat ng file sa isang folder (litrato ng papel, scan, sheet).' },
    fields: [F.folder('folder', 'Folder', 'Folder', { required: true })],
  },

  // ── Do (KaTuroDesk's own tools) ───────────────────────
  {
    type: 'do.attendance', kind: 'do', icon: 'UserX', accepts: ['sheet'], gives: 'docs', keep: DOCS,
    label: { en: 'Find frequent absences', fil: 'Hanapin ang madalas lumiban' },
    help: { en: 'Checks an attendance sheet (SF2) for learners absent several days in a row and makes Home Visitation Notices.', fil: 'Sinusuri ang SF2 para sa mga mag-aaral na sunod-sunod na lumiban at gumagawa ng Home Visitation Notice.' },
    fields: [
      F.number('minConsecutive', 'Days in a row', 'Ilang sunod-sunod na araw', 2, 10, { default: 3 }),
      F.text('gradeSection', 'Grade and section', 'Baitang at seksyon'),
    ],
    toTasks: (s, input) => [{ tool: 'check_attendance', args: opt({ path: one(input), minConsecutive: s.minConsecutive, gradeSection: clean(s.gradeSection) }) }],
  },
  {
    type: 'do.itemAnalysis', kind: 'do', icon: 'BarChart3', accepts: ['sheet'], gives: 'docs', keep: DOCS,
    label: { en: 'Item analysis', fil: 'Item analysis' },
    help: { en: 'MPS, mastery, least mastered skills and learners below 75%, computed exactly; can also make remedial slips.', fil: 'MPS, mastery, mga kasanayang pinakamahina at mga mag-aaral na mababa sa 75%; puwede ring gumawa ng remedial slip.' },
    fields: [
      F.text('testTitle', 'Test name', 'Pangalan ng test'),
      F.number('totalItems', 'Number of items (when the sheet has only total scores)', 'Bilang ng item (kung kabuuang iskor lang ang nasa sheet)', 1, 200),
      F.text('gradeSection', 'Grade and section', 'Baitang at seksyon'),
      F.choice('remedial', 'Also make remedial slips', 'Gumawa rin ng remedial slip', [
        { value: 'no', label: { en: 'No', fil: 'Hindi' } },
        { value: 'yes', label: { en: 'Yes', fil: 'Oo' } },
      ], { default: 'no' }),
    ],
    toTasks: (s, input) => {
      const first = { id: 'a', tool: 'analyze_scores', args: opt({ path: one(input), testTitle: clean(s.testTitle), totalItems: s.totalItems, gradeSection: clean(s.gradeSection) }) };
      return s.remedial === 'yes' ? [first, { id: 'b', tool: 'make_remedial_package', args: {}, dependsOn: ['a'] }] : [first];
    },
  },
  {
    type: 'do.classGrades', kind: 'do', icon: 'Calculator', accepts: ['sheet'], gives: 'sheet', keep: SHEET,
    label: { en: 'Compute grades', fil: 'Kompyutin ang grado' },
    help: { en: 'An E-Class Record with grades by the DepEd weights (DO 8), from a score sheet.', fil: 'E-Class Record na may grado ayon sa DepEd weights (DO 8), mula sa score sheet.' },
    fields: [
      F.text('subject', 'Subject', 'Asignatura', { required: true }),
      F.text('gradeSection', 'Grade and section', 'Baitang at seksyon'),
      F.choice('quarter', 'Term', 'Term', TERM_CHOICES, { default: '' }),
      F.choice('weights', 'Weights', 'Weights', WEIGHT_CHOICES, { default: '' }),
    ],
    toTasks: (s, input) => [{ tool: 'make_class_record', args: opt({ path: one(input), subject: clean(s.subject), gradeSection: clean(s.gradeSection), quarter: s.quarter, weights: s.weights }) }],
  },
  {
    type: 'do.reportCards', kind: 'do', icon: 'FileBadge', accepts: ['folder', 'sheet', 'record'], gives: 'docs', keep: DOCS,
    label: { en: 'Make report cards (SF9)', fil: 'Gumawa ng report card (SF9)' },
    help: { en: 'For class advisers: SF9 report cards for the whole section from the subject teachers\' class records (a folder of them).', fil: 'Para sa class adviser: SF9 report card ng buong seksyon mula sa mga class record ng mga subject teacher (isang folder nito).' },
    fields: [
      F.text('grade', 'Grade', 'Baitang'),
      F.text('section', 'Section', 'Seksyon'),
    ],
    toTasks: (s, input) => [{ tool: 'build_report_cards', args: opt({ sourcePaths: (input?.paths || []).filter((p) => SHEET.test(p)).slice(0, 40), grade: clean(s.grade), section: clean(s.section) }) }],
    needsFiles: true,
  },
  {
    type: 'do.reading', kind: 'do', icon: 'BookOpen', accepts: ['sheet'], gives: 'sheet', keep: SHEET,
    label: { en: 'Phil-IRI reading levels', fil: 'Antas ng pagbasa (Phil-IRI)' },
    help: { en: 'Word reading, comprehension, words per minute and each learner\'s level; who needs reading help.', fil: 'Word reading, comprehension, bilis ng pagbasa at antas ng bawat mag-aaral; sino ang kailangang tulungan.' },
    fields: [
      F.number('passageWords', 'Words in the passage', 'Bilang ng salita sa babasahin', 1, 2000),
      F.number('questions', 'Number of questions', 'Bilang ng tanong', 1, 50),
      F.text('gradeSection', 'Grade and section', 'Baitang at seksyon'),
      F.choice('test', 'Which test', 'Aling test', [
        { value: '', label: { en: '(the only one in the sheet)', fil: '(ang nag-iisa sa sheet)' } },
        { value: 'pre-test', label: { en: 'Pre-test', fil: 'Pre-test' } },
        { value: 'post-test', label: { en: 'Post-test', fil: 'Post-test' } },
      ], { default: '' }),
    ],
    toTasks: (s, input) => [{ tool: 'reading_check', args: opt({ path: one(input), passageWords: s.passageWords, questions: s.questions, gradeSection: clean(s.gradeSection), test: s.test }) }],
  },
  {
    type: 'do.checkPapers', kind: 'do', icon: 'ScanLine', accepts: ['folder'], gives: 'sheet', keep: SHEET,
    label: { en: 'Check answer sheets', fil: 'I-check ang answer sheet' },
    help: { en: 'Checks photos of answer sheets against your answer key and lists the scores. The online AI reads each photo (name and answers); KaTuro scores them and flags unclear marks.', fil: 'Tsine-check ang litrato ng answer sheet gamit ang answer key mo at inililista ang iskor. Ang online AI ang nagbabasa ng bawat litrato (pangalan at sagot); ang KaTuro ang nag-iiskor at nagmamarka ng malabo.' },
    fields: [
      F.file('answerKeyPath', 'Answer key file', 'File ng answer key', /\.(docx|pdf|xlsx|csv|txt|jpe?g|png)$/i, { required: true }),
      // The names on the papers are matched to this list, so the scores carry the names exactly
      // as in the class record (needed to type them in).
      F.file('listPath', 'Class list or class record (to match the names)', 'Class list o class record (para itugma ang pangalan)', /\.(xlsx|xlsm|xls|csv|tsv|docx|pdf|jpe?g|png)$/i),
      F.text('title', 'Test name', 'Pangalan ng test'),
    ],
    toTasks: (s, input) => [{ tool: 'check_answer_sheets', args: opt({ ...folderArgs(input), answerKeyPath: clean(s.answerKeyPath), listPath: clean(s.listPath), title: clean(s.title) }) }],
  },
  {
    type: 'do.typeScores', kind: 'do', icon: 'PencilLine', accepts: ['sheet'], gives: 'record', changesRecords: true,
    label: { en: 'Type scores into my class record', fil: 'I-type ang iskor sa class record ko' },
    help: { en: 'Copies scores from a sheet into one column of your E-Class Record, matching names (backup first). Needs "Ask me first" before it.', fil: 'Kinokopya ang iskor mula sa sheet papunta sa isang column ng E-Class Record mo (may backup muna). Kailangan ng "Itanong muna sa akin" bago ito.' },
    fields: [
      F.file('targetPath', 'Class record', 'Class record', RECORD, { required: true, records: true }),
      F.text('targetColumn', 'Column (e.g. WW3 or F)', 'Column (hal. WW3 o F)', { required: true }),
    ],
    toTasks: (s, input) => [{ tool: 'encode_scores', args: opt({ sourcePath: one(input), targetPath: clean(s.targetPath), targetColumn: clean(s.targetColumn) }) }],
    outputPaths: (s) => [clean(s.targetPath)],
    // Never "done" when the scores did not all go in: no score typed is a failure, names not found
    // in the record stop the routine there (the teacher types those or fixes the names).
    check: (summary) => {
      const typed = /(\d+) score\(s\) typed/.exec(summary);
      // Names can hold full stops ("Juan P."): the list ends at "; ", at ". A backup" / ". Your original", or at the end.
      const missing = /(\d+) name\(s\) not found: (.+?)(?:…)?(?=; |\. (?:A backup|Your original)|\.?$)/.exec(summary);
      const hint = 'Check that the names match your class record (for photos, choose the class list on "Check answer sheets").';
      if (typed && Number(typed[1]) === 0 && /already had a value/.test(summary)) return { status: 'error', summary: 'No score was typed: those cells in your class record already have scores, and KaTuro never writes over them. Choose an empty column.' };
      if (typed && Number(typed[1]) === 0) return { status: 'error', summary: `No score was typed into your class record${missing ? `: ${missing[2].trim()} not found in it` : ''}. ${hint}` };
      if (missing) return { status: 'needs_info', summary: `${typed ? typed[1] : 'Some'} score(s) typed; ${missing[1]} name(s) not found in your class record: ${missing[2].trim()}. ${hint}` };
      return null;
    },
  },
  {
    type: 'do.consolidate', kind: 'do', icon: 'Combine', accepts: ['folder'], gives: 'sheet', keep: SHEET,
    label: { en: 'Combine into one Excel', fil: 'Pagsamahin sa isang Excel' },
    help: { en: 'Puts the data of all the sheets in a folder into one Excel file.', fil: 'Pinagsasama ang laman ng lahat ng sheet sa isang folder sa isang Excel file.' },
    fields: [F.text('title', 'Title', 'Pamagat')],
    toTasks: (s, input) => [{ tool: 'consolidate_files', args: opt({ sourcePaths: (input?.paths || []).filter((p) => SHEET.test(p)).slice(0, 40), title: clean(s.title) }) }],
    needsFiles: true,
  },
  {
    type: 'do.checkGrades', kind: 'do', icon: 'ShieldCheck', accepts: ['sheet', 'record', 'folder'], gives: 'docs', keep: DOCS,
    label: { en: 'Check grade sheets for mistakes', fil: 'Suriin ang grade sheet kung may mali' },
    help: { en: 'Finds wrong totals, transmutation mistakes and missing scores.', fil: 'Hinahanap ang maling total, maling transmutation at kulang na iskor.' },
    fields: [],
    toTasks: (s, input) => [{ tool: 'check_grade_sheets', args: { sourcePaths: (input?.paths || []).filter((p) => SHEET.test(p)).slice(0, 40) } }],
    needsFiles: true,
  },
  {
    type: 'do.toPdf', kind: 'do', icon: 'FileDown', accepts: ['docs', 'folder'], gives: 'docs', keep: /\.pdf$/i,
    label: { en: 'Turn into PDF', fil: 'Gawing PDF' },
    help: { en: 'Word documents and photos as PDF; many photos become one PDF.', fil: 'Word document at litrato bilang PDF; ang maraming litrato ay nagiging isang PDF.' },
    fields: [],
    // convert_to_pdf takes Word files and photos (not Excel): only those are given to it.
    toTasks: (s, input) => [{ tool: 'convert_to_pdf', args: input?.folder ? { folder: input.folder } : { paths: (input?.paths || []).filter((p) => TO_PDF.test(p)).slice(0, 40) } }],
    // Slides and Excel files come in too (from the PowerPoint Maker, say): say so instead of failing.
    ready: (s, input) => (input?.folder || (input?.paths || []).some((p) => TO_PDF.test(p)) ? '' : 'Only Word files and photos can be turned into PDF; the card before it gave none (PowerPoint and Excel files stay as they are).'),
    needsFiles: true,
  },
  {
    // Moves files into Records (and Lessons): like typing scores, it needs "Ask me first" before it.
    type: 'do.fileInbox', kind: 'do', icon: 'Inbox', accepts: ['start'], gives: null, changesRecords: true,
    askWhy: { en: 'moves files into your Records and Lessons', fil: 'naglilipat ng file sa iyong Records at Lessons' },
    label: { en: 'File my Inbox', fil: 'Ayusin ang aking Inbox' },
    help: { en: 'Moves each Inbox file it can tell (memo, class list, class record, lesson plan…) to Records or Lessons. Files it cannot tell stay.', fil: 'Inililipat ang bawat file sa Inbox na nakikilala nito (memo, class list, class record, banghay-aralin…) sa Records o Lessons. Naiiwan ang hindi nito makilala.' },
    fields: [],
    toTasks: () => [{ tool: 'move_inbox_files', args: {} }],
  },
  {
    type: 'do.submissionPack', kind: 'do', icon: 'Package', accepts: ['docs', 'folder', 'sheet'], gives: 'docs', keep: /\.pdf$/i,
    label: { en: 'Make a submission pack', fil: 'Gumawa ng submission pack' },
    help: { en: 'One PDF with a cover page and page numbers (PDF, Word, Excel, slides and photos), ready to submit.', fil: 'Isang PDF na may cover page at page number (PDF, Word, Excel, slide at litrato), handa nang ipasa.' },
    fields: [
      F.text('title', 'Title', 'Pamagat', { required: true }),
      F.text('submittedTo', 'Submitted to', 'Isusumite kay'),
    ],
    toTasks: (s, input) => [{ tool: 'submission_pack', args: opt({ ...folderArgs(input), title: clean(s.title), submittedTo: clean(s.submittedTo) }) }],
  },
  {
    type: 'do.dll', kind: 'do', icon: 'NotebookPen', accepts: ['start'], gives: 'docs', keep: DOCS, makesLesson: true,
    label: { en: 'Write a lesson plan (DLL or DLP)', fil: 'Sumulat ng banghay-aralin (DLL o DLP)' },
    help: { en: 'A DLL or DLP draft in the Lesson Plan Maker\'s folder for you to check (the AI writes it; your learners\' names are never sent).', fil: 'Draft ng DLL o DLP sa folder ng Lesson Plan Maker para suriin mo (AI ang sumusulat; hindi ipinapadala ang pangalan ng mag-aaral).' },
    fields: [
      F.choice('docType', 'Kind', 'Uri', [
        { value: 'dll', label: { en: 'Daily Lesson Log (DLL)', fil: 'Daily Lesson Log (DLL)' } },
        { value: 'dlp', label: { en: 'Detailed Lesson Plan (DLP)', fil: 'Detailed Lesson Plan (DLP)' } },
      ], { default: 'dll' }),
      F.text('subject', 'Subject', 'Asignatura', { required: true }),
      F.text('gradeLevel', 'Grade', 'Baitang', { required: true }),
      F.text('topic', 'Topic or lessons', 'Paksa o aralin', { required: true }),
      F.text('instructions', 'More details (optional)', 'Iba pang detalye (opsyonal)'),
    ],
    toTasks: (s) => {
      const dlp = s.docType === 'dlp';
      const kind = dlp ? 'Detailed Lesson Plan' : 'Daily Lesson Log';
      const details = clean(s.instructions);
      return [{ tool: 'write_document', args: { docType: dlp ? 'dlp' : 'dll', title: `${kind} – ${clean(s.subject)} ${clean(s.gradeLevel)}`.trim(), instructions: `${kind} for ${clean(s.subject)}, ${clean(s.gradeLevel)}: ${clean(s.topic)}${details ? `\n${details}` : ''}`, subject: clean(s.subject), gradeLevel: clean(s.gradeLevel) } }];
    },
  },
  {
    // The PowerPoint Maker: after the Lesson Plan Maker it follows that lesson plan; alone it needs a topic.
    type: 'do.slides', kind: 'do', icon: 'Presentation', accepts: ['start', 'docs'], gives: 'docs', keep: /\.(pptx|pdf)$/i,
    label: { en: 'Make slides', fil: 'Gumawa ng slides' },
    help: { en: 'A PowerPoint for the lesson, with teacher notes. Joined after the Lesson Plan Maker, the slides follow that lesson plan\'s objectives and parts. Its rules (number of slides, animation, handout) come from the robot.', fil: 'PowerPoint para sa aralin, may notes para sa guro. Kapag kasunod ng Lesson Plan Maker, sinusundan ng slides ang mga layunin at bahagi ng banghay-aralin. Ang rules nito (ilang slide, animation, handout) ay mula sa robot.' },
    fields: [
      F.text('topic', 'Topic (not needed after a lesson plan)', 'Paksa (hindi kailangan kung may banghay-aralin bago nito)'),
      F.text('subject', 'Subject', 'Asignatura'),
      F.text('gradeLevel', 'Grade', 'Baitang'),
    ],
    ...lessonOrTopic('Make slides'),
    toTasks: (s, input) => [{ tool: 'make_slides', args: opt({ topic: clean(s.topic), subject: clean(s.subject), gradeLevel: clean(s.gradeLevel), lessonPath: lessonOf(input) }) }],
  },
  {
    // The Test Maker: a test with bubble sheets for one class (its parts and TOS come from the robot's rules).
    type: 'do.test', kind: 'do', icon: 'ClipboardList', accepts: ['start', 'docs'], gives: 'docs', keep: DOCS,
    label: { en: 'Make a test', fil: 'Gumawa ng test' },
    help: { en: 'A test paper, answer key and bubble sheets with each learner\'s name for one class. Joined after the Lesson Plan Maker, every item checks a skill from that lesson. The test parts and the TOS come from the robot\'s rules.', fil: 'Test paper, answer key at bubble sheet na may pangalan ng bawat mag-aaral para sa isang klase. Kapag kasunod ng Lesson Plan Maker, bawat item ay sumusukat sa kasanayan mula sa aralin. Ang mga bahagi ng test at TOS ay mula sa rules ng robot.' },
    fields: [
      F.file('recordPath', 'Class record (the class taking the test)', 'Class record (ang klaseng kukuha ng test)', RECORD, { required: true, records: true }),
      F.text('column', 'Where the scores go (e.g. Written Work 3)', 'Saan ilalagay ang iskor (hal. Written Work 3)', { required: true }),
      F.text('topic', 'Topic (not needed after a lesson plan)', 'Paksa (hindi kailangan kung may banghay-aralin bago nito)'),
      F.number('items', 'Multiple choice items only (empty: all the parts in the robot\'s rules)', 'Multiple choice lamang (walang laman: lahat ng bahagi sa rules ng robot)', 1, 100),
    ],
    ...lessonOrTopic('Make a test'),
    toTasks: (s, input) => [{ tool: 'make_test', args: opt({ recordPath: clean(s.recordPath), column: clean(s.column), topic: clean(s.topic), items: s.items, lessonPath: lessonOf(input) }) }],
  },
  {
    // The Intervention Teacher: after scores are typed into a class record, or on a schedule for a chosen class.
    type: 'do.intervention', kind: 'do', icon: 'HeartHandshake', accepts: ['start', 'record'], gives: 'docs', keep: DOCS,
    label: { en: 'Plan the intervention', fil: 'Planuhin ang interbensyon' },
    help: { en: 'Finds the learners below 75% on a skill in the tests recorded so far and writes an Intervention Plan (in the Intervention Teacher folder). Joined after "Type scores into my class record", it uses that class.', fil: 'Hinahanap ang mga mag-aaral na mababa sa 75% sa isang kasanayan sa mga naitalang test at sumusulat ng Intervention Plan (sa folder ng Intervention Teacher). Kapag kasunod ng "I-type ang iskor sa class record ko", ang klaseng iyon ang gagamitin.' },
    fields: [
      F.file('recordPath', 'Class record (not needed after typing scores)', 'Class record (hindi kailangan kung kasunod ng pag-type ng iskor)', RECORD, { records: true }),
    ],
    needs: (s, plug) => (!clean(s.recordPath) && plug !== 'record' ? { en: 'choose the class record, or join it after "Type scores into my class record"', fil: 'pumili ng class record, o ikabit ito pagkatapos ng "I-type ang iskor sa class record ko"' } : null),
    toTasks: (s, input) => [{ tool: 'plan_intervention', args: opt({ recordPath: clean(s.recordPath) || (input?.plug === 'record' ? one(input) : '') }) }],
    ready: (s, input) => (clean(s.recordPath) || (input?.plug === 'record' && one(input)) ? '' : 'There was no class record from the card before it. Choose the class record on "Plan the intervention".'),
  },

  // ── Ask ───────────────────────────────────────────────
  {
    type: 'ask.approve', kind: 'ask', icon: 'Hand', accepts: ['any'], gives: 'same',
    label: { en: 'Ask me first', fil: 'Itanong muna sa akin' },
    help: { en: 'The routine stops here and waits for your OK (on KaTuroDesk or the KaTuro App). Nothing after it runs until you approve.', fil: 'Titigil dito ang routine at hihintayin ang OK mo (sa KaTuroDesk o sa KaTuro App). Walang tatakbo pagkatapos nito hangga\'t hindi mo inaaprubahan.' },
    fields: [F.text('note', 'What to tell me', 'Ano ang sasabihin sa akin')],
  },

  // ── Save / send ───────────────────────────────────────
  {
    type: 'save.folder', kind: 'save', icon: 'FolderDown', accepts: ['docs', 'sheet'], gives: null,
    label: { en: 'Save in a folder', fil: 'I-save sa isang folder' },
    help: { en: 'Puts what the card before makes in this folder (instead of KaTuro Outputs).', fil: 'Inilalagay sa folder na ito ang ginawa ng naunang card (sa halip na KaTuro Outputs).' },
    fields: [F.folder('folder', 'Folder', 'Folder', { required: true })],
  },
  {
    type: 'save.notify', kind: 'save', icon: 'BellRing', accepts: ['any'], gives: null,
    label: { en: 'Tell me when done', fil: 'Sabihan ako kapag tapos na' },
    help: { en: 'A notice on this computer with what the routine did.', fil: 'Abiso sa computer na ito kung ano ang ginawa ng routine.' },
    fields: [F.text('message', 'Message', 'Mensahe')],
  },
];

const CARD_BY_TYPE = Object.freeze(Object.fromEntries(CARDS.map((c) => [c.type, c])));

/** The card definition for a type, or null. */
export const cardDef = (type) => (Object.prototype.hasOwnProperty.call(CARD_BY_TYPE, type) ? CARD_BY_TYPE[type] : null);

/** The label in the teacher's language ('en' | 'fil'). */
export const say = (text, lang = 'en') => (text && typeof text === 'object' ? text[lang] || text.en : String(text ?? ''));
