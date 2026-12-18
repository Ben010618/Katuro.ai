/**
 * quietStorage.js — zustand's saved state in localStorage, written only when a saved part changed.
 *
 * zustand's persist saves after every change of the store, even one it does not keep (the folder
 * list, a progress count). This storage compares the kept parts with the last ones written (the
 * same objects = unchanged, as the store never edits one in place) and skips the write then.
 */
export function quietStorage(storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)) {
  const last = new Map(); // name → the state object last written
  const same = (a, b) => a && b && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => Object.is(a[k], b[k]));
  return {
    getItem(name) {
      const text = storage()?.getItem(name);
      if (text == null) return null;
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    },
    setItem(name, value) {
      if (last.get(name)?.version === value.version && same(last.get(name)?.state, value.state)) return;
      storage()?.setItem(name, JSON.stringify(value)); // a full storage throws: it is tried again next change
      last.set(name, value);
    },
    removeItem(name) {
      last.delete(name);
      storage()?.removeItem(name);
    },
  };
}
