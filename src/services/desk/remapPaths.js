/**
 * Workspace paths after a file or folder was renamed (newPath) or deleted (null): the path
 * itself and everything inside it follow, or are dropped. Other paths stay as they are.
 */
export function remapPaths(paths, oldPath, newPath) {
  const under = (p) => p === oldPath || p.startsWith(`${oldPath}/`);
  return paths.map((p) => (under(p) ? (newPath ? newPath + p.slice(oldPath.length) : null) : p)).filter(Boolean);
}

/** True when `p` is `folder` itself or inside it (workspace paths, forward slashes). */
export const isUnderPath = (p, folder) => p === folder || String(p).startsWith(`${folder}/`);

// A setting whose name says it holds a path ("templatePath", "folder", "materialsFolder", "sheets").
const PATH_KEY = /path|folder|file|sheet|template|guide|pin/i;

/**
 * Saved settings with every path moved by `moveOne` (katuroFolders.newPathOf: an older folder's path
 * → its numbered folder's). Any depth of objects and arrays. Only a path is changed: a string with a
 * folder in it ("Templates/DLP.docx"), or a lone folder name under a key that holds paths. Notes,
 * prompts and names stay as they are. → the same value when nothing moved.
 */
export function movedPaths(value, moveOne, key = '') {
  if (typeof value === 'string') return value.includes('/') || PATH_KEY.test(key) ? moveOne(value) : value;
  if (Array.isArray(value)) {
    const next = value.map((v) => movedPaths(v, moveOne, key));
    return next.some((v, i) => v !== value[i]) ? next : value;
  }
  if (value && typeof value === 'object') {
    let changed = false;
    const next = {};
    for (const [k, v] of Object.entries(value)) {
      next[k] = movedPaths(v, moveOne, k);
      if (next[k] !== v) changed = true;
    }
    return changed ? next : value;
  }
  return value;
}
