import { describe, it, expect } from 'vitest';
import { aiTierOf, robotLLMOptions } from './roster.js';

describe('AI power per robot', () => {
  it('gives the Presentation Maker the most power, the Lesson Plan Maker the standard model, every other robot lite and fast', () => {
    expect(aiTierOf('make_slides')).toBe('power');
    expect(aiTierOf('make_test')).toBe('fast');
    expect(aiTierOf('write_document')).toBe('standard');
    expect(aiTierOf('search_files')).toBeNull(); // the assistant's own tool keeps its usual model
  });

  it('sets the tier and a longer reply for the Presentation Maker', () => {
    expect(robotLLMOptions('make_slides', { prompt: 'x', maxTokens: 4000 })).toMatchObject({ tier: 'power', maxTokens: 8192 });
    expect(robotLLMOptions('make_slides', { maxTokens: 12000 }).maxTokens).toBe(12000);
    expect(robotLLMOptions('make_test', { prompt: 'x' })).toEqual({ prompt: 'x', tier: 'fast' });
  });

  it('keeps a tier the call picks itself, and photos on the standard model', () => {
    expect(robotLLMOptions('make_test', { tier: 'standard' }).tier).toBe('standard');
    const photo = { parts: [{ inlineData: { mimeType: 'image/jpeg', data: 'AA' } }] };
    expect(robotLLMOptions('check_answer_sheets', photo).tier).toBeUndefined();
    expect(robotLLMOptions('search_files', { prompt: 'x' })).toEqual({ prompt: 'x' });
  });
});
