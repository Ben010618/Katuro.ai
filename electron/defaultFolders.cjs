/**
 * defaultFolders.cjs — the teacher's KaTuro home folder, made the first time KaTuroDesk runs.
 *
 *   Desktop\Katuro Teaching Assistant\   the teaching workflow, 1 to 7
 *     1. Learning Materials\    Competency library\, Learning Materials\; files dropped loose here
 *                               are the Doc Processing Head's inbox
 *     2. Lesson Plans\          Lessonplan templates\ (the teacher's own: copied, never edited)
 *     3. Slides\
 *     4. Tests\                 Test Questions\, Test BubbleSheets\, Answer Keys\, TOS\,
 *                               one folder per test in each, under the same name
 *     5. Checked Papers\        Scans\ (the copier's stack)
 *     6. Score Sheets\          the classes' records; Class Record Template\ (the ready DepEd class
 *                               record of DO 015 s.2026, electron/assets: put there when missing,
 *                               never overwritten; copied for a class, never recorded into)
 *     7. Intervention Plans\    Learner Progress\ (each class's learner log)
 *   Each robot saves in its folder, one folder per class inside (src/services/desk/katuroFolders.js).
 *
 * The older folders (Records, Lessons, Templates, Inbox, Documents and the unnumbered output
 * folders) are moved in once (moveOldFolders): files are moved, never deleted. What moved where is
 * written in the home's .katuro-moves.json (the move log; saved settings follow it), which also
 * marks the home as done: a folder named Lessons or Tests made later is the teacher's own and stays.
 * Teachers can add more folders, and can move the whole home folder anywhere
 * (Settings → Documents → KaTuro folder location). The chosen place is saved in a small
 * settings file in the app's data folder.
 *
 * Earlier versions used Documents\KaTuro. A teacher who already has files there keeps it;
 * an empty one is tidied away and the new Desktop folder is used instead.
 *
 * Made on first launch instead of by the installer: Desktop and Documents are per user and
 * are often moved into OneDrive, and only the running app knows the real place.
 * Safe to call any number of times: it only creates what is missing (and moves a file left behind
 * by an earlier move); it never deletes or overwrites a file.
 */
const fs = require('fs');
const path = require('path');

const HOME_NAME = 'Katuro Teaching Assistant';
const LEGACY_NAME = 'KaTuro';
// The same lists as src/services/desk/katuroFolders.js and systemFolders.js (a test keeps them equal).
const LEARNING = '1. Learning Materials';
const MATERIALS = `${LEARNING}/Learning Materials`;
const LESSON_PLANS = '2. Lesson Plans';
const SLIDES = '3. Slides';
const TESTS = '4. Tests';
const CHECKED = '5. Checked Papers';
const SCORES = '6. Score Sheets';
const INTERVENTION = '7. Intervention Plans';
const MAIN_FOLDERS = Object.freeze([LEARNING, LESSON_PLANS, SLIDES, TESTS, CHECKED, SCORES, INTERVENTION]);
const SUB_FOLDERS = Object.freeze([`${LEARNING}/Competency library`, MATERIALS, `${LESSON_PLANS}/Lessonplan templates`, `${TESTS}/Test Questions`, `${TESTS}/Test BubbleSheets`, `${TESTS}/Answer Keys`, `${TESTS}/TOS`, `${CHECKED}/Scans`, `${SCORES}/Class Record Template`, `${INTERVENTION}/Learner Progress`]);

