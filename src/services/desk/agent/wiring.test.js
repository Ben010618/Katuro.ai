/**
 * The robots as one team in a chat request: one class for every maker, the teacher's attached
 * references for every maker, the test's class asked before anything runs, lesson plans named so
 * the next robots find them, and a cut-off reply retried with more room (not the same request).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { callGeminiProxy } from '../../geminiConfig';
import { wireMakers } from './deskAgent';
import { missingDetails, classInText } from './requiredDetails';
import { lessonFileBase } from './tools';
import { callDeskLLM } from './llm';
import { classOfRobotFile } from '../agents/roster';
import { latestLessonPath, lessonTemplateKind, classOf } from '../agents/agentRules';

vi.mock('../../geminiConfig', () => ({ callGeminiProxy: vi.fn() }));

beforeEach(() => callGeminiProxy.mockReset());

describe('one request, one team', () => {
  it('makers left without a class take the request\'s; attached references go to every maker', () => {
    const tasks = [
      { id: 't1', tool: 'write_document', args: { docType: 'dll', subject: 'Science', gradeLevel: 'Grade 7' } },
      { id: 't2', tool: 'make_slides', args: { topic: '' }, dependsOn: ['t1'] },
      { id: 't3', tool: 'make_test', args: { recordPath: '6. Score Sheets/Grade 7 - Rizal - Science.xlsx', column: 'WW3' }, dependsOn: ['t1'] },
      { id: 't4', tool: 'use_template', args: { templatePath: '2. Lesson Plans/Lessonplan templates/DLL.docx', sourcePaths: ['1. Learning Materials/Learning Materials/Own.pdf'] } },
      { id: 't5', tool: 'organize_folder', args: {} },
    ];
    wireMakers(tasks, ['1. Learning Materials/Module 3.pdf', '6. Score Sheets/Grade 7 - Rizal - Science.xlsx', '2. Lesson Plans/Lessonplan templates/DLL.docx']);
    expect(tasks[1].args).toMatchObject({ subject: 'Science', gradeLevel: 'Grade 7', sourcePaths: ['1. Learning Materials/Module 3.pdf'] });
    expect(tasks[0].args.sourcePaths).toEqual(['1. Learning Materials/Module 3.pdf']);
    // A test has its class from its record: no subject is pushed onto it.
    expect(tasks[2].args.subject).toBeUndefined();
    expect(tasks[2].args.sourcePaths).toEqual(['1. Learning Materials/Module 3.pdf']);
    // What the planner named stays; other robots are not touched.
    expect(tasks[3].args.sourcePaths).toEqual(['1. Learning Materials/Learning Materials/Own.pdf']);
    expect(tasks[4].args).toEqual({});
  });

  it('a letter keeps its own place; a template is never a reference; the class can come from the teacher\'s words', () => {
    const tasks = [
      { id: 't1', tool: 'use_template', args: { templatePath: '1. Learning Materials/Learning Materials/My DLL format.docx' } },
      { id: 't2', tool: 'make_slides', args: {} },
      { id: 't3', tool: 'write_document', args: { docType: 'letter' } },
    ];
    wireMakers(tasks, ['1. Learning Materials/Learning Materials/My DLL format.docx', '1. Learning Materials/Module.pdf'], 'Make a DLL and slides for Science 7 from my module');
    expect(tasks[0].args).toMatchObject({ subject: 'Science', gradeLevel: 'Grade 7', sourcePaths: ['1. Learning Materials/Module.pdf'] });
    expect(tasks[1].args).toMatchObject({ subject: 'Science', gradeLevel: 'Grade 7', sourcePaths: ['1. Learning Materials/Module.pdf'] });
    expect(tasks[2].args.subject).toBeUndefined();
    const none = [{ id: 't1', tool: 'make_slides', args: {} }];
    wireMakers(none, [], 'make slides about volcanoes');
    expect(none[0].args.subject).toBeUndefined();
  });

  it('lesson templates: a Daily Lesson Plan is a DLP, a Lesson Logistics memo is no lesson; Kinder is a class', () => {
    expect(lessonTemplateKind({ templatePath: '2. Lesson Plans/Lessonplan templates/Daily Lesson Plan.docx' })).toBe('dlp');
    expect(lessonTemplateKind({ templatePath: '2. Lesson Plans/Lessonplan templates/Daily_Lesson_Log.docx' })).toBe('dll');
    expect(lessonTemplateKind({ templatePath: '2. Lesson Plans/Lessonplan templates/DLPTemplate.docx' })).toBe('dlp');
    expect(lessonTemplateKind({ templatePath: '2. Lesson Plans/Lessonplan templates/My Format.docx', instructions: 'DLP for Science 7' })).toBe('dlp');
    expect(lessonTemplateKind({ templatePath: '2. Lesson Plans/Lessonplan templates/Lesson Logistics Memo.docx' })).toBe('');
    expect(lessonTemplateKind({ templatePath: '2. Lesson Plans/Lessonplan templates/LessonLogTemplate.docx' })).toBe('dll');
    // The template's name wins over the job's words.
    expect(lessonTemplateKind({ templatePath: '2. Lesson Plans/Lessonplan templates/DLP_Template.docx', instructions: 'Make my DLP from the attached DLL for week 3' })).toBe('dlp');
    expect(classInText('slides for Kinder Math')).toEqual({ subject: expect.any(String), gradeLevel: 'Kinder' });
    expect(classOf({ subject: 'Math', gradeLevel: 'Kinder' }, [{ id: 'k', subject: 'Math', grade: 'Kindergarten' }])).toMatchObject({ subject: 'Math', grade: 'Kindergarten', id: 'k' });
  });

  it('the class of a file in a robot\'s folder', () => {
    expect(classOfRobotFile('2. Lesson Plans/Science 7/DLL_-_Cells.docx')).toBe('Science 7');
    expect(classOfRobotFile('2. Lesson Plans/DLL.docx')).toBe('');
    // The Doc Processing Head's folder (two deep) by class too; a file loose in a robot's folder has no class.
    expect(classOfRobotFile('1. Learning Materials/Learning Materials/Science 7/Materials/Module.pdf')).toBe('Science 7');
    expect(classOfRobotFile('1. Learning Materials/Learning Materials/Module.pdf')).toBe('');
    expect(classOfRobotFile('Seminars/Science 7/Notes.docx')).toBe('');
  });
});

describe('asked before any robot starts', () => {
  it('a test needs its class and score column first; slides after a lesson need no topic', () => {
    const records = ['6. Score Sheets/Grade 7 - Rizal - Science.xlsx'];
    expect(missingDetails({ tool: 'make_test', args: {} }, { records })).toMatchObject({ missing: ['class', 'score column'], choices: ['Grade 7 - Rizal - Science'] });
    expect(missingDetails({ tool: 'make_test', args: { recordPath: records[0] } }, { records })).toMatchObject({ missing: ['score column'], choices: [] });
    expect(missingDetails({ tool: 'make_test', args: { recordPath: records[0], column: 'WW3' } }, { records })).toBeNull();
    expect(missingDetails({ tool: 'make_slides', args: {}, dependsOn: ['t1'] })).toBeNull();
    expect(missingDetails({ tool: 'make_slides', args: { lessonPath: '1. Learning Materials/Learning Materials/x.docx' } })).toBeNull();
    expect(missingDetails({ tool: 'make_slides', args: {} })).toMatchObject({ missing: ['topic'] });
  });
});

describe('lesson plans are named so the next robots find them', () => {
  it('"DLL - <title>" unless the title already says it', () => {
    expect(lessonFileBase('Photosynthesis - Science 7', 'dll')).toBe('DLL_-_Photosynthesis_-_Science_7');
    expect(lessonFileBase('Daily Lesson Log – Science 7', 'dll')).toBe('Daily_Lesson_Log_–_Science_7');
    expect(lessonFileBase('Cells', 'dlp')).toBe('DLP_-_Cells');
    expect(lessonFileBase('Letter to parents', 'letter')).toBe('Letter_to_parents');
    // Every name the lookup must find later, with or without a prefix.
    for (const title of ['Lesson Plans in Science 7', 'Daily Lesson in Photosynthesis', 'Lessonplan Photosynthesis', 'Photosynthesis']) {
      const f = `2. Lesson Plans/Science 7/${lessonFileBase(title, 'dlp')}.docx`;
      expect(latestLessonPath([f], '2. Lesson Plans/Science 7')).toBe(f);
    }
    const dir = '2. Lesson Plans/Science 7';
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

  it('a failed pro call (Presentation Maker) is retried once on the standard model', async () => {
    callGeminiProxy
      .mockRejectedValueOnce(Object.assign(new Error('Gemini stream error: deadline'), { code: 'internal' }))
      .mockResolvedValueOnce({ text: '{"slides": [1]}', finishReason: 'STOP' });
    await expect(callDeskLLM({ prompt: 'x', json: true, tier: 'power' })).resolves.toEqual({ slides: [1] });
    const tiers = callGeminiProxy.mock.calls.map((c) => JSON.stringify(c).match(/"tier":"(\w+)"/)?.[1]);
    expect(tiers).toEqual(['power', 'standard']);
  });

  it('stops at the ceiling instead of paying for the same cut-off reply', async () => {
    callGeminiProxy.mockResolvedValue({ text: '{"a": [', finishReason: 'MAX_TOKENS' });
    await expect(callDeskLLM({ prompt: 'x', json: true, maxTokens: 20000 })).rejects.toThrow(/cut off/);
    expect(callGeminiProxy).toHaveBeenCalledTimes(1);
  });
});
