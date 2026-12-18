# KaTuroDesk Agents — the teacher's admin team (Plan)

Status: **plan, Phases 1 to 6 built.** Written 2026-12-10 from the teacher's workflow diagram
("Learning Materials Development and Assessment Workflow").

## 1. The idea

Seven named agents do a teacher's admin work. Each one owns a few KaTuroDesk tools that
already exist; the new work is the **hand-offs between them** and a **learner log** that
remembers how every learner does on every skill, test after test.

The teacher's assistant (Matt, Luna, Grey or Lola Carmen, chosen in Settings) stays the one
the teacher talks to. The agents are the assistant's team: when a job runs, the chat shows
which agent is doing it.

## 2. Decisions (2026-12-10)

| Question | Decision |
|---|---|
| How the agents appear | **Seven characters named after what they do** (Test Checker, Test Encoder…), each with a robot face and a color |
| Who needs intervention | A learner **below 75% mastery on a skill** (at least 2 items on that skill) |
| Google Classroom / Moodle | **Left out.** It would send learner data over the internet (same-Wi-Fi-only and Data Privacy rules). Files can still be exported and uploaded by hand. |
| Where the Doc Processing Head sits | **The front door**: it receives files first and sends them to the right agent (in the diagram it came after the Encoder) |

## 3. The team

Each agent is named after what it does (decided 2026-12-11), with a Filipino name too.

| # | Agent | Job | Owns (existing tools) | New work |
|---|---|---|---|---|
| 6 | **Doc Processing Head** | Reads every incoming file, knows what it is, sends it on; all paperwork | understand_file, scan_to_editable, extract_table, transfer_data, compare_files, edit_file, track_changes, translate_document, deped_format_docx, place_signature, fill_pdf_form, fill_word_form, fill_template, copy_per_learner, submission_pack, convert_to_pdf, PDF tools, hide_learner_details, organize_folder, make_spreadsheet, create_folder, sort_inbox, move_inbox_files, read_memo, add_memo_dates | Inbox folder + sorting; DepEd memo → calendar deadlines (Ask me first) |
| 1 | **Lesson Plan Maker** (DLL) | Weekly DLL / DLP aligned with MATATAG | write_document, revise_document, use_template | Plan "what comes next" from the schedule and last week's DLL; hand objectives to Presentation Maker and Test Maker |
| 2 | **Presentation Maker** | Slides from the DLL, with teacher notes | make_slides, edit_slides, slides_handout | Follow the DLL's parts; animations and transitions |
| 3 | **Test Maker** | Tests with TOS, Bloom's levels, bubble sheets | make_test, bubble_quiz | **Skill tag on every item** (Phase 1); take the DLL's objectives |
| 4 | **Test Checker** | Checks answer sheets, feedback, gaps | check_answer_sheets, analyze_scores, reading_check | Gaps by skill; feedback slip per learner; essay rubric checking |
| 5 | **Test Encoder** | Scores into class records, reports | setup/check/make_class_record, encode_scores, record_quiz_scores, voice_encode_scores, check_grade_sheets, add_formula_columns, consolidate_files, fill_table_from_files, build_report_cards | Write each recorded test into the learner log |
| 7 | **Intervention Teacher** | Who needs help, remedial plan, progress | make_remedial_package, check_attendance | Needs-help list (below 75% on a skill), intervention plan, re-test on the same skill, progress tracking |
| D | **Dashboard** | Progress, analytics, what each agent did | Calendar, chat history | New screen per class: mastery by skill, needs-help learners, agent activity, waiting approvals |

The assistant itself keeps the everyday tools: search_files, read_files, answer_from_files,
my_schedule, add_calendar_event, change_calendar_event.

## 4. How work flows

```
 Inbox ──► [Doc Processing Head] ── sorts ──► Lesson Plan Maker, Test Maker, Test Encoder, Calendar
 [Lesson Plan Maker] ──objectives──► [Presentation Maker]
    └─────objectives──► [Test Maker] ──test + key + skill tags──┐
 answer sheets (phone / scans) ─────────────────► [Test Checker]
                                                     │ scores + gaps by skill
                                                     ▼
                                     [Test Encoder] ─(Ask me first)─► class record
                                                     │
                                                     ▼
                                       learner log (one per class)
                                                     │
                                [Intervention Teacher] ◄────────────┴────────────► [Dashboard]
                                   │
                 remedial slips + re-test on the same skill ──► back to [Test Checker]
```