// Where older versions kept things → where they are now (the more exact places first: they move
// before their whole folder does). moveOldFolders() moves what is in them once per KaTuro folder (a
// file or work folder already there is kept, the moved one gets " (2)") and removes them once empty.
const MOVES = Object.freeze([
  ['Lessons/Doc Processing Head', MATERIALS],
  ['Lessons/Lesson Plan Maker', LESSON_PLANS],
  ['Lessons/PowerPoint Maker', SLIDES],
  ['Lessons/Test Maker', TESTS],
  ['Lessons/Tests', TESTS],
  ['Records/Test Checker', CHECKED],
  ['Records/Test Encoder', SCORES],
  ['Records/Intervention Teacher', INTERVENTION],
  ['Records/Learner Progress', `${INTERVENTION}/Learner Progress`],
  ['Records/School Papers', `${LEARNING}/School Papers`],
  ['Interventions', INTERVENTION],
  ['Score Sheets/Score Sheet Template.xlsx', `${SCORES}/Class Record Template/Score Sheet Template.xlsx`],
  ['Lessons', MATERIALS],
  ['Inbox', LEARNING],
  ['Documents', MATERIALS],
  ['Records', SCORES],
  ['Templates', `${LESSON_PLANS}/Lessonplan templates`],
  ['Lesson Plans', LESSON_PLANS],
  ['Slides', SLIDES],
  ['Tests', TESTS],
  ['Checked Papers', CHECKED],
  ['Score Sheets', SCORES],
  ['Intervention Plans', INTERVENTION],
].map((m) => Object.freeze(m)));
// Folders older versions made (an empty old Documents\KaTuro with them is still "empty").
const OLD_FOLDERS = Object.freeze(MOVES.map(([from]) => from).filter((from) => !path.extname(from)));
const BY_LENGTH = [...MOVES].sort((a, b) => b[0].length - a[0].length);
// The move log in the KaTuro folder (hidden from the Explorer and the phone): { layout, moves: [{ from,
// to }], left: [{ from, to }] }. moves: every file or folder moved, with the name it got; left: what
// could not move yet (open in another program), tried again on later starts.
const MOVES_FILE = '.katuro-moves.json';
const LAYOUT = 2;
const MAX_LOGGED = 20000;

/** An older path in the KaTuro folder ("Lessons/Week 1.pptx") → where it is now; any other path as it was. */
function newPathOf(rel) {
  const p = String(rel ?? '');
  const clean = p.replace(/\\/g, '/').replace(/^\/+/, '');
  const low = clean.toLowerCase();
  for (const [from, to] of BY_LENGTH) {
    const f = from.toLowerCase();
    if (low === f || low.startsWith(`${f}/`)) return to + clean.slice(from.length);
  }
  return p;
}

const samePath = (a, b) => {
  const x = path.resolve(a);
  const y = path.resolve(b);
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
};

// The DepEd class record (DO 015 s.2026) every class's record is copied from, made by
// scripts/make-class-record-template.mjs from src/services/desk/generators/classRecordTemplate.js.
const CLASS_RECORD_TEMPLATE = `${SCORES}/Class Record Template/Class Record Template.xlsx`;
const TEMPLATE_ASSET = path.join(__dirname, 'assets', 'Class Record Template.xlsx');

/** Puts the Class Record Template in its folder when it is not there. Never over a file ('wx'). */
function ensureClassRecordTemplate(home) {
  const dest = path.join(home, ...CLASS_RECORD_TEMPLATE.split('/'));
  if (fs.existsSync(dest)) return false;
  try {
    fs.writeFileSync(dest, fs.readFileSync(TEMPLATE_ASSET), { flag: 'wx' });
    return true;
  } catch {
    return false; // made by another start at the same moment, or a read-only folder: tried again next start
  }
}

/** Makes the home folder and its main folders if they are missing; moves older robot work in. → the home folder's path. */
function ensureHomeFolder(home) {
  for (const name of [...MAIN_FOLDERS, ...SUB_FOLDERS]) {
    fs.mkdirSync(path.join(home, ...name.split('/')), { recursive: true });
  }
  moveOldFolders(home);
  ensureClassRecordTemplate(home);
  return home;
}

/** "Plan.docx" → "Plan (2).docx", the first name not taken in `dir`. */
function freeName(dir, name) {
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let n = 2; n < 1000; n++) {
    const next = `${stem} (${n})${ext}`;
    if (!fs.existsSync(path.join(dir, next))) return next;
  }
  return `${stem} (${Date.now()})${ext}`;
}

/** The KaTuro folder's move log, or null (none yet, or unreadable). */
function readMoveLog(home) {
  try {
    const log = JSON.parse(fs.readFileSync(path.join(home, MOVES_FILE), 'utf-8'));
    if (!log || typeof log !== 'object' || !Number.isInteger(log.layout)) return null;
    const pairs = (list) => (Array.isArray(list) ? list.filter((m) => typeof m?.from === 'string' && typeof m?.to === 'string') : []);
    return { layout: log.layout, moves: pairs(log.moves), left: pairs(log.left).map((m) => ({ ...m, levels: Number.isInteger(m.levels) && m.levels > 0 ? Math.min(m.levels, 3) : 0 })) };
  } catch {
    return null;
  }
}

