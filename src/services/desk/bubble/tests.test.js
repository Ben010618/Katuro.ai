import { describe, it, expect } from 'vitest';
import { newQuiz, quizFolder, isTestFolderPath, claimQuizFolder, writeQuizFolder, releaseQuizFolder, parseQuiz, QUIZ_FILE, CHECK_FILE, questionsFolderOf, testName, testNameFor } from './quiz';
import { listTests, testStatus, testSummary, validateKey, withKey, photosOf, classNameOf, loadTest, markTestRecorded, mergeCheck, testClassRecord, testReport, testResults, updateProgress } from './tests';
import { parseLog, needsHelp } from '../agents/learnerLog';

const learners = [{ name: 'Dela Cruz, Juan P.', lrn: '136512340001' }, { name: 'Santos, Maria L.', lrn: '136512340003' }];
const base = { title: 'Mixtures Quiz', items: 5, choices: 4, paper: 'a4', perPage: 4, learners };
const at = (iso) => ({ now: new Date(iso), random: () => 0.3 });

describe('Tests: folders, manifest, status and listing', () => {
  it('a test for a class goes in 4. Tests/Test BubbleSheets/<name> in the KaTuro folder; else the old Bubble Quizzes place', () => {
    const q = newQuiz({ ...base, className: 'Grade 7 - Rizal - Science', recordPath: '6. Score Sheets/Grade 7 - Rizal - Science.xlsx', column: 'ww3', columnLabel: 'Written Work 3' }, at('2026-11-18T08:00:00Z')).quiz;
    expect(q).toMatchObject({ className: 'Grade 7 - Rizal - Science', recordPath: '6. Score Sheets/Grade 7 - Rizal - Science.xlsx', column: 'ww3', columnLabel: 'Written Work 3' });
    expect(quizFolder(q, { home: true })).toBe('4. Tests/Test BubbleSheets/Grade 7 Rizal - Science - Mixtures Quiz');
    // The name the Test Maker chose (the subject only when the section has several) wins.
    expect(quizFolder({ ...q, testName: 'Grade 7 Rizal - Mixtures Quiz' }, { home: true })).toBe('4. Tests/Test BubbleSheets/Grade 7 Rizal - Mixtures Quiz');
    expect(questionsFolderOf('4. Tests/Test BubbleSheets/Grade 7 Rizal - Mixtures Quiz (2)')).toBe('4. Tests/Test Questions/Grade 7 Rizal - Mixtures Quiz (2)');
    expect(questionsFolderOf('4. Tests/G7/Quiz 1')).toBe('4. Tests/G7/Quiz 1');
    expect(isTestFolderPath('4. Tests/Test BubbleSheets/G/KaTuro check.json')).toBe(true);
    expect(isTestFolderPath('4. Tests/Test Questions/G/G - Test.docx')).toBe(true);
    expect(quizFolder({ ...q, section: 'G7' }, { home: false })).toBe('Bubble Quizzes/Mixtures Quiz - G7');
    // No class chosen: the old place, even in the KaTuro folder.
    const plain = newQuiz({ ...base, section: 'Rizal' }, at('2026-11-18T08:00:00Z')).quiz;
    expect(plain.className).toBeUndefined();
    expect(plain.recordPath).toBeUndefined();
    expect(quizFolder(plain, { home: true })).toBe('Bubble Quizzes/Mixtures Quiz - Rizal');
    expect(isTestFolderPath('4. Tests/G7/Q/Q - Test.docx')).toBe(true);
    expect(isTestFolderPath('4. Tests/G7/Q/Q - Test.docx')).toBe(true); // made before 1.32.0
    expect(isTestFolderPath('4. Tests/G7/Q/Key.xlsx')).toBe(true); // 1.32.0, left behind when a file was open
    expect(isTestFolderPath('Bubble Quizzes/Q/x.docx')).toBe(true);
    expect(isTestFolderPath('6. Score Sheets/Grade 7.xlsx')).toBe(false);
  });

  it('status: recorded, checked, photos in, new', () => {
    const quiz = { items: 5 };
    expect(testStatus({ quiz, check: null, photos: 0 })).toBe('new');
    expect(testStatus({ quiz, check: { sheets: {} }, photos: 2 })).toBe('photos');
    expect(testStatus({ quiz, check: { sheets: { 'a.jpg': { ok: true } } }, photos: 2 })).toBe('checked');
    expect(testStatus({ quiz: { ...quiz, recordedAt: '2026-11-19T00:00:00Z' }, check: { sheets: { 'a.jpg': {} } }, photos: 2 })).toBe('recorded');
  });

  it('lists every test (new and old places) newest first, with key, photos and class', async () => {
    const t1 = newQuiz({ ...base, className: 'Grade 7 - Rizal - Science', recordPath: '6. Score Sheets/Grade 7 - Rizal - Science.xlsx', column: 'ww1', columnLabel: 'Written Work 1' }, at('2026-11-18T08:00:00Z')).quiz;
    const old = newQuiz({ ...base, title: 'Old quiz', section: 'Rizal' }, at('2026-10-01T08:00:00Z')).quiz;
    const f1 = '4. Tests/Grade 7 - Rizal - Science/Mixtures Quiz';
    const f2 = 'Bubble Quizzes/Old quiz - Rizal';
    const t0 = newQuiz({ ...base, title: 'Quiz 2', testName: 'Grade 7 Rizal - Quiz 2', className: 'Grade 7 - Rizal - Science', recordPath: '6. Score Sheets/Grade 7 - Rizal - Science.xlsx', column: 'ww2', columnLabel: 'Written Work 2' }, at('2026-12-18T08:00:00Z')).quiz;
    const f0 = '4. Tests/Test BubbleSheets/Grade 7 Rizal - Quiz 2';
    const files = {
      [`${f1}/${QUIZ_FILE}`]: JSON.stringify(t1),
      [`${f1}/${CHECK_FILE}`]: JSON.stringify({ answerKey: ['A', 'B', 'C', 'D', 'A'] }),
      [`${f1}/Photos/IMG_1.jpg`]: 'x',
      [`${f1}/Photos/IMG_2.HEIC`]: 'x',
      [`${f1}/Photos/About this folder.txt`]: 'x',
      [`${f2}/${QUIZ_FILE}`]: JSON.stringify(old),
      [`${f2}/${CHECK_FILE}`]: JSON.stringify({ answerKey: ['A'], sheets: { [`${f2}/Photos/a.jpg`]: { ok: true } } }),
      [`${f2}/Photos/a.jpg`]: 'x',
      '1. Learning Materials/Learning Materials/Broken/KaTuro bubble quiz.json': 'not json',
      // A test made in two parts (1.35): its key and manifest in Test BubbleSheets, its paper in Test Questions.
      [`${f0}/${QUIZ_FILE}`]: JSON.stringify(t0),
      [`${f0}/${CHECK_FILE}`]: JSON.stringify({ answerKey: ['A', 'B', 'C', 'D', 'A'] }),
      '4. Tests/Test Questions/Grade 7 Rizal - Quiz 2/Quiz 2 - Test.docx': 'x',
    };
    const list = await listTests({ paths: Object.keys(files), readText: async (p) => files[p] });
    expect(list.map((x) => x.test.title)).toEqual(['Quiz 2', 'Mixtures Quiz', 'Old quiz']);
    expect(list[0].test).toMatchObject({ folder: f0, hasKey: true, className: 'Grade 7 - Rizal - Science' });
    list.shift();
    expect(list[0].test).toEqual({
      path: `${f1}/${QUIZ_FILE}`, folder: f1, title: 'Mixtures Quiz', className: 'Grade 7 - Rizal - Science', setId: t1.setId, items: 5, choices: 4,
      learners: 2, hasKey: true, recordPath: '6. Score Sheets/Grade 7 - Rizal - Science.xlsx', column: 'ww1', columnLabel: 'Written Work 1', photos: 2, status: 'photos', createdAt: '2026-11-18T08:00:00.000Z',
    });
    // An old quiz: its section is its class; a key of the wrong length is no key.
    expect(list[1].test).toMatchObject({ className: 'Rizal', hasKey: false, recordPath: null, column: null, photos: 1, status: 'checked' });
    expect(photosOf(f1, Object.keys(files))).toHaveLength(2);
    expect(classNameOf({ recordPath: '6. Score Sheets/Grade 8 - Luna - Math.xlsx' })).toBe('Grade 8 - Luna - Math');
    expect(testSummary({ path: `${f1}/${QUIZ_FILE}`, quiz: t1 }).status).toBe('new');
  });

  it('a key from the phone is checked against the test and saved with the reads kept', () => {
    const quiz = { items: 3, choices: 4 };
    expect(validateKey(quiz, ['a', 'C', ' d '])).toEqual({ key: ['A', 'C', 'D'] });
    expect(validateKey(quiz, ['A', 'B']).error).toMatch(/2 answers, but the quiz has 3/);
    expect(validateKey(quiz, ['A', 'E', 'X']).error).toMatch(/Items 2, 3 in the key are not one of A, B, C, D/);
    expect(validateKey({ items: 1, choices: 5 }, ['E'])).toEqual({ key: ['E'] });
    expect(validateKey(quiz, 'ACD').error).toMatch(/list of letters/);
    expect(withKey({ sheets: { a: 1 }, decisions: { a: { skip: true } }, answerKey: ['B'] }, ['A', 'C', 'D'])).toEqual({ sheets: { a: 1 }, decisions: { a: { skip: true } }, answerKey: ['A', 'C', 'D'], keyText: 'ACD' });
    expect(withKey(null, ['A'])).toEqual({ sheets: {}, decisions: {}, answerKey: ['A'], keyText: 'A' });
  });

  it('loadTest reads one test; markTestRecorded sets recordedAt and keeps the rest', async () => {
    const quiz = newQuiz({ ...base, className: 'G7', recordPath: '6. Score Sheets/G7.xlsx', column: 'ww1', columnLabel: 'Written Work 1' }, at('2026-11-18T08:00:00Z')).quiz;
    const files = { 'T/KaTuro bubble quiz.json': JSON.stringify({ ...quiz, testPaper: 'T/T - Test.docx' }), 'T/KaTuro check.json': JSON.stringify({ answerKey: ['A', 'B', 'C', 'D', 'A'] }) };
    const readText = async (p) => { if (!(p in files)) throw new Error('missing'); return files[p]; };
    const t = await loadTest({ path: 'T/KaTuro bubble quiz.json', readText });
    expect(t.answerKey).toEqual(['A', 'B', 'C', 'D', 'A']);
    expect(t.raw.testPaper).toBe('T/T - Test.docx');
    await expect(loadTest({ path: 'T/other.json', readText })).rejects.toMatchObject({ code: 'INVALID' });
    await expect(loadTest({ path: 'X/KaTuro bubble quiz.json', readText })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await markTestRecorded({ path: 'T/KaTuro bubble quiz.json', readText, write: async (p, text) => { files[p] = text; }, now: new Date('2026-11-19T01:00:00Z') });
    const saved = JSON.parse(files['T/KaTuro bubble quiz.json']);
    expect(saved).toMatchObject({ recordedAt: '2026-11-19T01:00:00.000Z', testPaper: 'T/T - Test.docx', setId: quiz.setId });
  });

  it("the Desk panel's save keeps what the phone saved: a newer key, photos read, decisions", () => {
    const own = { answerKey: ['A', 'B'], keyText: 'AB', sheets: { a: { ok: true } }, decisions: { a: { skip: true } } };
    // The phone saved a new key after the panel read the file: the phone's key stays.
    expect(mergeCheck(own, { answerKey: ['C', 'D'], keyText: 'CD', sheets: { b: { ok: true } }, decisions: {} }, ['A', 'B'])).toEqual({ answerKey: ['C', 'D'], keyText: 'CD', sheets: { b: { ok: true }, a: { ok: true } }, decisions: { a: { skip: true } } });
    // The panel's own new key (the disk still has the one it read) is saved.
    expect(mergeCheck({ ...own, answerKey: ['B', 'B'], keyText: 'BB' }, { answerKey: ['A', 'B'], keyText: 'AB' }, ['A', 'B']).answerKey).toEqual(['B', 'B']);
    // A key saved by the phone where the panel had none.
    expect(mergeCheck({ answerKey: null, keyText: '', sheets: {}, decisions: {} }, { answerKey: ['A'], keyText: 'A' }, null).answerKey).toEqual(['A']);
    expect(mergeCheck(own, null, null)).toBe(own);
    // The phone link's recordTo and checkedFolder on the disk win over a stale copy in the panel.
    const disk = { answerKey: ['A', 'B'], recordTo: { path: 'R.xlsx', column: 'ww2', sheet: 'Term 1' }, checkedFolder: '5. Checked Papers/Q' };
    const merged = mergeCheck({ ...own, recordTo: null, checkedFolder: 'old' }, disk, ['A', 'B']);
    expect(merged.recordTo).toEqual(disk.recordTo);
    expect(merged.checkedFolder).toBe('5. Checked Papers/Q');
    expect('recordTo' in mergeCheck(own, { answerKey: ['A', 'B'] }, ['A', 'B'])).toBe(false);
  });

  it('bubble sheets from a class record in the KaTuro folder are a Test of that class', () => {
    expect(testClassRecord('6. Score Sheets/Grade 7 - Rizal - Science.xlsx', { home: true })).toBe('6. Score Sheets/Grade 7 - Rizal - Science.xlsx');
    expect(testClassRecord('6. Score Sheets/Grade 7 - Rizal - Science.xlsx', { home: false })).toBeNull();
    expect(testClassRecord('6. Score Sheets/Attendance/Grade 7.xlsx', { home: true })).toBeNull();
    expect(testClassRecord('6. Score Sheets/KaTuro Outputs/2026-11-01/x.xlsx', { home: true })).toBeNull();
    expect(testClassRecord('Class List.xlsx', { home: true })).toBeNull();
  });

  it('two quizzes made at once never share a folder; the manifest never overwrites another', async () => {
    const disk = {};
    const exists = async (p) => p in disk;
    const write = async (p, content, mime, { overwrite = true } = {}) => {
      let path = p;
      for (let i = 2; !overwrite && path in disk; i += 1) path = p.replace(/(\.[^.]+)$/, ` (${i})$1`);
      disk[path] = content;
      return { path };
    };
    const quiz = newQuiz({ ...base, className: 'G7 - A - Sci' }, at('2026-11-18T08:00:00Z')).quiz;
    const [a, b] = await Promise.all([claimQuizFolder(quiz, { home: true, exists }), claimQuizFolder(quiz, { home: true, exists })]);
    expect([a, b]).toEqual(['4. Tests/Test BubbleSheets/Grade 7 A - Sci - Mixtures Quiz', '4. Tests/Test BubbleSheets/Grade 7 A - Sci - Mixtures Quiz (2)']);
    const made = await writeQuizFolder({ quiz, folder: a, write, extra: { testPaper: 'x.docx' }, key: ['A', 'B', 'C', 'D', 'A'] });
    expect(parseQuiz(disk[`${a}/${QUIZ_FILE}`])).toMatchObject({ pdfPath: `${a}/Mixtures Quiz - Bubble Sheets.pdf`, testPaper: 'x.docx' });
    expect(made.quiz.pdfPath).toBe(`${a}/Mixtures Quiz - Bubble Sheets.pdf`);
    expect(JSON.parse(disk[`${a}/${CHECK_FILE}`])).toMatchObject({ answerKey: ['A', 'B', 'C', 'D', 'A'], keyText: 'ABCDA' });
    expect(`${a}/Photos/About this folder.txt` in disk).toBe(true);
    // Folder a is on the disk now, b is still held: the next one is (3).
    expect(await claimQuizFolder(quiz, { home: true, exists })).toBe('4. Tests/Test BubbleSheets/Grade 7 A - Sci - Mixtures Quiz (3)');
    // Someone else wrote a manifest in b meanwhile: refused, nothing overwritten.
    disk[`${b}/${QUIZ_FILE}`] = 'theirs';
    disk[`${b}/Q - Test.docx`] = 'my paper';
    const remove = async (p) => { delete disk[p]; };
    await expect(writeQuizFolder({ quiz, folder: b, write, remove, extra: { testPaper: `${b}/Q - Test.docx` }, key: ['A'] })).rejects.toThrow(/Another quiz/);
    expect(disk[`${b}/${QUIZ_FILE}`]).toBe('theirs');
    // What this quiz had just written is taken back; no key file is left beside theirs.
    expect(Object.keys(disk).filter((p) => p.startsWith(`${b}/`))).toEqual([`${b}/${QUIZ_FILE}`]);
    releaseQuizFolder('4. Tests/Test BubbleSheets/Grade 7 A - Sci - Mixtures Quiz (3)');
  });

  it('a test name: Grade + Section - Subject - Title, the subject only when that section has several; a clash is " (2)" in both parts', async () => {
    const cls = { gradeLevel: '10', section: 'Dao', subject: 'Science' };
    expect(testName(cls, 'Quiz 1')).toBe('Grade 10 Dao - Science - Quiz 1');
    expect(testName(cls, 'Quiz 1', { withSubject: false })).toBe('Grade 10 Dao - Quiz 1');
    expect(testName(cls, 'Q: 1/2')).toBe('Grade 10 Dao - Science - Q- 1-2');
    expect(testNameFor(cls, 'Quiz 1', [cls, { gradeLevel: 'Grade 10', section: 'Molave', subject: 'Science' }])).toBe('Grade 10 Dao - Quiz 1');
    expect(testNameFor(cls, 'Quiz 1', [cls, { gradeLevel: 'Grade 10', section: 'dao', subject: 'Math' }, null])).toBe('Grade 10 Dao - Science - Quiz 1');
    // Taken in Test Questions only (its paper was kept, its sheets were deleted): both parts get " (2)".
    const quiz = newQuiz({ ...base, title: 'Two parts', testName: 'Grade 10 Dao - Two parts' }, at('2026-11-18T08:00:00Z')).quiz;
    const disk = new Set(['4. Tests/Test Questions/Grade 10 Dao - Two parts']);
    const folder = await claimQuizFolder(quiz, { home: true, exists: async (p) => disk.has(p) });
    expect(folder).toBe('4. Tests/Test BubbleSheets/Grade 10 Dao - Two parts (2)');
    expect(questionsFolderOf(folder)).toBe('4. Tests/Test Questions/Grade 10 Dao - Two parts (2)');
    releaseQuizFolder(folder);
  });

  it('a claim is let go when the disk cannot be checked', async () => {
    const quiz = newQuiz({ ...base, title: 'Claim', className: 'G8' }, at('2026-11-18T08:00:00Z')).quiz;
    await expect(claimQuizFolder(quiz, { home: true, exists: async () => { throw new Error('disk busy'); } })).rejects.toThrow('disk busy');
    expect(await claimQuizFolder(quiz, { home: true, exists: async () => false })).toBe('4. Tests/Test BubbleSheets/G8 - Claim');
    releaseQuizFolder('4. Tests/Test BubbleSheets/G8 - Claim');
  });

  it('the key file in a claimed folder is written in place', async () => {
    const disk = { '4. Tests/G9/K/KaTuro check.json': 'old key' };
    const write = async (p, content, mime, { overwrite = true } = {}) => {
      let path = p;
      for (let i = 2; !overwrite && path in disk; i += 1) path = p.replace(/(\.[^.]+)$/, ` (${i})$1`);
      disk[path] = content;
      return { path };
    };
    const quiz = newQuiz({ ...base, title: 'K', className: 'G9' }, at('2026-11-18T08:00:00Z')).quiz;
    const folder = await claimQuizFolder(quiz, { home: true, exists: async (p) => p in disk });
    await writeQuizFolder({ quiz, folder, write, key: ['B', 'B', 'B', 'B', 'B'] });
    expect(JSON.parse(disk[`${folder}/KaTuro check.json`]).keyText).toBe('BBBBB');
    expect(Object.keys(disk).some((p) => /check \(2\)/.test(p))).toBe(false);
  });
});

describe('Tests: the learner log (Test Checker → Test Encoder → Intervention Teacher)', () => {
  const quiz = { ...newQuiz({ ...base, items: 4, className: 'G7', recordPath: '6. Score Sheets/G7.xlsx', column: 'ww1', columnLabel: 'Written Work 1' }, at('2026-11-18T08:00:00Z')).quiz, skills: ['Mixtures', 'Mixtures', 'Solutions', 'Solutions'] };
  const key = ['A', 'B', 'C', 'D'];
  const sheets = {
    'phone:p1:1': { ok: true, number: 1, answers: { 1: 'A', 2: 'B', 3: 'A', 4: 'A' } }, // Juan: mixtures right, solutions wrong
    'phone:p1:2': { ok: true, number: 2, answers: { 1: 'A', 2: 'C', 3: 'C', 4: 'D' } }, // Maria: one mixture wrong
    'T/Photos/gone.jpg': { ok: true, number: 2, answers: { 1: 'A', 2: 'B', 3: 'C', 4: 'D' } }, // a photo deleted since
  };

  it('a report shows each learner\'s right and wrong items and the class\'s weakest skills', () => {
    const live = { 'phone:p1:1': sheets['phone:p1:1'], 'phone:p1:2': sheets['phone:p1:2'] };
    expect(testResults(quiz, key, live)).toEqual([
      { name: 'Dela Cruz, Juan P.', lrn: '136512340001', correct: [true, true, false, false] },
      { name: 'Santos, Maria L.', lrn: '136512340003', correct: [true, false, true, true] },
    ]);
    expect(testReport(quiz, key, live).skills).toEqual([
      { skill: 'Solutions', correct: 2, total: 4, percent: 50 },
      { skill: 'Mixtures', correct: 3, total: 4, percent: 75 },
    ]);
    expect(testReport({ ...quiz, skills: undefined }, key, live).skills).toEqual([]);
  });

  it('recording a test writes its class\'s learner log once, from the sheets that still count', async () => {
    const files = { 'T/KaTuro bubble quiz.json': JSON.stringify(quiz), 'T/KaTuro check.json': JSON.stringify({ answerKey: key, sheets, decisions: {} }) };
    const readText = async (p) => { if (!(p in files)) throw new Error('missing'); return files[p]; };
    const write = async (p, text) => { files[p] = text; };
    const res = await markTestRecorded({ path: 'T/KaTuro bubble quiz.json', readText, write, now: new Date('2026-11-19T01:00:00Z'), hasPhoto: () => false });
    expect(res.logPath).toBe('7. Intervention Plans/Learner Progress/G7.json');
    let log = parseLog(files[res.logPath]);
    expect(log.tests).toHaveLength(1);
    expect(log.tests[0]).toMatchObject({ title: 'Mixtures Quiz', date: '2026-11-19', column: 'Written Work 1', columnKey: 'ww1', skills: quiz.skills });
    expect(Object.values(log.tests[0].results)).toEqual([[1, 1, 0, 0], [1, 0, 1, 1]]); // the deleted photo does not count
    expect(needsHelp(log).map((h) => [h.name, h.skills.map((x) => x.skill)])).toEqual([['Dela Cruz, Juan P.', ['Solutions']], ['Santos, Maria L.', ['Mixtures']]]);
    // Recorded again (a fix): still one test in the log.
    await markTestRecorded({ path: 'T/KaTuro bubble quiz.json', readText, write, hasPhoto: () => false });
    log = parseLog(files[res.logPath]);
    expect(log.tests).toHaveLength(1);
  });

  it('no log without a class or a key; a log that cannot be written never undoes the recording', async () => {
    const files = { 'T/KaTuro bubble quiz.json': JSON.stringify({ ...quiz, className: undefined, recordPath: undefined, section: '' }), 'T/KaTuro check.json': JSON.stringify({ answerKey: key, sheets }) };
    const readText = async (p) => { if (!(p in files)) throw new Error('missing'); return files[p]; };
    expect(await markTestRecorded({ path: 'T/KaTuro bubble quiz.json', readText, write: async (p, t) => { files[p] = t; } })).toEqual({ logPath: null });
    files['T/KaTuro bubble quiz.json'] = JSON.stringify(quiz);
    const write = async (p, t) => { if (p.startsWith('7. Intervention Plans/')) throw new Error('disk full'); files[p] = t; };
    const warn = console.warn;
    console.warn = () => {};
    try {
      expect(await markTestRecorded({ path: 'T/KaTuro bubble quiz.json', readText, write, now: new Date('2026-11-20T00:00:00Z') })).toEqual({ logPath: null });
    } finally {
      console.warn = warn;
    }
    expect(JSON.parse(files['T/KaTuro bubble quiz.json']).recordedAt).toBe('2026-11-20T00:00:00.000Z');
  });

  it('sheets that arrive after the recording (a phone back on Wi-Fi) count too, in a long-named test folder', async () => {
    const path = '4. Tests/Grade 7 - Rizal - Science/Quarter 1 Summative Test - Mixtures and Solutions/KaTuro bubble quiz.json';
    const checkPath = path.replace('KaTuro bubble quiz.json', 'KaTuro check.json');
    const one = { 'phone:p1:1': sheets['phone:p1:1'] };
    const files = { [path]: JSON.stringify({ ...quiz, className: 'Grade 7 - Rizal - Science' }), [checkPath]: JSON.stringify({ answerKey: key, sheets: one, decisions: {} }) };
    const readText = async (p) => { if (!(p in files)) throw new Error('missing'); return files[p]; };
    const write = async (p, text) => { files[p] = text; };
    expect(await updateProgress({ path, readText, write })).toEqual({ logPath: null }); // not recorded yet
    const { logPath } = await markTestRecorded({ path, readText, write, now: new Date('2026-11-19T01:00:00Z') });
    expect(Object.keys(parseLog(files[logPath]).tests[0].results)).toHaveLength(1);
    // Maria's sheet comes in later from the phone.
    files[checkPath] = JSON.stringify({ answerKey: key, sheets: { ...one, 'phone:p1:2': sheets['phone:p1:2'] }, decisions: {} });
    await updateProgress({ path, readText, write });
    const log = parseLog(files[logPath]);
    expect(log.tests).toHaveLength(1);
    expect(Object.keys(log.tests[0].results)).toHaveLength(2);
    expect(log.tests[0].date).toBe('2026-11-19'); // the day it was recorded
  });
});