## 5. Rules for every agent

- An agent runs only its own tools, through the same code as a chat request: path checks,
  backups, privacy masking, records rules.
- Hand-offs happen inside one chat request (one straight workflow: Doc Processing Head → the robots it needs → their folders); one job at a time, and the teacher says Proceed before a record changes
  or anything goes to the phone. Templates are cloned, never edited.
- No guessing a learner: a name that does not match stops the job and asks.
- No internet service gets learner data. The learner log stays in the teacher's folder.

## 6. Shared data

**Skill tags.** Every item of a test KaTuro makes carries the learning competency it checks
(`skills` in `KaTuro bubble quiz.json`, one per item; the answer key shows them too).

**Learner log.** `7. Intervention Plans/Learner Progress/<class>.json`, one per class:

```
{ kind: 'katuro-learner-log', version: 1, className,
  learners: { <key>: { name, lrn } },          key = LRN, or the name when there is none
  tests: [{ id, title, date, column, skills: [per item], results: { <key>: [1, 0, 1, …] } }] }
```

Mastery of a skill = items right ÷ items on that skill on the learner's **latest** test of that
skill (so a passed re-test shows progress); when that test has fewer than 2 items on the skill,
every test together. Each skill keeps its trend (one entry per test). Recording the same test again
replaces it (never counted twice). Code: `src/services/desk/agents/learnerLog.js`.

## 7a. The loop (Phase 2)

