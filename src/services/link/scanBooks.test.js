import { describe, it, expect, beforeEach } from 'vitest';
import { newQuiz } from '../desk/bubble/quiz.js';
import { sheetCode } from '../desk/bubble/layout.js';
import {
  batchOf, bookOf, chooseBook, chosenBook, deskTooOld, keepBook, keptBooks, loadBook, matchTestByCode, newSheetId,
  queueBatch, queuedBatches, refusalText, removeBatch, retryBatch, saveScan, scanOf, scanReview, sendBatches, sentOf, unsentScans, UPDATE_DESK,
} from './scanBooks.js';

const learners = [
  { name: 'Dela Cruz, Juan P.', lrn: '136512340001' },
  { name: 'Santos, Maria L.', lrn: '136512340003' },
  { name: 'Reyes, Ana', lrn: '136512340005' },
];
const quiz = newQuiz({ title: 'Quiz 1', items: 4, choices: 4, paper: 'a4', perPage: 4, learners }, { now: new Date('2026-12-01T08:00:00Z') }).quiz;
const KEY = ['A', 'B', 'C', 'D'];
const sheet = (number, answers = { 1: 'A', 2: 'B', 3: 'C', 4: 'A' }) => ({ ok: true, number, answers, notes: {} });
const record = learners.map((l, i) => ({ ...l, sex: i === 1 ? 'F' : 'M' }));
const offline = () => Object.assign(new Error('no'), { code: 'UNREACHABLE' });

beforeEach(() => localStorage.clear());

describe('Record Books on the phone', () => {
  it('a chosen book is kept, so it opens with no Wi-Fi', async () => {
    const data = { book: { path: '6. Score Sheets/A.xlsx', name: 'Grade 7 - Rizal - Science', learnerCount: 3 }, learners: record, tests: [{ test: { path: 't/quiz.json', title: 'Quiz 1' }, quiz, answerKey: KEY }] };
    const online = { request: async (op, args) => { expect(op).toBe('book'); expect(args).toEqual({ path: '6. Score Sheets/A.xlsx' }); return data; } };
    const b = await loadBook(online, '6. Score Sheets/A.xlsx');
    expect(b.fromPhone).toBe(false);
    expect(b.tests[0].quiz.setId).toBe(quiz.setId);
    chooseBook('6. Score Sheets/A.xlsx');
    expect(chosenBook()).toBe('6. Score Sheets/A.xlsx');
    expect(keptBooks().map((x) => x.name)).toEqual(['Grade 7 - Rizal - Science']);

    const away = { request: async () => { throw offline(); } };
    const kept = await loadBook(away, '6. Score Sheets/A.xlsx');
    expect(kept.fromPhone).toBe(true);
    expect(kept.learners).toHaveLength(3);
    await expect(loadBook(away, '6. Score Sheets/B.xlsx')).rejects.toThrow(/same Wi-Fi/);
    // A refusal (a phone level) is passed on, not hidden behind the kept copy.
    const refused = { request: async () => { throw Object.assign(new Error('Allow the phone to read Score Sheets in KaTuroDesk Settings → Phones.'), { code: 'PHONE_LEVEL' }); } };
    await expect(loadBook(refused, '6. Score Sheets/A.xlsx')).rejects.toMatchObject({ code: 'PHONE_LEVEL' });
  });

  it('a book that cannot be kept (storage full) is a clear error', async () => {
    const setItem = localStorage.setItem;
    localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    try {
      const online = { request: async () => ({ book: { name: 'A' }, learners: [], tests: [] }) };
      await expect(loadBook(online, '6. Score Sheets/A.xlsx')).rejects.toMatchObject({ code: 'STORAGE_FULL', message: expect.stringMatching(/storage is full/) });
    } finally {
      localStorage.setItem = setItem;
    }
  });

  it('the sheet code finds the test in the book', () => {
    keepBook('r', { book: { name: 'R' }, learners: [], tests: [{ test: { path: 'q', title: 'Quiz 1' }, quiz, answerKey: KEY }] });
    const { tests } = bookOf('r');
    expect(matchTestByCode(sheetCode(quiz.setId, 2), tests)).toMatchObject({ test: { test: { path: 'q' } }, number: 2 });
    expect(matchTestByCode(sheetCode('ZZZZZZ', 2), tests)).toMatchObject({ unknown: true });
    expect(matchTestByCode('hello', tests)).toBeNull();
  });

  it('an older KaTuroDesk is asked to update', () => {
    expect(deskTooOld({ deskName: 'PC' })).toBe(true);
    expect(deskTooOld({ deskName: 'PC', features: { scanner: 1 } })).toBe(false);
    expect(deskTooOld(null)).toBe(false);
    expect(refusalText({ code: 'UNKNOWN_OP' })).toBe(UPDATE_DESK);
  });
});

