import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createBrain, detectService, toOpenAI, toClaude, toGemini, readReply, readModels, suggestModel, backupModel, geminiThinking } = require('../electron/customBrain.cjs');

const img = { inlineData: { mimeType: 'image/jpeg', data: 'AAAA' } };
const pdf = { inlineData: { mimeType: 'application/pdf', data: 'BBBB' } };
const contents = [
  { role: 'user', parts: [{ text: 'System rules\n\n---\n\nHello' }] },
  { role: 'model', parts: [{ text: 'Hi!' }] },
  { role: 'user', parts: [{ text: 'Read this and reply in JSON.' }, img, pdf] },
];

/** A fake computer: storage in memory, "encryption" that is visibly not plain text. */
function fakeBrain(fetchImpl, canEncrypt = true) {
  let file = null;
  const fetch = vi.fn(fetchImpl);
  const brain = createBrain({
    fetch,
    read: () => file,
    write: (o) => { file = JSON.parse(JSON.stringify(o)); },
    remove: () => { file = null; },
    canEncrypt: () => canEncrypt,
    encrypt: (s) => Buffer.from(`enc:${s}`).toString('base64'),
    decrypt: (b) => Buffer.from(b, 'base64').toString().replace(/^enc:/, ''),
  });
  return { brain, fetch, file: () => file };
}
const reply = (status, data) => async () => ({ ok: status < 400, status, json: async () => data });

