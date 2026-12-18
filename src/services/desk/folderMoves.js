/**
 * folderMoves.js — where a file of an older KaTuro folder is now, by what KaTuroDesk really moved
 * (1.35). electron/defaultFolders.cjs writes each move in the KaTuro folder's move log
 * (.katuro-moves.json), with the name the file or folder got: "Quiz 1" moved beside a test of the
 * same name became "Quiz 1 (2)". Saved settings, pins, the file index and the tests' saved paths
 * follow that log; a path it does not name follows the folders' general moves (katuroFolders.newPathOf).
 *
 * The log is read once when the KaTuro folder opens (loadFolderMoves); until then, and in any
 * other folder, only the general moves apply.
 */
import { newPathOf } from './katuroFolders.js';

export const MOVES_FILE = '.katuro-moves.json';

const clean = (p) => String(p ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
const lower = (p) => clean(p).toLowerCase();
const under = (p, folder) => p === folder || p.startsWith(`${folder}/`);

let byFrom = []; // [{ from, to }] the longest older place first
let byTo = []; // the longest new place first
let loaded = false;

/** The move log's text → { layout, moves: [{ from, to }] }, or null when it is not one. */
export function parseMoveLog(text) {
  try {
    const log = typeof text === 'string' ? JSON.parse(text) : text;
    if (!log || typeof log !== 'object' || !Array.isArray(log.moves)) return null;
    const moves = log.moves.filter((m) => typeof m?.from === 'string' && typeof m?.to === 'string' && m.from && m.to)
      .map((m) => ({ from: clean(m.from), to: clean(m.to) }));
    return { layout: Number(log.layout) || 0, moves };
  } catch {
    return null;
  }
}

/** Uses this move log (its text or object; null = none) from now on. */
export function setFolderMoves(log) {
  const moves = (log && Array.isArray(log.moves) ? log : parseMoveLog(log))?.moves || [];
  byFrom = [...moves].sort((a, b) => b.from.length - a.from.length);
  byTo = [...moves].sort((a, b) => b.to.length - a.to.length);
  loaded = Boolean(log);
}

/** True once a move log is in use (the KaTuro folder's was read). */
export const movesLoaded = () => loaded;

/**
 * Where an older path ("Lessons/Tests/G7/Quiz 1/KaTuro check.json") is now: the move log's exact
 * entry or the folder it moved with ("4. Tests/G7/Quiz 1 (2)/…"), else the folders' general move.
 * Any other path comes back as it was.
 */
export function movedPathOf(path) {
  const p = clean(path);
  const low = p.toLowerCase();
  for (const m of byFrom) {
    const f = m.from.toLowerCase();
    if (under(low, f)) return m.to + p.slice(m.from.length);
  }
  return newPathOf(path);
}

/** Where a moved path came from, by the move log ("6. Score Sheets/G7.xlsx" → "Records/G7.xlsx"), or ''. */
export function oldPathOf(path) {
  const p = clean(path);
  const low = p.toLowerCase();
  for (const m of byTo) {
    const t = m.to.toLowerCase();
    if (under(low, t)) return m.from + p.slice(m.to.length);
  }
  return '';
}

/** True for a path moved in from `folder` ("Records"), by the move log. */
export const cameFrom = (path, folder) => under(lower(oldPathOf(path)), lower(folder));

/**
 * True only for a file the move log names itself as moved in from `folder` — not a file that is now
 * in a folder that moved (it may have been put there after the move).
 */
export function fileCameFrom(path, folder) {
  const low = lower(path);
  const f = lower(folder);
  return byTo.some((m) => m.to.toLowerCase() === low && under(m.from.toLowerCase(), f));
}

/**
 * Reads the KaTuro folder's move log (readText(path) → its text) and uses it. → the log, or null
 * (none: a folder made by 1.35 or later, or not the KaTuro folder).
 */
export async function loadFolderMoves(readText) {
  let log = null;
  try { log = parseMoveLog(await readText(MOVES_FILE)); } catch { /* no log */ }
  setFolderMoves(log);
  return log;
}
