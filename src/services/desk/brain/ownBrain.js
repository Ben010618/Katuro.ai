/**
 * ownBrain.js — KaTuroDesk's first brain when the teacher saved their own AI key
 * (hidden Settings tab). Every AI request tries the teacher's key first; when it is
 * off, missing, out of credit or fails in any way, the KaTuro system AI answers
 * instead (the second brain), exactly as before. The key itself stays in the
 * desktop app's main process (electron/customBrain.cjs).
 */

const api = () => (typeof window !== 'undefined' ? window.katuroDeskApi?.brain : null) || null;

let cached = null; // last status from the app
let cachedAt = 0;
const STATUS_TTL_MS = 30000;
let last = { at: 0, ok: null, message: '' }; // the last request through the teacher's key

export function lastOwnBrainResult() {
  return last;
}

/** → status { provider, model, baseUrl, enabled, label, hasKey, keyHint, canEncrypt } or null (not the desktop app). */
export async function ownBrainStatus(force = false) {
  const a = api();
  if (!a) return null;
  if (!force && cached && Date.now() - cachedAt < STATUS_TTL_MS) return cached;
  const s = await a.status().catch(() => null);
  cached = s && !s.error ? s : null;
  cachedAt = Date.now();
  return cached;
}

/** After the hidden tab saves or removes the key. */
export function setOwnBrainStatus(s) {
  cached = s && !s.error ? s : null;
  cachedAt = Date.now();
}

const ready = (s) => Boolean(s?.enabled && s.provider && s.model && (s.hasKey || (s.provider === 'openai' && s.baseUrl)));
const hasAudio = (contents) => (contents || []).some((c) => (c?.parts || []).some((p) => /^audio\//i.test(p?.inlineData?.mimeType || '')));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Busy, a per-minute limit, a server hiccup or a dropped connection clear in seconds: the
// teacher's key is asked again before anything else answers. A wrong key, no credit or a
// missing model would fail the same way again, and a timeout already waited 5 minutes.
const passing = (res) => [0, 429, 500, 502, 503, 504].includes(Number(res?.status) || 0) && !/timeout|timed out|aborted/i.test(res?.error || '');
const OWN_WAITS_MS = [2000, 6000];

/**
 * One AI request through the teacher's key (it comes first; a passing problem is tried again).
 * → { text, finishReason, engine: 'own' }; { failed: { message, status } } when the key could not
 *   answer (the KaTuro AI may still answer); or null when there is no key to use.
 */
export async function tryOwnBrain({ contents, temperature, maxTokens, responseMimeType, thinking, onChunk, onNote, firstWordMs, waits = OWN_WAITS_MS }) {
  const a = api();
  if (!a) return null;
  const s = await ownBrainStatus();
  if (!ready(s)) return null;
  // Voice clips: only Gemini hears audio reliably; other services leave voice to KaTuro's AI.
  if (hasAudio(contents) && s.provider !== 'gemini') return null;
  const req = { contents, temperature, maxTokens, responseMimeType, ...(thinking ? { thinking } : {}), ...(firstWordMs ? { firstWordMs } : {}) };
  // A view that shows the answer as it is written gets it piece by piece (Gemini keys).
  const streams = typeof onChunk === 'function' && typeof a.callStream === 'function';
  let shown = '';
  const ask = () => (streams
    ? a.callStream(req, (full) => {
      shown = full;
      try { onChunk(full, full); } catch { /* the chat view only */ }
    }, (note) => { try { onNote?.(note); } catch { /* the chat view only */ } })
    : a.call(req)).catch((err) => ({ error: String(err?.message || err), status: 0 }));
  let res = await ask();
  for (let i = 0; res?.error && passing(res) && i < waits.length; i++) {
    await sleep(waits[i]);
    res = await ask();
  }
  if (!res || res.error || typeof res.text !== 'string' || (!res.text.trim() && res.finishReason !== 'MAX_TOKENS')) {
    const failed = { message: res?.error || 'Your key gave an empty answer.', status: Number(res?.status) || 0 };
    last = { at: Date.now(), ok: false, message: failed.message };
    return { failed };
  }
  last = { at: Date.now(), ok: true, message: '' };
  if (typeof onChunk === 'function' && shown !== res.text) {
    try { onChunk(res.text, res.text); } catch { /* the chat view only */ }
  }
  return { text: res.text, finishReason: res.finishReason || 'STOP', engine: 'own' };
}
