import { describe, it, expect } from 'vitest';
import { toolCatalog, TOOL_NAMES } from './registry';

describe('the planner\'s tool list', () => {
  it('keeps every tool and its args; only the tools the request is about keep their whole description', () => {
    const all = toolCatalog();
    const focused = toolCatalog('Make a test for Grade 10 Dao Science on cells with bubble sheets');
    expect(focused.length).toBeLessThan(all.length * 0.8);
    for (const name of TOOL_NAMES) expect(focused).toContain(`- ${name}: `);
    expect((focused.match(/\n {2}args: /g) || []).length).toBe((all.match(/\n {2}args: /g) || []).length);
    const line = (text, name) => text.split('\n').find((l) => l.startsWith(`- ${name}: `));
    expect(line(focused, 'make_test')).toBe(line(all, 'make_test')); // about the request: whole
  });
});