describe("the teacher's own AI key (main process)", () => {
  it('recognizes the service from the key', () => {
    expect(detectService('AIzaSyD-abcdefghijklmnopqrstuvwxyz12345')).toMatchObject({ provider: 'gemini' });
    expect(detectService('sk-ant-api03-xyz')).toMatchObject({ provider: 'claude' });
    expect(detectService('sk-or-v1-abc')).toMatchObject({ provider: 'openai', baseUrl: 'https://openrouter.ai/api/v1', label: 'OpenRouter' });
    expect(detectService('gsk_abc')).toMatchObject({ baseUrl: 'https://api.groq.com/openai/v1' });
    expect(detectService('sk-proj-abc')).toMatchObject({ provider: 'openai', baseUrl: 'https://api.openai.com/v1' });
    expect(detectService('some-unknown-key')).toBeNull();
  });

  it("converts KaTuroDesk's request for OpenAI-style services (text, photos, PDFs, JSON)", () => {
    const b = toOpenAI(contents, { model: 'gpt-x', temperature: 0.2, maxTokens: 800, responseMimeType: 'application/json', official: true });
    expect(b.messages[0]).toEqual({ role: 'user', content: 'System rules\n\n---\n\nHello' });
    expect(b.messages[1]).toEqual({ role: 'assistant', content: 'Hi!' });
    expect(b.messages[2].content).toEqual([
      { type: 'text', text: 'Read this and reply in JSON.' },
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } },
      { type: 'file', file: { filename: 'document.pdf', file_data: 'data:application/pdf;base64,BBBB' } },
    ]);
    expect(b).toMatchObject({ model: 'gpt-x', max_completion_tokens: 800, temperature: 0.2, response_format: { type: 'json_object' } });
    expect(toOpenAI(contents, { model: 'm', maxTokens: 10, official: false }).max_tokens).toBe(10);
  });

  it('converts for Claude (roles alternate, images and PDFs as blocks, JSON asked in the system text)', () => {
    const b = toClaude([...contents, { role: 'user', parts: [{ text: 'More' }] }], { model: 'claude-x', temperature: 1.5, maxTokens: 900, responseMimeType: 'application/json' });
    expect(b.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(b.messages[2].content.map((c) => c.type)).toEqual(['text', 'image', 'document', 'text']);
    expect(b).toMatchObject({ model: 'claude-x', max_tokens: 900, temperature: 1 });
    expect(b.system).toMatch(/valid JSON only/);
    expect(() => toClaude([{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data: 'x' } }] }], { model: 'c' })).toThrow(/cannot read audio/);
  });

  it('Gemini keeps the same request shape; replies are read from every service', () => {
    expect(toGemini(contents, { temperature: 0, maxTokens: 5, responseMimeType: 'application/json' }).generationConfig).toEqual({ temperature: 0, maxOutputTokens: 5, responseMimeType: 'application/json' });
    expect(readReply('gemini', { candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: 'A' }, { text: 'B' }] }, finishReason: 'STOP' }] })).toEqual({ text: 'AB', finishReason: 'STOP' });
    expect(readReply('claude', { content: [{ type: 'text', text: 'Hi' }], stop_reason: 'max_tokens' })).toEqual({ text: 'Hi', finishReason: 'MAX_TOKENS' });
    expect(readReply('openai', { choices: [{ message: { content: 'Yo' }, finish_reason: 'length' }] })).toEqual({ text: 'Yo', finishReason: 'MAX_TOKENS' });
  });

  it('lists usable models and suggests one (the teacher can change it)', () => {
    const g = readModels('gemini', { models: [
      { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/gemini-3-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3-pro', supportedGenerationMethods: ['generateContent'] },
    ] });
    expect(g).toEqual(['gemini-2.5-flash', 'gemini-3-flash', 'gemini-3-pro']);
    expect(suggestModel('gemini', g)).toBe('gemini-3-flash');
    expect(suggestModel('claude', ['claude-haiku-4', 'claude-sonnet-5', 'claude-sonnet-4'])).toBe('claude-sonnet-5');
    expect(readModels('openai', { data: [{ id: 'gpt-5' }, { id: 'whisper-1' }, { id: 'gpt-5-realtime' }] })).toEqual(['gpt-5']);
    expect(readModels('openai', { data: [{ id: 'llama3' }] }, false)).toEqual(['llama3']);
  });

  it('the AI on this computer (Ollama): no key, its models listed, Gemma 4 chosen first, nothing sent elsewhere', async () => {
    const models = { data: [{ id: 'llama3.2:3b' }, { id: 'gemma4:e2b' }, { id: 'gemma4:e4b' }, { id: 'gemma3:4b' }] };
    expect(suggestModel('openai', readModels('openai', models, false))).toBe('gemma4:e4b');
    expect(suggestModel('openai', ['llama3.2:3b', 'gemma4:e2b'])).toBe('gemma4:e2b');
    expect(suggestModel('openai', ['llama3.2:3b', 'gemma3:4b'])).toBe('gemma3:4b');
    expect(suggestModel('openai', ['qwen3:4b'])).toBe('qwen3:4b');

    const { brain, fetch } = fakeBrain(async (url) => (String(url).endsWith('/models')
      ? { ok: true, status: 200, json: async () => models }
      : { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'OK' } }] }) }));
    const listed = await brain.models({ provider: 'openai', baseUrl: 'http://localhost:11434/v1' });
    expect(listed).toEqual({ models: ['llama3.2:3b', 'gemma4:e2b', 'gemma4:e4b', 'gemma3:4b'], suggested: 'gemma4:e4b' });
    brain.save({ provider: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'gemma4:e4b', label: 'AI on this computer (Ollama, offline)' });
    const out = await brain.call({ contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] });
    expect(out.text).toBe('OK');
    for (const [url, init] of fetch.mock.calls) {
      expect(String(url)).toMatch(/^http:\/\/localhost:11434\/v1\//);
      expect(JSON.stringify(init?.headers || {})).not.toMatch(/Authorization/i);
    }
  });

  it('switching from a saved key to the AI on this computer removes the old key (it is never sent to Ollama)', async () => {
    const { brain, fetch, file } = fakeBrain(reply(200, { choices: [{ message: { content: 'OK' } }] }));
    brain.save({ provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-x', key: 'sk-proj-secret1234', label: 'OpenAI' });
    const s = brain.save({ provider: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'gemma4:e4b', label: 'AI on this computer (Ollama, offline)', key: null });
    expect(s).toMatchObject({ hasKey: false, keyHint: '' });
    expect(JSON.stringify(file())).not.toContain('enc');
    await brain.call({ contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] });
    const [url, init] = fetch.mock.calls.at(-1);
    expect(String(url)).toMatch(/^http:\/\/localhost:11434\/v1\//);
    expect(JSON.stringify(init?.headers || {})).not.toMatch(/Authorization|sk-proj/);
  });

  it('the key is saved encrypted, never shown back, and used for the request', async () => {
    const { brain, fetch, file } = fakeBrain(reply(200, { choices: [{ message: { content: 'OK' } }] }));
    const s = brain.save({ provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-x', key: 'sk-proj-secret1234', label: 'OpenAI' });
    expect(JSON.stringify(file())).not.toContain('sk-proj-secret1234');
    expect(JSON.stringify(s)).not.toContain('secret');
    expect(s).toMatchObject({ hasKey: true, keyHint: '…1234', enabled: true, provider: 'openai', model: 'gpt-x' });
    const out = await brain.call({ contents, maxTokens: 100 });
    expect(out).toEqual({ text: 'OK', finishReason: 'STOP' });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect(init.headers.Authorization).toBe('Bearer sk-proj-secret1234');
    brain.save({ enabled: false });
    await expect(brain.call({ contents })).rejects.toThrow(/off/);
    expect(brain.remove().hasKey).toBe(false);
  });

  it('refuses to save when Windows cannot protect the key', () => {
    const { brain } = fakeBrain(reply(200, {}), false);
    expect(() => brain.save({ provider: 'gemini', model: 'g', key: 'AIzaxxxxxxxxxxxxxxxxxxxxxxxx' })).toThrow(/cannot protect the key/);
  });

  it('a model that refuses a set temperature is asked again without it; a bad key gives a clear reason', async () => {
    let n = 0;
    const { brain, fetch } = fakeBrain(async (_u, init) => {
      n += 1;
      const body = JSON.parse(init.body);
      if (n === 1) return { ok: false, status: 400, json: async () => ({ error: { message: "Unsupported value: 'temperature'" } }) };
      return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: String('temperature' in body) }] }) };
    });
    brain.save({ provider: 'claude', model: 'claude-x', key: 'sk-ant-k' });
    expect((await brain.call({ contents, temperature: 0.3 })).text).toBe('false');
    expect(fetch.mock.calls[0][1].headers['x-api-key']).toBe('sk-ant-k');
    const bad = fakeBrain(reply(401, { error: { message: 'invalid x-api-key' } }));
    bad.brain.save({ provider: 'claude', model: 'c', key: 'sk-ant-bad' });
    await expect(bad.brain.call({ contents })).rejects.toThrow(/key was not accepted/);
  });
});

