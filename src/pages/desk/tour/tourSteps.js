/**
 * tourSteps.js: the KaTuroDesk tours.
 *
 *   FIRST_RUN  the basic workflow, for a teacher opening KaTuroDesk for the first time
 *   WHATS_NEW  a few highlights per version, shown once after KaTuroDesk updates itself
 *
 * A step points at the part of the screen marked data-tour="<target>" (KaTuroDeskPage.jsx);
 * a step without a target (or whose part is hidden) shows in the middle of the screen.
 * Add the next version's highlights at the top of WHATS_NEW when it ships.
 */
export const TOUR_KEY = 'katuro-desk-tour-v1';
export const TOUR_EVENT = 'katuro-desk-tour';

/** Settings → "Take the tour again" ('welcome') or "What's new" ('new'): DeskTour.jsx shows it. */
export function startDeskTour(kind = 'welcome') {
  window.dispatchEvent(new CustomEvent(TOUR_EVENT, { detail: kind }));
}

export const FIRST_RUN = [
  {
    title: 'Welcome to KaTuroDesk',
    body: 'Your teaching desk: your files, an assistant that prepares lessons and records with you, and your phone. A one-minute tour shows the basics.',
  },
  {
    target: 'folder',
    title: '1 · Your folder',
    body: 'Your KaTuro folder is on the left and follows your teaching, 1 to 7: 1. Learning Materials (your competencies and materials; new files you drop there are sorted for you), 2. Lesson Plans, 3. Slides, 4. Tests, 5. Checked Papers, 6. Score Sheets (your class records) and 7. Intervention Plans. Right-click any folder or file for more. Everything stays on this computer.',
  },
  {
    target: 'team',
    title: '2 · KaturoBot Automation',
    body: 'Seven robots do your admin work: the Doc Processing Head, Lesson Plan Maker, Presentation Maker, Test Maker, Test Checker, Test Encoder and Intervention Teacher. Ask the Doc Processing Head in the chat (attach your files): the robots the request needs work one after another, and each saves in its own folder. Click a robot to set its rules.',
  },
  {
    target: 'chat',
    title: '3 · Ask your assistant',
    body: 'Type or say what you need, for example "Make a lesson plan on cells for Grade 7" or "Set up my Grade 7 Rizal Science class record". Your assistant works in your folder.',
  },
  {
    target: 'canvas',
    title: '4 · See and edit the result',
    body: 'Documents open here. Read them, change them, then save, print or open them in Word or Excel.',
  },
  {
    target: 'phone',
    title: '5 · Connect your phone',
    body: 'Link the KaTuro App on your phone: record scores, check attendance and your schedule, send photos of papers and ask your assistant, over the same Wi-Fi. Nothing goes to the cloud.',
  },
  {
    target: 'classes',
    title: '6 · Your classes and the school calendar',
    body: 'Add your class schedule once. KaTuroDesk reminds you before each class and follows the DepEd school calendar.',
  },
  {
    target: 'messages',
    title: '7 · Messages',
    body: 'Chat with other teachers and send files from your folder.',
  },
  {
    target: 'settings',
    title: '8 · Settings',
    body: 'Choose your assistant (Matt, Luna, Grey or Lola Carmen), back up your folder to a USB drive, and choose what your phone may see. You can take this tour again from here.',
  },
];

