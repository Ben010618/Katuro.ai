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
     Test Questions\         "Grade 10 Dao - Science - Quiz 1" (paper + table of specifications)
     Test BubbleSheets\      "Grade 10 Dao - Science - Quiz 1" (printable sheets + answer key)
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
   class record, "… Record Sheet.xlsx" and files moved in from Records; phase 3's Grade & Section /
   Learning Area cells replace that naming rule for the lists. The move log is written as the moves
   happen; a folder left behind (open file, unreadable) is retried at its own merge level.
3. **DepEd class record.** The Class Record Template follows the DepEd class record layout (written
   work, performance tasks, quarterly assessment, weights by learning area, transmuted grade — the
   current grading order is checked first). A class's record is found by its Grade & Section and
   Learning Area cells, not its file name.
4. **Tests in two parts.** Test Questions (paper + table of specifications) and Test BubbleSheets
   (sheets printed with the learners' names from the class record + the answer key, together).
5. **The phone is the scanner.** Only: pairing, PIN, Choose Record Book, scan, review. Choosing a
   Record Book downloads that class's names and its tests' keys, so scanning and checking work in
   the classroom with no Wi-Fi; the sheet's code tells the test. The review shows unread sheets,
   a learner scanned twice, absentees and a learner not in the record. Results go to
   5. Checked Papers when the phone is back on the same Wi-Fi. New phone build (USB).
   TODO: the new phone build sends numbered paths; when the linked KaTuroDesk is older than 1.35 it
   shows "Please update KaTuroDesk on your computer" for those actions (the desk's hello should then
   carry its app version; today it carries only the link protocol's). An older phone with 1.35 is
   already handled (linkService maps its older paths).
6. **Scores recorded by themselves.** The Test Encoder records checked results into the class record
   right away (default), at the teacher's set time, or after the teacher's yes — the teacher's choice
   in the robot's panel. The file is backed up first.
7. **Intervention Teacher runs by itself.** After scores are recorded: item analysis and the learners
   who need help (code, exact), the competencies to re-teach (from the table of specifications and
   the lesson plans), then the intervention plan and learning materials (AI) — all without waiting.
8. **Lesson Plan Maker form.** Class (fills subject, grade, section) or Subject and Grade dropdowns,
   term and week, ILAW by default or the template in Lessonplan templates (copied, followed exactly);
   the e-signature and About you filled in. Competencies come only from the Competency library
   (read once, shown to the teacher to confirm, then picked by subject, grade and week); never invented.
