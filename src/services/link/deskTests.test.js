/**
 * The phone's Tests requests on KaTuroDesk: tests, test, testKey, testRecorded (deskRequests.js)
 * and checkPhotos (deskAssistant.js: the AI reads the photos, code scores; nothing is saved).
 */
import { describe, it, expect, vi } from 'vitest';
import { Buffer } from 'node:buffer';
import jpeg from 'jpeg-js';
import { createVirtualWorkspace, readFileBytes, readDirectoryRecursively } from '../localFileSystem.js';
import { newQuiz, parseQuiz, QUIZ_FILE, CHECK_FILE } from '../desk/bubble/quiz.js';
import { buildClassRecordWorkbook } from '../desk/generators/xlsxWriters.js';
import { WEIGHT_PRESETS } from '../desk/depedGrading.js';
import { createDeskRequestHandler } from './deskRequests.js';
import { createAssistantHandler, ASSISTANT_OPS } from './deskAssistant.js';

const FOLDER = '4. Tests/Grade 7 - Rizal - Science/Mixtures Quiz';
const PATH = `${FOLDER}/${QUIZ_FILE}`;
const learners = [{ name: 'Dela Cruz, Juan P.', lrn: '136512340001' }, { name: 'Santos, Maria L.', lrn: '136512340003' }];
const photo = (shade) => new Uint8Array(jpeg.encode({ data: Buffer.alloc(16 * 16 * 4, shade), width: 16, height: 16 }, 90).data);
const text = async (ws, p) => JSON.parse(new TextDecoder().decode(await readFileBytes(ws.handle, p)));

function home() {
  const ws = createVirtualWorkspace('KaTuro');
  ws.handle.katuroHome = true;
  const quiz = newQuiz({
    title: 'Mixtures Quiz', items: 4, choices: 4, paper: 'a4', perPage: 4, learners,
    className: 'Grade 7 - Rizal - Science', recordPath: '6. Score Sheets/Grade 7 - Rizal - Science.xlsx', column: 'ww3', columnLabel: 'Written Work 3',
  }, { now: new Date('2026-11-18T08:00:00Z') }).quiz;
  ws.handle.saveVirtualFile(PATH, JSON.stringify({ ...quiz, testPaper: `${FOLDER}/Mixtures Quiz - Test.docx` }));
  return { ws, quiz };
}

