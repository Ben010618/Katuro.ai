/**
 * llm.js — the one place KaTuroDesk talks to Gemini (through the KaTuro Cloud
 * gateway `generateAI`, which holds the API key and applies daily limits).
 *
 * - `desk_agent_run`  : the planner call, one per teacher turn
 * - `desk_agent_task` : sub-task calls inside a turn (document drafting, vision reads).
 *   Until the Cloud Function with that action is deployed, sub-tasks fall back to desk_agent_run.
 */

import { callGeminiProxy } from '../../geminiConfig';

export class AIUnavailableError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'AIUnavailableError';
    this.code = 'AI_UNAVAILABLE';
    this.cause = cause;
  }
}

let taskActionSupported = true;

/** Test hook: forget that the deployed gateway lacked desk_agent_task. */
export function resetTaskActionSupport() {
  taskActionSupported = true;
}

// callGeminiProxy re-throws a plain Error: the Firebase `code` is dropped and only
// message / status / dailyLimit / reason survive, so match on those (and on code for raw errors).
function isUnknownActionError(err) {
  return /unknown or missing action/i.test(err?.message || '');
}

function isDailyLimitError(err) {
  return Boolean(err?.dailyLimit || err?.details?.dailyLimit);
}

/** The teacher already has many AI calls running (server fair-share cap): wait, then resend. */
function isTooManyAtOnce(err) {
  return Boolean(err?.details?.tooManyAtOnce);
}

function isAuthError(err) {
  return err?.reason === 'unauthenticated' || /unauthenticated|must be signed in/i.test(`${err?.code} ${err?.message}`);
}

const TRANSIENT_RE = /internal|unavailable|deadline|aborted|network|fetch|offline|took too long|went wrong on our end|try again/i;

/** The first letters of a text, never ending in the middle of a word: half a learner's code is another learner's. */
const shortened = (s, max) => (s.length <= max ? s : (/[a-z0-9]/i.test(s[max]) && s.slice(0, max).replace(/[a-z0-9]+$/i, '')) || s.slice(0, max));

/**
 * Builds Gemini `contents`. The gateway has no systemInstruction field, so the
 * system prompt rides in front of the first user turn.
 * history: [{ role: 'user'|'assistant', content }]
 * parts:   extra parts for the final user turn, e.g. { inlineData: { mimeType, data } }
 */
export function buildContents({ system, history = [], prompt, parts = [] }) {
  const contents = [];
  const turns = history.filter((m) => m && m.content && (m.role === 'user' || m.role === 'assistant'));
  // Gemini requires the conversation to start with a user turn.
  while (turns.length && turns[0].role !== 'user') turns.shift();

  for (const m of turns) {
    contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: shortened(String(m.content), 4000) }] });
  }
  contents.push({ role: 'user', parts: [{ text: prompt }, ...parts] });

  if (system) {
    const first = contents[0];
    first.parts = [{ text: `${system}\n\n---\n\n${first.parts[0].text}` }, ...first.parts.slice(1)];
  }

  // Merge accidental consecutive same-role turns (Gemini rejects them).
  return contents.reduce((acc, c) => {
    const prev = acc[acc.length - 1];
    if (prev && prev.role === c.role) prev.parts.push(...c.parts);
    else acc.push(c);
    return acc;
  }, []);
}

/**
 * Escapes raw control characters (line breaks, tabs) that appear INSIDE JSON strings.
 * Models sometimes write a multi-line reply with real line breaks instead of "\n",
 * which strict JSON.parse rejects. Characters outside strings are left alone.
 */
export function escapeControlCharsInStrings(s) {
  let out = '';
  let inString = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (c === '\\') {
        out += c + (s[i + 1] ?? '');
        i += 1;
        continue;
      }
      if (c === '"') inString = false;
      else if (c === '\n') { out += '\\n'; continue; }
      else if (c === '\r') { out += '\\r'; continue; }
      else if (c === '\t') { out += '\\t'; continue; }
      else if (c.charCodeAt(0) < 32) continue;
    } else if (c === '"') {
      inString = true;
    }
    out += c;
  }
  return out;
}

