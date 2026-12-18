# Click a robot, set its rules (Plan: Phase 6)

Status: **built (Phase 6, KaTuroDesk 1.30.0).** Written 2026-12-12 from the teacher's request:
"when I click the bot, the user will be asked certain rules corresponding to the tasks of the bot."

## 1. The idea

Every robot card on **My team** becomes a button. Clicking it opens that robot's **Rules** page, which answers three questions in plain words:

1. **Where do I get my information?** (which folders, files and settings it reads)
2. **What rules do I follow?** (format, type, number of items…)
3. **Where do I save my work?** (which folder, what file names)

The teacher sets the rules **once**. They are saved and used for every job after that. Clicking the robot again shows them and lets the teacher change them. In chat, the assistant asks only for what the rules don't already answer: "a test on fractions" uses the saved test type, items and folder without asking.

## 2. Decisions (2026-12-12)

| Question | Decision |
|---|---|
| When are rules asked? | **Set once, reused.** Click the robot to change them. Chat asks only what is missing. |
| Folders | **KaTuro prepares them**: the numbered folders 1 to 7, one folder per class inside (below). A robot's rules can point to a different folder. |
| Lesson plan format | **The teacher's template in 2. Lesson Plans › Lessonplan templates, otherwise the DepEd DLL/DLP layout.** |
| Test types | **Multiple choice, True or false, Matching type, Identification / essay.** |

## 3. The folder plan (KaTuro prepares it) — the numbered workflow since 1.35.0

The KaTuro folder follows the teaching workflow, 1 to 7 (`src/services/desk/katuroFolders.js`). Each
robot saves in its numbered folder, with one folder per class inside.

```
Desktop/Katuro Teaching Assistant/
  1. Learning Materials/          Doc Processing Head; files lying loose here are its inbox (sort_inbox)
    Competency library/           curriculum guide, Budget of Work…
    Learning Materials/<class>/   modules, books, LAS, and what the Doc Processing Head makes
                                  (<class>/Materials: the teacher's own, read never made)
    School Papers/                memos, letters, certificates filed from the inbox
  2. Lesson Plans/<class>/        Lesson Plan Maker: DLL / DLP (the Presentation and Test Makers read the newest)
    Lessonplan templates/         the teacher's templates (copied, never edited)
  3. Slides/<class>/              Presentation Maker (was the PowerPoint Maker): slides and handouts
  4. Tests/<class>/<test>/        Test Maker: test, key, TOS, bubble sheets
  5. Checked Papers/<class>/      Test Checker: checks, item analyses; Scans/ (the copier's stack)
  6. Score Sheets/                Test Encoder: the class records (E-Class Records), Attendance/, <class>/ sheets
    Class Record Template/        the ready template (copied for a class, never recorded into)
  7. Intervention Plans/<class>/  Intervention Teacher: plans and remedial slips
    Learner Progress/             mastery per learner (data)
```

