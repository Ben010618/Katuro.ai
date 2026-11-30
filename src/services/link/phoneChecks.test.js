/** Checking kept on the phone (phoneChecks.js): nothing scanned is lost, offline checking, what is sent later. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newQuiz } from '../desk/bubble/quiz.js';
import { queueRecording } from './scoreEntry.js';
import { CHECK_DATA_KEYS, checkOf, checkStats, checkedTests, copyOf, dropCheck, hasCopies, keepCopy, keyInUse, newSheetId, refreshCopies, saveCheck, sendChecks, settleKey, stateBadge, unrecordedChecks } from './phoneChecks.js';
import { sheetsToPrint } from './phonePrint.js';

const quiz = newQuiz({ title: 'Quiz 1', items: 3, choices: 4, paper: 'a4', perPage: 4, learners: [{ name: 'Cruz, Ana', lrn: '136512340001' }, { name: 'Reyes, Ben', lrn: '136512340003' }] }).quiz;
const test = { path: 'Lessons/Tests/A/Quiz 1/KaTuro bubble quiz.json', title: 'Quiz 1', className: 'A', items: 3 };
const sheet = (number, abc, notes = {}) => ({ ok: true, number, answers: { 1: abc[0], 2: abc[1], 3: abc[2] }, notes });
const key = ['A', 'B', 'C'];
const offline = () => Promise.reject(Object.assign(new Error('off'), { code: 'UNREACHABLE' }));

let full = false;
beforeEach(() => {
  const m = new Map();
  full = false;
  vi.stubGlobal('localStorage', { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { if (full) throw new Error('full'); m.set(k, String(v)); }, removeItem: (k) => m.delete(k) });
});

describe('checking kept on the phone', () => {
  it('a test opened once can be opened again without KaTuroDesk; a damaged copy is not used', () => {
    expect(hasCopies()).toBe(false);
    keepCopy({ test, quiz, answerKey: key });
    expect(copyOf(test.path)).toEqual({ test, quiz, answerKey: key });
    localStorage.setItem(CHECK_DATA_KEYS[0], JSON.stringify({ [test.path]: { test, quiz: { ...quiz, items: 999 } } }));
    expect(copyOf(test.path)).toBeNull();
    localStorage.setItem(CHECK_DATA_KEYS[0], 'not json');
    expect(copyOf(test.path)).toBeNull();
  });

  it('the three numbers: checked, ready to save, need you', () => {
    keepCopy({ test, quiz, answerKey: key });
    saveCheck(test.path, { sheets: { 'Scan 001': sheet(1, 'ABC'), 'Scan 002': sheet(2, 'AB?', { 3: 'two marks' }) } });
    expect(checkStats()).toEqual({ checked: 2, ready: 0, needs: 1 });
    expect(stateBadge(checkedTests()[0])).toEqual({ text: 'needs you', warn: true });
    saveCheck(test.path, { decisions: { 'Scan 002': { answers: { 3: 'D' } } } });
    expect(checkStats()).toEqual({ checked: 2, ready: 2, needs: 0 });
    expect(checkedTests()[0]).toMatchObject({ state: 'ready', report: { checked: 2, average: 2.5, highest: 3, lowest: 2 } });
    expect(unrecordedChecks()).toBe(1);
    saveCheck(test.path, { recordedAt: '2026-11-30' });
    expect(checkStats()).toEqual({ checked: 2, ready: 0, needs: 0 });
    expect(unrecordedChecks()).toBe(0);
    dropCheck(test.path);
    expect(checkedTests()).toEqual([]);
  });

  it('no key yet needs the teacher; KaTuroDesk’s newer key wins unless one typed here is still waiting', () => {
    keepCopy({ test, quiz, answerKey: null });
    saveCheck(test.path, { sheets: { 'Scan 001': sheet(1, 'ABC') } });
    expect(checkStats()).toEqual({ checked: 1, ready: 0, needs: 1 });
    saveCheck(test.path, { answerKey: ['A', 'A', 'A'], keyWaiting: true });
    keepCopy({ test, quiz, answerKey: key });
    expect(checkedTests()[0].key).toEqual(['A', 'A', 'A']);
    saveCheck(test.path, { keyWaiting: false });
    expect(checkedTests()[0].key).toEqual(key);
  });

  it('sent when KaTuroDesk is back; kept while it is not; a change made while sending is sent again', async () => {
    saveCheck(test.path, { sheets: { 'Scan 001': sheet(1, 'ABC') }, answerKey: key, keyWaiting: true, unsent: true }, 100);
    expect(await sendChecks({ request: offline })).toEqual({ sent: 0, unreachable: true });
    expect(checkOf(test.path)).toMatchObject({ unsent: true, keyWaiting: true });
    const asked = [];
    await sendChecks({ request: async (op, args) => { asked.push([op, args.path]); if (op === 'testSheets') saveCheck(test.path, { sheets: { 'Scan 001': sheet(1, 'ABC'), 'Scan 002': sheet(2, 'ABC') }, unsent: true }, 200); return {}; } });
    expect(asked).toEqual([['test', test.path], ['testKey', test.path], ['testSheets', test.path]]);
    expect(checkOf(test.path).unsent).toBe(true);
    await sendChecks({ request: async () => ({ ok: true }) });
    expect(checkOf(test.path)).toMatchObject({ unsent: false, keyWaiting: false });
    const request = vi.fn();
    await sendChecks({ request });
    expect(request).not.toHaveBeenCalled();
  });

  it('an older KaTuroDesk (or a file open elsewhere) is tried again later, never given up; the sheets stay', async () => {
    for (const code of ['UNKNOWN_OP', 'NOT_FOUND', 'NOT_ALLOWED', 'ERROR']) {
      saveCheck(test.path, { sheets: { 'Scan 001': sheet(1, 'ABC') }, unsent: true });
      await sendChecks({ request: () => Promise.reject(Object.assign(new Error('no'), { code })) });
      expect(checkOf(test.path)).toMatchObject({ unsent: true });
    }
  });

  it('one sender at a time: the list sent last is the newest, however slow the Wi-Fi', async () => {
    saveCheck(test.path, { sheets: { a: sheet(1, 'ABC') }, unsent: true });
    const got = [];
    let running = 0;
    const client = { request: async (op, args) => {
      running += 1;
      expect(running).toBe(1);
      const n = Object.keys(args.sheets).length;
      await new Promise((r) => { setTimeout(r, n === 1 ? 60 : 5); });
      got.push(n);
      running -= 1;
      return {};
    } };
    const first = sendChecks(client);
    saveCheck(test.path, { sheets: { a: sheet(1, 'ABC'), b: sheet(2, 'ABC') }, unsent: true });
    const second = sendChecks(client);
    await Promise.all([first, second]);
    expect(got).toEqual([1, 2]);
    expect(checkOf(test.path).unsent).toBe(false);
  });

  it('a key given here is never written over a different one on KaTuroDesk: the teacher is asked', async () => {
    const desk = { key: ['A', 'B', 'D'] };
    const request = vi.fn(async (op, args) => { if (op === 'test') return { answerKey: desk.key }; if (op === 'testKey') desk.key = args.key; return {}; });
    keepCopy({ test, quiz, answerKey: null });
    saveCheck(test.path, { sheets: { a: sheet(1, 'ABC') }, answerKey: key, keyWaiting: true });
    await sendChecks({ request });
    expect(desk.key).toEqual(['A', 'B', 'D']);
    expect(checkOf(test.path)).toMatchObject({ keyWaiting: false, keyConflict: ['A', 'B', 'D'], answerKey: key });
    expect(checkedTests()[0].state).toBe('needs');
    await settleKey({ request }, test.path, true);
    expect(checkOf(test.path)).toMatchObject({ keyConflict: null, answerKey: ['A', 'B', 'D'] });
    expect(checkedTests()[0].key).toEqual(['A', 'B', 'D']);
    saveCheck(test.path, { answerKey: key, keyConflict: ['A', 'B', 'D'] });
    await settleKey({ request }, test.path, false);
    expect(desk.key).toEqual(key);
    expect(checkedTests()[0].key).toEqual(key);
    expect(keyInUse(null, null)).toBeNull();
  });

  it('a key that arrived is not sent again when the sheets did not (a corrected key on KaTuroDesk stays)', async () => {
    const desk = { key: null };
    let up = false;
    const request = vi.fn(async (op, args) => { if (op === 'test') return { answerKey: desk.key }; if (op === 'testKey') desk.key = args.key; if (op === 'testSheets' && !up) return offline(); return {}; });
    saveCheck(test.path, { sheets: { a: sheet(1, 'ABC') }, answerKey: ['A', 'A', 'A'], keyWaiting: true, unsent: true });
    await sendChecks({ request });
    desk.key = key; // corrected on KaTuroDesk
    up = true;
    await sendChecks({ request });
    expect(desk.key).toEqual(key);
  });

  it('every scan has its own id, numbered on; a test with scans keeps its copy whatever else is copied', () => {
    const a = newSheetId({});
    expect(a).toMatch(/^Scan 001-[a-z0-9]+$/);
    expect(newSheetId({ [a]: {} })).toMatch(/^Scan 002-/);
    keepCopy({ test, quiz, answerKey: key }, 1);
    saveCheck(test.path, { sheets: { [a]: sheet(1, 'ABC') } });
    for (let i = 0; i < 50; i += 1) keepCopy({ test: { ...test, path: `other ${i}` }, quiz, answerKey: key }, 100 + i);
    expect(checkedTests()).toHaveLength(1);
  });

  it('a recording that still waits on the phone is not called recorded', () => {
    keepCopy({ test, quiz, answerKey: key });
    saveCheck(test.path, { sheets: { a: sheet(1, 'ABC') }, recordedAt: 'now', queued: true });
    expect(checkedTests()[0].state).toBe('recorded'); // sent since
    queueRecording({ id: 'q1', testPath: test.path });
    expect(checkedTests()[0].state).toBe('waiting');
  });

  it('a full phone says so (the scan is not silently lost)', () => {
    full = true;
    expect(saveCheck(test.path, { sheets: {} })).toBe(false);
  });

  it('copies are refreshed for tests not yet recorded, and stop when KaTuroDesk goes away', async () => {
    const request = vi.fn(async () => ({ test: {}, quiz, answerKey: key }));
    await refreshCopies({ request }, [{ ...test, status: 'recorded' }, { ...test, path: 'b', status: 'new' }]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(copyOf('b').answerKey).toEqual(key);
    const off = vi.fn(offline);
    await refreshCopies({ request: off }, [{ ...test, path: 'c' }, { ...test, path: 'd' }]);
    expect(off).toHaveBeenCalledTimes(1);
    await refreshCopies({ request }, [{ ...test, path: 'b' }]); // just copied: not asked again
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('what to print: every learner, or blank ones', () => {
    expect(sheetsToPrint(quiz).learners).toHaveLength(2);
    expect(sheetsToPrint(quiz, { kind: 'blank', count: 900 })).toMatchObject({ learners: [], blanks: 200, setId: quiz.setId });
    expect(sheetsToPrint(quiz, { kind: 'blank', count: '' }).blanks).toBe(1);
  });
});
