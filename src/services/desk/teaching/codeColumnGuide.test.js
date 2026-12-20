/** DepEd's K to 12 curriculum guides (2016), in a made-up page of the same layout. */
import { describe, it, expect, vi } from 'vitest';
import { readCodeColumnGuide } from './codeColumnGuide';
import { LIBRARY_FILE, readCompetencies, syncLibrary } from './competencyLibrary';

const w = (x, y, str) => ({ x, y, w: str.length * 5, str });
const HEAD = [w(92, 531, 'CONTENT'), w(337, 537, 'PERFORMANCE'), w(345, 525, 'STANDARDS'), w(471, 537, 'LEARNING'), w(463, 525, 'COMPETENCY'), w(584, 531, 'CODE'), w(648, 537, 'LEARNING'), w(646, 525, 'MATERIALS')];
const authors = (y) => ['Rabago, Lilia', 'Apolinario, Nenita', 'Estrella, Sonia', 'Coronel, Carmelita', 'Campo, Pia', 'Mapa, Amelia'].map((n, i) => w(650, y - i * 12, n));
const PAGES = [
  { items: [...HEAD, w(326, 500, 'The learners shall be'), w(437, 500, 'The learners should be'), w(437, 488, 'able to…'), w(437, 464, '1. tell the waves'), w(450, 452, 'of light apart;'), w(571, 500, 'S10FE-IIa-'), w(587, 488, 'b-47'), w(637, 500, '1.'), ...authors(500),
    w(437, 300, '2. name uses of'), w(450, 288, 'radio waves;'), w(572, 300, 'S10FE-IIc-'), w(587, 288, 'd-48')] },
  { items: [...HEAD, w(437, 500, '2. name uses of'), w(450, 488, 'radio waves;'), w(637, 490, '3.'), // the row printed again
    w(437, 400, '3.'), w(450, 400, 'draw mirrors'), w(450, 388, 'and lenses; and'), w(572, 388, 'S10FE-IIg-50'),
    w(437, 200, '4. explain magnets.'), w(581, 200, 'S10LT-'), w(579, 188, 'IIIa-33')] },
];
const parsed = (pages = PAGES) => ({ kind: 'pdf', pages: pages.map((p, i) => ({ number: i + 1, text: p.items.map((t) => t.str).join('\n'), ...p })), text: `K to 12 Curriculum Guide\n${pages.flatMap((p) => p.items.map((t) => t.str)).join('\n')}` });

describe('a K to 12 guide with its codes in their own column', () => {
  it('reads each competency whole, with its code put together; textbooks and repeated rows are left out', () => {
    const seen = {};
    expect(readCodeColumnGuide(PAGES, seen)).toEqual([
      { code: 'S10FE-IIa-b-47', text: 'tell the waves of light apart' },
      { code: 'S10FE-IIc-d-48', text: 'name uses of radio waves' },
      { code: 'S10FE-IIg-50', text: 'draw mirrors and lenses' },
      { code: 'S10LT-IIIa-33', text: 'explain magnets' },
    ]);
    expect(seen.unclear).toBe(0);
    expect(readCodeColumnGuide([{ items: [w(10, 500, 'Budget of Work')] }])).toBeNull();
  });

  it('the code says the grade, the quarter and the weeks', () => {
    const { entries } = readCompetencies(parsed(), 'Science-CG.pdf');
    expect(entries.map((e) => [e.subject, e.grade, e.term, e.weeks])).toEqual([['Science', '10', 'Quarter 2', [1, 2]], ['Science', '10', 'Quarter 2', [3, 4]], ['Science', '10', 'Quarter 2', [7]], ['Science', '10', 'Quarter 3', [1]]]);
  });

  it('one an older KaTuroDesk refused ("It looks like a class list") is read again by itself, once', async () => {
    const path = '1. Learning Materials/Competency library/Science-CG.pdf';
    let text = JSON.stringify({ kind: 'katuro-competencies', version: 1, files: { [path]: { mtime: 5, size: 9, readId: 'a', status: 'failed', error: 'It looks like a class list', entries: [] } } });
    const io = { exists: async (p) => p === LIBRARY_FILE, readText: async () => text, writeText: async (_, t) => { text = t; } };
    const readParsed = vi.fn(async () => parsed());
    const files = [{ path, lastModified: 5, size: 9 }];
    const { lib } = await syncLibrary({ io, files, readParsed });
    expect(lib.files[path]).toMatchObject({ status: 'review', how: 'code' });
    expect(lib.files[path].entries).toHaveLength(4);
    await syncLibrary({ io, files, readParsed });
    expect(readParsed).toHaveBeenCalledTimes(1);
  });
});