// Newest first. Each version's highlights are shown once, after updating to it.
export const WHATS_NEW = [
  {
    version: '1.36.0',
    steps: [
      {
        target: 'team',
        title: 'Lesson plans with a + button',
        body: 'Tap the Lesson Plan Maker, then + for each lesson plan: its subject, grade, term and week. It takes the competencies from your Competency library and follows your template exactly. Tap Run now or set a date and time; the Presentation Maker then makes the slides. One lesson plan is for all your sections of that grade.',
      },
      {
        target: 'team',
        title: 'Tests for a section',
        body: 'Tap the Test Maker, then + for each test: the section and subject it is for, then the lesson plan it is about. You get four folders in 4. Tests: Test Questions (A4), Test BubbleSheets, Answer Keys and TOS.',
      },
      {
        target: 'team',
        title: 'New bubble sheets: two on one A4 page',
        body: 'Each sheet has the name, section and a four-digit student number to shade (boys from 0001, girls from 0101, by their No. in your score sheet; the list is in the answer key). Its QR code tells the Test Encoder the test, the Excel file, the term and the column. Update the KaTuro App on your phone to 3.1.0 before scanning them.',
      },
      {
        target: 'team',
        title: 'Your own score sheet works as it is',
        body: 'A score sheet with no LRNs is accepted when every full name is clear and different. One with a sheet for each term lets you choose the term the scores go to.',
      },
    ],
  },
  {
    version: '1.35.0',
    steps: [
      {
        target: 'folder',
        title: 'Your folders follow your teaching, 1 to 7',
        body: 'Your KaTuro folder now goes step by step: 1. Learning Materials, 2. Lesson Plans, 3. Slides, 4. Tests, 5. Checked Papers, 6. Score Sheets and 7. Intervention Plans. Everything you had was moved in (Lessons to Learning Materials, your class records to Score Sheets, your templates to Lesson Plans › Lessonplan templates); nothing was deleted. New files you drop loose in 1. Learning Materials are sorted for you.',
      },
      {
        target: 'team',
        title: 'The Presentation Maker',
        body: 'The PowerPoint Maker is now the Presentation Maker. It makes your slides the same way, with its rules and notes kept, and saves them in 3. Slides.',
      },
      {
        target: 'folder',
        title: 'A ready DepEd class record',
        body: '6. Score Sheets › Class Record Template now has a class record that follows DepEd Order No. 15, s. 2026: three terms, Written/Oral Works, Performance Tasks and Examinations (Summative Tests 1 and 2, Term Exam), the weights for your learning area, and the term and final grades worked out by Excel. A new class record is a copy of it with your class and learners filled in; the template itself is never changed (if it goes missing, KaTuroDesk puts it back). To keep using your older Score Sheet Template, choose it in Test Encoder › Your class record template. Any workbook in 6. Score Sheets with Grade & Section and Learning Area at the top counts as a class record, whatever its name.',
      },
      {
        target: 'folder',
        title: 'A test has four folders',
        body: 'A new test is saved in four folders with one name, such as "Grade 10 Dao - Quiz 1" (the subject is added when you teach that section more than one subject): in 4. Tests, Test Questions has the test paper (A4), Test BubbleSheets the bubble sheets, Answer Keys the answer key and TOS the Table of Specifications. The bubble sheets carry each learner\'s name, LRN (if your record has it) and code from the class record, in its order; if the record has no learners yet, KaTuro asks first (blank sheets only when you say so). Tests you made before stay where they are and still work.',
      },
      {
        target: 'phone',
        title: 'The KaTuro App is your bubble-sheet scanner',
        body: 'Update the KaTuro App on your phone to 3.0.0. Open it, choose a Record Book (one of your class records in 6. Score Sheets) and tap Start scanning: the learners and the answer keys of that class\'s tests are kept on the phone, so you can scan in the classroom with no Wi-Fi, and each sheet\'s code tells which test it is. Before sending, the phone shows sheets it could not read, a learner scanned twice, learners with no sheet (mark them absent) and a sheet of a learner not in the record. The results come to 5. Checked Papers › the test\'s name when the phone is on the same Wi-Fi as this computer, and go to the Test Checker. The phone never writes into your class record itself. The phone needs to read 6. Score Sheets and 4. Tests and to add to 5. Checked Papers (Settings → Phones).',
      },
      {
        target: 'team',
        title: 'Scanned scores are recorded by themselves',
        body: 'When the KaTuro App sends a test\'s results, the Test Encoder records them into that class\'s record (the test\'s column, or the next Written Work column no other test has) in the current term, after a backup. Choose when in Test Encoder › When scanned scores are recorded: Right away, At a set time (add the time under Runs by itself) or Ask me first. A score already in the record is never replaced: it is listed for you. Absent learners are left blank, learners not in the record are never written, and if the record is open in Excel the scores wait and are tried again. You get one short note per test, with Undo.',
      },
      {
        target: 'team',
        title: 'The Intervention Teacher runs by itself',
        body: 'A few minutes after a test\'s scores are recorded, the Intervention Teacher works out the item analysis, the learners below 75% on a competency and the competencies to re-teach (with their lessons from 2. Lesson Plans, when a lesson plan names them), then writes the intervention plan and short learning materials with the AI. Everything is saved in 7. Intervention Plans › the test\'s name, and you get one note. Only the competencies and the class\'s numbers go to the AI, never your learners\' names. With no internet the analysis is saved now and the plan is written later. A file you changed is never overwritten. Turn it off in Intervention Teacher › Runs by itself after scores are recorded.',
      },
      {
        target: 'folder',
        title: 'Your Competency library',
        body: 'Put your curriculum guides and Budgets of Work in 1. Learning Materials › Competency library, then open KaturoBot Automation › Lesson Plan Maker. Each guide is read once into a list (subject, grade, term, week, code and competency; a guide for several grades is split). DepEd\'s three-term Budget of Work PDFs are read with their terms and weeks. Correct or remove what is wrong and tap Confirm. Only confirmed competencies are used; a guide you change is read again and needs a new Confirm.',
      },
      {
        target: 'team',
        title: 'The week\'s lesson plan, from a short form',
        body: 'In the Lesson Plan Maker, choose your class (or the subject and grade), the term, the week and a template: ILAW, or your own from 2. Lesson Plans › Lessonplan templates (a copy is filled, yours never changes). You see the week\'s competencies before you start. They go in word for word, and your name, school, signatories and e-signature are filled in. In the chat, "make my Science 7 lesson plan for week 3" does the same and asks for what is missing. With no confirmed guide it stops and tells you which one to add: competencies are never made up.',
      },
      {
        target: 'team',
        title: 'Many classes? All your lesson plans at once',
        body: 'The Lesson Plan Maker now opens with This week\'s lesson plans: every class of My classes, its week of the guide and what is ready. Sections with the same competencies share one lesson plan; a section that is behind keeps its own week. Tap Make all lesson plans, or say "make the lesson plans for all my classes next week", and they are made one at a time while you work. Holidays are counted for you, and you can stay on a week, go on to the next one or choose other competencies. A class that needs something first (a guide, its strand, its weeks) says so and nothing is made up for it. A multigrade class (Grade 5 and 6 together) gets one lesson plan with each grade\'s own competencies: tick the other grades in My classes.',
      },
      {
        target: 'team',
        title: 'Learners\' names stay on this computer',
        body: 'With Names protected on, the names and LRNs of the learners in your class records are now hidden from the AI in everything the chat sends: your message, the files it reads and their file names. You still see the real names in the answer. Not hidden: photos, scans and voice, nicknames, a first name or surname alone, misspelled names, and learners who are in no class record. If KaTuro cannot match a learner in the AI\'s answer it writes "a learner" and asks you to check.',
      },
      {
        target: 'settings',
        title: 'Lighter on your computer',
        body: 'KaTuroDesk now takes less than half the space it used to when installed. Nothing was taken out: only leftover program files the app never used.',
      },
    ],
  },
  {
    version: '1.34.1',
    steps: [
      {
        target: 'team',
        title: 'Your own AI key comes first',
        body: 'When you saved your own AI key, KaTuroDesk always asks it first and asks again when its service is busy for a moment. If it cannot answer, you see why (for example no credit left), not KaTuro\'s daily limit. With no internet, the work that needs no AI still runs.',
      },
    ],
  },
  {
    version: '1.34.0',
    steps: [
      {
        target: 'team',
        title: 'Your robots run by themselves and read your notes',
        body: 'Click a robot in KaturoBot Automation: "Runs by itself" gives it its own times (once, daily, weekdays, chosen days or monthly), each with what to do, and "Your notes" is read in every job it does. The Lesson Plan Maker fills the Word template you browse for.',
      },
      {
        target: 'team',
        title: 'Score sheets and scanned papers',
        body: 'The Test Encoder has a ready Score Sheet Template in 6. Score Sheets › Class Record Template: "Make one" copies it for each class (e.g. Grade 10 - Dao Record Sheet) and scores go there after you say yes. Scanned a stack on the copier? Save the PDF in 5. Checked Papers › Scans and ask "Sort my scanned papers".',
      },
      {
        target: 'folder',
        title: 'Lighter and faster',
        body: 'KaTuroDesk now redraws only what changed, saves your settings only when they change and lists big folders faster, so it stays quick while it reads your files.',
      },
    ],
  },
  {
    version: '1.33.0',
    steps: [
      {
        target: 'team',
        title: 'One straight workflow',
        body: 'KaturoBot Automation is now simple: ask the Doc Processing Head in the chat and attach your files, the robots the request needs work one after another (you see them light up in the chat), and the work lands in its folder. The Wiring Board and routines are gone; your scheduled tasks stay.',
      },
      {
        target: 'folder',
        title: 'Folders named after the work',
        body: 'Your robots\' work is now side by side in your KaTuro folder: Lesson Plans, Slides, Tests, Checked Papers, Score Sheets, Intervention Plans and Documents, one folder per class inside. Everything they made before was moved in; nothing was deleted. Records, Templates and Learner Progress stay where they are.',
      },
    ],
  },
  {
    version: '1.32.0',
    steps: [
      {
        target: 'team',
        title: 'Your robots work as one team',
        body: 'Give the Doc Processing Head your request and attach your references (module, book, LAS) once: every robot gets them. The lesson plan, its slides and its test land in the same class folders, the slides and test follow the lesson plan made just before them, and the test asks for its class and score column before anything starts.',
      },
      {
        target: 'team',
        title: 'Stronger AI where it counts',
        body: 'The PowerPoint Maker now writes with the strongest AI (and the standard AI if that one is busy), and you see each slide being written. The Lesson Plan Maker uses the standard AI, because the slides and the test follow its lesson plan. The other robots stay lite and fast.',
      },
    ],
  },
  {
    version: '1.30.0',
    steps: [
      {
        target: 'team',
        title: 'Click a teammate to set its rules',
        body: 'Open KaturoBot Automation and click a robot: where it gets its information, the rules it follows and where it saves. The Lesson Plan Maker and the Test Maker have a list instead: tap + for each lesson plan or test, then Run now or set a time. Each robot saves in its own numbered folder (2. Lesson Plans, 3. Slides, 4. Tests…), one folder per class.',
      },
    ],
  },
  {
    version: '1.29.0',
    steps: [
      {
        target: 'chat',
        title: 'Your lesson flows to slides and tests',
        body: 'Ask "Make a DLL on mixtures, then slides and a 10-item test for Grade 7 - Rizal": the slides follow the lesson\'s objectives (and fade in), and each test item is tagged with the lesson\'s competencies. "Check these essays with my rubric" gives suggested scores for you to review.',
      },
      {
        target: 'dashboard',
        title: 'New: your Dashboard',
        body: 'One look at your week: new files in 1. Learning Materials, what waits for your OK, each class\'s mastery by skill with the learners below 75%, your coming deadlines, and what each of your seven agents did.',
      },
      {
        target: 'team',
        title: 'New: your KaTuro team',
        body: 'Seven agents now share your admin work, from lesson plans to class records. Each step in the chat shows who is doing it. Open "KaturoBot Automation" to meet them.',
      },
      {
        target: 'folder',
        title: 'New folders for your team',
        body: 'Your KaTuro folder has a place for each step: papers you drop loose in 1. Learning Materials for the Doc Processing Head to sort, 4. Tests, 7. Intervention Plans (the Intervention Teacher\'s plans) and 7. Intervention Plans › Learner Progress.',
      },
      {
        target: 'tests',
        title: 'Every test item has a skill',
        body: 'Tests your assistant makes now tag each item with the skill it checks, shown on the answer key. Your team uses it to see who needs help on which skill.',
      },
      {
        target: 'chat',
        title: 'The Intervention Teacher plans the help',
        body: 'Recorded tests now keep each learner\'s progress by skill. Ask "Who needs intervention in my Grade 7 class?": the Intervention Teacher lists the learners below 75% on a skill and writes an intervention plan. Then the Test Maker makes a re-test on that skill for just those learners.',
      },
      {
        target: 'chat',
        title: 'The Doc Processing Head sorts your new files',
        body: 'Drop files loose in 1. Learning Materials and say "Sort my inbox": it tells what each new file is, where it goes and who takes it next, then moves them only when you say so. Ask "What are the deadlines in this memo?": it lists the dates, and adds them to your calendar when you say yes.',
      },
    ],
  },
  {
    version: '1.28.0',
    steps: [
      {
        target: 'tests',
        title: 'New: tests with several parts',
        body: 'Bubble sheets can now have True or False, Matching type and Multiple choice on one page. Sheets scanned on your phone show in the test too.',
      },
      {
        target: 'phone',
        title: 'New: KaTuro Check on your phone',
        body: 'Update the KaTuro App to 2.0.0: make tests, print sheets, check papers anywhere (also without Wi-Fi), and see reports. Bent or curled paper is now caught: KaTuro asks you to flatten it, or to look at the item.',
      },
    ],
  },
  {
    version: '1.27.0',
    steps: [
      {
        target: 'settings',
        title: 'New: any window size, bigger or smaller',
        body: 'Drag the window to any size: KaTuroDesk fits itself. Make everything bigger or smaller with Ctrl + and Ctrl − (Ctrl 0 = back to 100%), or in Settings › Screen size. KaTuroDesk remembers your choice.',
      },
    ],
  },
  {
    version: '1.24.0',
    steps: [
      {
        target: 'folder',
        title: 'New: Tests, all in one place',
        body: 'Click Tests (top bar) → New test: choose the class, the topic, the number of items and the record column. KaTuro makes the test paper, the answer key and the bubble sheets in 4. Tests. Print, then check the papers with the KaTuro App camera: the scores go to your class record after your review.',
      },
    ],
  },
  {
    version: '1.23.0',
    steps: [
      {
        target: 'folder',
        title: 'Your files, always backed up',
        body: 'Before KaTuro changes a file in your numbered folders (1. Learning Materials to 7. Intervention Plans), it saves a backup copy in KaTuro Backups, then updates your file itself: no extra "(KaTuro edit)" copies to keep track of.',
      },
    ],
  },
  {
    version: '1.22.0',
    steps: [
      {
        target: 'folder',
        title: 'New: your templates folder',
        body: 'Put your own Word templates in 2. Lesson Plans › Lessonplan templates (lesson plan, project proposal…), or right-click a Word file → Save as template. Then ask: "Make a lesson plan on photosynthesis using my template." The new file keeps the template\'s margins, fonts and layout.',
      },
    ],
  },
  {
    version: '1.21.0',
    steps: [
      {
        target: 'folder',
        title: 'Right-click for more',
        body: 'Right-click any folder or file: rename it, make a new folder, pin it to the top, show it in File Explorer, or delete it (it goes to the Recycle Bin).',
      },
      {
        target: 'settings',
        title: 'Your folder, your place',
        body: 'New computers keep Records and Lessons on the Desktop, in Katuro Teaching Assistant. Settings → Documents shows where your KaTuro folder is, and can move it.',
      },
    ],
  },
  {
    version: '1.20.0',
    steps: [
      {
        target: 'phone',
        title: 'Linking your phone is quick now',
        body: 'Point the phone at the code and it links at once. If Windows blocks your phone on this network, Settings → Phones shows a button to allow it.',
      },
    ],
  },
  {
    version: '1.19.0',
    steps: [
      {
        target: 'phone',
        title: 'New: connect your phone',
        body: 'Link the KaTuro App on your phone: record scores, attendance, your schedule, your files and your assistant, over the same Wi-Fi or your phone\'s hotspot.',
      },
      {
        target: 'settings',
        title: 'New: you choose what your phone sees',
        body: 'Settings → Phones: for each folder, hidden, view, view & add, or full. Settings → Backup copies your KaTuro folder to a USB drive. Settings also replays the quick tour.',
      },
      {
        target: 'folder',
        title: 'Your KaTuro folder',
        body: 'Records for class records and Lessons for learning materials. Class records are updated in place, with a backup first. Settings → Documents shows where it is.',
      },
    ],
  },
];

