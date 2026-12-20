# Numbered workflow (KaTuroDesk 1.35+) — build plan

Decided with the teacher on 2026-12-18. Each phase ends with lint, the full tests, both builds and
the phase-reviewer loop until CLEAN; then the next phase. Release after the last phase.

## The teacher's workflow (the KaTuro folder, top to bottom)

```
1. Learning Materials\      Doc Processing Head
     Competency library\     the competencies the teacher uses (curriculum guide, Budget of Work…)
     Learning Materials\     modules, books, LAS; what the Doc Processing Head makes
2. Lesson Plans\            Lesson Plan Maker (ILAW by default)
     Lessonplan templates\   division/district templates: copied, never edited, followed exactly
3. Slides\                  Presentation Maker (was PowerPoint Maker)
4. Tests\                   Test Maker
     Test Questions\         "Grade 10 Dao - Science - Quiz 1" (the paper, A4)
     Test BubbleSheets\      the same name (A4 landscape, two sheets on a page; the test's own file)
     Answer Keys\            the same name (the key and the student numbers)
     TOS\                    the same name (table of specifications)
5. Checked Papers\          Test Checker: "Grade 10 Dao - Science - Quiz 1" (made by itself)
6. Score Sheets\            Test Encoder: the classes' records
     Class Record Template\  the ready DepEd class record (copy, rename, fill in the names)
7. Intervention Plans\      Intervention Teacher (runs by itself after scores are recorded)
```

The subject is in a name only when the teacher has that section in more than one subject.

Removed: Documents, Inbox, Lessons, Records, Templates — their files are moved first, never deleted:
Lessons, Inbox → 1. Learning Materials\Learning Materials; Documents → 1. Learning Materials\Learning
Materials; Records → 6. Score Sheets; Records\Learner Progress → 7. Intervention Plans\Learner Progress;
Templates → 2. Lesson Plans\Lessonplan templates; the old output folders → their numbered folder.

## Phases

1. **Fast chat.** A greeting with stray symbols is still answered at once (no AI). The teacher's
   Gemini key gets a thinking level per job (low for the planner and chat, higher for writing a
   lesson plan or test). The planner sends only the instructions the request needs. The key's
   answer streams into the chat. Measure before and after.
2. **Numbered folders.** The layout above on the computer and the phone's folder levels; the move of
   old folders; robots' folders; PowerPoint Maker → Presentation Maker. *Built:* `src/services/desk/katuroFolders.js`
   (names, MOVES, newPathOf) mirrored in `electron/defaultFolders.cjs` (moveOldFolders); the inbox = files
   loose in 1. Learning Materials; memos and letters go to 1. Learning Materials\School Papers; phone levels of
   a numbered folder follow its older folders (the lowest), Records' for 6 and 7, and 1. Learning
   Materials\School Papers has its own level (Records', never above folder 1's). The move runs once per
   KaTuro folder: `.katuro-moves.json` in it logs every move (with the " (2)" name a clash gave) and what an
   open file kept back (retried on later starts; a folder named Lessons or Tests made later is the
   teacher's own and stays). Settings (only their path values, never a prompt or name), pins, the file
   index, tests' record paths and check files (rebased onto the test's own folder) and older phones'
   paths follow that log (`src/services/desk/folderMoves.js`), then the general moves. Files in the
   numbered folders, the inbox included, are edited in place with a backup in KaTuro Backups first; the
   templates (Lessonplan templates, Class Record Template) are copied, never edited. The records rule
   gates writing into every Excel file in 6. Score Sheets (fails closed) except the Class Record
   Template, lock files, KaTuro Outputs, attendance and the Test Encoder's older outputs. The lists of
   class records (phone Record Books, Tests, make_test) take the files right in it, ones named as a
   class record, "… Record Sheet.xlsx" and files moved in from Records (the fast path); phase 3 adds the Grade & Section /
   Learning Area cells for any other name. The move log is written as the moves
   happen; a folder left behind (open file, unreadable) is retried at its own merge level.
