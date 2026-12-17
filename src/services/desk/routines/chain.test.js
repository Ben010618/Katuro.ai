import { describe, it, expect } from 'vitest';
import { cardForTask, chainToRoutine, chainName } from './chain.js';

const typeOf = (r, id) => r.cards.find((c) => c.id === id)?.type;
const wiresOf = (r) => r.wires.map((w) => `${typeOf(r, w.from)}>${typeOf(r, w.to)}`);

describe('a chat chain as a routine', () => {
  it('finds the card for a task; a letter is not a Daily Lesson Log', () => {
    expect(cardForTask({ tool: 'make_slides' })?.type).toBe('do.slides');
    expect(cardForTask({ tool: 'write_document', args: { docType: 'dll' } })?.type).toBe('do.dll');
    expect(cardForTask({ tool: 'write_document', args: { docType: 'dlp' } })?.type).toBe('do.dll');
    expect(cardForTask({ tool: 'write_document', args: { docType: 'letter' } })).toBeNull();
    expect(cardForTask({ tool: 'search_files' })).toBeNull();
  });

  it('draws lesson plan → slides and test, wired as the tasks depend on each other', () => {
    const out = chainToRoutine([
      { id: 't1', tool: 'write_document', args: { docType: 'dll', subject: 'Science', gradeLevel: 'Grade 7', topic: 'Mixtures' } },
      { id: 't2', tool: 'make_slides', args: { topic: 'Mixtures' }, dependsOn: ['t1'] },
      { id: 't3', tool: 'make_test', args: { topic: 'Mixtures', items: 20 }, dependsOn: ['t1'] },
    ]);
    const r = out.routine;
    expect(r.enabled).toBe(false);
    expect(wiresOf(r).sort()).toEqual(['do.dll>do.slides', 'do.dll>do.test', 'when.manual>do.dll']);
    expect(r.cards.find((c) => c.type === 'do.dll').settings).toMatchObject({ subject: 'Science', topic: 'Mixtures' });
    expect(out.leftOut).toEqual([]);
    // A DLP with the teacher's details keeps both on the card.
    const dlp = chainToRoutine([{ id: 't1', tool: 'write_document', args: { docType: 'dlp', subject: 'Math', gradeLevel: 'Grade 8', title: 'Slopes', instructions: 'Use the 4As' } }]).routine;
    expect(dlp.cards.find((c) => c.type === 'do.dll').settings).toMatchObject({ docType: 'dlp', instructions: 'Use the 4As' });
    expect(chainName(r)).toContain('→');
  });

  it('puts a sheet in front of the item analysis, folds the remedial package in, and names what it left out', () => {
    const out = chainToRoutine([
      { id: 'a', tool: 'analyze_scores', args: { path: 'Records/Quiz 1.xlsx' } },
      { id: 'b', tool: 'make_remedial_package', args: {}, dependsOn: ['a'] },
      { id: 'c', tool: 'search_files', label: 'Find the memo', args: {} },
    ]);
    const r = out.routine;
    expect(wiresOf(r).sort()).toEqual(['get.sheet>do.itemAnalysis', 'when.manual>get.sheet']);
    expect(r.cards.find((c) => c.type === 'get.sheet').settings.path).toBe('Records/Quiz 1.xlsx');
    expect(r.cards.find((c) => c.type === 'do.itemAnalysis').settings.remedial).toBe('yes');
    expect(out.leftOut).toEqual(['Find the memo']);
  });

  it('gives nothing when no task is a robot card', () => {
    expect(chainToRoutine([{ id: 'a', tool: 'search_files' }])).toBeNull();
    expect(chainToRoutine(null)).toBeNull();
  });
});
