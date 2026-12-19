/**
 * knownLearners.js — the learners of the teacher's class records (6. Score Sheets), for the name masker
 * (agent/privacy.js): hideKnownLearners runs once before a turn's first AI call, so a lesson plan, a report or a
 * file name that names one of them never leaves the computer with the name in it.
 *
 * A record is read once and kept by its date and size, so a chat turn reads nothing again. One that cannot be read
 * now (open in Excel, damaged) keeps the names it had; with none it is told (unread), never passed over in silence.
 */
import { isClassRecordPath, isRecordCandidate } from './classRecords.js';
import { rosterNames } from './learnerList.js';

const cache = new Map(); // path → { stamp, names }
const AT_ONCE = 4;

/** files: [{ path, lastModified?, size? }]; readParsed(path) → the parsed file. → { lists: [[name]], unread: [path] } */
export async function knownLearners(files = [], readParsed) {
  const records = files.filter((f) => /\.(xlsx|xlsm)$/i.test(f.path) && (isRecordCandidate(f.path) || isClassRecordPath(f.path)));
  const lists = [];
  const unread = [];
  const queue = records.entries();
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (const [i, f] of queue) {
      const stamp = `${f.lastModified || ''}:${f.size ?? ''}`;
      const had = cache.get(f.path);
      if (had?.stamp === stamp && stamp !== ':') { lists[i] = had.names; continue; }
      try {
        const parsed = await readParsed(f.path);
        if (!parsed?.sheets?.length) throw new Error('no sheets');
        const names = rosterNames(parsed);
        if (parsed.notWorkbook && !names.length) throw new Error('not a workbook');
        lists[i] = names;
        cache.set(f.path, { stamp, names: lists[i] });
      } catch {
        if (had) lists[i] = had.names;
        else unread.push(f.path);
      }
    }
  }));
  return { lists: lists.filter(Boolean), unread };
}

/** Everything the masker must know before the first AI call: the learners, and the files named after them. → { unread } */
export async function hideKnownLearners(masker, files = [], readParsed) {
  if (!masker.enabled) return { unread: [] };
  masker.addPaths(files.map((f) => f.path));
  const { lists, unread } = await knownLearners(files, readParsed);
  lists.forEach((names) => masker.addKnown(names));
  return { unread };
}

/** For tests: forget what was read. */
export const clearKnownLearners = () => cache.clear();