- On start KaTuroDesk moves the older folders in (Lessons, Inbox, Documents, Records, Templates and the
  unnumbered output folders of 1.32–1.34, and the robots' folders inside Lessons and Records before them).
  Files are moved, never deleted; a name already taken gets " (2)"; a file open in another program moves on a
  later start. Saved settings, Explorer pins, the file index, tests' record paths and older phones' paths follow
  (`newPathOf`).
- `<class>` is the class record's name ("Grade 7 - Rizal - Science") when the job names one, else the subject and grade from My classes ("Science 7"); work with no class stays in the robot's folder.
- Class records are the Excel files in `6. Score Sheets` (not its `Class Record Template`, not `Attendance`): the phone's class list and "record scores" use only those.
- Privacy keys (who is who in a privacy copy) go to `KaTuro Outputs/Privacy keys`, which the phone does not see.
- Outside the KaTuro folder, work goes to `KaTuro Outputs/<date>` as before.
- Older places are still read: tests in `Lessons/Tests/…`, plans in `Interventions/…`. Dated, week and `Lesson Prep` folders are no longer made.

## 4. Each robot's rules

Each rule has a default, so a teacher who just clicks **Save** still gets good work.

### Lesson Plan Maker

| | Rule | Default |
|---|---|---|
| Gets info from | Curriculum guide (competencies, imported in My classes) | the class's guide |
| | The class's **Materials** folder | on |
| | Last week's lesson (to continue from it) | on |
| Follows | Plan type | **DLL** for the week / **DLP** per lesson |
| | Format | **template in 2. Lesson Plans › Lessonplan templates** if one matches, else the DepEd layout |
| | Minutes per meeting | from My classes (e.g. 50) |
| | Language | English / Filipino / mixed (by subject) |
| | Objectives | measurable (Bloom verbs), 3 per lesson |
| Saves to | Its own folder | `Lesson Plans/<class>/` |
| | Files | Word (.docx), PDF optional |
| Hands off to | Presentation Maker and Test Maker | "Make slides / a test from this?" button |

### Presentation Maker

| | Rule | Default |
|---|---|---|
| Gets info from | The week's DLL/DLP in the same folder | on (if none: asks which lesson) |
| | The class's Materials folder | on |
| Follows | Slides per lesson | 10 (5–25) |
| | First slide | objectives in learner-friendly words |
| | Animation | fade / one bullet at a time / none |
| | Teacher notes | on |
| | Handout | off (on → a printable handout too) |
| | Look | KaTuro theme / a .pptx design in Templates |
| Saves to | `Slides/<class>/` | `Slides - <topic>.pptx` |

### Test Maker

| | Rule | Default |
|---|---|---|
| Gets info from | The week's DLL/DLP (its competencies become the items' skills) | on |
| | Or a range of weeks (for a quarterly test) | asked when making a long test |
| | The class's E-Class Record (learner names, LRN for the bubble sheets) | 6. Score Sheets |
| Follows | **Test parts and items** | Multiple choice 20 |
| | Multiple choice choices | **A–D (4)** or A–E (5) |
| | True or false | 0 items (set a number to add the part) |
| | Matching type | 0 items; 5 to 10 pairs per set |
| | Identification / essay | 0 items; essays need a rubric (Test Checker's) |
| | Table of Specifications (TOS) | on for quarterly tests |
| | Difficulty mix | easy 60 / average 30 / hard 10 |
| | Paper size | A4 |
| | Score column | asked once per test (e.g. "Written Work 3") |
| Saves to | `Tests/<class>/` | `<title>/` with the test (Word), key (Word), bubble sheets (PDF) |

Bubble sheets cover **multiple choice, true or false and matching** (already supported since 1.28.0). **Identification and essay** answers are written on the test paper. The key lists the accepted answers and the essay rubric, and the Test Checker suggests those scores separately.

### Test Checker

| | Rule | Default |
|---|---|---|
| Gets info from | Scanned bubble sheets (phone) / photos / essays in a folder | the test's folder |
| Follows | Essay rubric | the test's rubric, else Content 10 / Organization 5 / Language 5 |
| | Identification: accept close spelling | on |
| | Item analysis after checking | on |
| Saves to | Suggested scores and analysis | `Records/KaTuro Outputs/` (nothing recorded until the teacher says yes) |

### Test Encoder

| | Rule | Default |
|---|---|---|
| Gets info from | The Test Checker's scores | — |
| Follows | Always ask before writing | **on (cannot be turned off)** |
| | Back up the record first | **on (cannot be turned off)** |
| | Unclear learner names | stop and ask (never guess) |
| Saves to | The class's E-Class Record in 6. Score Sheets | — |

### Intervention Teacher

| | Rule | Default |
|---|---|---|
| Gets info from | Learner progress (7. Intervention Plans/Learner Progress) | — |
| Follows | Mastery line | **75%** per skill |
| | Plan length | 1 week |
| | Re-test | the same skills, only the learners below the line |
| Saves to | `Intervention Plans/<class>/` | — |

### Doc Processing Head

| | Rule | Default |
|---|---|---|
| Gets info from | The inbox: files loose in 1. Learning Materials | 1. Learning Materials |
| Follows | Memo deadlines to the calendar | on |
| | Sort into | Learning Materials / School Papers / 2. Lesson Plans / 3. Slides / 4. Tests / 6. Score Sheets |
| | Ask before moving files | on |
| Saves to | The folder it sorts each file into | — |

## 5. How it looks

- The robot cards on **My team** get a small **Rules** button, and the whole card is clickable. A robot that has never been set up shows **Set up** instead of **Ready**.
- Clicking opens a panel in the KaTuro theme with three sections, **Gets info from**, **Follows these rules** and **Saves to**, each a short list of plain choices (switches, number boxes, folder pickers). No free text is needed.
- **Save** stores the rules; **Back to defaults** resets one robot.
- Each robot's folder is shown as a fixed place (e.g. `Slides › the class`); the team screen has an **Open its folder** button.
- The rules must fit a narrow window and work with Ctrl +/−, like the rest of KaTuroDesk.

## 6. How the robots use the rules (for building)

- The rules are saved per teacher in KaTuroDesk's settings (the same store as My classes), one object per robot with a version number so new rules get their defaults.
- When the assistant plans a job, it is given the robot's rules. Each tool fills any missing argument from them: Test Maker's `choices`, `items` and parts; Presentation Maker's `animation` and `slideCount`; the save folder. A rule never overrides what the teacher says in the chat ("make it 30 items" wins over the saved 20).
- The class folder is worked out from the job (its class record, or subject and grade matched to My classes). It is made only when a file is about to be saved there.
- Safety rules that already exist (ask before recording, back up first, never guess names, Templates never edited) show as **locked** rules, so the teacher sees them but cannot turn them off.
- New in the Test Maker: **true or false, matching and identification/essay parts**, and the TOS.

## 7. Build order (each step ends with the review gate)

| Step | What |
|---|---|
| 6a | Rules storage with defaults; the clickable cards and the Rules panel (all seven robots, the three makers' rules working) |
| 6b | The class/week folder plan: made from My classes; the three makers save there and read the week's DLL from there |
| 6c | Test Maker parts: true or false, matching, identification/essay; TOS; key and bubble sheets with parts |
| 6d | Test Checker, Test Encoder, Intervention Teacher, Doc Processing Head rules wired in; release |

## 8. Decided (2026-12-12)

1. **Week folders** (replaced by robot folders in 1.32.0): quarter weeks ("Q2 Week 3") from the term dates in KaTuroDesk. When no term covers the date, the folder is "Week of <Monday's date>" (e.g. "Week of 2026-12-14").
2. **Paper:** A4 only for tests and bubble sheets.
3. **Rules:** one set per teacher for every robot. The Test Maker alone may differ per class (choices, parts), because grade levels test differently.

## 9. As built (2026-12-12)

- **Code:** `src/services/desk/agents/agentRules.js` (the rules, defaults, class folders, rules into a job's arguments, the planner's brief), `src/services/desk/agent/testParts.js` (the Test Maker's parts, paper, key, rubric, TOS), `src/pages/desk/agents/AgentRulesPanel.jsx` (the Rules panel), the store's `agentRules`. Tests: `src/services/desk/agent/phase6.e2e.test.js`.
- **Where the rules act:** `deskAgent.js` fills each task's missing arguments from its robot's rules just before it runs (`withAgentRules`): the save folder, the week's lesson plan for slides and tests, a few matching files of the class's Materials folder, the slide count, animation and handout, the test parts and the TOS. What the planner or the teacher gave is never replaced.
- **Robot folders (1.32.0):** week folders, dated folders and `Lesson Prep/` were replaced by each robot's own folder (section 3). Lessons prepared in the background go to the Lesson Plan Maker's and Presentation Maker's folders.
- **Shown, not changeable:** the Test Encoder's, Intervention Teacher's, Test Checker's and Doc Processing Head's safety rules and fixed places (ask before writing, back up first, never guess a name, the 75% line, names hidden from the AI, ask before moving). Those robots are always "Ready".
- **Tests made before 1.30.0** stay in `Lessons/Tests/…`; the Tests list and the phone find a test by its `KaTuro bubble quiz.json` wherever it is.
- **Identification and essay** are on the test paper only; the bubble sheet scores the objective items, and the reply says to add the written points.

## Notes, schedules, template and score sheets (1.34)

- Lesson Plan Maker, Presentation Maker, Test Maker, Test Checker and Test Encoder each have
  **Your notes** (read in every job of that robot that takes instructions, and told to the planner;
  the Lesson Plan Maker's only on lesson plans) and **Runs by itself** (their own scheduled tasks;
  each runs as "<Robot>: <request>").
- The Lesson Plan Maker's Layout rule became **Browse for the template**: a .docx in the KaTuro folder.
  It is a lesson plan whatever its name (`asLesson`, set at plan time). If it is gone, it is set aside for
  the turn and the teacher is told. An old saved "Always the DepEd layout" is kept until the rules are saved again.
- The Test Encoder has **Each class's score sheet** (browse, or make one from the ready
  `Score Sheets/Score Sheet Template.xlsx`). KaTuro reads its own Score Sheet by code (no AI). Recording
  a test's scores uses the class's sheet unless the teacher names another file; nothing is written before Apply.
  The template itself is never a class's sheet; "Make one" copies it (the teacher's school name and changes
  kept). Its columns are read by their headers (Sex may be deleted), learners stop at the numbered rows.
  The template is put in once per KaTuro folder; one the teacher deletes stays deleted.
- **Scanned papers (Test Checker).** Two ways in, both read on this computer with no AI:
  1. The phone's live scanner (auto-capture when two readings agree), as before.
  2. A stack from the copier or scanner: save the PDF (or pictures) in `Checked Papers/Scans`
     (or a class's `Checked Papers/<class>/Scans`) and ask "Sort my scanned papers"
     (`sort_scanned_papers`). Each page goes to its test's Photos by the QR code on the sheet;
     a page without a readable code goes to `Scans/Not read`; the scan moves to `Scans/Sorted`.
     Then check the test as usual.
