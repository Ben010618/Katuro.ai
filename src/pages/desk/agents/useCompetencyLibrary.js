import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDeskStore } from '../../../store/deskStore';
import { flattenFileTree, readFileBytes, writeFileToDirectory } from '../../../services/localFileSystem';
import { libraryFiles, reviewFile, syncLibrary } from '../../../services/desk/teaching/competencyLibrary';
import { libraryIo } from '../../../services/desk/teaching/libraryIo';
import { COMPETENCY_DIR } from '../../../services/desk/katuroFolders';

const nameOf = (p) => String(p).split('/').pop();

/**
 * The Competency library of the open KaTuro folder: its new and changed guides are read once when the panel opens.
 * → { lib, files, home, busy (the guide being read), error, change(path, shown, fn), addFile(path), readAgain(path) }
 */
export function useCompetencyLibrary() {
  const handle = useDeskStore((s) => s.workspace?.handle);
  const tree = useDeskStore((s) => s.workspace?.files);
  const refreshFiles = useDeskStore((s) => s.refreshFiles);
  const home = Boolean(handle?.katuroHome);
  const files = useMemo(() => flattenFileTree(tree || []), [tree]);
  const [lib, setLib] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const sync = useCallback(async (force = '') => {
    if (!home) return;
    setError('');
    const { readDocument } = await import('../../../services/desk/readers/index');
    const { callDeskLLM } = await import('../../../services/desk/agent/llm');
    const { createNameMasker } = await import('../../../services/desk/agent/privacy');
    const { hideKnownLearners } = await import('../../../services/desk/records/knownLearners');
    const masker = createNameMasker({ enabled: useDeskStore.getState().privacyMode !== false });
    const readFile = async (p, more) => readDocument({ bytes: await readFileBytes(handle, p), name: nameOf(p), ...more });
    let hidden = null; // the learners of the class records, read only when a guide goes to the AI
    const { lib: next } = await syncLibrary({
      io: libraryIo(handle),
      files,
      force,
      prune: true,
      masker,
      readParsed: (p) => readFile(p, { positions: true }),
      llm: async (opts) => {
        hidden ||= hideKnownLearners(masker, files, readFile);
        await hidden;
        return masker.guard(callDeskLLM)({ kind: 'task', ...opts });
      },
      onRead: (p) => setBusy(nameOf(p)),
    });
    setLib(next);
  }, [handle, files, home]);
  const guarded = useCallback((job) => job().catch((e) => setError(e?.message || 'The Competency library could not be read.')).finally(() => setBusy('')), []);

  // Files put in the folder while KaTuroDesk was open are seen too.
  useEffect(() => { if (home) refreshFiles?.(); }, [home, refreshFiles]);
  // Read again only when a guide is new, changed or gone.
  const stamp = libraryFiles(files).map((f) => `${f.path}|${f.lastModified}|${f.size}`).join('\n');
  useEffect(() => {
    if (home) guarded(sync);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the guides' stamp says when, not every new file list
  }, [home, handle, stamp]);

  return {
    lib, files, home, busy, error,
    // Only what was on the screen is changed or confirmed: a guide read again meanwhile is shown again first.
    change: (path, shown, fn) => guarded(async () => {
      const { lib: next, changed } = await reviewFile(libraryIo(handle), path, shown, fn);
      setLib(next);
      setError(changed ? `${nameOf(path)} changed while you were checking it, so nothing was done. Please check its new list.` : '');
    }),
    readAgain: (path) => guarded(() => sync(path)),
    // A copy goes in the library folder; the teacher's own file stays where it is.
    addFile: (path) => guarded(async () => {
      setBusy(nameOf(path));
      await writeFileToDirectory(handle, `${COMPETENCY_DIR}/${nameOf(path)}`, await readFileBytes(handle, path), 'application/octet-stream', { overwrite: false });
      await refreshFiles?.();
    }),
  };
}