1. **Test Maker** makes a test; every item carries its skill.
2. **Test Checker** checks the sheets (Desk or phone). The report shows the class's result on each skill.
3. **Test Encoder** records the scores (after Apply, or the phone's Record). `markTestRecorded` then writes
   each learner's right and wrong items into the learner log (`updateProgress`); deleted photos do
   not count, and a log that cannot be written never undoes the recording. Phone sheets that reach
   KaTuroDesk after the recording update the same entry. A phone Undo that empties the column takes
   that column's tests out of the log and marks those tests not recorded, so sheets a phone sends later never bring them back.
4. **Intervention Teacher** (`plan_intervention`): the learners below 75% on a skill, grouped by skill, in
   `Intervention Plans/<class>/Intervention Plan - <class>.docx` with an activity per skill (only the
   skills go to the AI, never names), each learner's progress and a re-test line; beside it
   `KaTuro intervention plan - <class>.json` (skills and their learners).
5. **Test Maker** makes the re-test: `make_test` with `fromPlan: true` (the plan's skills, or the ones
   named, and just their learners), or with `skills` and `learners` (names must match the class
   record, never guessed). When it is recorded, the learner's mastery is the re-test's; a learner at
   75% or more leaves the next plan. The class's mastery adds up each learner's own latest result,
   so a re-test taken by a few learners does not stand for the whole class.

## 7b. The front door (Phase 3)

1. **Sort** (`sort_inbox`): each file lying loose in `1. Learning Materials/` (the inbox since 1.35:
   from the KaTuro App or dropped there, not in a folder inside it) is placed by code, from its name and,
   when the name says nothing, the start of its text (`organizeFolder.classify`). Memos, letters,
   certificates and reports go to `1. Learning Materials/School Papers`; class lists, class records,
   grades, report cards and SF2 attendance to `6. Score Sheets`; DLLs and lesson plans to
   `2. Lesson Plans`; slides to `3. Slides`; TOS and tests to `4. Tests`; worksheets to
   `1. Learning Materials/Learning Materials`. Each line names the teammate that takes it
   next (a memo: read its deadlines; a class list: the Test Maker; a class record: the Test Encoder;
   attendance: the Intervention Teacher; a lesson plan: the Presentation Maker). Nothing moves.
2. **Move** (`move_inbox_files`): always asked first (like signing). Only the files the sort placed;
   a taken name becomes "name (2).ext", never overwritten; a file open in Word stays and is reported.
   Files KaTuro cannot tell stay where they are.
3. **Memo dates** (`read_memo`): a memo (Word, PDF, photo or scan, read on this computer) → the AI
   lists its dates on the masked text; code keeps only real coming days that the memo's own text has.
   Nothing is added until the teacher says yes; then `add_memo_dates` adds the list the teacher saw
   (or the numbers picked) through the calendar's own `add_calendar_event` (no repeats).

## 7c. The Dashboard (Phase 4)

The **Dashboard** button in the top bar opens one screen, worked out by code on this computer
(nothing is sent anywhere):

- **What needs you**: files in the Inbox (click: the Doc Processing Head sorts them), approvals
  waiting (a chat plan waiting for "Proceed"), learners below
  75% on a skill in all classes, and the teacher's calendar entries of the next 7 days.
- **Classes**: each class with a learner log: its mastery by skill (weakest first, a 75% mark on
  each bar), the learners who need help and on which skills, and "Make the intervention plan".
- **Your team this week**: each agent's jobs in the last 7 days (and how many did not finish) and
  its last job. Kept in `agentActivity` (deskStore, saved on this computer): `{ at, tool, ok }`
  per finished agent step of a chat turn or a scheduled task, the newest 300; no file or learner names.

Code: `src/services/desk/agents/dashboard.js` (pure), `src/pages/desk/agents/DeskDashboard.jsx`.

## 7d. Hand-offs, slide animations, essays (Phase 5)

- **Lesson Plan Maker → Presentation Maker and Test Maker.** A DLL/DLP that `write_document` writes
  returns its lesson (`data.lesson`: title, learning area, grade, competencies without codes,
  objectives; `agents/lessonHandoff.js`), and the reply names the next steps. In one request
  ("a DLL, then slides and a test") `make_slides` / `make_test` depend on that task and take the
  lesson from it; later, `lessonPath` = the lesson plan file (the DLL's "Learning
  Competencies/Objectives" row, or the lines under "Objectives"). The slides start with the
  objectives and follow the lesson's parts; the test's items are tagged with the lesson's
  competencies (not a re-test), so the learner log follows the lesson's own skills.
- **Slide animations** (`generators/slideMotion.js`): `animation` "fade" (default: each slide fades
  in), "bullets" (also each bullet fades in on a click) or "none". Plain PresentationML transitions
  and timing, added to the deck pptxgenjs writes.
- **Essays** (`check_essays`, the Test Checker): one file per learner (Word, PDF, text or a photo of
  handwriting, named after the learner), a rubric (the criteria said, a rubric file, or Content 10 /
  Organization 5 / Language 5). The AI scores each criterion with a reason, on the masked text of a typed essay (a photo or scan goes as an image, as photos of answer sheets do); code
  keeps each score within its points (halves allowed) and adds the totals. An Excel sheet of
  SUGGESTED scores, reasons and feedback; nothing is recorded.

## 7. Phases

| Phase | What | Status |
|---|---|---|
| 1 | Team roster (who owns which tool), agent badge in the chat steps, skill tags on tests, learner log (pure code) | **Built** |
| 2 | The loop: Test Checker → Test Encoder → Intervention Teacher. Recording a test writes the learner log; skills in the test report; the Intervention Teacher's `plan_intervention`; the Test Maker's re-test on chosen skills for chosen learners | **Built** |
| 3 | the Doc Processing Head's Inbox and DepEd memo → calendar | **Built** |
| 4 | Dashboard | **Built** |
| 5 | Lesson Plan Maker → Presentation Maker → Test Maker hand-offs; slide animations; essay rubric checking | **Built** |
| 6 | Click a robot, set its rules (info sources, rules, save folder); class/week folders; Test Maker parts. See docs/AGENT_RULES_PLAN.md | **Built** |

Every phase ends with the review gate (reviewer agent loop until clean).

## Straight workflow (since 1.33.0)

The Wiring Board and routines were removed (the code is parked on the `park/wiring-board` branch).
KaturoBot Automation is one straight workflow: the teacher asks the Doc Processing Head in the chat
(with files) → the robots the request needs work one after another, drawn live in the chat →
each robot saves in its own folder in the KaTuro folder, named after its work: Documents,
Lesson Plans, Slides, Tests, Checked Papers, Score Sheets, Intervention Plans (one folder per class
inside). Work from older versions (Lessons/<robot>, Records/<robot>, Lessons/Tests, Interventions)
is moved in on start, never overwritten. Scheduled tasks stay. Since 1.35 these are the numbered
folders 1 to 7 (docs/NUMBERED_WORKFLOW_PLAN.md, `src/services/desk/katuroFolders.js`).