3. **DepEd class record.** The Class Record Template follows the DepEd class record layout (written
   work, performance tasks, quarterly assessment, weights by learning area, transmuted grade — the
   current grading order is checked first). A class's record is found by its Grade & Section and
   Learning Area cells, not its file name.
   *Built:* the current order is **DepEd Order No. 015, s. 2026** (June 4, 2026), "Revised Guidelines on
   Classroom Assessment, Grading System, and Awards and Recognition for the K to 12 Basic Education
   Program". It repeals DO 8 s.2015 and DO 36 s.2016 and takes effect in SY 2026-2027.
   - Sources (official only):
     - https://www.deped.gov.ph/2026/06/04/june-4-2026-do-015-s-2026-revised-guidelines-on-classroom-assessment-grading-system-and-awards-and-recognition-for-the-k-to-12-basic-education-program/
     - its PDF https://www.deped.gov.ph/wp-content/uploads/DO_s2026_015r.pdf (a scan, read page by page)
     - DO 009 s.2026 (the three-term school calendar)
   - What the order sets (read from the PDF):
     - There are three terms. The components are Written/Oral Works (WW), Performance Tasks (PT) and
       Examinations (EX).
     - EX = Summative Test 1 (30%) + Summative Test 2 (30%) + Term Exam (40%), combined before the EX
       weight (Annex D par. 6).
     - The Term Grade comes from the Initial Grade through the Adjusted Transmutation Table (Annex D
       Table 4, 41 rows) in SY 2026-2027. From SY 2027-2028 grading is zero-based: the Term Grade is the
       Initial Grade rounded.
     - The Final Grade is the average of the three Term Grades, rounded to a whole number.
     - The descriptors (Table 11) are: Advancing 90-100, Benchmarking 80-89, Connecting 75-79,
       Developing 65-74, Emerging 0-64.
   - Weights used (WW/PT/EX), `WEIGHT_GROUPS` in `src/services/desk/depedGrading.js`:
     - Grades 2-10 English, Filipino, Mathematics, Science, AP, GMRC/VE and Makabansa: 20/50/30.
     - Grades 4-10 EPP/TLE and MAPEH: 20/60/20 (Table 9).
     - Grade 11 (Table 10):
       - SHS Core and Academic electives: 20/50/30.
       - Arts, Sports, Health and Wellness: 20/60/20.
       - Field Exposure, Arts Apprenticeship, Creative Production and Innovation: 15/70/15 (EX is the
         Term Exam only).
       - Research, Design and Innovation: 40/60/0.
       - TechPro: 15/65/20.
       - Work Immersion: 20/80/0.
     - Grade 12 in SY 2026-2027 keeps the DO 8 s.2015 SHS weights (par. 49), in one combined
       examination: Core 25/50/25, Academic 25/45/30, Immersion 35/40/25, TVL 20/60/20.
   - Conflict noted: several third-party blogs still list DO 8 weights, or say 25/50/25 for all of
     junior high. They are not official, and the order was followed.
   - Choices:
     - **The template** (`src/services/desk/generators/classRecordTemplate.js`) is shipped as
       `electron/assets/Class Record Template.xlsx`, made by `scripts/make-class-record-template.mjs`. A test
       checks that the asset matches the generator.
     - `ensureHomeFolder` puts the template in 6. Score Sheets › Class Record Template only when it is
       missing (flag `wx`, never over a file), so a deleted template comes back at the next start. The web
       build does the same at each start (`ensureClassRecordTemplate`).
     - **Sheets:** there are three term sheets (Term 1-3), plus Summary (the Term Grades, the Final Grade
       and its descriptor) and Weights (the groups, the transmutation table and the sources).
     - **Term sheet layout:**
       - Header: Region, Division, School Name, School ID, School Year, Term, Grade & Section, Teacher,
         Learning Area, Weights for (a dropdown) and Grading (adjusted, or zero-based).
       - MALE and FEMALE rows, 40 each, with No., LRN and name.
       - Columns WW 1-10 and PT 1-10, each with its Total, PS and WS. Then ST 1, ST 2 and TE with
         their PS and WS, the Initial Grade and the Term Grade.
       - An HPS row under the headers. A score typed under a task with a blank HPS turns red
         (conditional formatting), with a note on the HPS row.
     - All values come from Excel formulas. Text typed in a score cell ("Absent") counts as 0, and a
       part with no HPS is left out of the EX average.
     - Terms 2 and 3 take the header and learners from Term 1.
     - **Current term:** the Summary's CURRENT TERM cell picks the term sheet that scores are recorded
       into (`records/currentTerm.js`). It applies to:
       - `readClassRecord`: the phone, make_test and the Test Encoder.
       - The workbook writers in `fillTemplates.js` when no sheet is named: encode_scores and
         fill_table_from_files.
       - The table chosen by transfer_data, record_quiz_scores and voice encoding (`pickTable`). The
         template's term sheets are recognised by code (`classRecordTemplateLayout`, no AI). When no table
         is found on the current term's sheet, the teacher is asked; another term's table is never used.
       - In encode_scores, a record column's name ("TE", "WW 3") is used before a column letter. A name the
         record lacks ("QA" in a DO 015 record) is asked back.
       - A copy of a template that is itself a class record clears its learners and scores (the HPS
         stays).
       - A phone recording's undo goes back to the sheet it wrote.
     - A term sheet with the record's header is read with any number of learners. With none, the
       teacher is told: "This class record has no learners yet. Type their names (and LRNs) in Term 1
       first." 
     - **Exam columns:** ST 1, ST 2 and TE are qa1-qa3. The lists show them as "Summative Test 1/2" and
       "Term Exam". A DO 015 record has no single "Quarterly Assessment", so asking for one gets a
       question back.
     - The formulas were checked in Excel 16 against the order's own sample (Annex D Table 5:
       IG 85.76 → TG 88). A small formula evaluator in `classRecordTemplate.test.js` re-checks this in
       the tests.
     - **A new class record** is a copy of the template, never the template itself. It covers
       `setup_class_record` and the Test Encoder's "Make one". The copy gets the grade and section,
       learning area, weights, the About you details and the learners filled in. The template copied is:
       1. the one chosen in Test Encoder › Your class record template;
       2. else the Class Record Template;
       3. else an older Score Sheet Template left in its folder.
     - **Telling a class record** (`src/services/desk/records/recordDetect.js`):
       - Any workbook in 6. Score Sheets counts when its Grade & Section and Learning Area cells are
         found in the first rows, together with the Written Work and Performance Task headings.
       - It is read once and cached by path, date and size.
       - This applies to the phone's Record Books, Tests, make_test and the Test Encoder's class lookup.
       - The match uses the cells' grade, section and learning area (the file name when the cells are
         blank).
       - `isClassRecordPath` stays the fast path (no read), and `mustBeReadyToRecord` still fails
         closed.
     - The older DO 8 records still work, because the DO 8 functions and readers are kept.
