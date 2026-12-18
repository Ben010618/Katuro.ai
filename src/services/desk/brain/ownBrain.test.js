import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';

const contents = [{ role: 'user', parts: [{ text: 'Hello' }] }];
const status = (over = {}) => ({ provider: 'openai', model: 'gpt-x', baseUrl: 'https://api.openai.com/v1', enabled: true, hasKey: true, keyHint: '…1234', canEncrypt: true, ...over });

function desktop(brain) {
  globalThis.window = { katuroDeskApi: { brain } };
}

describe("KaTuroDesk's first brain: the teacher's own key", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => { delete globalThis.window; });

  it('answers through the key when it is on; streaming views still get the text', async () => {
    const call = vi.fn(async () => ({ text: 'From my key', finishReason: 'STOP' }));
    desktop({ status: async () => status(), call });
    const { tryOwnBrain } = await import('./ownBrain');
    const onChunk = vi.fn();
    expect(await tryOwnBrain({ contents, temperature: 0.2, maxTokens: 100, onChunk })).toEqual({ text: 'From my key', finishReason: 'STOP', engine: 'own' });
    expect(call).toHaveBeenCalledWith({ contents, temperature: 0.2, maxTokens: 100, responseMimeType: undefined });
    expect(onChunk).toHaveBeenCalledWith('From my key', 'From my key');
  });

  it('a key that cannot answer says why (the KaTuro AI may still answer), remembered for the tab', async () => {
    const call = vi.fn(async () => ({ error: 'The key has no credit left.', status: 402 }));
    desktop({ status: async () => status(), call });
    const { tryOwnBrain, lastOwnBrainResult } = await import('./ownBrain');
    expect(await tryOwnBrain({ contents, waits: [0, 0] })).toEqual({ failed: { message: 'The key has no credit left.', status: 402 } });
    expect(call).toHaveBeenCalledTimes(1); // no credit: asking again cannot help
    expect(lastOwnBrainResult()).toMatchObject({ ok: false, message: 'The key has no credit left.' });
  });

  it('a view that shows text as it is written gets the key\'s answer piece by piece, with the job\'s thinking level', async () => {
    const callStream = vi.fn(async (req, onText) => { onText('Hel'); onText('Hello'); return { text: 'Hello', finishReason: 'STOP' }; });
    desktop({ status: async () => status(), call: vi.fn(), callStream });
    const { tryOwnBrain } = await import('./ownBrain');
    const onChunk = vi.fn();
    expect(await tryOwnBrain({ contents, thinking: 'low', onChunk })).toMatchObject({ text: 'Hello', engine: 'own' });
    expect(callStream.mock.calls[0][0]).toMatchObject({ thinking: 'low' });
    expect(onChunk.mock.calls).toEqual([['Hel', 'Hel'], ['Hello', 'Hello']]); // not sent a third time
  });

  it('a busy service, a per-minute limit or a dropped connection: the key is asked again first', async () => {
    const replies = [{ error: 'busy', status: 503 }, { error: 'limit', status: 429 }, { text: 'Third time', finishReason: 'STOP' }];
    const call = vi.fn(async () => replies.shift());
    desktop({ status: async () => status(), call });
    const { tryOwnBrain } = await import('./ownBrain');
    expect(await tryOwnBrain({ contents, waits: [0, 0] })).toMatchObject({ text: 'Third time', engine: 'own' });
    expect(call).toHaveBeenCalledTimes(3);
  });

  it('a timeout is not asked again (it already waited)', async () => {
    const call = vi.fn(async () => ({ error: 'The operation was aborted due to timeout', status: 0 }));
    desktop({ status: async () => status(), call });
    const { tryOwnBrain } = await import('./ownBrain');
    expect((await tryOwnBrain({ contents, waits: [0, 0] })).failed.status).toBe(0);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('when the key and the KaTuro AI both fail, the teacher hears about the key (not KaTuro\'s limit)', async () => {
    desktop({ status: async () => status(), call: async () => ({ error: 'The key was not accepted (check it, or whether it is still active).', status: 401 }) });
    vi.doMock('firebase/functions', () => ({
      getFunctions: () => ({}),
      httpsCallable: () => async () => { const e = new Error('limit'); e.code = 'functions/resource-exhausted'; e.details = { dailyLimit: true }; throw e; },
    }));
    const { callGeminiProxy } = await import('../../geminiConfig');
    const err = await callGeminiProxy({ action: 'desk_agent_task', contents, maxTokens: 50 }).catch((e) => e);
    expect(err.ownKey).toBe(true);
    expect(err.dailyLimit).toBeUndefined();
    expect(err.message).toBe('Your AI key could not answer: The key was not accepted (check it, or whether it is still active).');
    vi.doUnmock('firebase/functions');
  });

  it('off, no key, no model, or a voice clip on a non-Gemini service: the KaTuro AI answers', async () => {
    const call = vi.fn();
    for (const s of [status({ enabled: false }), status({ hasKey: false, baseUrl: '' }), status({ model: '' })]) {
      vi.resetModules();
      desktop({ status: async () => s, call });
      const { tryOwnBrain } = await import('./ownBrain');
      expect(await tryOwnBrain({ contents })).toBeNull();
    }
    vi.resetModules();
    desktop({ status: async () => status(), call });
    const { tryOwnBrain } = await import('./ownBrain');
    expect(await tryOwnBrain({ contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data: 'x' } }] }] })).toBeNull();
    expect(call).not.toHaveBeenCalled();
  });

  it('the website (no desktop app) never uses it', async () => {
    const { tryOwnBrain, ownBrainStatus } = await import('./ownBrain');
    expect(await tryOwnBrain({ contents })).toBeNull();
    expect(await ownBrainStatus()).toBeNull();
  });

  it('callGeminiProxy returns the own-key answer before any server call', async () => {
    desktop({ status: async () => status(), call: async () => ({ text: 'Own answer', finishReason: 'STOP' }) });
    vi.doMock('firebase/functions', () => { throw new Error('the server must not be called'); });
    const { callGeminiProxy } = await import('../../geminiConfig');
    expect(await callGeminiProxy({ action: 'desk_agent_task', contents, maxTokens: 50 })).toEqual({ text: 'Own answer', finishReason: 'STOP', engine: 'own' });
    vi.doUnmock('firebase/functions');
  });

  it('Settings keeps the AI key tab hidden until the gear is clicked 4 times', async () => {
    const { default: DeskSettingsModal } = await import('../../../pages/desk/DeskSettingsModal');
    const html = renderToStaticMarkup(createElement(DeskSettingsModal, { open: true, onClose: () => {}, profile: {} }));
    expect(html).toContain('KaTuroDesk Settings');
    expect(html).not.toContain('AI key');
    expect(html).not.toContain('API key');
  });
});
