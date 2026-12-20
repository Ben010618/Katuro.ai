import { describe, it, expect, vi, beforeEach } from 'vitest';
import { callGeminiProxy } from '../../geminiConfig';
import { createVirtualWorkspace } from '../../localFileSystem';
import { runDeskAgentTurn, clearAnswerMemory } from './deskAgent';
import { NEEDS_PLAN, isPlainQuestion, shownSoFar } from './plainQuestion';

vi.mock('../../geminiConfig', () => ({ callGeminiProxy: vi.fn() }));

describe('a general question is told from a job', () => {
  it.each(['What is formative assessment?', 'Give me three tips for a noisy class', 'How do I write a good objective?', 'Paano ko matutulungan ang mahiyain na bata?', 'Why is the sky blue?', 'Good morning Matt, what is photosynthesis?', 'Explain differentiated instruction'])('question: %s', (q) => expect(isPlainQuestion(q)).toBe(true));
  it.each(['Make a quiz on magnets', 'Can you write a letter to parents?', 'What is my schedule tomorrow?', 'Who in my class needs help?', 'Which of my learners are absent?', 'What is in this file?', 'Can you summarize the memo?', 'Gumawa ng lesson plan', 'What are the deadlines?', 'What does my DLL need?', 'yes', 'Grade 10 Dao po', 'Explain this'])('job: %s', (q) => expect(isPlainQuestion(q)).toBe(false));
  it('an answer to KaTuro\'s own question, or one with files, is planned', () => {
    expect(isPlainQuestion('What is an atom?', { asked: true })).toBe(false);
    expect(isPlainQuestion('What is an atom?', { attachedPaths: ['a.docx'] })).toBe(false);
  });
  it('the word that asks for the planner is never shown', () => {
    expect(['', 'NEE', 'NEEDS_TOOLS'].map(shownSoFar)).toEqual(['', '', '']);
    expect(shownSoFar('Never mind')).toBe('Never mind');
  });
});

describe('in the chat', () => {
  const ask = (prompt, more = {}) => runDeskAgentTurn({ prompt, workspace: createVirtualWorkspace('X'), user: { uid: 'u1' }, ...more });
  beforeEach(() => { clearAnswerMemory(); callGeminiProxy.mockReset(); });

  it('is asked with a short request and shown as it is written', async () => {
    callGeminiProxy.mockImplementation(async (o) => { o.onChunk('', 'An atom is'); o.onChunk('', 'An atom is the smallest part.'); return { text: 'An atom is the smallest part.', finishReason: 'STOP' }; });
    const seen = [];
    const res = await ask('What is an atom?', { onUpdate: ({ reply }) => reply && seen.push(reply) });
    expect(res.content).toBe('An atom is the smallest part.');
    expect(seen.slice(0, 2)).toEqual(['An atom is', 'An atom is the smallest part.']);
    expect(callGeminiProxy).toHaveBeenCalledTimes(1);
    const [o] = callGeminiProxy.mock.calls[0];
    expect(JSON.stringify(o.contents).length).toBeLessThan(9000);
    expect(o).toMatchObject({ tier: 'fast' });
    expect(o.responseMimeType).toBeUndefined();
  });

  it('one that needs the teacher\'s files after all goes to the planner, with nothing odd shown', async () => {
    callGeminiProxy.mockImplementationOnce(async (o) => { o.onChunk('', NEEDS_PLAN); return { text: NEEDS_PLAN, finishReason: 'STOP' }; })
      .mockImplementationOnce(async () => ({ text: JSON.stringify({ reply: 'Which class do you mean?', tasks: [] }), finishReason: 'STOP' }));
    const seen = [];
    const res = await ask('How is Rizal doing?'.replace('How is', 'How does') , { onUpdate: ({ reply }) => reply && seen.push(reply) });
    expect(res.content).toBe('Which class do you mean?');
    expect(seen.join()).not.toContain(NEEDS_PLAN);
  });
});
