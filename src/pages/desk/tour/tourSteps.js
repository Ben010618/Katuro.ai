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
    body: 'Your KaTuro folder is on the left: Records for your class records, Lessons for your own materials, Inbox for papers to sort, and one folder for each kind of work your robots make (Lesson Plans, Slides, Tests…). Right-click any folder or file for more. Everything stays on this computer.',
  },
  {
    target: 'team',
    title: '2 · KaturoBot Automation',
    body: 'Seven robots do your admin work: the Doc Processing Head, Lesson Plan Maker, PowerPoint Maker, Test Maker, Test Checker, Test Encoder and Intervention Teacher. Ask the Doc Processing Head in the chat (attach your files): the robots the request needs work one after another, and each saves in its own folder. Click a robot to set its rules.',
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
        title: 'Each robot has its own folder',
        body: 'Every robot now saves its work in its own folder, one folder per class inside: Lessons › Lesson Plan Maker, PowerPoint Maker, Test Maker and Doc Processing Head; Records › Test Checker, Test Encoder and Intervention Teacher. No more dated or week folders. Point at a robot on the team screen to see what it does and open its folder.',
      },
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
    version: '1.31.0',
    steps: [
      {
        target: 'team',
        title: 'New: KaturoBot Automation',
        body: 'My team and Routines are now one: KaturoBot Automation. It opens on your seven robots (click one to set its rules), and "Open Wiring Board" shows your routines, ready-made ones, what waits for your OK and the history. Your routines are all there and keep working.',
      },
      {
        target: 'team',
        title: 'Wire your robots together',
        body: 'On the Wiring Board each robot is a card with its face and a Rules button. Wire the Lesson Plan Maker to the PowerPoint Maker and the Test Maker, and the lesson plan travels down the wire. Click a wire to add a condition (only when some learners are below 75%, only on school days…): KaTuro suggests ones that fit.',
      },
      {
        target: 'team',
        title: 'New triggers: a date or a place',
        body: '"On a date" runs on a day you choose, once or every year. "When I am at a place" runs once a day when KaTuroDesk is on that place\'s Wi-Fi (for example your school), on the days you pick. The Wi-Fi name stays on this computer.',
      },
      {
        target: 'chat',
        title: 'See the robots work, then save it',
        body: 'When a request needs two or more robots, the chat shows them wired together, working live. When they finish, "Save as routine" puts the chain on the Wiring Board. The PowerPoint Maker now gets extra AI power; the other robots use a lite, fast AI.',
      },
    ],
  },
  {
    version: '1.30.0',
    steps: [
      {
        target: 'team',
        title: 'Click a teammate to set its rules',
        body: 'Open KaturoBot Automation and click a robot: where it gets its information, the rules it follows (DLL or DLP, slides, test parts: multiple choice A to D or A to E, true or false, matching, identification, essay, and the TOS) and where it saves. Set them once; your lesson plan, slides and test of a week go together in Lessons › your class › Term 2 Week 3.',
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
        body: 'One look at your week: Inbox files, what waits for your OK, each class\'s mastery by skill with the learners below 75%, your coming deadlines, and what each of your seven agents did.',
      },
      {
        target: 'team',
        title: 'New: your KaTuro team',
        body: 'Seven agents now share your admin work, from lesson plans to class records. Each step in the chat shows who is doing it. Open "KaturoBot Automation" to meet them.',
      },
      {
        target: 'folder',
        title: 'New folders for your team',
        body: 'Your KaTuro folder now has Inbox (papers for the Doc Processing Head to sort), Interventions (the Intervention Teacher\'s plans), Records › Learner Progress and Lessons › Tests.',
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
        title: 'The Doc Processing Head sorts your Inbox',
        body: 'Say "Sort my Inbox": it tells what each new file is, where it goes and who takes it next, then moves them only when you say so. Ask "What are the deadlines in this memo?": it lists the dates, and adds them to your calendar when you say yes.',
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
      {
        target: 'team',
        title: 'Routines: safer, and a way back',
        body: '"Back to KaTuroDesk" is always at the top of the Routine Builder. "Ask me first" now sits right before a card that changes your class record, so you see the record and column before saying yes.',
      },
    ],
  },
  {
    version: '1.24.0',
    steps: [
      {
        target: 'folder',
        title: 'New: Tests, all in one place',
        body: 'Click Tests (top bar) → New test: choose the class, the topic, the number of items and the record column. KaTuro makes the test paper, the answer key and the bubble sheets in Lessons › Tests. Print, then check the papers with the KaTuro App camera: the scores go to your class record after your review.',
      },
    ],
  },
  {
    version: '1.23.0',
    steps: [
      {
        target: 'folder',
        title: 'Your files, always backed up',
        body: 'Before KaTuro changes a file in Lessons or Records, it saves a backup copy in KaTuro Backups, then updates your file itself: no extra "(KaTuro edit)" copies to keep track of.',
      },
    ],
  },
  {
    version: '1.22.0',
    steps: [
      {
        target: 'folder',
        title: 'New: your Templates folder',
        body: 'Put your own Word templates here (lesson plan, project proposal…), or right-click a Word file → Save as template. Then ask: "Make a lesson plan on photosynthesis using my template." The new file keeps the template\'s margins, fonts and layout.',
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