describe('the review before sending', () => {
  it('shows unreadable sheets, a learner twice, absentees and a learner not in the record', () => {
    const sheets = {
      [newSheetId({})]: sheet(1),
      'Scan 002-b': { ok: false, error: 'alignment' },
      'Scan 003-c': sheet(1, { 1: 'A', 2: 'A', 3: 'A', 4: 'A' }),
      'Scan 004-d': sheet(2),
    };
    // Maria left the class after the test was made: her sheet is not in the record now.
    const inRecord = [record[0], record[2]];
    const r = scanReview(quiz, KEY, sheets, {}, inRecord, {});
    const kinds = r.rows.flatMap((x) => x.issues.map((i) => i.kind));
    expect(kinds).toContain('unreadable');
    expect(kinds).toContain('duplicate');
    expect(kinds).toContain('notInRecord');
    expect(r.absentees.map((a) => a.name)).toEqual(['Reyes, Ana']);
    expect(r.ready).toBe(false);
    expect(batchOf(quiz, r, sheets)).toBeNull();

    // The teacher settles each one: leave out the bad sheet and the second Juan, keep Maria's, mark Ana absent.
    const decisions = { 'Scan 002-b': { skip: true }, 'Scan 003-c': { skip: true }, 'Scan 004-d': { keep: true } };
    const settled = scanReview(quiz, KEY, sheets, decisions, inRecord, { '136512340005': true });
    expect(settled.open).toBe(0);
    expect(settled.ready).toBe(true);
    const batch = batchOf(quiz, settled, sheets);
    expect(batch.results).toEqual([expect.objectContaining({ n: 1, name: 'Dela Cruz, Juan P.', lrn: '136512340001', score: 3, sheet: 'Scan 001' })]);
    expect(batch.results[0].photo).toMatch(/^Scan 001-/);
    expect(batch.notInRecord).toEqual([{ n: 2, name: 'Santos, Maria L.', lrn: '136512340003', score: 3, sheet: 'Scan 004', photo: 'Scan 004-d' }]);
    expect(batch.absent).toEqual([{ n: 3, name: 'Reyes, Ana', lrn: '136512340005' }]);
    expect(batch.unread).toBe(1);
    expect(batch.skipped).toBe(2);
  });

  it('a second batch of the same test: learners sent before (from this phone or on KaTuroDesk) are never absent', () => {
    const three = newQuiz({ title: 'Quiz 2', items: 4, choices: 4, paper: 'a4', perPage: 4, learners: [{ name: 'Ana', lrn: '100000000001' }, { name: 'Ben', lrn: '100000000002' }, { name: 'Cy', lrn: '100000000003' }] }).quiz;
    const rec = three.learners.map(({ name, lrn }) => ({ name, lrn }));
    const first = { 'Scan 001-a': sheet(1), 'Scan 002-b': sheet(2) };
    const r1 = scanReview(three, KEY, first, {}, rec, {}, sentOf('t2'));
    expect(r1.absentees.map((a) => a.name)).toEqual(['Cy']);
    expect(r1.ready).toBe(false);
    // Ana and Ben are sent; Cy is not here today.
    const r1b = scanReview(three, KEY, first, {}, rec, { '100000000003': true }, sentOf('t2'));
    queueBatch({ path: 't2', title: 'Quiz 2', sheets: first, decisions: {}, batch: batchOf(three, r1b, first, KEY) });
    expect(sentOf('t2')).toEqual([1, 2, 3]);
    // Cy's sheet comes later, alone.
    const later = { 'Scan 001-c': sheet(3) };
    const r2 = scanReview(three, KEY, later, {}, rec, {}, sentOf('t2'));
    expect(r2.absentees).toEqual([]);
    expect(r2.alreadySent.map((l) => l.name)).toEqual(['Ana', 'Ben']);
    expect(r2.ready).toBe(true);
    const b2 = batchOf(three, r2, later, KEY);
    expect(b2.absent).toEqual([]);
    expect(b2.results.map((r) => r.name)).toEqual(['Cy']);
    expect(b2.keyText).toBe('ABCD');
    // Learners KaTuroDesk already has (the book's done) count the same.
    expect(scanReview(three, KEY, later, {}, rec, {}, [1, 2]).absentees).toEqual([]);
  });

  it('"already sent" is the outbox plus what KaTuroDesk took since the book came; a removed batch counts no more', async () => {
    const three = newQuiz({ title: 'Quiz 3', items: 4, choices: 4, paper: 'a4', perPage: 4, learners: [{ name: 'Ana', lrn: '100000000001' }, { name: 'Ben', lrn: '100000000002' }, { name: 'Cy', lrn: '100000000003' }] }).quiz;
    const rec = three.learners.map(({ name, lrn }) => ({ name, lrn }));
    const first = { 'Scan 001-a': sheet(1), 'Scan 002-b': sheet(2) };
    const r1 = scanReview(three, KEY, first, {}, rec, { '100000000003': true }, sentOf('t3'));
    const item = queueBatch({ path: 't3', title: 'Quiz 3', sheets: first, decisions: {}, batch: batchOf(three, r1, first, KEY) });
    expect(sentOf('t3')).toEqual([1, 2, 3]);
    // Refused, then removed by the teacher: Ana, Ben and Cy count again.
    removeBatch(item.uploadId);
    expect(sentOf('t3')).toEqual([]);
    expect(scanReview(three, KEY, {}, {}, rec, {}, sentOf('t3')).absentees.map((a) => a.name)).toEqual(['Ana', 'Ben', 'Cy']);

    // Sent again and taken by KaTuroDesk: still already sent (not in the outbox any more).
    queueBatch({ path: 't3', title: 'Quiz 3', sheets: first, decisions: {}, batch: batchOf(three, r1, first, KEY) });
    let t = 5000;
    await sendBatches({ request: async () => ({ ok: true }) }, { now: () => t });
    expect(queuedBatches()).toEqual([]);
    expect(sentOf('t3')).toEqual([1, 2, 3]);
    // A fresh book: KaTuroDesk's done has them now; the phone's own list for the test is cleared.
    t = 9000;
    const data = { book: { name: 'R' }, learners: rec, tests: [{ test: { path: 't3', title: 'Quiz 3' }, quiz: three, answerKey: KEY, done: [1, 2, 3] }] };
    const b = await loadBook({ request: async () => data }, 'r', () => t);
    expect(sentOf('t3')).toEqual([]);
    const later = { 'Scan 001-c': sheet(3) };
    expect(scanReview(three, KEY, later, {}, rec, {}, [...sentOf('t3'), ...b.tests[0].done]).absentees).toEqual([]);
  });

  it('what KaTuroDesk took stays small', async () => {
    const one = { 'Scan 001-a': sheet(1) };
    for (let i = 0; i < 130; i += 1) {
      queueBatch({ path: 'big', title: 'Big', sheets: one, decisions: {}, batch: { results: [{ n: 1, score: 1 }], absent: [], notInRecord: [] } });
      await sendBatches({ request: async () => ({ ok: true }) });
    }
    expect(JSON.parse(localStorage.getItem('katuro-phone-accepted-v1')).big.length).toBeLessThanOrEqual(100);
  });

  it('a book from the phone (not downloaded this time): learners with no sheet need not be marked', () => {
    const sheets = { 'Scan 001-a': sheet(1) };
    const strict = scanReview(quiz, KEY, sheets, {}, record, {});
    expect(strict.ready).toBe(false);
    const loose = scanReview(quiz, KEY, sheets, {}, record, {}, [], { absentOptional: true });
    expect(loose.ready).toBe(true);
    expect(loose.absentees).toHaveLength(2);
    expect(batchOf(quiz, loose, sheets, KEY).absent).toEqual([]); // not marked: not sent as absent
  });

  it('an LRN corrected in the class record since: the learner is found by name', () => {
    const rec = [{ name: 'Dela Cruz, Juan P.', lrn: '136512349999' }, { name: 'Santos, Maria L.', lrn: '136512340003' }, { name: 'Reyes, Ana', lrn: '136512340005' }];
    const sheets = { 'Scan 001-a': sheet(1) };
    const r = scanReview(quiz, KEY, sheets, {}, rec, { '136512340003': true, '136512340005': true });
    expect(r.notInRecord).toEqual([]);
    expect(r.absentees.map((a) => a.name)).toEqual(['Santos, Maria L.', 'Reyes, Ana']);
    expect(batchOf(quiz, r, sheets, KEY).absent.map((a) => a.n)).toEqual([2, 3]);
  });

  it('scans are kept at every sheet', () => {
    saveScan('q', { sheets: { 'Scan 001-a': sheet(1) } });
    expect(scanOf('q').sheets['Scan 001-a'].number).toBe(1);
    expect(unsentScans()).toBe(1);
    expect(newSheetId(scanOf('q').sheets)).toMatch(/^Scan 002-/);
  });
});

