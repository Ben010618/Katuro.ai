import { describe, it, expect } from 'vitest';
import { newQuiz } from './quiz.js';
import {
  checkedFolderOf, checkedNameOf, cleanUpload, pendingAbsent, markScanResultsRecorded, mergeScanResults, parseScanResults, pendingByTest, pendingScanResults, pendingScores, rescoreUpload, resultsPathOf,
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

  it('a batch dropped from a full file is still known: sent again, it is repeated', () => {
    let file = parseScanResults('', NEW, quiz);
    for (let i = 0; i < 205; i += 1) {
      file = mergeScanResults(file, cleanUpload({ uploadId: `batch-${String(i).padStart(5, '0')}`, results: [] }, quiz).upload).file;
      file = markScanResultsRecorded(file, [`batch-${String(i).padStart(5, '0')}`]);
    }
    expect(file.uploads).toHaveLength(200);
    expect(file.uploads.some((u) => u.uploadId === 'batch-00000')).toBe(false);
    expect(mergeScanResults(file, cleanUpload({ uploadId: 'batch-00000', results: [] }, quiz).upload).repeated).toBe(true);
  });

  it('batches of two tests in one file are kept apart for phase 6', () => {
    let file = parseScanResults('', 'a/quiz.json', quiz);
    file = mergeScanResults(file, cleanUpload({ uploadId: 'batch-a-001', results: [{ n: 1, score: 3 }] }, quiz).upload, { testPath: 'a/quiz.json' }).file;
    file = mergeScanResults(file, cleanUpload({ uploadId: 'batch-b-001', results: [{ n: 1, score: 9 }] }, quiz).upload, { testPath: 'b/quiz.json' }).file;
    expect(pendingByTest(file).map((t) => [t.testPath, t.scores.map((x) => x.score)])).toEqual([['a/quiz.json', [3]], ['b/quiz.json', [9]]]);
    expect(pendingScores(file).map((x) => x.score)).toEqual([3]);
  });

  it('absent learners are checked like results; scores are worked out again with the key on KaTuroDesk', () => {
    expect(cleanUpload({ uploadId: 'abcdefgh12', absent: [{ n: 2, name: 'Santos, Maria L.', lrn: '136512340003' }] }, quiz).upload.absent).toEqual([{ n: 2, name: 'Santos, Maria L.', lrn: '136512340003' }]);
    expect(cleanUpload({ uploadId: 'abcdefgh12', absent: [{ lrn: '136512340003' }] }, quiz).upload.absent).toEqual([{ n: 2, name: 'Santos, Maria L.', lrn: '136512340003' }]);
    expect(cleanUpload({ uploadId: 'abcdefgh12', absent: [{ n: 2, name: 'Nobody', lrn: '999999999999' }] }, quiz).error).toMatch(/not in this test/);
    expect(cleanUpload({ uploadId: 'abcdefgh12', absent: [{ name: 'Nobody' }] }, quiz).error).toMatch(/not in this test/);
    expect(cleanUpload({ uploadId: 'abcdefgh12', results: [{ n: 2, score: 1 }], absent: [{ n: 2 }] }, quiz).error).toMatch(/absent and has a result/);

    const small = newQuiz({ title: 'Q', items: 2, choices: 4, paper: 'a4', perPage: 4, learners }).quiz;
    const up = cleanUpload({ uploadId: 'abcdefgh12', keyText: 'AB', results: [{ n: 1, score: 2, photo: 'Scan 001-a' }] }, small).upload;
    const sheets = { 'Scan 001-a': { ok: true, number: 1, answers: { 1: 'A', 2: 'B' } } };
    expect(rescoreUpload(up, small, ['A', 'B'], sheets, {})).toMatchObject({ keyChanged: false, results: [{ score: 2 }] });
    expect(rescoreUpload(up, small, ['A', 'C'], sheets, {})).toMatchObject({ keyChanged: true, results: [{ score: 1, phoneScore: 2 }] });
    expect(rescoreUpload(up, small, null, sheets, {})).toMatchObject({ keyChanged: false, results: [{ score: 2 }] });
  });

  it('phase 6 rule: an absent mark does not count for a learner with a result in any batch of the test', () => {
    let file = parseScanResults('', NEW, quiz);
    file = mergeScanResults(file, cleanUpload({ uploadId: 'batch-r-001', results: [{ n: 1, score: 7 }] }, quiz).upload).file;
    file = markScanResultsRecorded(file, ['batch-r-001']);
    // Another phone, with an older book, marks Juan (sent already) and Maria absent.
    file = mergeScanResults(file, cleanUpload({ uploadId: 'batch-r-002', results: [], absent: [{ n: 1 }, { n: 2 }] }, quiz).upload).file;
    expect(pendingAbsent(file).map((a) => a.n)).toEqual([2]);
    expect(pendingByTest(file)[0].absent.map((a) => a.n)).toEqual([2]);
    expect(pendingScores(file)).toEqual([]);
  });

  it('a folder kept in check.json is used only when it is one safe folder in 5. Checked Papers', () => {
    expect(checkedFolderOf(NEW, quiz, { checkedFolder: '5. Checked Papers/Grade 10 Dao - Quiz 1 (2)' })).toBe('5. Checked Papers/Grade 10 Dao - Quiz 1 (2)');
    for (const bad of ['5. Checked Papers/..', '5. Checked Papers/../6. Score Sheets', '5. Checked Papers/', '5. Checked Papers//x', '6. Score Sheets/x', '5. Checked Papers/a/b']) {
      expect(checkedFolderOf(NEW, quiz, { checkedFolder: bad })).toBe('5. Checked Papers/Grade 10 Dao - Quiz 1');
    }
    expect(checkedNameOf('4. Tests/Test BubbleSheets/../KaTuro bubble quiz.json', quiz)).not.toBe('..');
  });
});
