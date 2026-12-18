/**
 * electron/readTree.cjs — the opened folder's file tree.
 */
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { readDirectoryRecursive } = require('../electron/readTree.cjs');

let tmp;
afterEach(() => {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

describe('readDirectoryRecursive', () => {
  it('lists folders first then files, by name, with sizes; skips lock files and system files', async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-tree-'));
    fs.mkdirSync(path.join(tmp, 'Tests', 'Quiz 1'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'b.docx'), 'abcd');
    fs.writeFileSync(path.join(tmp, 'a.xlsx'), 'ab');
    fs.writeFileSync(path.join(tmp, '~$b.docx'), 'lock');
    fs.writeFileSync(path.join(tmp, 'desktop.ini'), 'x');
    fs.writeFileSync(path.join(tmp, 'Tests', 'Quiz 1', 'key.json'), '{}');
    const tree = await readDirectoryRecursive(tmp);
    expect(tree.map((e) => e.name)).toEqual(['Tests', 'a.xlsx', 'b.docx']);
    expect(tree[2]).toMatchObject({ path: 'b.docx', kind: 'file', size: 4, extension: 'docx' });
    expect(tree[2].lastModified).toBeGreaterThan(0);
    expect(tree[0].children[0].children[0]).toMatchObject({ path: 'Tests/Quiz 1/key.json', size: 2 });
  });

  it('stops at the cap in the same order as before', async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-tree-'));
    fs.mkdirSync(path.join(tmp, 'A'));
    for (const n of ['1', '2', '3']) fs.writeFileSync(path.join(tmp, 'A', `${n}.txt`), n);
    fs.writeFileSync(path.join(tmp, 'z.txt'), 'z');
    const counter = { n: 4996 }; // 4 places left of 5000: A, its 3 files; z.txt is past the cap
    const tree = await readDirectoryRecursive(tmp, '', counter);
    expect(tree.map((e) => e.name)).toEqual(['A']);
    expect(tree[0].children.map((e) => e.name)).toEqual(['1.txt', '2.txt', '3.txt']);
  });
});
