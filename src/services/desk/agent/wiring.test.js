/**
 * The robots as one team in a chat request: one class for every maker, the teacher's attached
 * references for every maker, the test's class asked before anything runs, lesson plans named so
 * the next robots find them, and a cut-off reply retried with more room (not the same request).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { callGeminiProxy } from '../../geminiConfig';
import { wireMakers } from './deskAgent';
import { missingDetails } from './requiredDetails';
import { lessonFileBase } from './tools';
import { callDeskLLM } from './llm';
import { classOfRobotFile } from '../agents/roster';
import { latestLessonPath } from '../agents/agentRules';

vi.mock('../../geminiConfig', () => ({ callGeminiProxy: vi.fn() }));

beforeEach(() => callGeminiProxy.mockReset());

describe('one request, one team', () => {
  it('makers left without a class take the request\'s; attached references go to every maker', () => {
    const tasks = [
      { id: 't1', tool: 'write_document', args: { docType: 'dll', subject: 'Science', gradeLevel: 'Grade 7' } },
      { id: 't2', tool: 'make_slides', args: { topic: '' }, dependsOn: ['t1'] },
      { id: 't3', tool: 'make_test', args: { recordPath: 'Records/Grade 7 - Rizal - Science.xlsx', column: 'WW3' }, dependsOn: ['t1'] },
      { id: 't4', tool: 'use_template', args: { templatePath: 'Templates/DLL.docx', sourcePaths: ['Lessons/Own.pdf'] } },
      { id: 't5', tool: 'organize_folder', args: {} },
    ];
    wireMakers(tasks, ['Inbox/Module 3.pdf', 'Records/Grade 7 - Rizal - Science.xlsx', 'Templates/DLL.docx']);
    expect(tasks[1].args).toMatchObject({ subject: 'Science', gradeLevel: 'Grade 7', sourcePaths: ['Inbox/Module 3.pdf'] });
    expect(tasks[0].args.sourcePaths).toEqual(['Inbox/Module 3.pdf']);
    // A test has its class from its record: no subject is pushed onto it.
    expect(tasks[2].args.subject).toBeUndefined();
    expect(tasks[2].args.sourcePaths).toEqual(['Inbox/Module 3.pdf']);
    // What the planner named stays; other robots are not touched.
    expect(tasks[3].args.sourcePaths).toEqual(['Lessons/Own.pdf']);
    expect(tasks[4].args).toEqual({});
  });

  it('the class of a file in a robot\'s folder', () => {
    expect(classOfRobotFile('Lessons/Lesson Plan Maker/Science 7/DLL_-_Cells.docx')).toBe('Science 7');
    expect(classOfRobotFile('Lessons/Lesson Plan Maker/DLL.docx')).toBe('');
    expect(classOfRobotFile('Lessons/Science 7/Materials/Module.pdf')).toBe('');
  });
});

describe('asked before any robot starts', () => {
  it('a test needs its class and score column first; slides after a lesson need no topic', () => {
    const records = ['Records/Grade 7 - Rizal - Science.xlsx'];
    expect(missingDetails({ tool: 'make_test', args: {} }, { records })).toMatchObject({ missing: ['class', 'score column'], choices: ['Grade 7 - Rizal - Science'] });
    expect(missingDetails({ tool: 'make_test', args: { recordPath: records[0] } }, { records })).toMatchObject({ missing: ['score column'], choices: [] });
    expect(missingDetails({ tool: 'make_test', args: { recordPath: records[0], column: 'WW3' } }, { records })).toBeNull();
    expect(missingDetails({ tool: 'make_slides', args: {}, dependsOn: ['t1'] })).toBeNull();
    expect(missingDetails({ tool: 'make_slides', args: { lessonPath: 'Lessons/x.docx' } })).toBeNull();
    expect(missingDetails({ tool: 'make_slides', args: {} })).toMatchObject({ missing: ['topic'] });
  });
});

describe('lesson plans are named so the next robots find them', () => {
  it('"DLL - <title>" unless the title already says it', () => {
    expect(lessonFileBase('Photosynthesis - Science 7', 'dll')).toBe('DLL_-_Photosynthesis_-_Science_7');
    expect(lessonFileBase('Daily Lesson Log – Science 7', 'dll')).toBe('Daily_Lesson_Log_–_Science_7');
    expect(lessonFileBase('Cells', 'dlp')).toBe('DLP_-_Cells');
    expect(lessonFileBase('Letter to parents', 'letter')).toBe('Letter_to_parents');
    const dir = 'Lessons/Lesson Plan Maker/Science 7';
    expect(latestLessonPath([`${dir}/${lessonFileBase('Photosynthesis', 'dll')}.docx`], dir)).toBe(`${dir}/DLL_-_Photosynthesis.docx`);
  });
});

describe('a reply cut off at the limit', () => {
  it('is retried with more room, not the same request', async () => {
    callGeminiProxy
      .mockResolvedValueOnce({ text: '{"slides": [', finishReason: 'MAX_TOKENS' })
      .mockResolvedValueOnce({ text: '{"slides": []}', finishReason: 'STOP' });
    await expect(callDeskLLM({ prompt: 'x', json: true, maxTokens: 8192 })).resolves.toEqual({ slides: [] });
    const asked = callGeminiProxy.mock.calls.map((c) => JSON.stringify(c)).map((s) => Number(s.match(/"maxTokens":(\d+)/)?.[1]));
    expect(asked).toEqual([8192, 12288]);
  });

  it('stops at the ceiling instead of paying for the same cut-off reply', async () => {
    callGeminiProxy.mockResolvedValue({ text: '{"a": [', finishReason: 'MAX_TOKENS' });
    await expect(callDeskLLM({ prompt: 'x', json: true, maxTokens: 20000 })).rejects.toThrow(/cut off/);
    expect(callGeminiProxy).toHaveBeenCalledTimes(1);
  });
});
