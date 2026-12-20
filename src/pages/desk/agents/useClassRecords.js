import { useEffect, useState } from 'react';
import { useDeskStore } from '../../../store/deskStore';
import { readFileBytes } from '../../../services/localFileSystem';
import { isInRecords } from '../../../services/desk/records/classRecords';
import { detectClassRecords } from '../../../services/desk/records/recordDetect';
import { QUIZ_FILE } from '../../../services/desk/bubble/quiz';
import { columnIdOf, listTests } from '../../../services/desk/bubble/tests';
import { recordOf } from '../../../services/desk/teaching/testList';

/**
 * The class records in 6. Score Sheets, and the score columns other tests already use. files: the KaTuro folder's files
 * → { records: [{ path, name, cls, ready, why, note, learners, columns }] | null (being read), usedColumns: { [path]: [column id] } }
 */
export function useClassRecords(files) {
  const handle = useDeskStore((s) => s.workspace?.handle);
  const [found, setFound] = useState({ records: null, usedColumns: {} });
  // Read again only when a record or a test is new, changed or gone.
  const stamp = files.filter((f) => isInRecords(f.path) || f.path.endsWith(`/${QUIZ_FILE}`)).map((f) => `${f.path}|${f.lastModified}|${f.size}`).join('\n');
  useEffect(() => {
    if (!handle) return undefined;
    let alive = true;
    const read = async () => {
      const { readDocument } = await import('../../../services/desk/readers/index');
      const reads = new Map(); // each file once
      const readParsed = (p) => {
        if (!reads.has(p)) reads.set(p, readFileBytes(handle, p).then((bytes) => readDocument({ bytes, name: p.split('/').pop() })));
        return reads.get(p);
      };
      const records = [];
      for (const p of await detectClassRecords(files, readParsed)) records.push(recordOf(p, await readParsed(p).catch(() => null)));
      const usedColumns = {};
      const readText = async (p) => new TextDecoder().decode(await readFileBytes(handle, p));
      for (const { quiz } of await listTests({ paths: files.map((f) => f.path), readText })) {
        if (quiz.recordPath && quiz.column) (usedColumns[quiz.recordPath] ||= []).push(columnIdOf(quiz));
      }
      return { records, usedColumns };
    };
    read()
      .catch((err) => { console.warn('The class records could not be read:', err); return { records: [], usedColumns: {} }; })
      .then((x) => { if (alive) setFound(x); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the stamp says when, not every new file list
  }, [handle, stamp]);
  return found;
}