/** One file or folder into `dest`, or under a free name beside it when that name is taken. Throws when it cannot move. */
function moveOne(src, dest, run) {
  const dir = path.dirname(dest);
  fs.mkdirSync(dir, { recursive: true });
  const to = fs.existsSync(dest) ? path.join(dir, freeName(dir, path.basename(dest))) : dest;
  fs.renameSync(src, to);
  run.done.push({ from: run.rel(src), to: run.rel(to) });
}

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

/**
 * One item of a merge: a folder whose name is already a folder there is merged into it (while
 * `levels` > 0: the class folders), anything else moves (under a free name when taken).
 */
function moveItem(src, dest, run, levels) {
  if (levels > 0 && isDir(src) && isDir(dest)) mergeInto(src, dest, run, levels - 1);
  else moveOne(src, dest, run);
}

/**
 * Moves everything in `from` into `to`, then removes `from` when it is empty. Never overwrites.
 * Folders are merged only `levels` deep (the class folders); below that, a work folder (a test with
 * its key, check file and photos) moves whole, under a free name when the name is taken, so two
 * tests' files are never mixed. Each move is written in run.done; what could not move (or a folder
 * that could not be read) in run.left, with its level, so a later start does the same step.
 */
function mergeInto(from, to, run, levels = 1) {
  let items;
  try {
    items = fs.readdirSync(from, { withFileTypes: true });
  } catch {
    run.left.push({ from: run.rel(from), to: run.rel(to), levels: levels + 1 });
    return;
  }
  fs.mkdirSync(to, { recursive: true });
  for (const it of items) {
    const src = path.join(from, it.name);
    const dest = path.join(to, it.name);
    try {
      moveItem(src, dest, run, levels);
    } catch {
      // A file open in another app stays; it is moved on a later start.
      run.left.push({ from: run.rel(src), to: run.rel(dest), levels });
    }
  }
  try { fs.rmdirSync(from); } catch { /* not empty (a file could not move): kept */ }
}

/** Removes the emptied folders from `dir` up to (not) the home folder. Only rmdirSync: a file is never deleted. */
function removeEmptyUp(dir, home) {
  let d = dir;
  while (isInsideFolder(d, home) && !samePath(d, home)) {
    try { fs.rmdirSync(d); } catch { return; }
    d = path.dirname(d);
  }
}

/**
 * Everything in the older folders (Records, Lessons, Templates, Inbox, Documents, the unnumbered
 * output folders, and the robots' folders inside Lessons and Records) moves into the numbered
 * folders, so the teacher finds everything in its step. Nothing is deleted: files are moved, only
 * empty folders are removed. Once per KaTuro folder (the move log marks it); later, only what an
 * open file kept back is moved, never a folder the teacher made since. → the move log (null: nothing left).
 */
// KaTuro folders with nothing left to move (this run of KaTuroDesk): the log is not read again for
// every phone request.
const settled = new Set();