describe('phone Tests requests (KaTuroDesk side)', () => {
  it('tests → the list; test → quiz, key and the Test; testKey saves the key; testRecorded marks it', async () => {
    const { ws, quiz } = home();
    const onWrote = vi.fn();
    const ask = createDeskRequestHandler({ handle: ws.handle, onWrote, now: () => Date.parse('2026-11-19T10:00:00Z') });
    let { tests } = await ask('tests');
    expect(tests).toHaveLength(1);
    expect(tests[0]).toMatchObject({ path: PATH, folder: FOLDER, title: 'Mixtures Quiz', className: 'Grade 7 - Rizal - Science', items: 4, choices: 4, learners: 2, hasKey: false, recordPath: '6. Score Sheets/Grade 7 - Rizal - Science.xlsx', column: 'ww3', columnLabel: 'Written Work 3', photos: 0, status: 'new' });

    await expect(ask('testKey', { path: PATH, key: ['A', 'B'] })).rejects.toMatchObject({ code: 'INVALID' });
    await expect(ask('testKey', { path: PATH, key: ['A', 'B', 'C', 'F'] })).rejects.toMatchObject({ code: 'INVALID', message: expect.stringMatching(/Item 4/) });
    await expect(ask('testKey', { path: '6. Score Sheets/x.json', key: [] })).rejects.toMatchObject({ code: 'INVALID' });
    expect(await ask('testKey', { path: PATH, key: ['a', 'B', 'C', 'D'] })).toEqual({ ok: true });
    expect(await text(ws, `${FOLDER}/${CHECK_FILE}`)).toEqual({ sheets: {}, decisions: {}, answerKey: ['A', 'B', 'C', 'D'], keyText: 'ABCD' });
    expect(onWrote).toHaveBeenCalledWith(`${FOLDER}/${CHECK_FILE}`);

    ws.handle.saveVirtualFile(`${FOLDER}/Photos/IMG_1.jpg`, photo(200));
    const one = await ask('test', { path: PATH });
    expect(one.quiz.setId).toBe(quiz.setId);
    expect(one.answerKey).toEqual(['A', 'B', 'C', 'D']);
    expect(one.test).toMatchObject({ hasKey: true, photos: 1, status: 'photos' });
    // The old request still answers older phones the same way.
    expect(await ask('quiz', { path: PATH })).toEqual({ quiz: one.quiz, answerKey: ['A', 'B', 'C', 'D'] });

    expect(await ask('testRecorded', { path: PATH })).toEqual({ ok: true });
    const saved = await text(ws, PATH);
    expect(saved.recordedAt).toBe('2026-11-19T10:00:00.000Z');
    expect(saved.testPaper).toBe(`${FOLDER}/Mixtures Quiz - Test.docx`); // the rest of the manifest is kept
    ({ tests } = await ask('tests'));
    expect(tests[0].status).toBe('recorded');
    await expect(ask('test', { path: `${FOLDER}/nothing/${QUIZ_FILE}` })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('sheets a phone sends after the test was recorded still go into the learner log', async () => {
    const { ws } = home();
    const ask = createDeskRequestHandler({ handle: ws.handle, now: () => Date.parse('2026-11-19T10:00:00Z') });
    await ask('testKey', { path: PATH, key: ['A', 'B', 'C', 'D'] });
    const phone = { id: 'p1', name: 'Phone' };
    await ask('testSheets', { path: PATH, sheets: { s1: { ok: true, number: 1, answers: { 1: 'A', 2: 'B', 3: 'C', 4: 'A' } } }, decisions: {} }, phone);
    await ask('testRecorded', { path: PATH });
    const LOG = '7. Intervention Plans/Learner Progress/Grade 7 - Rizal - Science.json';
    expect(Object.keys((await text(ws, LOG)).tests[0].results)).toEqual(['136512340001']);
    // The second learner's sheet reaches KaTuroDesk later.
    await ask('testSheets', { path: PATH, sheets: { s2: { ok: true, number: 2, answers: { 1: 'A', 2: 'A', 3: 'A', 4: 'D' } } }, decisions: {} }, phone);
    const log = await text(ws, LOG);
    expect(log.tests).toHaveLength(1);
    expect(log.tests[0].results).toEqual({ 136512340001: [1, 1, 1, 0], 136512340003: [1, 0, 0, 1] });
  });

  it('an Undo that empties the column takes the test out of the learner log, and later sheets do not bring it back', async () => {
    const { ws } = home();
    const record = '6. Score Sheets/Grade 7 - Rizal - Science.xlsx';
    ws.handle.saveVirtualFile(record, await buildClassRecordWorkbook({ meta: { subject: 'Science', school: 'Rizal NHS' }, weights: WEIGHT_PRESETS.scienceMath, hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] }, learners: learners.map((l, i) => ({ ...l, gender: i ? 'F' : 'M' })), withLrn: true }));
    const ask = createDeskRequestHandler({ handle: ws.handle, now: () => Date.parse('2026-11-19T10:00:00Z') });
    const phone = { id: 'p1', name: 'Phone' };
    await ask('testKey', { path: PATH, key: ['A', 'B', 'C', 'D'] });
    const sheet = { s1: { ok: true, number: 1, answers: { 1: 'A', 2: 'B', 3: 'C', 4: 'A' } } };
    await ask('testSheets', { path: PATH, sheets: sheet, decisions: {} }, phone);
    await ask('record', { id: 'r1', path: record, column: 'ww3', hps: 4, scores: [{ lrn: '136512340001', score: 3 }] }, phone);
    await ask('testRecorded', { path: PATH });
    const LOG = '7. Intervention Plans/Learner Progress/Grade 7 - Rizal - Science.json';
    expect((await text(ws, LOG)).tests).toHaveLength(1);

    await ask('undo', { id: 'r1' }, phone);
    expect((await text(ws, LOG)).tests).toEqual([]);
    expect((await text(ws, PATH)).recordedAt).toBeUndefined();
    // The phone sends its sheets again right after the undo (as TestCheck does): the test stays out.
    await ask('testSheets', { path: PATH, sheets: sheet, decisions: {} }, phone);
    expect((await text(ws, LOG)).tests).toEqual([]);
  });

  it('testCreate makes a test for a ready class (bubble sheets, manifest); what does not fit is refused', async () => {
    const { ws } = home();
    const record = '6. Score Sheets/Grade 7 - Rizal - Science.xlsx';
    ws.handle.saveVirtualFile(record, await buildClassRecordWorkbook({ meta: { subject: 'Science', school: 'Rizal NHS' }, weights: WEIGHT_PRESETS.scienceMath, hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] }, learners: learners.map((l, i) => ({ ...l, gender: i ? 'F' : 'M' })), withLrn: true }));
    const ask = createDeskRequestHandler({ handle: ws.handle, now: () => Date.parse('2026-11-30T10:00:00Z') });
    const parts = [{ type: 'match', items: 5, choices: 6 }, { type: 'tf', items: 10 }, { type: 'mc', items: 10, choices: 4 }];
    const made = await ask('testCreate', { recordPath: record, title: 'Summative Test 2', column: 'ww3', parts, paper: 'a4', perPage: 1, blanks: 2 });
    expect(made.test).toMatchObject({ title: 'Summative Test 2', className: 'Grade 7 - Rizal - Science', items: 25, learners: 2, hasKey: false, recordPath: record, column: 'ww3', parts: [{ type: 'match', items: 5, choices: 6 }, { type: 'tf', items: 10, choices: 2 }, { type: 'mc', items: 10, choices: 4 }] });
    // Named as on KaTuroDesk: one subject in this section, so no subject in the name.
    const folder = '4. Tests/Test BubbleSheets/Grade 7 Rizal - Summative Test 2';
    expect(made.test.path).toBe(`${folder}/${QUIZ_FILE}`);
    expect(parseQuiz(JSON.stringify(await text(ws, made.test.path)))).toMatchObject({ layout: 2, blanks: 2 });
    expect((await readFileBytes(ws.handle, `${folder}/Summative Test 2 - Bubble Sheets.pdf`)).length).toBeGreaterThan(1000);
    // The same title again: its own folder, the first is untouched.
    expect((await ask('testCreate', { recordPath: record, title: 'Summative Test 2', items: 10, choices: 4, paper: 'a4', perPage: 4 })).test.path).toContain('Summative Test 2 (2)/');
    // A second subject in Grade 7 Rizal: the subject is in the name.
    ws.handle.saveVirtualFile('6. Score Sheets/Grade 7 - Rizal - Math.xlsx', await buildClassRecordWorkbook({ meta: { subject: 'Math', school: 'Rizal NHS' }, weights: WEIGHT_PRESETS.scienceMath, hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] }, learners: learners.map((l, i) => ({ ...l, gender: i ? 'F' : 'M' })), withLrn: true }));
    expect((await ask('testCreate', { recordPath: record, title: 'Quiz 3', items: 10, choices: 4, paper: 'a4', perPage: 4 })).test.path).toBe(`4. Tests/Test BubbleSheets/Grade 7 Rizal - Science - Quiz 3/${QUIZ_FILE}`);
    await expect(ask('testCreate', { recordPath: record, title: '', items: 10, choices: 4 })).rejects.toMatchObject({ code: 'INVALID' });
    await expect(ask('testCreate', { recordPath: record, title: 'X', parts: [{ type: 'essay', items: 3 }] })).rejects.toMatchObject({ code: 'INVALID' });
    await expect(ask('testCreate', { recordPath: record, title: 'X', items: 10, choices: 4, column: 'ww99' })).rejects.toMatchObject({ code: 'INVALID' });
    await expect(ask('testCreate', { recordPath: '6. Score Sheets/none.xlsx', title: 'X', items: 10, choices: 4 })).rejects.toThrow();
  });

  it('testSheets keeps what the phone scanned (checked; other phones, photos and the key stay); testResults is the report', async () => {
    const { ws } = home();
    ws.handle.saveVirtualFile(`${FOLDER}/Photos/IMG_1.jpg`, photo(200));
    ws.handle.saveVirtualFile(`${FOLDER}/${CHECK_FILE}`, JSON.stringify({ answerKey: ['A', 'B', 'C', 'D'], keyText: 'ABCD', sheets: { [`${FOLDER}/Photos/IMG_1.jpg`]: { ok: true, number: 2, answers: { 1: 'A', 2: 'B', 3: 'D', 4: 'D' }, notes: {} }, 'phone:other:Scan 001': { ok: true, number: null, answers: { 1: 'A', 2: 'A', 3: 'A', 4: 'A' }, notes: {} } }, decisions: { 'phone:other:Scan 001': { skip: true } } }));
    const ask = createDeskRequestHandler({ handle: ws.handle });
    const device = { id: 'dev-1', name: 'Phone' };
    const sheets = { 'Scan 001': { ok: true, number: 1, answers: { 1: 'A', 2: 'B', 3: 'C', 4: '?' }, notes: { 4: 'two marks' } }, 'Scan 002': { ok: false, error: 'bent' }, '../x': { ok: true, number: 5000, answers: { 1: 'Z', 9: 'A', __proto__: 'A' } } };
    await ask('testSheets', { path: PATH, sheets, decisions: { 'Scan 001': { answers: { 4: 'D', 1: 'Q' }, learner: 1 }, 'Scan 009': { skip: true } } }, device);
    const saved = await text(ws, `${FOLDER}/${CHECK_FILE}`);
    expect(saved.answerKey).toEqual(['A', 'B', 'C', 'D']);
    expect(Object.keys(saved.sheets).sort()).toEqual([`${FOLDER}/Photos/IMG_1.jpg`, 'phone:dev-1:Scan 001', 'phone:dev-1:x', 'phone:other:Scan 001']);
    expect(saved.sheets['phone:dev-1:x']).toEqual({ ok: true, number: null, answers: { 1: '?', 2: '?', 3: '?', 4: '?' }, notes: {} }); // odd marks are never an answer
    expect(saved.decisions).toEqual({ 'phone:other:Scan 001': { skip: true }, 'phone:dev-1:Scan 001': { learner: 1, answers: { 4: 'D' } } });
    await ask('testSheets', { path: PATH, sheets: { 'Scan 001': sheets['Scan 001'] }, decisions: { 'Scan 001': { answers: { 4: 'D' } } } }, device); // sent again: not doubled
    // The odd sheet is settled on KaTuroDesk; the phone (which no longer has it) sends again: nothing is taken away.
    const disk = await text(ws, `${FOLDER}/${CHECK_FILE}`);
    disk.decisions['phone:dev-1:x'] = { skip: true, at: 50 };
    disk.decisions['phone:dev-1:Scan 001'] = { ...disk.decisions['phone:dev-1:Scan 001'], answers: { 4: 'D', 3: 'C' }, at: 60 };
    ws.handle.saveVirtualFile(`${FOLDER}/${CHECK_FILE}`, JSON.stringify(disk));
    await ask('testSheets', { path: PATH, sheets: { 'Scan 001': sheets['Scan 001'], 'Scan 002-zz1': { ...sheets['Scan 001'], number: 9 } }, decisions: { 'Scan 001': { answers: { 4: 'B' }, at: 40 }, 'Scan 002-zz1': { skip: true, at: 70 } } }, device);
    await ask('testSheets', { path: PATH, sheets: {}, decisions: {} }, device);
    const after = await text(ws, `${FOLDER}/${CHECK_FILE}`);
    expect(Object.keys(after.sheets).filter((id) => id.startsWith('phone:dev-1'))).toHaveLength(3);
    expect(after.decisions['phone:dev-1:x']).toEqual({ skip: true, at: 50 });
    expect(after.decisions['phone:dev-1:Scan 001']).toMatchObject({ answers: { 4: 'D', 3: 'C' }, at: 60 }); // the later one counts
    const { report, hasKey } = await ask('testResults', { path: PATH });
    expect(hasKey).toBe(true);
    expect(report).toMatchObject({ items: 4, checked: 2, open: 0, average: 3.5, percent: 88, highest: 4, lowest: 3, learners: [{ n: 1, score: 4 }, { n: 2, score: 3 }] });
    expect(report.hard[0]).toEqual({ item: 3, correct: 1, percent: 50, answer: 'C' });
    await expect(ask('testSheets', { path: PATH, sheets })).rejects.toMatchObject({ code: 'INVALID' }); // no phone
  });

  it('two writers of one check file never write over each other', async () => {
    const { ws } = home();
    const ask = createDeskRequestHandler({ handle: ws.handle });
    const one = (n) => ({ [`Scan 00${n}`]: { ok: true, number: n, answers: { 1: 'A', 2: 'B', 3: 'C', 4: 'D' }, notes: {} } });
    await Promise.all([1, 2].map((n) => ask('testSheets', { path: PATH, sheets: one(n) }, { id: `p${n}` })).concat(ask('testKey', { path: PATH, key: ['A', 'B', 'C', 'D'] })));
    const saved = await text(ws, `${FOLDER}/${CHECK_FILE}`);
    expect(Object.keys(saved.sheets)).toHaveLength(2);
    expect(saved.answerKey).toEqual(['A', 'B', 'C', 'D']);
    await expect(ask('testCreate', { recordPath: '6. Score Sheets/x.xlsx', title: 'X', paper: 'toString' })).rejects.toThrow();
  });

  it('checkPhotos reads the photos with the AI against the key and the learners; nothing is saved', async () => {
    const { ws } = home();
    ws.handle.saveVirtualFile(`${FOLDER}/${CHECK_FILE}`, JSON.stringify({ answerKey: ['A', 'B', 'C', 'D'], sheets: {}, decisions: {} }));
    const imgs = { [`${FOLDER}/Photos/IMG_1.jpg`]: photo(250), [`${FOLDER}/Photos/IMG_2.jpg`]: photo(150), [`${FOLDER}/Photos/IMG_3.jpg`]: photo(90) };
    for (const [p, b] of Object.entries(imgs)) ws.handle.saveVirtualFile(p, b);
    const reads = {
      [`${FOLDER}/Photos/IMG_1.jpg`]: { name: 'Juan Dela Cruz', answers: { 1: 'A', 2: 'B', 3: 'C', 4: 'D' } },
      [`${FOLDER}/Photos/IMG_2.jpg`]: { name: 'Pedro Penduko', answers: { 1: 'A', 2: '?', 3: 'D', 4: 'D' } },
    };
    const seenPrompts = [];
    const llm = vi.fn(async (opts) => {
      seenPrompts.push(`${opts.system}\n${opts.prompt}`);
      const parts = JSON.stringify(opts.parts);
      const hit = Object.keys(reads).find((p) => parts.includes(Buffer.from(imgs[p]).toString('base64')));
      if (!hit) throw new Error('blurry');
      return reads[hit];
    });
    const before = JSON.stringify(ws.handle.getFiles());
    const assistant = createAssistantHandler({
      getState: () => ({}), calendar: {}, getAccount: () => ({ user: { uid: 'u1' } }), runTurn: vi.fn(), llm,
      getWorkspace: async () => ({ handle: ws.handle, files: await readDirectoryRecursively(ws.handle) }),
    });
    expect(ASSISTANT_OPS.has('checkPhotos')).toBe(true);
    const photos = Object.keys(imgs);
    const { rows } = await assistant('checkPhotos', { path: PATH, photos });
    expect(rows).toEqual([
      { photo: photos[0], n: 1, name: 'Dela Cruz, Juan P.', score: 4, items: 4, unclear: [] },
      { photo: photos[1], n: null, name: 'Pedro Penduko', score: 2, items: 4, unclear: [2], note: 'name not in the class list; unclear: item 2' },
      { photo: photos[2], n: null, name: null, score: null, items: 4, unclear: [], note: 'Could not be read (blurry). Retake the photo.' },
    ]);
    // No learner name goes to the AI, and nothing was written.
    expect(seenPrompts.join('\n')).not.toMatch(/Dela Cruz|Santos/);
    expect(JSON.stringify(ws.handle.getFiles())).toBe(before);
    expect(await text(ws, `${FOLDER}/${CHECK_FILE}`)).toEqual({ answerKey: ['A', 'B', 'C', 'D'], sheets: {}, decisions: {} });
  });

  it('checkPhotos refuses: not signed in, no key, photos outside the test, the AI unavailable', async () => {
    const { ws } = home();
    ws.handle.saveVirtualFile(`${FOLDER}/Photos/IMG_1.jpg`, photo(250));
    ws.handle.saveVirtualFile('1. Learning Materials/Learning Materials/elsewhere.jpg', photo(250));
    let account = { user: null };
    let llm = vi.fn();
    const assistant = createAssistantHandler({
      getState: () => ({}), calendar: {}, getAccount: () => account, runTurn: vi.fn(), llm: (o) => llm(o),
      getWorkspace: async () => ({ handle: ws.handle }),
    });
    const ok = { path: PATH, photos: [`${FOLDER}/Photos/IMG_1.jpg`] };
    await expect(assistant('checkPhotos', ok)).rejects.toMatchObject({ code: 'NOT_SIGNED_IN' });
    account = { user: { uid: 'u1' } };
    await expect(assistant('checkPhotos', ok)).rejects.toMatchObject({ code: 'NO_KEY' });
    ws.handle.saveVirtualFile(`${FOLDER}/${CHECK_FILE}`, JSON.stringify({ answerKey: ['A', 'B', 'C', 'D'] }));
    await expect(assistant('checkPhotos', { path: PATH, photos: ['1. Learning Materials/Learning Materials/elsewhere.jpg'] })).rejects.toMatchObject({ code: 'INVALID' });
    await expect(assistant('checkPhotos', { path: PATH, photos: [`${FOLDER}/Photos/../../x.jpg`] })).rejects.toMatchObject({ code: 'INVALID' });
    await expect(assistant('checkPhotos', { path: PATH, photos: [`${FOLDER}/Photos/IMG_9.jpg`] })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(assistant('checkPhotos', { path: PATH, photos: [] })).rejects.toMatchObject({ code: 'INVALID' });
    llm = vi.fn(async () => { throw Object.assign(new Error("Today's limit is reached."), { dailyLimit: true }); });
    await expect(assistant('checkPhotos', ok)).rejects.toMatchObject({ code: 'DAILY_LIMIT' });
    llm = vi.fn(async () => { throw Object.assign(new Error('offline'), { code: 'AI_UNAVAILABLE' }); });
    await expect(assistant('checkPhotos', ok)).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
  });

  it('checkPhotos stops at its time limit and answers with what it read; the rest are "not read in time"', async () => {
    const { ws } = home();
    ws.handle.saveVirtualFile(`${FOLDER}/${CHECK_FILE}`, JSON.stringify({ answerKey: ['A', 'B', 'C', 'D'] }));
    const fast = photo(250);
    ws.handle.saveVirtualFile(`${FOLDER}/Photos/IMG_1.jpg`, fast);
    ws.handle.saveVirtualFile(`${FOLDER}/Photos/IMG_2.jpg`, photo(100));
    const llm = vi.fn(async (opts) => (JSON.stringify(opts.parts).includes(Buffer.from(fast).toString('base64'))
      ? { name: 'Santos, Maria', answers: { 1: 'A', 2: 'B', 3: 'C', 4: 'A' } }
      : new Promise(() => {})));
    const assistant = createAssistantHandler({
      getState: () => ({}), calendar: {}, getAccount: () => ({ user: { uid: 'u1' } }), runTurn: vi.fn(), llm, checkPhotosMs: 80,
      getWorkspace: async () => { throw new Error('the whole folder is not read'); }, getHandle: () => ws.handle,
    });
    const { rows } = await assistant('checkPhotos', { path: PATH, photos: [`${FOLDER}/Photos/IMG_1.jpg`, `${FOLDER}/Photos/IMG_2.jpg`] });
    expect(rows).toEqual([
      { photo: `${FOLDER}/Photos/IMG_1.jpg`, n: 2, name: 'Santos, Maria L.', score: 3, items: 4, unclear: [] },
      { photo: `${FOLDER}/Photos/IMG_2.jpg`, n: null, name: null, score: null, items: 4, unclear: [], note: 'Not read in time — check again' },
    ]);
  });
});