describe('the results queue', () => {
  const settledBatch = () => {
    const sheets = { 'Scan 001-a': sheet(1) };
    const review = scanReview(quiz, KEY, sheets, {}, [], {});
    return { sheets, batch: batchOf(quiz, review, sheets) };
  };

  it('a batch keeps its id; a failed try sends the same id again', async () => {
    const { sheets, batch } = settledBatch();
    saveScan('q', { sheets });
    const item = queueBatch({ path: 'q', title: 'Quiz 1', sheets, decisions: {}, batch });
    expect(item.uploadId).toMatch(/^[A-Za-z0-9_-]{8,80}$/);
    expect(scanOf('q')).toBeNull(); // in the batch now

    const seen = [];
    let up = false;
    const client = { request: async (op, args) => { seen.push(args.uploadId); if (!up) throw offline(); return { ok: true, repeated: seen.length > 2 }; } };
    expect(await sendBatches(client)).toMatchObject({ unreachable: true, sent: [] });
    expect(queuedBatches()).toHaveLength(1);
    up = true;
    const r = await sendBatches(client);
    expect(r.sent).toHaveLength(1);
    expect(seen).toEqual([item.uploadId, item.uploadId]);
    expect(queuedBatches()).toEqual([]);
  });

  it('a refused batch stays with its reason; one sender at a time', async () => {
    const { sheets, batch } = settledBatch();
    queueBatch({ path: 'q', title: 'Quiz 1', sheets, decisions: {}, batch });
    let calls = 0;
    const client = {
      request: async (op) => {
        expect(op).toBe('scanResults');
        calls += 1;
        await new Promise((r) => setTimeout(r, 10));
        throw Object.assign(new Error('Allow the phone to add to Checked Papers in KaTuroDesk Settings → Phones.'), { code: 'PHONE_LEVEL' });
      },
    };
    let t = 1000;
    const now = () => t;
    const [a, b] = await Promise.all([sendBatches(client, { now }), sendBatches(client, { now })]);
    expect(a).toBe(b);
    expect(calls).toBe(1);
    const item = queuedBatches()[0];
    expect(item).toMatchObject({ code: 'PHONE_LEVEL', error: expect.stringMatching(/Settings → Phones/), tries: 1, retryAt: 1000 + 2 * 60 * 1000 });
    // Not tried again every 30 s: it waits, longer each time.
    t += 30 * 1000;
    await sendBatches(client, { now });
    expect(calls).toBe(1);
    t += 2 * 60 * 1000;
    await sendBatches(client, { now });
    expect(calls).toBe(2);
    expect(queuedBatches()[0]).toMatchObject({ tries: 2, retryAt: t + 4 * 60 * 1000 });
    // "Try again now", then "Remove this batch".
    retryBatch(item.uploadId);
    await sendBatches(client, { now });
    expect(calls).toBe(3);
    removeBatch(item.uploadId);
    expect(queuedBatches()).toEqual([]);
  });
});