describe('a faster answer from the teacher\'s Gemini key', () => {
  it('sets how long the model thinks: a level for Gemini 3+, a budget for 2.5, nothing for others', () => {
    expect(geminiThinking('gemini-3.8-flash', 'low')).toEqual({ thinkingLevel: 'low' });
    expect(geminiThinking('gemini-3-pro', 'minimal')).toEqual({ thinkingLevel: 'low' }); // Pro: low or high only
    expect(geminiThinking('gemini-3-pro', 'medium')).toEqual({ thinkingLevel: 'high' });
    expect(geminiThinking('gemini-2.5-flash', 'minimal')).toEqual({ thinkingBudget: 0 });
    expect(geminiThinking('gemini-2.5-pro', 'minimal')).toEqual({ thinkingBudget: 128 });
    expect(geminiThinking('gemini-2.0-flash', 'low')).toBeNull();
    expect(geminiThinking('gemini-3.8-flash', undefined)).toBeNull();
    expect(toGemini([{ role: 'user', parts: [{ text: 'Hi' }] }], { model: 'gemini-3.8-flash', thinking: 'low' }).generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
  });

  it('streams the answer piece by piece, and the whole answer comes back as usual', async () => {
    const sse = [
      'data: {"candidates":[{"content":{"parts":[{"text":"Hel"}]}}]}\n\n',
      'data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"(thinking)"},{"text":"lo, "}]}}]}\n\ndata: {"candidates":[{"content":{"parts":[{"text":"Sir"}]},"finishReason":"STOP"}]}\n\n',
    ];
    const { brain, fetch } = fakeBrain(async () => ({
      ok: true,
      status: 200,
      body: (async function* body() { for (const s of sse) yield new TextEncoder().encode(s); })(),
    }));
    brain.save({ provider: 'gemini', model: 'gemini-3.8-flash', key: 'AIzaxxxxxxxxxxxxxxxxxxxxxxxx' });
    const seen = [];
    const out = await brain.call({ contents: [{ role: 'user', parts: [{ text: 'Hi' }] }], thinking: 'low' }, (t) => seen.push(t));
    expect(out).toEqual({ text: 'Hello, Sir', finishReason: 'STOP' });
    expect(seen).toEqual(['Hel', 'Hello, ', 'Hello, Sir']);
    expect(String(fetch.mock.calls[0][0])).toMatch(/:streamGenerateContent\?alt=sse$/);
    expect(JSON.parse(fetch.mock.calls[0][1].body).generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
  });

  it('a model that refuses the thinking setting is asked again without it', async () => {
    let n = 0;
    const { brain, fetch } = fakeBrain(async () => (n++ === 0
      ? { ok: false, status: 400, json: async () => ({ error: { message: 'thinking_level is not supported for this model' } }) }
      : { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'OK' }] }, finishReason: 'STOP' }] }) }));
    brain.save({ provider: 'gemini', model: 'gemini-3.8-flash', key: 'AIzaxxxxxxxxxxxxxxxxxxxxxxxx' });
    expect((await brain.call({ contents: [{ role: 'user', parts: [{ text: 'Hi' }] }], thinking: 'low' })).text).toBe('OK');
    expect(JSON.parse(fetch.mock.calls[1][1].body).generationConfig.thinkingConfig).toBeUndefined();
  });

  const streamOf = (pieces) => async () => ({ ok: true, status: 200, body: (async function* body() { for (const x of pieces) yield new TextEncoder().encode(x); })() });

  it('an error inside the stream, or a stream that stops without its end, is a failure (not a whole answer)', async () => {
    const hi = { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] };
    const a = fakeBrain(streamOf(['data: {"candidates":[{"content":{"parts":[{"text":"Hello wor"}]}}]}\n\n', 'data: {"error":{"code":503,"message":"overloaded"}}\n\n']));
    a.brain.save({ provider: 'gemini', model: 'gemini-3.8-flash', key: 'AIzaxxxxxxxxxxxxxxxxxxxxxxxx' });
    await expect(a.brain.call(hi, () => {})).rejects.toMatchObject({ status: 503 });
    const b = fakeBrain(streamOf(['data: {"candidates":[{"content":{"parts":[{"text":"Hello wor"}]}}]}\n\n']));
    b.brain.save({ provider: 'gemini', model: 'gemini-3.8-flash', key: 'AIzaxxxxxxxxxxxxxxxxxxxxxxxx' });
    await expect(b.brain.call(hi, () => {})).rejects.toMatchObject({ status: 0, message: expect.stringMatching(/stopped before/) });
  });

  it('a Gemini name without a version is the newest model (a level); "Pro" is read in any case', () => {
    expect(geminiThinking('gemini-flash-latest', 'low')).toEqual({ thinkingLevel: 'low' });
    expect(geminiThinking('Gemini-3-Pro', 'medium')).toEqual({ thinkingLevel: 'high' });
    expect(geminiThinking('gpt-5', 'low')).toBeNull();
  });
});

