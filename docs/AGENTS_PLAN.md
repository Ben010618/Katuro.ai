# KaTuroDesk Agents — the teacher's admin team (Plan)

Status: **plan, Phases 1 and 2 built.** Written 2026-12-10 from the teacher's workflow diagram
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
| How the agents appear | **Seven named characters**, each with a name, a color and an icon |
| Who needs intervention | A learner **below 75% mastery on a skill** (at least 2 items on that skill) |
| Google Classroom / Moodle | **Left out.** It would send learner data over the internet (same-Wi-Fi-only and Data Privacy rules). Files can still be exported and uploaded by hand. |
| Where the Doc Processing Head sits | **The front door**: it receives files first and sends them to the right agent (in the diagram it came after the Encoder) |

## 3. The team

Names are a first draft; the teacher can rename them.

| # | Agent | Job | Owns (existing tools) | New work |
|---|---|---|---|---|
| 6 | **Doray** — Doc Processing Head | Reads every incoming file, knows what it is, sends it on; all paperwork | understand_file, scan_to_editable, extract_table, transfer_data, compare_files, edit_file, track_changes, translate_document, deped_format_docx, place_signature, fill_pdf_form, fill_word_form, fill_template, copy_per_learner, submission_pack, convert_to_pdf, PDF tools, hide_learner_details, organize_folder, make_spreadsheet, create_folder | Inbox folder + sorting; DepEd memo → calendar deadlines (Ask me first) |
| 1 | **Dina** — Lesson Plan (DLL) | Weekly DLL / DLP aligned with MATATAG | write_document, revise_document, use_template | Plan "what comes next" from the schedule and last week's DLL; hand objectives to Pao and Tess |
| 2 | **Pao** — PowerPoint | Slides from the DLL, with teacher notes | make_slides, edit_slides, slides_handout | Follow the DLL's parts; animations and transitions |
| 3 | **Tess** — Quiz / Test | Tests with TOS, Bloom's levels, bubble sheets | make_test, bubble_quiz | **Skill tag on every item** (Phase 1); take the DLL's objectives |
| 4 | **Chico** — Checker | Checks answer sheets, feedback, gaps | check_answer_sheets, analyze_scores, reading_check | Gaps by skill; feedback slip per learner; essay rubric checking |
| 5 | **Enzo** — Encoder | Scores into class records, reports | setup/check/make_class_record, encode_scores, record_quiz_scores, voice_encode_scores, check_grade_sheets, add_formula_columns, consolidate_files, fill_table_from_files, build_report_cards | Write each recorded test into the learner log |
| 7 | **Inday** — Intervention | Who needs help, remedial plan, progress | make_remedial_package, check_attendance | Needs-help list (below 75% on a skill), intervention plan, re-test on the same skill, progress tracking |
| D | **Dashboard** | Progress, analytics, what each agent did | Calendar, Routines history | New screen per class: mastery by skill, needs-help learners, agent activity, waiting approvals |

The assistant itself keeps the everyday tools: search_files, read_files, answer_from_files,
my_schedule, add_calendar_event, change_calendar_event.

## 4. How work flows

```
 Inbox ──► [Doray] ── sorts ──► Dina, Tess, Enzo, Calendar
 [Dina] ──objectives──► [Pao]
    └─────objectives──► [Tess] ──test + key + skill tags──┐
 answer sheets (phone / scans) ─────────────────► [Chico]
                                                     │ scores + gaps by skill
                                                     ▼
                                     [Enzo] ─(Ask me first)─► class record
                                                     │
                                                     ▼
                                       learner log (one per class)
                                                     │
                                [Inday] ◄────────────┴────────────► [Dashboard]
                                   │
                 remedial slips + re-test on the same skill ──► back to [Chico]
```

## 5. Rules for every agent

- An agent runs only its own tools, through the same code as a chat request: path checks,
  backups, privacy masking, records rules.
- Hand-offs use the Routines engine: one job at a time, Ask me first before a record changes
  or anything goes to the phone. Templates are cloned, never edited.
- No guessing a learner: a name that does not match stops the job and asks.
- No internet service gets learner data. The learner log stays in the teacher's folder.

## 6. Shared data

**Skill tags.** Every item of a test KaTuro makes carries the learning competency it checks
(`skills` in `KaTuro bubble quiz.json`, one per item; the answer key shows them too).

**Learner log.** `Records/Learner Progress/<class>.json`, one per class:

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

1. **Tess** makes a test; every item carries its skill.
2. **Chico** checks the sheets (Desk or phone). The report shows the class's result on each skill.
3. **Enzo** records the scores (after Apply, or the phone's Record). `markTestRecorded` then writes
   each learner's right and wrong items into the learner log (`updateProgress`); deleted photos do
   not count, and a log that cannot be written never undoes the recording. Phone sheets that reach
   KaTuroDesk after the recording update the same entry. A phone Undo that empties the column takes
   that column's tests out of the log and marks those tests not recorded, so sheets a phone sends later never bring them back.
4. **Inday** (`plan_intervention`): the learners below 75% on a skill, grouped by skill, in
   `Interventions/<class>/Intervention Plan - <class>.docx` with an activity per skill (only the
   skills go to the AI, never names), each learner's progress and a re-test line; beside it
   `KaTuro intervention plan - <class>.json` (skills and their learners).
5. **Tess** makes the re-test: `make_test` with `fromPlan: true` (the plan's skills, or the ones
   named, and just their learners), or with `skills` and `learners` (names must match the class
   record, never guessed). When it is recorded, the learner's mastery is the re-test's; a learner at
   75% or more leaves the next plan. The class's mastery adds up each learner's own latest result,
   so a re-test taken by a few learners does not stand for the whole class.

## 7. Phases

| Phase | What | Status |
|---|---|---|
| 1 | Team roster (who owns which tool), agent badge in the chat steps, skill tags on tests, learner log (pure code) | **Built** |
| 2 | The loop: Chico → Enzo → Inday. Recording a test writes the learner log; skills in the test report; Inday's `plan_intervention`; Tess's re-test on chosen skills for chosen learners | **Built** |
| 3 | Doray's Inbox and DepEd memo → calendar | Next |
| 4 | Dashboard | |
| 5 | Dina → Pao → Tess hand-offs; slide animations; essay rubric checking | |

Every phase ends with the review gate (reviewer agent loop until clean).