function moveOldFolders(home) {
  const id = path.resolve(home).toLowerCase();
  if (settled.has(id) && fs.existsSync(path.join(home, MOVES_FILE))) return null;
  const log = readMoveLog(home);
  const run = { done: [], left: [], rel: (abs) => path.relative(home, abs).split(path.sep).join('/') };
  const abs = (rel) => path.join(home, ...rel.split('/'));
  const file = path.join(home, MOVES_FILE);
  const logged = (layout, left) => ({ layout, moves: [...(log?.moves || []), ...run.done].slice(-MAX_LOGGED), left });
  // Written as the moves happen: a start cut off (or a write that failed) keeps the names already
  // given; until the last write the layout is not marked done, so the next start moves the rest.
  const save = (next) => { try { fs.writeFileSync(file, JSON.stringify(next)); return true; } catch { return false; } };
  if (log && log.layout >= LAYOUT) {
    if (!log.left.length) { settled.add(id); return log; }
    for (const { from, to, levels } of log.left) {
      const src = abs(from);
      if (!isInsideFolder(src, home) || !isInsideFolder(abs(to), home) || !fs.existsSync(src)) continue; // gone: the teacher moved it
      try {
        moveItem(src, abs(to), run, levels);
        removeEmptyUp(fs.existsSync(src) ? src : path.dirname(src), home);
      } catch {
        run.left.push({ from, to, levels });
      }
    }
  } else {
    for (const [from, to] of MOVES) {
      const src = abs(from);
      let st;
      try { st = fs.statSync(src); } catch { continue; }
      if (st.isDirectory()) mergeInto(src, abs(to), run);
      // One file (the Score Sheet Template): a file already there is kept, the moved one gets " (2)".
      else try { moveOne(src, abs(to), run); } catch { run.left.push({ from, to, levels: 0 }); }
      if (run.done.length) save(logged(1, run.left)); // 1: under way
    }
  }
  const next = logged(LAYOUT, run.left);
  if (save(next) && !next.left.length) settled.add(id);
  return next;
}

/** True when the old Documents\KaTuro holds anything of the teacher's (a file anywhere, or another folder). */
function hasTeacherFiles(dir) {
  const walk = (d, depth) => {
    let items;
    // A folder that cannot be read may hold files: keep using it rather than hide them.
    try { items = fs.readdirSync(d, { withFileTypes: true }); } catch { return true; }
    for (const it of items) {
      if (it.name === 'desktop.ini' || it.name === 'Thumbs.db') continue;
      if (!it.isDirectory()) return true;
      if (depth === 0 && !MAIN_FOLDERS.includes(it.name) && !OLD_FOLDERS.includes(it.name)) return true;
      if (depth > 12 || walk(path.join(d, it.name), depth + 1)) return true;
    }
    return false;
  };
  return walk(dir, 0);
}

/** Removes `dir` and the folders in it, deepest first, when they are empty. Only rmdirSync: a file is never deleted. */
function removeEmptyFolders(dir) {
  let items = [];
  try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const it of items) if (it.isDirectory()) removeEmptyFolders(path.join(dir, it.name));
  try { fs.rmdirSync(dir); } catch { /* not empty: kept */ }
}

function readSaved(settingsFile) {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile, 'utf-8'));
    if (typeof saved?.path === 'string' && path.isAbsolute(saved.path)) return path.resolve(saved.path);
  } catch { /* none saved yet */ }
  return null;
}

function saveHome(settingsFile, home) {
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(settingsFile, JSON.stringify({ path: path.resolve(home) }));
}

/**
 * Where the home folder is: the saved place; otherwise (first run) Desktop\Katuro Teaching
 * Assistant, or the old Documents\KaTuro when it already has the teacher's files. Saves the
 * choice. Does not create the folder (ensureHomeFolder does).
 */
function chooseHome({ settingsFile, desktopDir, documentsDir }) {
  const saved = readSaved(settingsFile);
  if (saved) return saved;
  let home = path.join(desktopDir, HOME_NAME);
  const legacy = documentsDir ? path.join(documentsDir, LEGACY_NAME) : null;
  if (legacy && fs.existsSync(legacy)) {
    if (hasTeacherFiles(legacy)) {
      home = legacy;
    } else {
      removeEmptyFolders(legacy);
    }
  }
  try { saveHome(settingsFile, home); } catch { /* chosen again next time */ }
  return home;
}

/**
 * True when `target` is `folder` itself or inside it. path.relative ignores letter case on
 * Windows; a name starting with ".." ("..cache") is still inside. Shared by the phone link,
 * the file access of the KaTuroDesk window and the backup.
 */