describe('a busy or slow Gemini model', () => {
  const hi = { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }], thinking: 'low' };
  const models = { models: ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash-lite', 'gemini-3.9-flash-preview', 'gemini-3-pro'].map((n) => ({ name: `models/${n}`, supportedGenerationMethods: ['generateContent'] })) };
  const stream = (text) => ({ ok: true, status: 200, body: (async function* body() { yield new TextEncoder().encode(`data: {"candidates":[{"content":{"parts":[{"text":"${text}"}]},"finishReason":"STOP"}]}\n\n`); })() });
  /** main: what the chosen model does. */
  const withModels = (main, list = models) => {
    const rows = [];
    const f = fakeBrain(async (url, init) => {
      if (/\/models\?/.test(url)) return { ok: true, status: 200, json: async () => list };
      return /3\.8-flash:/.test(url) ? main(init) : stream('From another model');
    });
    f.brain.save({ provider: 'gemini', model: 'gemini-3.8-flash', key: 'AIzaxxxxxxxxxxxxxxxxxxxxxxxx' });
    return { ...f, rows, asked: () => f.fetch.mock.calls.map(([u]) => String(u).match(/models\/([^:?]+):/)?.[1]).filter(Boolean) };
  };
  const never = (init) => new Promise((_, no) => { init.signal.addEventListener('abort', () => no(Object.assign(new Error('aborted'), { name: 'AbortError' }))); });

  it('chooses a finished Flash: Flash-Lite for a chat answer, the newest Flash for a document', () => {
    const ids = models.models.map((m) => m.name.slice(7));
    expect(backupModel(ids, 'gemini-3.8-flash', true)).toBe('gemini-3.5-flash-lite');
    expect(backupModel(ids, 'gemini-3.8-flash', false)).toBe('gemini-3.7-flash');
    expect(backupModel(['gemini-3.8-flash', 'gemini-3-pro'], 'gemini-3.8-flash', true)).toBe('');
  });

  it('busy: another model of the same key answers at once, the teacher is told, and the next question does not wait for it', async () => {
    const f = withModels(async () => ({ ok: false, status: 503, json: async () => ({ error: { message: 'overloaded' } }) }));
    const note = vi.fn();
    expect((await f.brain.call({ ...hi, firstWordMs: 12000 }, () => {}, note)).text).toBe('From another model');
    expect(note).toHaveBeenCalledWith('busy');
    await f.brain.call({ ...hi, firstWordMs: 12000 }, () => {}, note);
    expect(f.asked()).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite']);
  });

  it('no word in time: another model answers; with no other model it is waited for', async () => {
    const f = withModels(never);
    expect((await f.brain.call({ ...hi, firstWordMs: 20 }, () => {}, () => {})).text).toBe('From another model');
    const late = withModels(async () => { await new Promise((r) => setTimeout(r, 80)); return stream('Late but whole'); }, { models: models.models.slice(0, 1) });
    expect((await late.brain.call({ ...hi, firstWordMs: 20 }, () => {}, () => {})).text).toBe('Late but whole');
    expect(late.asked()).toEqual(['gemini-3.8-flash']);
  });

  it('a wrong key is told at once; a document is not hurried', async () => {
    const bad = withModels(async () => ({ ok: false, status: 401, json: async () => ({}) }));
    await expect(bad.brain.call(hi, () => {})).rejects.toThrow(/not accepted/);
    expect(bad.asked()).toEqual(['gemini-3.8-flash']);
    const doc = withModels(async () => { await new Promise((r) => setTimeout(r, 60)); return stream('A long document'); });
    expect((await doc.brain.call(hi, () => {})).text).toBe('A long document');
  });

  it('the time record has times and sizes, never a word or the key', async () => {
    const rows = [];
    let file = null;
    const brain = createBrain({ fetch: async () => stream('Private answer'), read: () => file, write: (o) => { file = o; }, remove: () => {}, canEncrypt: () => true, encrypt: (x) => x, decrypt: (x) => x, log: (r) => rows.push(r) });
    brain.save({ provider: 'gemini', model: 'gemini-3.8-flash', key: 'AIzaSecret' });
    await brain.call({ contents: [{ role: 'user', parts: [{ text: 'About Juan Dela Cruz' }] }] }, () => {});
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ model: 'gemini-3.8-flash', ok: true, got: 14 });
    expect(JSON.stringify(rows)).not.toMatch(/Juan|Private|Secret/);
  });
});
