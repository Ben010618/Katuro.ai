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

  it('teachers\' short terms count, and a shortened description is never cut at "e.g."', () => {
    const all = toolCatalog();
    const line = (text, name) => text.split('\n').find((l) => l.startsWith(`- ${name}: `));
    const dlp = toolCatalog('Make a DLP');
    expect(line(dlp, 'write_document')).toBe(line(all, 'write_document'));
    expect(line(toolCatalog('convert to PDF'), 'convert_to_pdf')).toBe(line(all, 'convert_to_pdf'));
    const short = toolCatalog('hello');
    for (const l of short.split('\n').filter((x) => x.startsWith('- '))) expect(l).not.toMatch(/\(e\.g\.?…?$|\(e\.g\.$/);
    expect(line(short, 'revise_document').length).toBeGreaterThan(60);
  });
});
