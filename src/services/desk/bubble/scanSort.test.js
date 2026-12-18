import { describe, it, expect } from 'vitest';
import { sortScans, waitingScans } from './scanSort';
import { QUIZ_FILE, newQuiz } from './quiz';

const quiz = (setId, title) => JSON.stringify({ ...newQuiz({ title, items: 5, choices: 4, paper: 'a4', perPage: 4, blanks: 2 }).quiz, setId });

/** A folder in memory; each scanned file's "pages" are the QR texts on them. */
function folder(files, scans) {
  const disk = new Map(Object.entries(files));
  const moved = [];
  return {
    disk, moved,
    io: {
      paths: [...disk.keys()],
      readBytes: async (p) => (typeof disk.get(p) === 'string' ? new TextEncoder().encode(disk.get(p)) : disk.get(p)),
      pagesOf: async (_bytes, name, onPage) => {
        if (!scans[name]) throw new Error('not a PDF');
        for (const code of scans[name]) await onPage({ bytes: new Uint8Array([1]), ext: 'jpg', image: { code } });
      },
      codeOf: (image) => image.code,
      writeData: async (p, b) => { disk.set(p, b); },
      moveFile: async (p, to) => { moved.push([p, to]); return `${to}/${p.split('/').pop()}`; },
    },
  };
}

describe('scanned papers from the copier', () => {
  it('finds the scans waiting in Checked Papers › Scans (or a class\'s Scans), not the sorted ones', () => {
    expect(waitingScans([
      'Checked Papers/Scans/Stack 1.pdf', 'Checked Papers/Grade 7 - Rizal - Science/Scans/IMG_1.jpg',
      'Checked Papers/Scans/Sorted/Old.pdf', 'Checked Papers/Scans/Not read/x.jpg', 'Checked Papers/Scans/notes.docx', 'Lessons/Scans/a.pdf',
    ])).toEqual(['Checked Papers/Scans/Stack 1.pdf', 'Checked Papers/Grade 7 - Rizal - Science/Scans/IMG_1.jpg']);
  });

  it('puts each page in its test by the code on it; a page without one is kept in Not read', async () => {
    const q1 = 'Tests/Grade 7 - Rizal - Science/Quiz 1';
    const q2 = 'Tests/Grade 7 - Rizal - Science/Quiz 2';
    const { disk, moved, io } = folder({
      [`${q1}/${QUIZ_FILE}`]: quiz('ABCDEF', 'Quiz 1'),
      [`${q2}/${QUIZ_FILE}`]: quiz('GHJKLM', 'Quiz 2'),
      'Checked Papers/Scans/Stack.pdf': new Uint8Array([0]),
    }, { 'Stack.pdf': ['KT2:ABCDEF:001', 'KT2:GHJKLM:002', null, 'KT2:ZZZZZZ:001', 'KT1:ABCDEF:003'] });
    const res = await sortScans(io);
    expect(res).toMatchObject({ files: 1, pages: 5, unread: 2, sorted: { [q1]: 2, [q2]: 1 } });
    expect(disk.has(`${q1}/Photos/Scan Stack p1.jpg`)).toBe(true);
    expect(disk.has(`${q1}/Photos/Scan Stack p5.jpg`)).toBe(true);
    expect(disk.has(`${q2}/Photos/Scan Stack p2.jpg`)).toBe(true);
    expect(disk.has('Checked Papers/Scans/Not read/Scan Stack p3.jpg')).toBe(true);
    expect(disk.has('Checked Papers/Scans/Not read/Scan Stack p4.jpg')).toBe(true); // a test this folder does not have
    expect(moved).toEqual([['Checked Papers/Scans/Stack.pdf', 'Checked Papers/Scans/Sorted']]);
    expect(res.report[0]).toMatch(/2 of 5 page\(s\) had no readable KaTuro code/);
  });

  it('leaves a scan it cannot read where it is, and says so', async () => {
    const { moved, io } = folder({ 'Checked Papers/Scans/Broken.pdf': new Uint8Array([0]) }, {});
    const res = await sortScans(io);
    expect(res.files).toBe(0);
    expect(moved).toEqual([]);
    expect(res.report[0]).toMatch(/Broken\.pdf: could not be read \(not a PDF\)/);
  });
});
