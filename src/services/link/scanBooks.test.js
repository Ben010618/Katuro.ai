import { describe, it, expect, beforeEach } from 'vitest';
import { newQuiz } from '../desk/bubble/quiz.js';
import { sheetCode } from '../desk/bubble/layout.js';
import {
  batchOf, bookOf, chooseBook, chosenBook, deskTooOld, keepBook, keptBooks, loadBook, matchTestByCode, newSheetId,
  queueBatch, queuedBatches, refusalText, saveScan, scanOf, scanReview, sendBatches, unsentScans, UPDATE_DESK,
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
    expect(batch.results).toEqual([{ n: 1, name: 'Dela Cruz, Juan P.', lrn: '136512340001', score: 3, sheet: 'Scan 001' }]);
    expect(batch.notInRecord).toEqual([{ n: 2, name: 'Santos, Maria L.', lrn: '136512340003', score: 3, sheet: 'Scan 004' }]);
    expect(batch.absent).toEqual([{ n: 3, name: 'Reyes, Ana', lrn: '136512340005' }]);
    expect(batch.unread).toBe(1);
    expect(batch.skipped).toBe(2);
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
    const [a, b] = await Promise.all([sendBatches(client), sendBatches(client)]);
    expect(a).toBe(b);
    expect(calls).toBe(1);
    expect(queuedBatches()[0]).toMatchObject({ code: 'PHONE_LEVEL', error: expect.stringMatching(/Settings → Phones/) });
  });
});
