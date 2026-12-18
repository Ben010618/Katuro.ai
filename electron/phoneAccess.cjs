/**
 * phoneAccess.cjs: what a linked phone may do in each folder (Settings → Phones → What phones
 * can see). KaTuroDesk decides; the phone only asks.
 *
 *   hidden  not shown on the phone
 *   view    browse and open files
 *   add     view, and send photos and files into it
 *   full    add, and rename, move and replace files (a replaced file is backed up first)
 *
 * A level belongs to a top folder of the KaTuro folder (1. Learning Materials, 2. Lesson Plans, …)
 * or to an outside folder the teacher added for phones, and covers everything inside it. Each phone
 * has its own levels; a folder nobody set uses its default:
 *   1. Learning Materials add (photos and files sent from the phone wait there for sorting) ·
 *   2. Lesson Plans, 3. Slides add · 4. Tests add (the phone saves answer keys and checks there) ·
 *   5. Checked Papers add (the scanner's reviewed batches go there, 1.35; when the teacher set a level for it,
 *   the older Checked Papers or Records, that level) · 6. Score Sheets, 7. Intervention Plans view (learners' records: scores go
 *   in through the checked Scores flow only) · other folders view · an outside folder view once the teacher adds it.
 * KaTuro Backups never goes above view. Files lying loose in the KaTuro folder are view.
 * 1. Learning Materials › School Papers (memos, letters, IPCRF: Records' before 1.35) has a level of
 * its own, Records' until the teacher sets it, and never above 1. Learning Materials' level.
 *
 * Phone paths: "1. Learning Materials/Week 1/Cells.pdf" inside the KaTuro folder; ":Science Dept/Quiz.docx"
 * inside the outside folder labelled "Science Dept" (":" cannot be in a Windows folder name,
 * so the two never mix).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { isInsideFolder } = require('./defaultFolders.cjs');

const LEVELS = ['hidden', 'view', 'add', 'full'];
const OUTSIDE = ':';
const BACKUPS = 'katuro backups';
const MAX_SHARED = 10;
// Never on the phone: dot-files, Office lock files, Windows' own files.
const HIDDEN = /^(\.|~\$|desktop\.ini$|thumbs\.db$|\$recycle\.bin$|system volume information$)/i;

const rank = (level) => LEVELS.indexOf(level);
const atLeast = (level, min) => rank(level) >= rank(min);
const validLevel = (level) => LEVELS.includes(level);

const homeKey = (topName) => `home:${String(topName).toLowerCase()}`;
const outKey = (id) => `out:${id}`;

function defaultLevel(key) {
  if (key === 'home:records') return 'view';
  if (key === 'home:lessons' || key === 'home:inbox') return 'add';
  return 'view';
}
const maxLevel = (key) => (key === homeKey(BACKUPS) ? 'view' : 'full');

// The robots' output folders were inside Records or Lessons before 1.33: until the teacher sets
// one on its own, it follows that folder's level (Records hidden → learners' scores stay hidden).
const FOLLOWS = Object.freeze({
  'home:checked papers': 'home:records',
  'home:score sheets': 'home:records',
  'home:intervention plans': 'home:records',
  'home:lesson plans': 'home:lessons',
  'home:slides': 'home:lessons',
  'home:tests': 'home:lessons',
  'home:documents': 'home:lessons',
});

// The numbered folders (1.35) hold what the older folders held. Until the teacher sets one on its
// own, it takes the lowest level of those older folders (the teacher's saved level, or their
// default): 6. Score Sheets and 7. Intervention Plans hold learners' records, so Records hidden →
// they stay hidden.
const FROM_OLD = Object.freeze({
  'home:1. learning materials': ['home:lessons', 'home:inbox', 'home:documents'],
  'home:2. lesson plans': ['home:lesson plans'],
  'home:3. slides': ['home:slides'],
  'home:4. tests': ['home:tests'],
  'home:5. checked papers': ['home:checked papers'],
  'home:6. score sheets': ['home:records', 'home:score sheets'],
  'home:7. intervention plans': ['home:records', 'home:intervention plans'],
  'home:1. learning materials/school papers': ['home:records'],
});
// Folders inside a top folder with a level of their own ("top/sub", lower case).
const SUB_FOLDERS = Object.freeze(['1. learning materials/school papers']);
const SCANS_TO = 'home:5. checked papers';
const subKeyOf = (top, sub) => {
  const name = `${top}/${String(sub || '').toLowerCase()}`;
  return SUB_FOLDERS.includes(name) ? homeKey(name) : null;
};

/** The level of `key` for a phone (its own setting, the older folders it follows, or the default), never above the folder's max. */
function levelFor(device, key) {
  const own = device?.access?.[key];
  let level;
  if (validLevel(own)) level = own;
  else if (FROM_OLD[key]) level = FROM_OLD[key].map((k) => levelFor(device, k)).reduce((a, b) => (rank(b) < rank(a) ? b : a));
  else level = FOLLOWS[key] ? levelFor(device, FOLLOWS[key]) : defaultLevel(key);
  // The scanner sends its reviewed batches into 5. Checked Papers (1.35): add, unless the teacher made a choice
  // for this folder, the older Checked Papers or Records (any level set there is kept as it is).
  const chose = (k) => validLevel(device?.access?.[k]);
  if (key === SCANS_TO && !validLevel(own) && !chose('home:checked papers') && !chose('home:records') && level === 'view') level = 'add';
  return rank(level) > rank(maxLevel(key)) ? maxLevel(key) : level;
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };

// A name part a phone may send. Never: .. or ., hidden names, ":" (NTFS streams such as
// "Records::$INDEX_ALLOCATION" open the folder under another name), a trailing dot or space
// (Windows drops them), control characters, or device names (CON, NUL, COM1, …).
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
const badPart = (p) => !p || p === '..' || p === '.' || HIDDEN.test(p) || /[:\u0000-\u001f]/.test(p) || /[. ]$/.test(p) || RESERVED.test(p);

/** The deepest part of `abs` that exists, as Windows really names it (long names, real case, shortcuts followed). */
function realExisting(abs, root) {
  let p = abs;
  while (!fs.existsSync(p) && isInsideFolder(path.dirname(p), root) && path.dirname(p) !== p) p = path.dirname(p);
  return real(p);
}

/**
 * A phone path → { root, rel, abs, key, label, phonePath } or null when it is not a place a phone
 * may name (bad name parts, an unknown outside folder, or a shortcut leading outside).
 * key is null for the KaTuro folder itself (its loose files are view only). The key comes from
 * the folder's real name on disk, so another spelling of it (a short 8.3 name, other case)
 * always gets that folder's own level.
 */
function resolvePhonePath(phonePath, { home, shared = [] }) {
  const clean = String(phonePath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const parts = clean ? clean.split('/') : [];
  let root;
  let label = '';
  let outside = null;
  let inner;
  if (parts[0]?.startsWith(OUTSIDE)) {
    const name = parts[0].slice(OUTSIDE.length).toLowerCase();
    outside = shared.find((s) => s.name.toLowerCase() === name);
    if (!outside) return null;
    root = outside.path;
    label = outside.name;
    inner = parts.slice(1);
  } else {
    root = home;
    inner = parts;
  }
  if (inner.some(badPart)) return null;
  const abs = path.resolve(root, ...inner);
  if (!isInsideFolder(abs, root)) return null;
  // Where it really is: the deepest existing part, shortcuts (junctions, links) followed. It must
  // still be inside the folder, also for a place not made yet (a new folder below a shortcut).
  const realRoot = real(root);
  const found = realExisting(abs, root);
  if (!isInsideFolder(found, realRoot)) return null;
  const realParts = path.relative(realRoot, found).split(path.sep).filter(Boolean);
  // The real names count too: ".git" sent as its short name GIT~1 is still hidden.
  if (realParts.some((p) => HIDDEN.test(p))) return null;
  const realTop = realParts[0] || '';
  // The first folder inside: its real name when it exists, else the name sent (a folder not made yet).
  const top = (realTop || inner[0] || '').toLowerCase();
  let key;
  if (outside) key = top === BACKUPS ? `${outKey(outside.id)}|backups` : outKey(outside.id);
  else key = inner.length ? (subKeyOf(top, realParts[1] || inner[1]) || homeKey(top)) : null;
  const rel = inner.join('/');
  return { root, rel, abs, key, label, phonePath: label ? [`${OUTSIDE}${label}`, ...inner].join('/') : rel };
}

/** The level a phone has at a resolved place. */
function levelAt(device, place) {
  if (!place.key) return 'view';
  if (place.key.endsWith('|backups')) {
    const outer = levelFor(device, place.key.slice(0, -'|backups'.length));
    return atLeast(outer, 'view') ? 'view' : 'hidden';
  }
  const level = levelFor(device, place.key);
  // A folder with its own level never shows more than the folder it is in.
  const parent = place.key.includes('/') ? levelFor(device, place.key.slice(0, place.key.lastIndexOf('/'))) : level;
  return rank(parent) < rank(level) ? parent : level;
}

/** An absolute path inside a place's root → its phone path. */
function phonePathOf(place, abs) {
  const rel = path.relative(place.root, abs).split(path.sep).join('/');
  return place.label ? (rel ? `${OUTSIDE}${place.label}/${rel}` : `${OUTSIDE}${place.label}`) : rel;
}

/** The KaTuro folder's top folders (for Settings), Backups last. */
function homeFolders(home) {
  let names = [];
  try {
    names = fs.readdirSync(home, { withFileTypes: true }).filter((e) => e.isDirectory() && !HIDDEN.test(e.name)).map((e) => e.name);
  } catch { /* the KaTuro folder is made on start; empty until then */ }
  // The folders with a level of their own, under their real names, when they are there.
  for (const sub of SUB_FOLDERS) {
    const [top, inner] = sub.split('/');
    const topName = names.find((n) => n.toLowerCase() === top);
    let real = null;
    try { real = topName && fs.readdirSync(path.join(home, topName), { withFileTypes: true }).find((e) => e.isDirectory() && e.name.toLowerCase() === inner); } catch { /* not there */ }
    if (real) names.push(`${topName}/${real.name}`);
  }
  // The numbered folders sort 1 to 7 by their names; KaTuro Backups last.
  const order = (n) => (n.toLowerCase() === BACKUPS ? 1 : 0);
  return names.sort((a, b) => order(a) - order(b) || a.localeCompare(b));
}

/**
 * Checks a folder the teacher wants phones to see. → { id, name, path } or throws with a plain
 * reason. Refused: drive roots, Windows and program folders, app data, the teacher's whole user
 * folder (or one holding it), the KaTuro folder itself (it is already there) and folders that
 * overlap one already added.
 */
function checkSharedFolder(dir, { home, shared = [], profile, protectedPaths = [], systemPaths = [] }) {
  const fail = (msg) => { throw Object.assign(new Error(msg), { code: 'NOT_ALLOWED' }); };
  if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) fail('That folder cannot be found.');
  if (shared.length >= MAX_SHARED) fail(`Up to ${MAX_SHARED} folders can be added for phones.`);
  const abs = real(path.resolve(dir));
  const both = [path.resolve(dir), abs];
  const overlaps = (a, b) => isInsideFolder(a, b) || isInsideFolder(b, a);
  // Hidden folders (.ssh, .aws, …) often hold keys and passwords.
  if (both.some((p) => p.split(path.sep).some((part) => part.startsWith('.') && part !== '.' && part !== '..'))) fail('Hidden folders cannot be shown on the phone.');
  if (both.some((p) => path.parse(p).root === p)) fail('Choose a folder, not a whole drive.');
  for (const sys of systemPaths.filter(Boolean)) if (both.some((p) => isInsideFolder(p, sys))) fail('Windows and program folders cannot be shown on the phone.');
  for (const keep of protectedPaths.filter(Boolean)) if (both.some((p) => isInsideFolder(keep, p))) fail('That folder holds KaTuroDesk\'s own files. Choose a folder with your school files.');
  if (profile && both.some((p) => isInsideFolder(profile, p))) fail('That is your whole user folder. Choose a folder inside it, for example Documents\\Science.');
  if (home && both.some((p) => overlaps(p, home) || overlaps(p, real(home)))) fail('Your KaTuro folder is already on the phone. Set its folders\' levels in the list.');
  for (const s of shared) if (both.some((p) => overlaps(p, s.path) || overlaps(p, real(s.path)))) fail(`That folder overlaps "${s.name}", which phones can already see.`);
  const base = path.basename(abs).replace(/[/:]/g, ' ').trim() || 'Folder';
  const taken = new Set(shared.map((s) => s.name.toLowerCase()));
  let name = base;
  for (let i = 2; taken.has(name.toLowerCase()); i += 1) name = `${base} (${i})`;
  return { id: crypto.randomBytes(6).toString('base64url'), name, path: abs, addedAt: new Date().toISOString() };
}

