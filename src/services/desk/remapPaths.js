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

// The saved settings that hold a path: a robot's file rule ("template"), My classes' "materialsFolder",
// a task's "attachedPaths" and the "files" its runs made, a prepared lesson's files ("path"), Explorer "pins"; "sheets" is a map
// (class → its score sheet). Text the teacher wrote (a task's prompt and name, notes) is never a path.
const PATH_KEYS = new Set(['path', 'paths', 'files', 'attachedPaths', 'template', 'templatePath', 'materialsFolder', 'guidePath', 'recordPath', 'listPath', 'pins']);
const MAP_KEYS = new Set(['sheets']);

/**
 * Saved settings with every path moved by `moveOne` (folderMoves.movedPathOf: an older folder's path
 * → where it is now). Any depth of objects and arrays, but only the values of the keys that hold
 * paths (PATH_KEYS, and each value of a MAP_KEYS map) change. → the same value when nothing moved.
 */
export function movedPaths(value, moveOne, key = '') {
  if (typeof value === 'string') return PATH_KEYS.has(key) ? moveOne(value) : value;
  if (Array.isArray(value)) {
    const next = value.map((v) => movedPaths(v, moveOne, key));
    return next.some((v, i) => v !== value[i]) ? next : value;
  }
  if (value && typeof value === 'object') {
    let changed = false;
    const next = {};
    for (const [k, v] of Object.entries(value)) {
      next[k] = movedPaths(v, moveOne, MAP_KEYS.has(key) ? 'path' : k);
      if (next[k] !== v) changed = true;
    }
    return changed ? next : value;
  }
  return value;
}
