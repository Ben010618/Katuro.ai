import { describe, it, expect } from 'vitest';
import { newQuiz } from './quiz.js';
import {
  checkedNameOf, cleanUpload, markScanResultsRecorded, mergeScanResults, parseScanResults, pendingScanResults, pendingScores, resultsPathOf,
} from './scanResults.js';

const learners = [{ name: 'Dela Cruz, Juan P.', lrn: '136512340001' }, { name: 'Santos, Maria L.', lrn: '136512340003' }];
const quiz = { ...newQuiz({ title: 'Quiz 1', items: 10, choices: 4, paper: 'a4', perPage: 4, learners, className: 'Grade 10 - Dao - Math' }).quiz };
const NEW = '4. Tests/Test BubbleSheets/Grade 10 Dao - Quiz 1/KaTuro quiz.json';

describe('scan results in 5. Checked Papers', () => {
  it('named as the test: its Test BubbleSheets folder, or "<class> - <title>" for an older test', () => {
    expect(checkedNameOf(NEW, quiz)).toBe('Grade 10 Dao - Quiz 1');
    expect(resultsPathOf(NEW, quiz)).toBe('5. Checked Papers/Grade 10 Dao - Quiz 1/KaTuro scan results.json');
    expect(checkedNameOf('4. Tests/Grade 10 - Dao - Math/Quiz 1/KaTuro quiz.json', quiz)).toBe('Grade 10 - Dao - Math - Quiz 1');
  });

  it('a batch is checked against the test', () => {
    const ok = cleanUpload({ uploadId: 'abcdefgh12', results: [{ n: 1, score: 7, sheet: 'Scan 001' }], absent: [{ n: 2, name: 'Santos, Maria L.', lrn: '136512340003' }], unread: 1 }, quiz);
    expect(ok.upload).toMatchObject({ uploadId: 'abcdefgh12', results: [{ n: 1, name: 'Dela Cruz, Juan P.', lrn: '136512340001', score: 7, sheet: 'Scan 001' }], absent: [{ n: 2, lrn: '136512340003' }], unread: 1, skipped: 0 });
    expect(cleanUpload({ uploadId: 'x', results: [] }, quiz).error).toMatch(/id/);
    expect(cleanUpload({ uploadId: 'abcdefgh12', results: [{ n: 9, score: 1 }] }, quiz).error).toMatch(/not in this test/);
    expect(cleanUpload({ uploadId: 'abcdefgh12', results: [{ n: 1, score: 11 }] }, quiz).error).toMatch(/0 to 10/);
    expect(cleanUpload({ uploadId: 'abcdefgh12', results: [{ n: 1, score: 1 }, { n: 1, score: 2 }] }, quiz).error).toMatch(/two results/);
  });

  it('the same batch twice is kept once; phase 6 takes the ones not recorded', () => {
    const file = parseScanResults('', NEW, quiz);
    expect(file.test).toMatchObject({ path: NEW, title: 'Quiz 1', items: 10 });
    const one = cleanUpload({ uploadId: 'batch-0001', results: [{ n: 1, score: 7 }, { n: 2, score: 5 }] }, quiz).upload;
    const two = cleanUpload({ uploadId: 'batch-0002', results: [{ n: 2, score: 9 }] }, quiz).upload;
    let out = mergeScanResults(file, one, { device: 'Phone', now: new Date('2026-12-19T01:00:00Z') });
    expect(out.repeated).toBe(false);
    expect(mergeScanResults(out.file, one).repeated).toBe(true);
    out = mergeScanResults(out.file, two);
    const again = parseScanResults(JSON.stringify(out.file), NEW, quiz);
    expect(pendingScanResults(again).map((u) => u.uploadId)).toEqual(['batch-0001', 'batch-0002']);
    expect(pendingScores(again).map((s) => [s.n, s.score, s.uploadId])).toEqual([[1, 7, 'batch-0001'], [2, 9, 'batch-0002']]);
    const recorded = markScanResultsRecorded(again, ['batch-0001'], new Date('2026-12-19T02:00:00Z'));
    expect(pendingScanResults(recorded).map((u) => u.uploadId)).toEqual(['batch-0002']);
    expect(parseScanResults('{broken', NEW, quiz).uploads).toEqual([]);
  });
});
