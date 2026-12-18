/**
 * The numbered folders (KaTuroDesk 1.35): where older paths are now, and everything saved with an
 * older path following the files (settings, Explorer pins, the file index, tests' own files).
 * The moves on disk are tested in tests/defaultFolders.server.test.js.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { newPathOf, isUnder, MOVES, NUMBERED_FOLDERS, TEMPLATES_DIR, SCORES_DIR } from './katuroFolders.js';
import { movedPaths } from './remapPaths.js';
import { setFolderMoves, movedPathOf, oldPathOf, parseMoveLog } from './folderMoves.js';
import { useDeskStore, FOLDERS_LAYOUT } from '../../store/deskStore';
import { loadHomePins, loadPins, savePins } from '../../pages/desk/explorerPins';
import { createFileIndex, createMemoryStorage } from './index/fileIndex.js';
import { readDocument } from './readers/index.js';
import { parseQuiz, newQuiz } from './bubble/quiz.js';
import { parseCheck, listTests } from './bubble/tests.js';
import { PAPERS_FOLDER } from '../link/phoneTests.js';
import { SCORE_SHEET_TEMPLATE } from './generators/scoreSheet.js';
import { scoreSheetPathFor } from './records/scoreSheets.js';
import { rulesBrief, isScoreSheetTemplate } from './agents/agentRules.js';
import { attendancePathFor, isAttendanceFile } from './records/attendance.js';
import { logPathFor } from './agents/learnerLog.js';
import { agentById } from './agents/roster.js';

describe('where an older path is now', () => {
  it('every older folder has its numbered place; the more exact place wins', () => {
    expect(newPathOf('Lessons/Week 1/Cells.pptx')).toBe('1. Learning Materials/Learning Materials/Week 1/Cells.pptx');
    expect(newPathOf('Inbox/Memo 12.pdf')).toBe('1. Learning Materials/Memo 12.pdf');
    expect(newPathOf('Documents/Letter.docx')).toBe('1. Learning Materials/Learning Materials/Letter.docx');
    expect(newPathOf('Templates/School DLP.docx')).toBe('2. Lesson Plans/Lessonplan templates/School DLP.docx');
    expect(newPathOf('Records/Grade 7 - Rizal - Science.xlsx')).toBe('6. Score Sheets/Grade 7 - Rizal - Science.xlsx');
    expect(newPathOf('Records/Learner Progress/G7.json')).toBe('7. Intervention Plans/Learner Progress/G7.json');
    expect(newPathOf('Records/School Papers/IPCRF.docx')).toBe('1. Learning Materials/School Papers/IPCRF.docx');
    expect(newPathOf('Lessons/Lesson Plan Maker/Science 7/DLL.docx')).toBe('2. Lesson Plans/Science 7/DLL.docx');
    expect(newPathOf('Checked Papers/Scans/Stack.pdf')).toBe('5. Checked Papers/Scans/Stack.pdf');
    expect(newPathOf('Score Sheets/Score Sheet Template.xlsx')).toBe(SCORE_SHEET_TEMPLATE);
    expect(newPathOf('Score Sheets/Grade 10 - Dao - Science/Sheet.xlsx')).toBe('6. Score Sheets/Grade 10 - Dao - Science/Sheet.xlsx');
    expect(newPathOf('records\\Grade 7.xlsx')).toBe('6. Score Sheets/Grade 7.xlsx');
    // Not an older folder: as it was.
    for (const p of ['Seminars/Records/x.docx', 'Lessonsplan.docx', '4. Tests/G7/Quiz 1/KaTuro bubble quiz.json', '', 'KaTuro Backups/Records/x.xlsx']) expect(newPathOf(p)).toBe(p);
    // Every move lands in a numbered folder.
    for (const [, to] of MOVES) expect(NUMBERED_FOLDERS.some((f) => isUnder(to, f))).toBe(true);
  });
});

describe('the KaTuro folder\'s places', () => {
  it('class records in 6. Score Sheets, the ready template in its Class Record Template, templates in Lessonplan templates', () => {
    expect(SCORE_SHEET_TEMPLATE).toBe('6. Score Sheets/Class Record Template/Score Sheet Template.xlsx');
    expect(isScoreSheetTemplate('6. score sheets/class record template/score sheet template.xlsx')).toBe(true);
    expect(scoreSheetPathFor({ id: 'a', grade: 'Grade 10', section: 'Dao', subject: 'Science' })).toBe('6. Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet.xlsx');
    expect(attendancePathFor('6. Score Sheets/Grade 7 - Rizal - Science.xlsx')).toBe('6. Score Sheets/Attendance/Grade 7 - Rizal - Science.xlsx');
    expect(isAttendanceFile('6. Score Sheets/Attendance/Grade 7 - Rizal - Science.xlsx')).toBe(true);
    expect(isAttendanceFile('6. Score Sheets/Grade 7 - Rizal - Science.xlsx')).toBe(false);
    expect(logPathFor('Grade 7 - Rizal - Science')).toBe('7. Intervention Plans/Learner Progress/Grade 7 - Rizal - Science.json');
    expect(rulesBrief({}, {})).toContain(`"${TEMPLATES_DIR}"`);
    expect(PAPERS_FOLDER).toBe('1. Learning Materials/Learning Materials/Phone Photos/Test papers');
    expect(SCORES_DIR).toBe('6. Score Sheets');
  });

  it('the PowerPoint Maker is the Presentation Maker (same id, so its saved rules stay)', () => {
    expect(agentById('powerpoint').name.en).toBe('Presentation Maker');
    expect(agentById('powerpoint').folder).toBe('3. Slides');
  });
});

describe('saved settings follow the files', () => {
  const homeId = 'C:\\Users\\T\\Desktop\\Katuro Teaching Assistant';
  beforeEach(() => {
    useDeskStore.setState({
      foldersLayout: 0,
      agentRules: {
        'lesson-plan': { values: { template: 'Templates/School DLP.docx', objectives: 3 }, notes: 'Use Lessons/ words sparingly. Records stay private.', saved: true },
        'test-encoder': { values: { sheets: { c1: 'Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet.xlsx' } }, saved: true },
      },
      lessonSequences: { c1: { guidePath: 'Lessons/MELC Science.pdf', topics: [{ code: 'S7-1', topic: 'Cells' }] } },
      myClasses: [{ id: 'c1', subject: 'Science', grade: '7', section: 'Rizal', materialsFolder: 'Lessons' }],
      scheduledTasks: [
        { id: 't1', workspaceId: homeId, name: 'Records/Grades check', prompt: 'Check my quiz, then copy Lessons/Week 1 to Records/Week 1', attachedPaths: ['Tests/G7/Quiz 1/KaTuro bubble quiz.json'], runs: [{ at: 1, status: 'done', summary: 'Saved in Lessons/Week 1', files: ['Lesson Plans/Science 7/DLP.docx', 'Seminars/x.docx'] }] },
        { id: 't2', workspaceId: 'D:\\Other', prompt: 'Sort', attachedPaths: ['Lessons/x.docx'] },
      ],
      preparedLessons: { k1: { workspaceId: homeId, status: 'ready', note: 'Used Lessons/Cells.pdf', files: [{ path: 'Lesson Plans/Science 7/DLP.docx', name: 'Lesson Plans/DLP.docx', format: 'docx' }] } },
    });
  });
  afterEach(() => setFolderMoves(null));

  it('once: the robots\' rules, lessons, classes and the KaTuro folder\'s tasks move to the numbered folders', () => {
    expect(useDeskStore.getState().moveSavedPaths(homeId)).toBe(true);
    const s = useDeskStore.getState();
    expect(s.foldersLayout).toBe(FOLDERS_LAYOUT);
    expect(s.agentRules['lesson-plan'].values).toEqual({ template: '2. Lesson Plans/Lessonplan templates/School DLP.docx', objectives: 3 });
    expect(s.agentRules['lesson-plan'].notes).toBe('Use Lessons/ words sparingly. Records stay private.'); // words, not a path
    expect(s.agentRules['test-encoder'].values.sheets.c1).toBe('6. Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet.xlsx');
    expect(s.lessonSequences.c1).toEqual({ guidePath: '1. Learning Materials/Learning Materials/MELC Science.pdf', topics: [{ code: 'S7-1', topic: 'Cells' }] });
    expect(s.myClasses[0]).toMatchObject({ subject: 'Science', materialsFolder: '1. Learning Materials/Learning Materials' });
    expect(s.scheduledTasks[0].attachedPaths).toEqual(['4. Tests/G7/Quiz 1/KaTuro bubble quiz.json']);
    // A task's name and prompt are the teacher's words, never paths, even when they look like one.
    expect(s.scheduledTasks[0]).toMatchObject({ name: 'Records/Grades check', prompt: 'Check my quiz, then copy Lessons/Week 1 to Records/Week 1' });
    // The files its past runs made follow too (the summary is words).
    expect(s.scheduledTasks[0].runs[0]).toEqual({ at: 1, status: 'done', summary: 'Saved in Lessons/Week 1', files: ['2. Lesson Plans/Science 7/DLP.docx', 'Seminars/x.docx'] });
    expect(s.scheduledTasks[1].attachedPaths).toEqual(['Lessons/x.docx']); // another folder's task: left alone
    expect(s.preparedLessons.k1.files).toEqual([{ path: '2. Lesson Plans/Science 7/DLP.docx', name: 'Lesson Plans/DLP.docx', format: 'docx' }]);
    expect(s.preparedLessons.k1.note).toBe('Used Lessons/Cells.pdf');
  });

  it('a file that got " (2)" in the move (its name was taken) is followed by the move log, not by its older name', () => {
    setFolderMoves(parseMoveLog(JSON.stringify({ layout: 2, moves: [
      { from: 'Templates/School DLP.docx', to: '2. Lesson Plans/Lessonplan templates/School DLP (2).docx' },
      { from: 'Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet.xlsx', to: '6. Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet (2).xlsx' },
      { from: 'Tests/G7/Quiz 1', to: '4. Tests/G7/Quiz 1 (2)' },
    ] })));
    useDeskStore.getState().moveSavedPaths(homeId);
    const s = useDeskStore.getState();
    expect(s.agentRules['lesson-plan'].values.template).toBe('2. Lesson Plans/Lessonplan templates/School DLP (2).docx');
    expect(s.agentRules['test-encoder'].values.sheets.c1).toBe('6. Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet (2).xlsx');
    // Inside a folder that moved under a free name: its new name.
    expect(s.scheduledTasks[0].attachedPaths).toEqual(['4. Tests/G7/Quiz 1 (2)/KaTuro bubble quiz.json']);
    // Not in the log: the general move.
    expect(s.myClasses[0].materialsFolder).toBe('1. Learning Materials/Learning Materials');
    expect(movedPathOf('tests/g7/quiz 1/Photos/1.jpg')).toBe('4. Tests/G7/Quiz 1 (2)/Photos/1.jpg');
    expect(oldPathOf('4. Tests/G7/Quiz 1 (2)/Photos/1.jpg')).toBe('Tests/G7/Quiz 1/Photos/1.jpg');
    expect(oldPathOf('4. Tests/G7/Quiz 1/Photos/1.jpg')).toBe('');
  });

  it('runs only once, and changes nothing when nothing is in an older folder', () => {
    useDeskStore.getState().moveSavedPaths(homeId);
    const after = useDeskStore.getState();
    // A path saved later that looks old (the teacher's own "Lessons" folder made after 1.35) is left alone.
    useDeskStore.setState({ myClasses: [{ id: 'c2', materialsFolder: 'Lessons' }] });
    expect(useDeskStore.getState().moveSavedPaths(homeId)).toBe(false);
    expect(useDeskStore.getState().myClasses[0].materialsFolder).toBe('Lessons');
    expect(useDeskStore.getState().agentRules).toBe(after.agentRules);
    // Nothing to move: the same objects come back.
    const fresh = { a: { values: { template: '2. Lesson Plans/Lessonplan templates/X.docx' } }, list: ['3. Slides/S7/Cells.pptx'] };
    expect(movedPaths(fresh, newPathOf)).toBe(fresh);
    // Only the keys that hold paths: a prompt, a name or notes are never changed.
    const task = { prompt: 'Move Lessons/x.docx', name: 'Records', notes: 'Templates/', attachedPaths: ['Lessons/x.docx'] };
    expect(movedPaths(task, newPathOf)).toEqual({ ...task, attachedPaths: ['1. Learning Materials/Learning Materials/x.docx'] });
  });

  it('the KaTuro folder\'s Explorer pins follow too (saved once)', () => {
    const store = new Map();
    globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    savePins(homeId, ['Records', 'Lessons/Week 1.pptx', 'Seminars', '6. Score Sheets', 'Tests/G7/Quiz 1']);
    // Not before the move log is read.
    expect(loadHomePins(homeId)).toEqual(['Records', 'Lessons/Week 1.pptx', 'Seminars', '6. Score Sheets', 'Tests/G7/Quiz 1']);
    setFolderMoves({ layout: 2, moves: [{ from: 'Tests/G7/Quiz 1', to: '4. Tests/G7/Quiz 1 (2)' }] });
    const moved = ['6. Score Sheets', '1. Learning Materials/Learning Materials/Week 1.pptx', 'Seminars', '4. Tests/G7/Quiz 1 (2)'];
    expect(loadHomePins(homeId)).toEqual(moved);
    expect(loadPins(homeId)).toEqual(moved);
    // Once: a "Lessons" folder the teacher pins later stays as it is.
    savePins(homeId, ['Lessons', ...moved]);
    expect(loadHomePins(homeId)).toEqual(['Lessons', ...moved]);
  });
});

describe('the file index keeps what it read from a moved file', () => {
  it('a file moved into the numbered folders unchanged is not read again', async () => {
    const storage = createMemoryStorage();
    const calls = [];
    const read = async (input) => { calls.push(input.name); return readDocument(input); };
    const bytes = new TextEncoder().encode('Week 1 notes about cells.');
    const file = (path) => ({ kind: 'file', path, name: path.split('/').pop(), size: bytes.byteLength, lastModified: 1000, bytes });
    const a = createFileIndex({ storage, read });
    await a.start({ workspaceId: 'home', files: [file('Lessons/notes.txt')] });
    expect(calls).toEqual(['notes.txt']);

    const b = createFileIndex({ storage, read });
    await b.start({ workspaceId: 'home', files: [file('1. Learning Materials/Learning Materials/notes.txt')] });
    expect(calls).toEqual(['notes.txt']); // not read again
    expect(b.describe('1. Learning Materials/Learning Materials/notes.txt')).toContain('Week 1 notes');
    expect((await b.get('1. Learning Materials/Learning Materials/notes.txt')).text).toContain('cells');
    expect(await storage.get('home::Lessons/notes.txt')).toBeFalsy(); // the older entry is gone

    // Changed while it moved: read again.
    const c = createFileIndex({ storage: createMemoryStorage(), read });
    await c.start({ workspaceId: 'home', files: [file('Lessons/notes.txt')] });
    await c.start({ workspaceId: 'home', files: [{ ...file('1. Learning Materials/Learning Materials/notes.txt'), lastModified: 2000 }] });
    expect(calls).toEqual(['notes.txt', 'notes.txt', 'notes.txt']);
  });
});

describe('a test made before 1.35 still finds its class record and its checked sheets', () => {
  it('its record path and the check file\'s photos point into the numbered folders', () => {
    const old = 'Records/Grade 7 - Rizal - Science.xlsx';
    const made = newQuiz({ title: 'Quiz 1', items: 5, choices: 4, paper: 'a4', perPage: 1, learners: [{ name: 'Cruz, Ana' }], listPath: old, recordPath: old, column: 'ww1' }).quiz;
    const quiz = parseQuiz(JSON.stringify(made));
    expect(quiz.recordPath).toBe('6. Score Sheets/Grade 7 - Rizal - Science.xlsx');
    expect(quiz.listPath).toBe('6. Score Sheets/Grade 7 - Rizal - Science.xlsx');
    // A quiz outside the KaTuro folder (no class record) keeps its list where it is.
    const outside = parseQuiz(JSON.stringify(newQuiz({ title: 'Q', items: 5, choices: 4, paper: 'a4', perPage: 1, learners: [{ name: 'Cruz, Ana' }], listPath: 'Records/List.xlsx' }).quiz));
    expect(outside.listPath).toBe('Records/List.xlsx');
    const check = parseCheck(JSON.stringify({
      answerKey: ['A'],
      sheets: { 'Tests/G7/Quiz 1/Photos/1.jpg': { ok: true }, 'phone:abc:1': { ok: true } },
      decisions: { 'Lessons/Tests/G7/Quiz 1/Photos/2.jpg': { skip: true } },
    }));
    expect(Object.keys(check.sheets)).toEqual(['4. Tests/G7/Quiz 1/Photos/1.jpg', 'phone:abc:1']);
    expect(Object.keys(check.decisions)).toEqual(['4. Tests/G7/Quiz 1/Photos/2.jpg']);
    expect(check.answerKey).toEqual(['A']);
  });

  it('a check file whose test moved under a free name ("Quiz 1 (2)") points at its own photos, never at the other Quiz 1\'s', async () => {
    const text = JSON.stringify({
      answerKey: ['A'],
      sheets: { 'Tests/G7/Quiz 1/Photos/1.jpg': { ok: true }, 'phone:abc:1': { ok: true }, '4. Tests/G7/Quiz 1 (2)/Photos/3.jpg': { ok: true } },
      decisions: { 'Tests/G7/Quiz 1/Photos/2.jpg': { skip: true } },
    });
    const own = '4. Tests/G7/Quiz 1 (2)/KaTuro check.json';
    // Without the move log: by the test folder's name.
    let check = parseCheck(text, own);
    expect(Object.keys(check.sheets)).toEqual(['4. Tests/G7/Quiz 1 (2)/Photos/1.jpg', 'phone:abc:1', '4. Tests/G7/Quiz 1 (2)/Photos/3.jpg']);
    expect(Object.keys(check.decisions)).toEqual(['4. Tests/G7/Quiz 1 (2)/Photos/2.jpg']);
    // With it: by where the test folder came from.
    setFolderMoves({ layout: 2, moves: [{ from: 'Lessons/Tests/G7/Quiz 1', to: '4. Tests/G7/Quiz 1 (2)' }] });
    try {
      check = parseCheck(JSON.stringify({ sheets: { 'Lessons/Tests/G7/Quiz 1/Photos/1.jpg': { ok: true } } }), own);
      expect(Object.keys(check.sheets)).toEqual(['4. Tests/G7/Quiz 1 (2)/Photos/1.jpg']);
      // The test that kept the name keeps its own photos.
      check = parseCheck(JSON.stringify({ sheets: { 'Tests/G7/Quiz 1/Photos/1.jpg': { ok: true } } }), '4. Tests/G7/Quiz 1/KaTuro check.json');
      expect(Object.keys(check.sheets)).toEqual(['4. Tests/G7/Quiz 1/Photos/1.jpg']);
    } finally {
      setFolderMoves(null);
    }
    // The tests list reads each check file beside its test.
    const quiz = JSON.stringify(newQuiz({ title: 'Quiz 1', items: 1, choices: 4, paper: 'a4', perPage: 1, learners: [{ name: 'Cruz, Ana' }] }).quiz);
    const files = { '4. Tests/G7/Quiz 1 (2)/KaTuro bubble quiz.json': quiz, [own]: text };
    const [t] = await listTests({ paths: Object.keys(files), readText: async (p) => files[p] });
    expect(Object.keys(t.check.sheets)[0]).toBe('4. Tests/G7/Quiz 1 (2)/Photos/1.jpg');
  });
});