/**
 * Why the KaTuro folder may not be moved to `dest` (a message), or null. Phones see the home
 * folder with its own levels, so it must not land inside (or around) a folder already shown to
 * phones, KaTuroDesk's own files, or Windows and program folders.
 */
function homePlaceProblem(dest, { shared = [], protectedPaths = [], systemPaths = [] }) {
  const resolved = path.resolve(dest);
  const both = [resolved, path.join(real(path.dirname(resolved)), path.basename(resolved))];
  const overlaps = (a, b) => isInsideFolder(a, b) || isInsideFolder(b, a);
  for (const sys of systemPaths.filter(Boolean)) if (both.some((p) => isInsideFolder(p, sys))) return 'Windows and program folders cannot hold your KaTuro folder.';
  for (const keep of protectedPaths.filter(Boolean)) if (both.some((p) => overlaps(p, keep))) return "That place holds KaTuroDesk's own files. Choose another.";
  for (const s of shared) if (both.some((p) => overlaps(p, s.path) || overlaps(p, real(s.path)))) return `That place overlaps "${s.name}", which phones can already see. Choose another, or remove it in Settings → Phones first.`;
  return null;
}

module.exports = { homePlaceProblem, LEVELS, OUTSIDE, HIDDEN, badPart, atLeast, validLevel, homeKey, outKey, defaultLevel, maxLevel, levelFor, levelAt, resolvePhonePath, phonePathOf, homeFolders, checkSharedFolder };