describe('the scanner (KaTuro App 3) on KaTuroDesk: book and scanResults', () => {
  it('a book has the learners and its tests with their keys; a batch lands with the test and in 5. Checked Papers, once', async () => {
    const ws = createVirtualWorkspace('KaTuro');
    ws.handle.katuroHome = true;
    const record = '6. Score Sheets/Grade 7 - Rizal - Science.xlsx';
    ws.handle.saveVirtualFile(record, await buildClassRecordWorkbook({ meta: { subject: 'Science', school: 'Rizal NHS' }, weights: WEIGHT_PRESETS.scienceMath, hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] }, learners: learners.map((l, i) => ({ ...l, gender: i ? 'F' : 'M' })), withLrn: true }));
    const onResults = vi.fn();
    const ask = createDeskRequestHandler({ handle: ws.handle, onResults, now: () => Date.parse('2026-12-19T08:00:00Z') });
    const made = await ask('testCreate', { recordPath: record, title: 'Quiz 1', column: 'ww1', items: 4, choices: 4, paper: 'a4', perPage: 4 });
    const T = made.test.path;
    // A test of another class is not in this book.
    ws.handle.saveVirtualFile(PATH.replace('Grade 7 - Rizal - Science', 'Grade 8 - Luna - Science'), JSON.stringify(newQuiz({ title: 'Other', items: 4, choices: 4, paper: 'a4', perPage: 4, learners, className: 'Grade 8 - Luna - Science' }).quiz));
    await ask('testKey', { path: T, key: ['A', 'B', 'C', 'D'] });

    const b = await ask('book', { path: record });
    expect(b.book).toMatchObject({ path: record });
    expect(b.learners.map((l) => [l.name, l.lrn])).toEqual(learners.map((l) => [l.name, l.lrn]));
    expect(b.tests.map((t) => [t.test.path, t.answerKey])).toEqual([[T, ['A', 'B', 'C', 'D']]]);
    await expect(ask('book', { path: '6. Score Sheets/none.xlsx' })).rejects.toThrow();

    const phone = { id: 'p1', name: 'Phone' };
    const batch = {
      path: T, uploadId: 'batch-00001', scannedAt: '2026-12-19T07:00:00.000Z',
      sheets: { 'Scan 001-a': { ok: true, number: 1, answers: { 1: 'A', 2: 'B', 3: 'C', 4: 'A' } } }, decisions: {},
      results: [{ n: 1, score: 3, sheet: 'Scan 001' }], absent: [{ n: 2, name: 'Santos, Maria L.', lrn: '136512340003' }], notInRecord: [], unread: 0, skipped: 0,
    };
    const first = await ask('scanResults', batch, phone);
    const folder = '5. Checked Papers/Grade 7 Rizal - Quiz 1';
    expect(first).toEqual({ ok: true, repeated: false, keyChanged: false, folder, resultsPath: `${folder}/KaTuro scan results.json` });
    const check = await text(ws, T.replace(QUIZ_FILE, CHECK_FILE));
    expect(Object.keys(check.sheets)).toEqual(['phone:p1:Scan 001-a']);
    let saved = await text(ws, first.resultsPath);
    expect(saved.test).toMatchObject({ path: T, title: 'Quiz 1', recordPath: record, column: 'ww1' });
    expect(saved.uploads).toEqual([expect.objectContaining({ uploadId: 'batch-00001', device: 'Phone', recordedAt: null, results: [{ n: 1, name: 'Dela Cruz, Juan P.', lrn: '136512340001', score: 3, sheet: 'Scan 001', photo: '' }] })]);
    expect(onResults).toHaveBeenCalledWith({ testPath: T, resultsPath: first.resultsPath, uploadId: 'batch-00001', keyChanged: false });
    expect(check.checkedFolder).toBe(folder);
    // The book now says who is checked already (Juan's sheet, Maria absent): the phone never counts them absent again.
    expect((await ask('book', { path: record })).tests[0].done).toEqual([1, 2]);

    // Sent again (the phone did not hear the answer): kept once, nothing recorded.
    expect(await ask('scanResults', batch, phone)).toMatchObject({ ok: true, repeated: true });
    saved = await text(ws, first.resultsPath);
    expect(saved.uploads).toHaveLength(1);
    expect(onResults).toHaveBeenCalledTimes(1);
    await expect(ask('scanResults', { ...batch, uploadId: 'batch-00002', results: [{ n: 7, score: 1 }] }, phone)).rejects.toMatchObject({ code: 'INVALID' });
    // An absent learner must be one of the test's learners (number, LRN and name agree).
    await expect(ask('scanResults', { ...batch, uploadId: 'batch-00003', results: [], absent: [{ n: 2, name: 'Someone Else', lrn: '999999999999' }] }, phone)).rejects.toMatchObject({ code: 'INVALID' });
  });

  it("KaTuroDesk's key is the truth: a batch scored with an older key on the phone is scored again and marked", async () => {
    const ws = createVirtualWorkspace('KaTuro');
    ws.handle.katuroHome = true;
    const record = '6. Score Sheets/Grade 7 - Rizal - Science.xlsx';
    ws.handle.saveVirtualFile(record, await buildClassRecordWorkbook({ meta: { subject: 'Science', school: 'Rizal NHS' }, weights: WEIGHT_PRESETS.scienceMath, hps: { ww: Array(10).fill(null), pt: Array(10).fill(null), qa: [null] }, learners: learners.map((l, i) => ({ ...l, gender: i ? 'F' : 'M' })), withLrn: true }));
    const ask = createDeskRequestHandler({ handle: ws.handle, now: () => Date.parse('2026-12-19T08:00:00Z') });
    const T = (await ask('testCreate', { recordPath: record, title: 'Quiz 5', column: 'ww1', items: 5, choices: 4, paper: 'a4', perPage: 4 })).test.path;
    await ask('testKey', { path: T, key: ['A', 'B', 'C', 'D', 'C'] }); // item 5 is C on KaTuroDesk
    const answers = { 1: 'A', 2: 'B', 3: 'C', 4: 'D', 5: 'B' }; // the phone's older key had item 5 = B: 5 there, 4 here
    const res = await ask('scanResults', {
      path: T, uploadId: 'batch-key-01', keyText: 'ABCDB',
      sheets: { 'Scan 001-a': { ok: true, number: 1, answers } }, decisions: {},
      results: [{ n: 1, score: 5, sheet: 'Scan 001', photo: 'Scan 001-a' }], absent: [], notInRecord: [],
    }, { id: 'p1', name: 'Phone' });
    expect(res.keyChanged).toBe(true);
    const saved = await text(ws, res.resultsPath);
    expect(saved.uploads[0]).toMatchObject({ keyChanged: true, keyText: 'ABCDB', testPath: T, results: [{ n: 1, score: 4, phoneScore: 5 }] });
  });

  it('two older tests with one name get their own folders in 5. Checked Papers, always the same', async () => {
    const ws = createVirtualWorkspace('KaTuro');
    ws.handle.katuroHome = true;
    const A = `4. Tests/Grade 7 - Rizal - Science/Quiz 1/${QUIZ_FILE}`;
    const B = `Lessons/Tests/Grade 7 - Rizal - Science/Quiz 1/${QUIZ_FILE}`;
    for (const p of [A, B]) {
      ws.handle.saveVirtualFile(p, JSON.stringify(newQuiz({ title: 'Quiz 1', items: 4, choices: 4, paper: 'a4', perPage: 4, learners, className: 'Grade 7 - Rizal - Science' }).quiz));
    }
    const ask = createDeskRequestHandler({ handle: ws.handle, now: () => Date.parse('2026-12-19T08:00:00Z') });
    const phone = { id: 'p1', name: 'Phone' };
    const send = (path, uploadId) => ask('scanResults', { path, uploadId, sheets: {}, decisions: {}, results: [{ n: 1, score: 2 }], absent: [], notInRecord: [] }, phone);
    const a = await send(A, 'batch-a-0001');
    const b = await send(B, 'batch-b-0001');
    expect(a.folder).toBe('5. Checked Papers/Grade 7 - Rizal - Science - Quiz 1');
    expect(b.folder).toBe('5. Checked Papers/Grade 7 - Rizal - Science - Quiz 1 (2)');
    expect((await send(A, 'batch-a-0002')).folder).toBe(a.folder);
    expect((await send(B, 'batch-b-0002')).folder).toBe(b.folder);
    expect((await text(ws, a.resultsPath)).uploads.map((u) => u.testPath)).toEqual([A, A]);
    expect((await text(ws, b.resultsPath)).uploads.map((u) => u.testPath)).toEqual([B, B]);
  });
});
