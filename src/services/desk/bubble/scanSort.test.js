import { describe, it, expect } from 'vitest';
import { sortScans, waitingScans } from './scanSort';
import { QUIZ_FILE, newQuiz } from './quiz';

const quiz = (setId, title) => JSON.stringify({ ...newQuiz({ title, items: 5, choices: 4, paper: 'a4', perPage: 4, blanks: 2 }).quiz, setId });

/** A folder in memory; each scanned file's "pages" are the QR texts on them. */
function folder(files, scans, { lockedFiles = [], failAt = {} } = {}) {
  const disk = new Map(Object.entries(files));
  const moved = [];
  return {
    disk, moved,
    io: {
      paths: [...disk.keys()],
      readBytes: async (p) => (typeof disk.get(p) === 'string' ? new TextEncoder().encode(disk.get(p)) : disk.get(p)),
      pagesOf: async (_bytes, name, onPage) => {
        if (!scans[name]) throw new Error('not a PDF');
        for (const [i, code] of scans[name].entries()) {
          if (failAt[name] === i + 1) throw new Error('page damaged');
          await onPage({ bytes: new Uint8Array([1]), ext: 'jpg', image: { code } });
        }
      },
      codeOf: (image) => image.code,
      writeData: async (p, b) => { disk.set(p, b); },
      moveFile: async (p, to) => {
        if (lockedFiles.includes(p)) throw new Error('EBUSY');
        moved.push([p, to]);
        const dest = `${to}/${p.split('/').pop()}`;
        disk.set(dest, disk.get(p));
        disk.delete(p);
        return dest;
      },
    },
  };
}

describe('scanned papers from the copier', () => {
  it('finds the scans waiting in Checked Papers › Scans (or a class\'s Scans), not the sorted ones', () => {
    expect(waitingScans([
      '5. Checked Papers/Scans/Stack 1.pdf', '5. Checked Papers/Grade 7 - Rizal - Science/Scans/IMG_1.jpg',
      '5. Checked Papers/Scans/Sorted/Old.pdf', '5. Checked Papers/Scans/Not read/x.jpg', '5. Checked Papers/Scans/notes.docx', '1. Learning Materials/Learning Materials/Scans/a.pdf',
    ])).toEqual(['5. Checked Papers/Scans/Stack 1.pdf', '5. Checked Papers/Grade 7 - Rizal - Science/Scans/IMG_1.jpg']);
  });

  it('puts each page in its test by the code on it; a page without one is kept in Not read', async () => {
    const q1 = '4. Tests/Grade 7 - Rizal - Science/Quiz 1';
    const q2 = '4. Tests/Grade 7 - Rizal - Science/Quiz 2';
    const { disk, moved, io } = folder({
      [`${q1}/${QUIZ_FILE}`]: quiz('ABCDEF', 'Quiz 1'),
      [`${q2}/${QUIZ_FILE}`]: quiz('GHJKLM', 'Quiz 2'),
      '5. Checked Papers/Scans/Stack.pdf': new Uint8Array([0]),
    }, { 'Stack.pdf': ['KT2:ABCDEF:001', 'KT2:GHJKLM:002', null, 'KT2:ZZZZZZ:001', 'KT1:ABCDEF:003'] });
    const res = await sortScans(io);
    expect(res).toMatchObject({ files: 1, pages: 5, unread: 2, sorted: { [q1]: 2, [q2]: 1 } });
    expect(disk.has(`${q1}/Photos/Scan Stack p1.jpg`)).toBe(true);
    expect(disk.has(`${q1}/Photos/Scan Stack p5.jpg`)).toBe(true);
    expect(disk.has(`${q2}/Photos/Scan Stack p2.jpg`)).toBe(true);
    expect(disk.has('5. Checked Papers/Scans/Not read/Scan Stack p3.jpg')).toBe(true);
    expect(disk.has('5. Checked Papers/Scans/Not read/Scan Stack p4.jpg')).toBe(true); // a test this folder does not have
    expect(moved).toEqual([['5. Checked Papers/Scans/Stack.pdf', '5. Checked Papers/Scans/Sorted']]);
    expect(res.report[0]).toMatch(/2 of 5 page\(s\) had no readable KaTuro code/);
  });

  it('leaves a scan it cannot read where it is, and says so', async () => {
    const { moved, io } = folder({ '5. Checked Papers/Scans/Broken.pdf': new Uint8Array([0]) }, {});
    const res = await sortScans(io);
    expect(res.files).toBe(0);
    expect(moved).toEqual([['5. Checked Papers/Scans/Broken.pdf', '5. Checked Papers/Scans/Sorted'], ['5. Checked Papers/Scans/Sorted/Broken.pdf', '5. Checked Papers/Scans']]);
    expect(res.report[0]).toMatch(/Broken\.pdf: could not be read \(not a PDF\)\. It is back in 5\. Checked Papers › Scans/);
  });

  it('copies nothing from a scan that cannot be moved to Sorted (open elsewhere), so asking again never doubles pages', async () => {
    const q1 = '4. Tests/A/Quiz 1';
    const { disk, io } = folder({ [`${q1}/${QUIZ_FILE}`]: quiz('ABCDEF', 'Quiz 1'), '5. Checked Papers/Scans/Open.pdf': new Uint8Array([0]) },
      { 'Open.pdf': ['KT2:ABCDEF:001'] }, { lockedFiles: ['5. Checked Papers/Scans/Open.pdf'] });
    const res = await sortScans(io);
    expect(res.files).toBe(0);
    expect([...disk.keys()].some((k) => k.includes('/Photos/'))).toBe(false);
    expect(res.report[0]).toMatch(/Open\.pdf could not be moved to Sorted \(EBUSY\): close it and ask again/);
  });

  it('a scan that stops part-way keeps the pages sorted so far and stays in Sorted', async () => {
    const q1 = '4. Tests/A/Quiz 1';
    const { disk, io } = folder({ [`${q1}/${QUIZ_FILE}`]: quiz('ABCDEF', 'Quiz 1'), '5. Checked Papers/Scans/Stack.pdf': new Uint8Array([0]) },
      { 'Stack.pdf': ['KT2:ABCDEF:001', 'KT2:ABCDEF:002', 'KT2:ABCDEF:003'] }, { failAt: { 'Stack.pdf': 3 } });
    const res = await sortScans(io);
    expect(res).toMatchObject({ files: 1, pages: 2, sorted: { [q1]: 2 } });
    expect(disk.has('5. Checked Papers/Scans/Sorted/Stack.pdf')).toBe(true);
    expect(res.report[0]).toMatch(/stopped at page 3 \(page damaged\)\. Pages 1 to 2 were sorted/);
  });

  it('does not guess between two folders with the same test (a copied test)', async () => {
    const { disk, io } = folder({
      [`4. Tests/A/Quiz 1/${QUIZ_FILE}`]: quiz('ABCDEF', 'Quiz 1'),
      [`4. Tests/A/Quiz 1 copy/${QUIZ_FILE}`]: quiz('ABCDEF', 'Quiz 1'),
      '5. Checked Papers/Scans/S.pdf': new Uint8Array([0]),
    }, { 'S.pdf': ['KT2:ABCDEF:001'] });
    const res = await sortScans(io);
    expect(res.unread).toBe(1);
    expect(disk.has('5. Checked Papers/Scans/Not read/Scan S p1.jpg')).toBe(true);
    expect(res.report[0]).toMatch(/in two folders/);
  });
});
