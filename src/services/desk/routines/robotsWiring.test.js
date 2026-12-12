import { describe, it, expect, vi } from 'vitest';
import { CARDS } from './catalog.js';
import { checkRoutine, cleanRoutine } from './routine.js';
import { advanceRun, createRun } from './runRoutine.js';
import { AGENTS, agentOfCard } from '../agents/roster.js';

/** A routine from a list of [type, settings] in a row (each card wired to the one before). */
function chain(items) {
  const cards = items.map(([type, settings = {}], i) => ({ id: `c${i}`, type, settings }));
  const wires = cards.slice(1).map((c, i) => ({ from: cards[i].id, to: c.id }));
  return cleanRoutine({ id: 'r1', name: 'Robots', enabled: true, cards, wires }).routine;
}

const fake = (filesByTool = {}) => {
  const calls = [];
  return {
    calls,
    deps: {
      now: () => 1000,
      fileExists: () => true,
      folderFiles: () => [],
      notify: vi.fn(),
      runTasks: vi.fn(async (tasks) => {
        calls.push(tasks[0]);
        return { status: 'done', summary: `${tasks[0].tool} ok`, files: filesByTool[tasks[0].tool] || [`Lessons/${tasks[0].tool}.docx`] };
      }),
    },
  };
};

const DLL = ['do.dll', { subject: 'Science', gradeLevel: 'Grade 7', topic: 'Mixtures' }];
const TEST = { recordPath: 'Records/Grade 7 - Rizal - Science.xlsx', column: 'Written Work 3' };

describe('KaturoBot Automation: robots wired together', () => {
  it('every robot has a job on the Wiring Board, and every job belongs to one robot', () => {
    for (const a of AGENTS) expect(a.cards.length, a.id).toBeGreaterThan(0);
    for (const c of CARDS.filter((x) => x.kind === 'do')) expect(agentOfCard(c.type), c.type).toBeTruthy();
    expect(agentOfCard('do.slides').id).toBe('powerpoint');
    expect(agentOfCard('do.test').id).toBe('test-maker');
    expect(agentOfCard('do.intervention').id).toBe('intervention');
  });

  it('Lesson Plan Maker → PowerPoint Maker → Test Maker: the slides and the test follow the lesson plan it wrote', async () => {
    const r = chain([['when.manual'], DLL, ['do.slides'], ['do.test', TEST]]);
    expect(checkRoutine(r)).toEqual([]);
    const { deps, calls } = fake({ write_document: ['Lessons/Grade 7 - Rizal/DLL Mixtures.docx', 'Lessons/Grade 7 - Rizal/DLL Mixtures.pdf'], make_slides: ['Lessons/Mixtures.pptx'] });
    const run = await advanceRun(createRun(r), deps);
    expect(run.status).toBe('done');
    expect(calls.map((t) => t.tool)).toEqual(['write_document', 'make_slides', 'make_test']);
    expect(calls[1].args).toEqual({ lessonPath: 'Lessons/Grade 7 - Rizal/DLL Mixtures.docx' });
    // The test is wired after the slides: the lesson plan travelled down the wire with them.
    expect(calls[2].args).toEqual({ recordPath: TEST.recordPath, column: TEST.column, lessonPath: 'Lessons/Grade 7 - Rizal/DLL Mixtures.docx' });
    expect(run.outputs.c2).toEqual({ plug: 'docs', paths: ['Lessons/Mixtures.pptx'], lesson: 'Lessons/Grade 7 - Rizal/DLL Mixtures.docx' });
  });

  it('a robot that has nothing to work from says what it needs (never guesses)', () => {
    const noTopic = checkRoutine(chain([['when.manual'], ['do.slides']]));
    expect(noTopic.map((p) => p.text).join(' ')).toMatch(/"Make slides": type the topic, or join it after a robot that makes documents/);
    expect(checkRoutine(chain([['when.manual'], ['do.slides', { topic: 'Mixtures' }]]))).toEqual([]);
    expect(checkRoutine(chain([['when.manual'], ['do.test', { ...TEST }]])).map((p) => p.text).join(' ')).toMatch(/"Make a test": type the topic/);
    expect(checkRoutine(chain([['when.manual'], ['do.intervention']])).map((p) => p.text).join(' ')).toMatch(/choose the class record/);
    expect(checkRoutine(chain([['when.manual'], ['do.intervention', { recordPath: TEST.recordPath }]]))).toEqual([]);
  });

  it('when the lesson plan came out as a PDF only, the slides stop and ask instead of inventing a topic', async () => {
    const r = chain([['when.manual'], DLL, ['do.slides']]);
    const { deps, calls } = fake({ write_document: ['Lessons/DLL Mixtures.pdf'] });
    const run = await advanceRun(createRun(r), deps);
    expect(calls.map((t) => t.tool)).toEqual(['write_document']);
    expect(run.steps.c2).toMatchObject({ status: 'needs_info' });
    expect(run.steps.c2.summary).toMatch(/no lesson plan from the card before it, and no topic/);
  });

  it('Test Checker → Test Encoder → Intervention Teacher: the plan is for the class record the scores went into', async () => {
    const r = chain([
      ['when.manual'], ['get.folder', { folder: 'Inbox/Scans' }],
      ['do.checkPapers', { answerKeyPath: 'Lessons/Key.docx' }],
      ['ask.approve'], ['do.typeScores', { targetPath: TEST.recordPath, targetColumn: 'WW3' }],
      ['do.intervention'],
    ]);
    expect(checkRoutine(r)).toEqual([]);
    const { deps, calls } = fake({ check_answer_sheets: ['KaTuro Outputs/Scores.xlsx'], encode_scores: [] });
    deps.runTasks.mockImplementation(async (tasks) => {
      calls.push(tasks[0]);
      if (tasks[0].tool === 'encode_scores') return { status: 'done', summary: '30 score(s) typed', files: [] };
      return { status: 'done', summary: 'ok', files: tasks[0].tool === 'check_answer_sheets' ? ['KaTuro Outputs/Scores.xlsx'] : ['Interventions/Plan.docx'] };
    });
    const { decideRun } = await import('./runRoutine.js');
    const waiting = await advanceRun(createRun(r), deps);
    expect(waiting.status).toBe('waiting');
    const done = await advanceRun(decideRun(waiting, true), deps);
    expect(done.status).toBe('done');
    expect(calls.at(-1)).toMatchObject({ tool: 'plan_intervention', args: { recordPath: TEST.recordPath } });
  });
});