/** "1.18.0" vs "1.9.2" → -1 / 0 / 1 (numbers, not text). */
export function compareVersions(a, b) {
  const pa = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0) ? -1 : 1;
  }
  return 0;
}

/** The highlights of the versions after `from` up to `to` (only `to`'s own when `from` is unknown), oldest first. */
export function whatsNewSteps(from, to) {
  return WHATS_NEW
    .filter((n) => compareVersions(n.version, to) <= 0 && (from ? compareVersions(n.version, from) > 0 : compareVersions(n.version, to) === 0))
    .sort((a, b) => compareVersions(a.version, b.version))
    .flatMap((n) => n.steps);
}

/** The newest highlights at or before `version` (Settings → What's new), [] when there are none. */
export function latestWhatsNew(version) {
  const n = WHATS_NEW.filter((w) => !version || compareVersions(w.version, version) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version))[0];
  return n ? n.steps : [];
}

/**
 * Which tour to show now. → { kind: 'welcome' | 'new', steps } or null.
 *   seen      what this computer remembers ({ version } of the last tour shown or skipped), or null
 *   firstRun  KaTuroDesk had never opened a folder on this computer before this start
 *   version   the KaTuroDesk running now
 */
export function tourToShow({ seen, firstRun, version }) {
  if (!version) return null;
  if (!seen?.version) {
    if (firstRun) return { kind: 'welcome', steps: FIRST_RUN };
    // Used KaTuroDesk before the tours existed: every highlight so far, oldest first.
    const steps = whatsNewSteps('0', version);
    return steps.length ? { kind: 'new', steps } : null;
  }
  if (compareVersions(seen.version, version) >= 0) return null;
  const steps = whatsNewSteps(seen.version, version);
  return steps.length ? { kind: 'new', steps } : null;
}