4. **Tests in two parts.** Test Questions (paper + table of specifications) and Test BubbleSheets
   (sheets printed with the learners' names from the class record + the answer key, together).
   *Built:*
   - **Folders.** `TEST_QUESTIONS_DIR` and `TEST_SHEETS_DIR` (`src/services/desk/katuroFolders.js`) are in
     `NUMBERED_SUB_FOLDERS` and in `electron/defaultFolders.cjs` SUB_FOLDERS, so `ensureHomeFolder` and the web
     build both make 4. Tests › Test Questions and 4. Tests › Test BubbleSheets. The phone's level for
     4. Tests covers both (levels go by folder prefix).
   - **What goes where.** make_test saves the test paper and the TOS in Test Questions/<name>. It saves the
     bubble sheets PDF, the Answer Key (Word), KaTuro bubble quiz.json, KaTuro check.json (the key) and
     Photos in Test BubbleSheets/<name>. The key stays with the sheets because the Test Checker, BubbleCheck,
     the phone (tests, test, testKey, testCreate) and Sort scans all read a test's folder from its manifest.
     When the Test Maker's rules name a week folder (testsFolder), that one folder is still used.
   - **The name** is `testName` / `testNameFor` in `bubble/quiz.js`: "Grade 10 Dao - Science - Quiz 1".
     - The subject is kept only when the class records (by their cells, `recordClassOf`) show that grade
       and section with more than one subject. Otherwise the name is "Grade 10 Dao - Quiz 1".
     - make_test and the phone's testCreate use the same rule.
     - The Bubble sheets panel (a class list, not always a record) keeps the subject.
     - `claimQuizFolder` takes a name only when it is free in both parts, so a clash gives " (2)" in both.
   - **Learners.** The sheets carry the record's learners (name, LRN and the sheet code) in the record's
     order (males, then females, as the record has them). A record with no learners yet is asked back. Blank
     sheets without names are made only when the teacher asks (make_test `blankSheets`), and names are never
     invented.
   - **Which class a test belongs to.** `classOfTestPath` reads the new names ("Test BubbleSheets/Grade 10
     Dao - Quiz 1" → the one Dao class, or the subject named when there are several) and the old
     "4. Tests/<class>/<title>" paths. BubbleCheck finds the class record from the quiz's className first.
   - **Choice: tests made before stay where they are (no move).** `listTests` finds a test by its
     KaTuro bubble quiz.json anywhere, so old and new tests are listed side by side, and the Test Checker and
     the phone keep working. Moving them would mean rewriting the paths kept inside each manifest (pdfPath,
     testPaper, answerKeyDoc), the phone's sheet keys in KaTuro check.json, and the paths phones hold. It
     would also mean splitting each folder in two. A failure halfway could orphan a key or a check file.
     Reading both places has no such risk.
5. **The phone is the scanner.** Only: pairing, PIN, Choose Record Book, scan, review. Choosing a
   Record Book downloads that class's names and its tests' keys, so scanning and checking work in
   the classroom with no Wi-Fi; the sheet's code tells the test. The review shows unread sheets,
   a learner scanned twice, absentees and a learner not in the record. Results go to
   5. Checked Papers when the phone is back on the same Wi-Fi. New phone build (USB).
   *Built:* KaTuro App 3.0.0 (`Katuro_App/package.json`, CHANGELOG v3.0.0).
   - **Phone screens.** `src/pages/phone/PhoneApp.jsx` keeps pairing (LinkScreen), the PIN, the menu
     (Settings, Updates, Change PIN, Unlink, Sign out) and the address recovery; the rest is `ScanHome.jsx`
     (Choose Record Book → Start scanning → review → Send) and `ScanReview.jsx`. The camera is the existing
     `BubbleLiveScan` (on-phone reader and checker, unchanged): it starts with no test, and the first sheet's
     code picks the test from the chosen book (`matchTestByCode`). Removed: Today, Assistant, Messages,
     Files, the camera/upload screens, Check hub, typed scores, attendance, print, test making, the intro,
     the Android share target and print plugins.
   - **Offline.** `src/services/link/scanBooks.js`: `loadBook` keeps the book (learners, tests with quiz and
     key) in the phone's storage; scans are saved at every sheet; `scanReview` adds "not in the record" and
     absentees to `reviewSheets`; `batchOf` makes the batch; `queueBatch` gives it its uploadId once.
   - **Sending.** PhoneApp tries KaTuroDesk at start, every 30 s, on return to the front and right after
     Send; `sendBatches` sends oldest first and stops at "can't reach" (same Wi-Fi only, the link's own
     addresses). A refused batch keeps its reason on screen. What the App 2 had not sent (typed scores,
     scanned sheets, files) is sent the old way first (`legacyPhone.js`); its chat, schedule and reminders
     are removed once.
   - **KaTuroDesk.** New requests `books` (the class records), `book` (one record's learners and tests with
     their keys) and `scanResults` (deskRequests.js). `scanResults` merges the sheets into the test's
     KaTuro check.json (`withPhoneSheets`, as the Test Checker expects) and keeps the batch in
     5. Checked Papers/<test name>/KaTuro scan results.json (`bubble/scanResults.js`). The same uploadId twice
     is kept once (`repeated: true`). Nothing is recorded: the phase 6 hooks are `pendingScanResults`,
     `pendingScores`, `markScanResultsRecorded` and the handler's `onResults({ testPath, resultsPath,
     uploadId })`.
   - **Levels.** linkService gates `books` (view on 6. Score Sheets), `book` (view on the record and on
     4. Tests) and `scanResults` (add on the test and on 5. Checked Papers) and answers `PHONE_LEVEL` with
     "Allow the phone to read Score Sheets in KaTuroDesk Settings → Phones" (and the like). 5. Checked Papers
     is now add by default unless the teacher set it (phoneAccess.cjs).
   - **Review round 1.**
     - A later batch of the same test never marks learners absent who were sent before. The phone keeps
       the learners it sent per test (`sentOf`), and `book` returns each test's `done` (from check.json and
       the results). The review lists them as "Already sent".
     - Every batch carries `keyText`. `scanResults` scores it again with KaTuroDesk's key (`rescoreUpload`);
       a changed score keeps `phoneScore`, and the batch is marked `keyChanged`.
     - Two tests never share a results file: "<name> (2)"… is used, and the folder is kept in the test's
       check.json (`checkedFolder`). Each batch keeps its `testPath`; `pendingByTest` groups them.
     - The ids of batches dropped from a full file stay in `seen` (up to 5000).
     - A refused batch waits 2 min, 4, 8… (at most 6 h), with "Try again now" and "Remove this batch".
       Refused App 2 items show their reason, with Remove.
     - A record learner whose LRN was corrected is found by name.
     - A Records level the teacher set is kept for 5. Checked Papers. Settings → Phones shows a one-time
       note that phones can add scanned results there.
     - A full phone storage is a clear error, and the book picker shows it.
     - Absent learners are checked against the test's learners.
   - **Review round 2.**
     - "Already sent" is worked out each time from three sources: the outbox batches of the test, the
       batches KaTuroDesk took since the book was downloaded (`katuro-phone-accepted-v1`, at most 100), and
       the book's `done`. The accepted list is cleared by a fresh book, and removing a refused batch frees
       its learners. (The round-1 sent list was never shipped and is gone.)
     - When the book is the phone's copy (not downloaded this session), learners with no sheet need not be
       marked ("No sheet yet (not marked)").
     - Phase 6 rule: an absent mark does not count for a learner with a result in any batch of the same
       test (`pendingAbsent`, `pendingByTest`).
     - Shared phone helpers live in `src/services/link/phoneStore.js` (storage, offline codes, backoff).
     - Refused App 2 items have "Try again now".
     - The Settings note shows only when that phone's level for 5. Checked Papers is add.
     - A `checkedFolder` with ".." or an empty part is ignored.
   - **Versions.** The hello carries `appVersion` (KaTuroDesk's) and `features: { scanner: 1 }`. A phone
     seeing no `scanner` feature (KaTuroDesk before 1.35) shows "Please update KaTuroDesk on your computer";
     an UNKNOWN_OP answer says the same. Older phones on a 1.35 KaTuroDesk keep their requests (classes,
     record, tests, testSheets, upload, deskAssistant…), which were left in place.
6. **Scores recorded by themselves.** The Test Encoder records checked results into the class record
   right away (default), at the teacher's set time, or after the teacher's yes — the teacher's choice
   in the robot's panel. The file is backed up first.
   *Built:* `deskRequests.js` `recordScans` (via the request handler's `record`: backup, readiness gate,
   applied-id idempotency, history for Undo), `src/services/desk/agents/scanRecorder.js` (when, notices),
   `src/pages/desk/scanRecording.js` (the desk's recorder, the phase 7 hook `onScoresRecorded`
   {testPath, recordPath, sheet, column}), tests in `src/services/link/deskScanRecord.test.js`.
   - **When.** Test Encoder rule `whenRecord`: `now` (default), `time` (a robot schedule task with
     `action: 'recordScans'`, run by the existing scheduler whatever folder is open), `ask` (a chat note
     with Record now, one per test). Only scanned scores skip the ask; the Test Checker's photo checks keep
     Review → Apply. With `time` and no recording time the teacher is told once.
   - **Where.** The record the test's scans were given before (`recordTo`), else BubbleCheck's and the
     chat's rule, `testSheetOf` (the class's chosen score sheet, else the test's own detected record);
     none → the batch waits and the teacher is told. The sheet given before (a late batch stays in its
     term), else the current term. The test's column, else the next empty WW column whose HPS is empty or
     equals the items and that no other test has (a manifest's column, or a `recordTo` in check.json or a
     results file). The column is kept as the test's own at once (check.json and the results file
     `recordTo`, its HPS written even when everyone was absent); Undo does not free it. No free column →
     the batch waits and the teacher is told.
   - **Safety.** A different score already there is a conflict (not changed, listed; the rest recorded).
     Absent → blank. Not in the record → never written, listed. Key changed → KaTuroDesk's key, mentioned.
     A record open in Excel → the batch waits ("Try again now" on the note); tried again 10 s after start
     and every 5 minutes: every waiting test with `now`, else the tests the teacher said yes to or whose
     time came (`approvedAt` on the batches, so a restart keeps it). 10 s after start the questions of
     Ask me first are posted again (chat messages are not kept). The phone link owns check.json's
     `recordTo` and `checkedFolder` (BubbleCheck's `mergeCheck` keeps the disk's). The column claims are
     listed once per recording run (the tests' own files are read again just before a claim). With `ask`
     and `time` only batches with `approvedAt` are recorded: "Record now" carries the uploadIds it asked
     about and says yes to them in the same step as recording; a recording time says yes to every waiting
     batch in that step; "Try again now" says yes to nothing new. The Undo id is `scan:` + sha256 of the test and its batch ids.
     Batches are marked recorded (`recordedAt`, `recordTo`) after the write, so a restart never records twice.
7. **Intervention Teacher runs by itself.** After scores are recorded: item analysis and the learners
   who need help (code, exact), the competencies to re-teach (from the table of specifications and
   the lesson plans), then the intervention plan and learning materials (AI) — all without waiting.
   *Built:* `src/services/desk/agents/testIntervention.js` (pure: numbers, lessons, AI request, Word specs),
   `interventionRunner.js` (I/O, debounce, never twice, versions), `src/pages/desk/interventionAuto.js`
   (KaTuroDesk: started with the phone link, the note, the activity), `scoresRecorded.js` (the event), tests
   in `interventionRunner.test.js`.
   - **Trigger.** `onScoresRecorded` from the Test Encoder: the KaTuro App's scans (phase 6) and a Test
     Checker check applied on KaTuroDesk (deskStore `applyPendingChanges`, when the KaTuro folder is open).
     One run per test 2 minutes after its last recording. Intervention Teacher rule `autoRun` (switch, on,
     optional). Only new results or a newly written AI part give a note. The fingerprint (sha256 of the key, the skills and every learner's items) is kept in
     `7. Intervention Plans/<test>/KaTuro intervention.json`: the same results never run twice, restarts too.
   - **Code part.** `depedGrading.analyzeItems` (per item), learnerLog's `withTestResult` + `classMastery` +
     `needsHelp` on this test alone (75%, at least 2 items). Weak competencies (at most 5) map to lesson plans
     in 2. Lesson Plans (not its templates) whose competency or objective, without its code, is the skill
     (`lessonHandoff.lessonFromParsed`); no match → "no lesson plan names this competency", nothing invented.
     The learner log is updated by the recording, as before.
   - **AI part.** `callDeskLLM` (the teacher's own key first, standard tier): per weak competency (sent as
     S1…S5, answered by id) strategies, a group activity and a 5-item worksheet. Sent: the test title, grade,
     subject, competencies, the class's percents, counts and lesson titles (each line at most 200
     characters), through the chat's name masker when Names protected is on (the test's and its class
     record's learners; the reply unmasked); never the learners themselves. No answer, or no competency
     answered → the analysis and plan are saved with a note (`aiPending`); tried again 10, 20, 40, 80
     minutes later (at most 12 hours apart, `tries`/`retryAt` in the state file), silently; after 5 tries the
     teacher is told once, with Try again (`force`). New results start the tries over.
   - **Lost runs.** The first time it runs by itself it saves a start-from time in the KaTuro folder
     (`.katuro-intervention-start.json`, hidden from the Explorer like the move log). A minute after each
     start, every test recorded since then whose results have no plan is done (`catchUp`; the fingerprint
     keeps it cheap; a plan whose AI part waits keeps its own time, a given-up one is left); tests from
     before it are never sent. The time is written only while `autoRun` is on, and switching it back on moves
     it to now (tests recorded while it was off are not sent in a burst). Quitting (the window's beforeunload) starts the waiting runs, best effort.
     Signing out or another account cancels them (no note goes into the next account's chat); the next
     start's catchUp does them.
   - **Output.** `7. Intervention Plans/<test name>/` (the name of 4. Tests and 5. Checked Papers; a folder
     of that name with other files → " (2)"): `- Item Analysis.xlsx`, `- Intervention Plan.docx` (profile
     header and sign-off, the e-signature placed when saved), `- Learning Materials.docx`. A re-run writes
     over its own files only while their hash is what it wrote; a file the teacher changed stays and the new
     one is saved beside it (" (2)"). The state file is written first, with the files' new hashes (and the old
     one, `was`) and `writing: true` until they are all saved, so a run that stopped halfway is done again
     over its own files.
   - **Re-test.** The plan's skills and learners are also saved as plan_intervention's
     `KaTuro intervention plan - <class>.json`: "a re-test from the intervention plan" uses the newest.
   - **Notice.** One chat note per test (learners needing help, competencies to re-teach, the files), the
     computer's notification, the Dashboard's activity (plan_intervention → Intervention Teacher).
8. **Lesson Plan Maker form.** Class (fills subject, grade, section) or Subject and Grade dropdowns,
   term and week, ILAW by default or the template in Lessonplan templates (copied, followed exactly);
   the e-signature and About you filled in. Competencies come only from the Competency library
   (read once, shown to the teacher to confirm, then picked by subject, grade and week); never invented.
   *Built:* `src/services/desk/teaching/competencyLibrary.js` (reading, the saved library, the review, picking),
   `learningAreas.js` (subjects, grades, terms and weeks as teachers write them),
   `src/services/desk/agent/lessonPlanTools.js` (`make_lesson_plan`), `src/pages/desk/agents/LessonPlanPanel.jsx`
   (the form and the review), tests beside them and in `agent/lessonPlan.e2e.test.js`.
   - **Form.** Class (My classes) fills subject, grade, section and sessions, or the dropdowns (DepEd's learning
     areas, the SHS subjects for Grades 11 and 12, "Other…"; Kindergarten to Grade 12). Term 1 to 3 or Quarter 1
     to 4, because the older guides and the K to 12 codes are by quarter; a quarter is never taken for a term. It
     shows the week's competencies before anything is made, then runs the tool in the chat.
   - **Chat.** A class and a week, with no DLL or DLP named → `make_lesson_plan` (planner rule 9lp, `rulesBrief`).
     Subject, grade, term and week must be in the teacher's own words (`missingDetails`), else KaTuro asks. A
     topic lesson plan, a DLL or DLP asked by name, and the lessons prepared from My classes work as before.
   - **Reading.** By code first: tables with a competency column (Word, Excel; the quarter, week, grade, subject
     and code columns, merged cells carried down, "Quarter 1" / "Grade 8" band rows), then paragraphs that carry
     one code. K to 12 codes tell the grade, quarter and weeks (S7MT-Ia-1; one recogniser, `extractCodes`). Word
     rows with merged columns are left out and counted. DepEd's own PDFs are read by the place of their words
     (`budgetOfWork.js`, `readDocument({ positions: true })`, guides only): the three-term Budget of Work with its
     terms, weeks and TLE strands; the GMRC and Values Education blocks; the tables of check marks (`budgetMatrix.js`:
     English, Filipino 3, where the column of a mark says the grade and term and there are no weeks); and the MATATAG
     guides whose competencies are coded or numbered (the numbers must be in order, or code does not read them). Never
     half a list without saying so: a Budget of Work with a whole term missing is not read by code, and the review
     tells which terms and weeks the file names but the list lacks (`missingFrom`), the pages that could not be opened,
     and how many could not be read clearly. Only other text goes to the AI, which copies; an item is kept when its
     whole text and its code are in the file. A scan is refused with the reason. The subject or grade of a whole list
     is corrected in one step.
   - **Privacy.** Before the AI, a file that looks like a class list or class record (a learner table, LRNs, name
     lines, plain names; `records/learnerList.js`) is refused, and so is any text that says nothing a guide says
     (competency, standard, quarter, week… or a code); names are masked by the "Names protected" setting. When the
     AI stops, the parts it copied are kept and it goes on later (`backoff.js`) or at Read again.
   - **Library.** `1. Learning Materials/Competency library/.katuro-competencies.json` (hidden from the desk's
     lists and the phone), per guide: time, size, status, competencies. A guide with the same path, time and size
     is never read again; a changed one is not used until read and confirmed again; one really gone from the
     folder leaves (only the panel looks). Confirm needs a subject and grade on every competency, and is only for
     the reading on the screen (`readId`). A damaged file is copied and the teacher told.
   - **Picking.** `pickCompetencies`: the confirmed ones of that subject, grade, term and week. No weeks in the
     guide, or none for that week → the term's list in order, the teacher chooses. Another term → asked. TLE with more
     than one strand in the week → asked. None confirmed → it stops and says which guide to add and where. No AI call is made before this.
   - **Never invented.** Code prints the competencies (ILAW rows). In a template, the cells and lines labelled
     Learning Competency, MELC, LC or Kasanayan, with every row and line that belongs to them, are code's own (`competencyPlaces.js`): the AI may only say which goes where
     with `{{COMPETENCIES}}` or `{{C1}}`; invented or old text there is replaced or cleared. With no such label the
     teacher is asked to add it, and nothing is made. Nothing else of the template is taken out: a line near the
    label that may not be an old competency stays, and the teacher is told. Any other code is removed.
   - **ILAW.** The website's layout (Intentions, Learning Experience, Assessment, Ways Forward; one column per
     session) as a KaTuroDesk document. The sign-off comes from About you; the e-signature goes above the
     teacher's own name only. The PDF rule works for ILAW; a template gives Word only.
   - **Output.** `2. Lesson Plans/Science 7/Lesson Plan - Grade 7 Rizal - Science - Term 1 Week 3.docx`: the folder
     rule of phase 4 stays (one folder per subject and grade, sections share their lessons, and the slides and the
     test look there), and the file name carries the class the way a test's name does.
   - **Tests.** `data.lesson` hands over exactly the confirmed competencies, and the file gives the same ones when
     it is read later (several in one cell are "• " lines), so a test's skills and the interventions match them.
   - **Several classes.** One library, looked up by subject + grade + term + week. Phase 9 links it to the classes.

9. **Phase 9: teachers with several subjects, grades and sections.** My classes is the one list; nothing new to set up.
   - **The week rule** (`teaching/weekPlans.js`, code only). Week 1 is the first week of the term's lessons in which the
     class meets. A holiday shortens a week, it never moves the guide. Meetings marked "Not finished" or "No class" add
     up: a full week of them holds the class back one week. "Stay on Week 3" / "Go to Week 5" sets it from that Monday on.
     A class with no schedule counts Monday to Friday less the holidays. Outside a known school calendar, or with a guide in quarters, the
     teacher says the week once. All of it is kept per class (`classPace`), and only while its subject and grade stay the same.
   - **A guide that names no weeks.** The teacher sets the weeks once for its subject, grade and term (a suggestion in the guide's
     order, never used before it is saved).
   - **This week's lesson plans** (Lesson Plan Maker, `agents/WeekPlans.jsx`, loaded when opened). One row per lesson plan:
     classes of one subject and grade with the same competencies and sessions share it; a section that is behind has
     its own. A row with something missing says what. The teacher's own lesson list (My classes) wins over the guide.
   - **TLE strands.** Asked for each class, once a term, when strands go on side by side in the guide (not when one ends in the week the next one starts); shown on the row, with
     "Change strand". A change on a shared row is for all its sections or for one of them.
   - **A file that is there already.** Ready when its record (what it was made from) has these competencies, or, with no record, when the
     row follows the guide. Else "Please check its file": it goes to no slides and no test until the teacher says it is the right one.
   - **Make all.** The assistant's own queue (`assistantEngine.startWeekPlans`): one at a time, never while the teacher's own request runs,
     Stop, paused with no internet, and nothing starts by itself. After a restart only the missing ones are offered.
     A lesson plan the teacher has is never overwritten: made again, it is a new file.
   - **In the chat.** `make_week_plans { week: "this" | "next" }`: "make the lesson plans for all my classes next week", in English
     or Filipino, needs no planner call; that exact request only: one class, a topic or another week is asked about. It starts the same queue and lists what it makes and what needs the teacher.
   - **Handed on.** Slides and tests take the lesson plan of their own class and week (the file's name carries both). All its
     competencies go to the test. With more than it has items, each week gets its turn and the ones left out are named. Several weeks
     ("weeks 1 to 4", "linggo 1 hanggang 4") take the plan of each, the reply lists the plans, and a week with none is told. The wordings it reads are in
     `teaching/requestWeeks.test.js`; when a number may be a week or a count, the reply says "I used Week 1 only", and
     every test or deck asked for by week says "Weeks covered: 1, 2 and 3." and names the attached lesson plans. A week it could not tell is said too, with the plan used. Weeks of two terms are asked about. And the interventions read the class's own lesson plans first.
     A class finds its folder by subject, not spelling. At most 30 classes: the 31st is refused with a message.
   - **Multigrade classes** (Grades 1 to 6, at most three in one class). My classes: choose the grade, then tick the others in the class;
     its grade is "Grade 5 and 6" and its folder "Science 5 and 6". One lesson plan has the competencies of every grade, each from its own
     guide and marked "(Grade 5)", in ILAW and in the teacher's template; every session has every grade. While one grade has no
     confirmed guide (or needs a choice), it is named and nothing is made. Class records and tests stay one per grade: a test of
     Grade 5 takes only the Grade 5 competencies of the plan.

## Lists with a + button (KaTuroDesk 1.36, KaTuro App 3.1)

Decided with the teacher on 2026-12-20 and 21.

- The Lesson Plan Maker and the Test Maker have a list with a + button in place of their rules. The last part is
  Run now or a date and time. One list runs at a time: tests wait for the lesson plans they are about.
- The first three robots' work is generic (subject, grade, term, week), never for a section. The template is
  followed exactly; nothing else shapes the lesson plan. The Presentation Maker goes on from it.
- A test is for one section and subject (its class record in 6. Score Sheets), on one lesson plan.
- Bubble sheets (layout 3): always A4 landscape, two on a page, with the name, the section and a 4-digit student
  number to shade. QR code KT3:<test>:<number>. The test's own file says the Excel file, the term's sheet and the
  column, so a score cannot go to another place. A number shaded that is not the printed one is asked, never guessed.
  Phones older than App 3.1 cannot read this layout.
- Student numbers come from the No. column: boys 0001 up, girls 0101 up when their numbers start again at 1.
- Class records without any LRN go by the full names. A section in the file's name wins over another one in its
  cells, and the difference is told. A record with a sheet per term and no CURRENT TERM goes by DepEd's calendar.
  A highest score typed ahead in an empty column becomes the test's number of items; with scores it never changes.
