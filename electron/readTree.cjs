/**
 * readTree.cjs — the opened folder's files as a tree (Explorer, the robots' file list).
 */
const fs = require('fs');
const path = require('path');

// .katuro-moves.json: the KaTuro folder's move log (defaultFolders.cjs), KaTuroDesk's own.
const IGNORED_NAMES = new Set(['node_modules', '.git', '$RECYCLE.BIN', 'System Volume Information', 'desktop.ini', 'Thumbs.db', '.DS_Store', '.katuro-moves.json', '.katuro-intervention-start.json', '.katuro-competencies.json', '.katuro-competencies-damaged.json']);
const MAX_TREE_ENTRIES = 5000;

// Same order and 5000 cap as walking one by one, but a folder's file sizes are asked for together
// (one at a time was slow in a OneDrive folder of hundreds of files).
async function readDirectoryRecursive(dirPath, relativeRoot = '', counter = { n: 0 }) {
  const entries = [];
  const sized = [];
  const gone = new Set();
  try {
    const items = await fs.promises.readdir(dirPath, { withFileTypes: true });
    for (const item of items) {
      if (counter.n >= MAX_TREE_ENTRIES) break;
      // ~$ = Office lock files; .katuro-tmp = a save that was cut off (fs:writeFile writes those first).
      if (IGNORED_NAMES.has(item.name) || item.name.startsWith('~$') || item.name.endsWith('.katuro-tmp')) continue;
      const fullPath = path.join(dirPath, item.name);
      const relPath = relativeRoot ? `${relativeRoot}/${item.name}` : item.name;
      counter.n += 1;

      if (item.isDirectory()) {
        const children = await readDirectoryRecursive(fullPath, relPath, counter);
        entries.push({ name: item.name, path: relPath, fullPath, kind: 'directory', children });
      } else if (item.isFile()) {
        const entry = {
          name: item.name,
          path: relPath,
          fullPath,
          kind: 'file',
          size: 0,
          lastModified: 0,
          extension: item.name.includes('.') ? item.name.split('.').pop().toLowerCase() : '',
        };
        entries.push(entry);
        sized.push(fs.promises.stat(fullPath).then((stats) => {
          entry.size = stats.size;
          entry.lastModified = stats.mtimeMs;
        }, () => { gone.add(entry); }));
      }
    }
  } catch (err) {
    console.error('Error reading directory:', err);
  }
  await Promise.all(sized);
  // A file that vanished while listed (or cannot be read) is left out; the rest of its folder stays.
  return entries.filter((e) => !gone.has(e)).sort((a, b) => {
    if (a.kind === b.kind) return a.name.localeCompare(b.name);
    return a.kind === 'directory' ? -1 : 1;
  });
}

module.exports = { readDirectoryRecursive, MAX_TREE_ENTRIES };