function tryParse(s) {
  for (const candidate of [s, escapeControlCharsInStrings(s)]) {
    try {
      return { ok: true, value: JSON.parse(candidate) };
    } catch {
      // try the next form
    }
  }
  return { ok: false };
}

/** Pulls a JSON value out of a model reply (tolerates ```json fences, chatter and raw line breaks in strings). */
export function parseJsonReply(text) {
  if (text && typeof text === 'object') return text;
  const s = String(text || '').trim();
  const whole = tryParse(s);
  if (whole.ok) return whole.value;
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    const r = tryParse(fenced[1]);
    if (r.ok) return r.value;
  }
  const start = s.search(/[{[]/);
  if (start >= 0) {
    const open = s[start];
    const close = open === '{' ? '}' : ']';
    const end = s.lastIndexOf(close);
    if (end > start) {
      const r = tryParse(s.slice(start, end + 1));
      if (r.ok) return r.value;
    }
  }
  throw new Error('The AI reply was not valid JSON.');
}

// KaTuroDesk calls prefer the Singapore deployment (closest to PH); the gateway
// falls back to us-central1 by itself when asia-southeast1 isn't deployed yet.
export const DESK_REGION = 'asia-southeast1';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Short-lived Gemini/gateway throttling (not the teacher's daily limit). */
function isRateLimited(err) {
  // quotaExhausted = Google's own per-day cap: retrying can't help before midnight.
  // The teacher's own key was already asked again (ownBrain.js).
  return (err?.status === 429 || err?.code === 'functions/resource-exhausted') && !isDailyLimitError(err) && !err?.quotaExhausted && !err?.ownKey;
}

async function proxyCall({ action, contents, json, maxTokens, temperature, isRetry, tier, onText, onNote }) {
  const res = await callGeminiProxy({
    action,
    contents,
    temperature,
    maxTokens,
    tier,
    region: DESK_REGION,
    ...(json ? { responseMimeType: 'application/json' } : {}),
    ...(isRetry ? { isRetry: true } : {}),
    ...(typeof onNote === 'function' ? { onNote } : {}),
    ...(typeof onText === 'function' ? { stream: true, onChunk: (_delta, full) => onText(full) } : {}),
  });
  const text = typeof res === 'string' ? res : res?.text || '';
  if (!text.trim()) throw new Error('The AI returned an empty reply.');
  return { text, finishReason: res?.finishReason || null };
}

/** The server's ceiling on one reply (functions MAX_TOKENS_CEILING). */
const MAX_REPLY_TOKENS = 20000;

/**
 * Calls the model. Returns text, or parsed JSON when `json` is true.
 * Retries once on malformed JSON (marked isRetry so it doesn't burn a daily unit); a reply cut off
 * at the limit is retried with more room, up to the server's ceiling, or not at all.
 * Throws AIUnavailableError when the gateway can't be reached at all.
 */
export async function callDeskLLM({
  system,
  history,
  prompt,
  parts,
  json = false,
  maxTokens = 4096,
  temperature = 0.4,
  kind = 'task', // 'plan' | 'task'
  tier, // 'fast' (flash-lite) | 'standard' | 'power' (Presentation Maker: the server's newest pro model, else standard); planner defaults to fast
  onText, // optional: receives the reply text as it streams in
  onNote, // optional: told 'busy' when the model is slow or busy and another one is asked
}) {
  const contents = buildContents({ system, history, prompt, parts });
  let action = kind === 'plan' || !taskActionSupported ? 'desk_agent_run' : 'desk_agent_task';
  let effectiveTier = tier || (kind === 'plan' ? 'fast' : 'standard');

  let lastErr = null;
  let rateRetries = 0;
  let capRetries = 0;
  let lastRefused = false; // refused by the fair-share cap: nothing was charged, so the resend is a first try
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const isRetry = (attempt > 0 || rateRetries > 0) && !lastRefused;
      lastRefused = false;
      const { text, finishReason } = await proxyCall({ action, contents, json, maxTokens, temperature, isRetry, tier: effectiveTier, onText, onNote });
      if (!json) return text;
      try {
        return parseJsonReply(text);
      } catch (parseErr) {
        lastErr = finishReason === 'MAX_TOKENS'
          ? new Error('The AI reply was cut off (too long). Try asking for a shorter document.')
          : parseErr;
        lastErr.rawText = text; // the readable part can still be shown (e.g. the planner's reply)
        lastErr.cutOff = finishReason === 'MAX_TOKENS';
        // Cut off at the limit: the same request would be cut off again, so the retry gets more room
        // (up to the server's ceiling); with no more room, stop rather than pay for the same reply.
        if (lastErr.cutOff) {
          const more = Math.min(Math.round(maxTokens * 1.5), MAX_REPLY_TOKENS);
          if (more <= maxTokens) break;
          maxTokens = more;
        }
        continue;
      }
    } catch (err) {
      if (action === 'desk_agent_task' && isUnknownActionError(err)) {
        taskActionSupported = false;
        action = 'desk_agent_run';
        attempt -= 1;
        continue;
      }
      // Fair-share cap: the teacher's other calls finish within seconds to a minute.
      // Wait (server hint, then longer) instead of reporting a network problem.
      if (isTooManyAtOnce(err) && capRetries < 4) {
        await sleep(Math.max(1, Number(err.details.retryAfter) || 5) * 1000 * (capRetries + 1));
        capRetries += 1;
        lastRefused = true;
        attempt -= 1;
        continue;
      }
      if (isDailyLimitError(err)) {
        const e = new AIUnavailableError(err?.message || "You've reached today's KaTuroDesk AI limit. It resets tomorrow.", err);
        e.dailyLimit = true;
        throw e;
      }
      // Throttling clears in seconds: back off 1s, 2s, 4s before giving up.
      if (isRateLimited(err) && rateRetries < 3) {
        await sleep(1000 * 2 ** rateRetries);
        rateRetries += 1;
        attempt -= 1;
        continue;
      }
      if (isAuthError(err)) {
        throw new AIUnavailableError('Please sign in to your KaTuro account to use the AI features.', err);
      }
      lastErr = err;
      // The pro model (Presentation Maker) failed or ran out of time, even mid-reply: the one retry
      // goes to the standard model, so the slides are still made.
      if (effectiveTier === 'power') {
        effectiveTier = 'standard';
        continue;
      }
      // The teacher's key already waited its full time: asking it again would wait as long again.
      if (err?.ownKey && /timeout|timed out|aborted/i.test(err.message || '')) break;
      const transient = TRANSIENT_RE.test(`${err?.code} ${err?.message}`) || err?.status === 408;
      if (!transient) break;
    }
  }
  if (lastErr && !(lastErr instanceof AIUnavailableError) && (TRANSIENT_RE.test(`${lastErr.code} ${lastErr.message}`) || lastErr.status === 408)) {
    // The teacher's key and KaTuro's AI could not be reached (no internet, or the key's service
    // timed out): offline, so the code-only work still runs. A key that answered with a problem
    // (wrong key, no credit, a limit: it has a status) is told as it is below.
    if (!lastErr.ownKey) throw new AIUnavailableError('The KaTuro AI service could not be reached. Check your internet connection.', lastErr);
    if (!lastErr.status) throw new AIUnavailableError(lastErr.message, lastErr);
  }
  throw lastErr || new Error('AI call failed.');
}

import { bytesToBase64 } from '../../../utils/bytes.js';

export { bytesToBase64 };

/**
 * Shrinks large photos before sending them to the vision model (phone photos are
 * often 4–8 MB; the gateway payload limit is ~10 MB). Browser only; returns input unchanged elsewhere.
 */
export async function prepareImageForVision(bytes, mimeType, { maxDim = 2000, maxBytes = 1_500_000 } = {}) {
  if (bytes.length <= maxBytes || typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
    return { mimeType, data: bytesToBase64(bytes) };
  }
  try {
    const bitmap = await createImageBitmap(new Blob([bytes], { type: mimeType }));
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
    return { mimeType: 'image/jpeg', data: bytesToBase64(new Uint8Array(await blob.arrayBuffer())) };
  } catch {
    return { mimeType, data: bytesToBase64(bytes) };
  }
}
