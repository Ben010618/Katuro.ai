import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { trapTab } from './focusTrap.js';

// Stand-ins for the page: controls that take focus, and a dialog that lists them.
const doc = { activeElement: null };
const control = (id) => ({ id, focus() { doc.activeElement = this; } });
const dialog = (items) => ({ querySelectorAll: () => items });
const key = (k, shiftKey = false) => {
  const e = { key: k, shiftKey, prevented: false };
  e.preventDefault = () => { e.prevented = true; };
  return e;
};

describe('Tab stays inside a dialog', () => {
  beforeEach(() => { globalThis.document = doc; });
  afterEach(() => { delete globalThis.document; });

  it('goes round the dialog\'s controls, forwards and back, and comes back in from outside', () => {
    const [a, b, behind] = [control('a'), control('b'), control('behind')];
    const d = dialog([a, b]);
    b.focus();
    const e = key('Tab');
    expect(trapTab(e, d)).toBe(true);
    expect(e.prevented).toBe(true);
    expect(doc.activeElement.id).toBe('a');
    trapTab(key('Tab', true), d);
    expect(doc.activeElement.id).toBe('b');
    behind.focus();
    trapTab(key('Tab'), d);
    expect(doc.activeElement.id).toBe('a');
  });

  it('leaves other keys, and an empty or missing dialog, alone', () => {
    expect(trapTab(key('Escape'), dialog([control('a')]))).toBe(false);
    expect(trapTab(key('Tab'), null)).toBe(false);
    expect(trapTab(key('Tab'), dialog([]))).toBe(false);
  });
});
