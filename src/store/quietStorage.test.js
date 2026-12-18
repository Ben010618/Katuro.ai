import { describe, it, expect } from 'vitest';
import { quietStorage } from './quietStorage';

describe('quietStorage', () => {
  const memory = () => {
    const m = new Map();
    let writes = 0;
    return { m, get writes() { return writes; }, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { writes += 1; m.set(k, v); }, removeItem: (k) => m.delete(k) };
  };

  it('writes only when a kept part is a new object (a progress tick or a folder list is not)', () => {
    const mem = memory();
    const st = quietStorage(() => mem);
    const rules = { a: 1 };
    st.setItem('x', { state: { rules, n: 1 }, version: 0 });
    st.setItem('x', { state: { rules, n: 1 }, version: 0 }); // a new wrapper, same parts
    expect(mem.writes).toBe(1);
    st.setItem('x', { state: { rules: { a: 2 }, n: 1 }, version: 0 });
    expect(mem.writes).toBe(2);
    expect(st.getItem('x')).toEqual({ state: { rules: { a: 2 }, n: 1 }, version: 0 });
  });

  it('reads nothing from a broken save, and writes again after a remove', () => {
    const mem = memory();
    mem.m.set('x', '{broken');
    const st = quietStorage(() => mem);
    expect(st.getItem('x')).toBeNull();
    const state = { a: 1 };
    st.setItem('x', { state, version: 0 });
    st.removeItem('x');
    st.setItem('x', { state, version: 0 });
    expect(mem.writes).toBe(2);
  });

  it('tries again after a write that failed (storage full)', () => {
    const mem = memory();
    let full = true;
    const st = quietStorage(() => ({ ...mem, setItem: (k, v) => { if (full) throw new Error('QuotaExceededError'); mem.setItem(k, v); } }));
    const state = { a: 1 };
    expect(() => st.setItem('x', { state, version: 0 })).toThrow();
    full = false;
    st.setItem('x', { state, version: 0 });
    expect(mem.writes).toBe(1);
  });
});