function isInsideFolder(target, folder) {
  const rel = path.relative(path.resolve(folder), path.resolve(target));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/** True when `dir` is the KaTuro home folder (any letter case, as Windows treats it). */
function isHomeFolder(dir, home) {
  return samePath(dir, home);
}

/**
 * Folders that are never renamed or deleted from KaTuroDesk: the home folder (and anything
 * holding it), its main folders and their KaTuro sub-folders, and the folder that is open (`roots`).
 */
function isProtectedPath(target, { home, roots = [] }) {
  if (home && isInsideFolder(home, target)) return true;
  if (home && [...MAIN_FOLDERS, ...SUB_FOLDERS].some((name) => samePath(target, path.join(home, ...name.split('/'))))) return true;
  return roots.some((r) => samePath(target, r));
}

const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
/** A file or folder name Windows accepts (no folders in it). → the trimmed name, or throws. */
function cleanName(name) {
  const n = String(name ?? '').trim();
  if (!n || n === '.' || n === '..') throw new Error('Type a name.');
  if (n.length > 200) throw new Error('That name is too long.');
  if (/[<>:"/\\|?*\x00-\x1f]/.test(n)) throw new Error('A name cannot have any of these: \\ / : * ? " < > |');
  if (/[. ]$/.test(n)) throw new Error('A name cannot end with a dot or a space.');
  if (RESERVED.test(n)) throw new Error('Windows keeps that name for itself. Choose another.');
  return n;
}

async function countTree(dir) {
  let files = 0;
  let bytes = 0;
  const walk = async (d) => {
    for (const it of await fs.promises.readdir(d, { withFileTypes: true })) {
      const p = path.join(d, it.name);
      if (it.isDirectory()) await walk(p);
      else if (it.isFile()) { files += 1; bytes += (await fs.promises.stat(p)).size; }
    }
  };
  await walk(dir);
  return { files, bytes };
}

const friendly = (err) => {
  if (['EPERM', 'EBUSY', 'EACCES'].includes(err?.code)) {
    return Object.assign(new Error('A file in your KaTuro folder is open in another program (Word, Excel...) or Windows would not allow the move. Close those files and try again.'), { code: 'BUSY' });
  }
  return err;
};

/**
 * Moves the home folder into `toParent` (keeping its name). Same drive: one rename. Another
 * drive: copy, check every file arrived, then remove the old folder. → the new home path.
 */
async function moveHome(from, toParent) {
  const src = path.resolve(from);
  const dest = path.join(path.resolve(toParent), path.basename(src));
  if (samePath(dest, src)) throw Object.assign(new Error('Your KaTuro folder is already there.'), { code: 'SAME' });
  if (isInsideFolder(dest, src)) throw Object.assign(new Error('Choose a place outside your KaTuro folder.'), { code: 'INSIDE' });
  if (!fs.existsSync(toParent) || !fs.statSync(toParent).isDirectory()) throw Object.assign(new Error('That folder was not found.'), { code: 'MISSING' });
  if (fs.existsSync(dest)) throw Object.assign(new Error(`There is already a folder named "${path.basename(src)}" there. Choose another place, or rename that folder first.`), { code: 'EXISTS' });
  if (!fs.existsSync(src)) {
    ensureHomeFolder(dest);
    return dest;
  }
  try {
    await fs.promises.rename(src, dest);
    return dest;
  } catch (err) {
    if (err.code !== 'EXDEV') throw friendly(err);
  }
  const before = await countTree(src);
  try {
    await fs.promises.cp(src, dest, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
    const after = await countTree(dest);
    if (after.files !== before.files || after.bytes !== before.bytes) throw new Error('Not every file was copied. Your KaTuro folder was left where it was.');
    // Something changed in the old place while copying: start again rather than lose it.
    const now = await countTree(src);
    if (now.files !== before.files || now.bytes !== before.bytes) throw new Error('Files changed in your KaTuro folder during the move. It was left where it was; try again.');
  } catch (err) {
    await fs.promises.rm(dest, { recursive: true, force: true }).catch(() => {});
    throw friendly(err);
  }
  // The copy is complete; a file that will not delete just stays behind in the old place.
  await fs.promises.rm(src, { recursive: true, force: true }).catch(() => {});
  return dest;
}

module.exports = {
  HOME_NAME,
  MAIN_FOLDERS,
  SUB_FOLDERS,
  MOVES,
  MOVES_FILE,
  CLASS_RECORD_TEMPLATE,
  newPathOf,
  readMoveLog,
  chooseHome,
  saveHome,
  ensureHomeFolder,
  isHomeFolder,
  isInsideFolder,
  isProtectedPath,
  cleanName,
  moveHome,
  samePath,
};
