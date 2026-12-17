/**
 * kaTuro AI — Firebase Cloud Functions
 *
 * Before deploying, set the Gemini key as a secret:
 *   firebase functions:secrets:set GEMINI_API_KEY
 *
 * Deploy:
 *   cd functions && npm install
 *   cd .. && firebase deploy --only functions
 */

const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule }         = require('firebase-functions/v2/scheduler');
const { onDocumentCreated }  = require('firebase-functions/v2/firestore');
const admin                  = require('firebase-admin');
const crypto                 = require('crypto');
const { createEmailCodes, codeEmail } = require('./emailCode');
const { purgeAccounts, findLeftoverUids } = require('./accountPurge');
const { createDeskSpeech } = require('./deskSpeech');
const { createGeminiSseParser } = require('./lib/sse');
const { createUniversalAI } = require('./universalAI');

admin.initializeApp();
const db = admin.firestore();

// ── Model resolution ─────────────────────────────────────────────────────────
// BUG-FIX (2026-08-24): the model name used to be two hardcoded constants,
// 'gemini-2.0-flash' with 'gemini-1.5-flash' as backup. Google retired BOTH,
// so every generator 404'd — and the "backup" was just as dead as the primary,
// because a hardcoded fallback rots on exactly the same schedule as what it is
// backing up. Instead of swapping in another name that will age out the same
// way, ask the API which models actually exist and pick the best one.
//
// Order of authority:
//   1. adminConfig/gemini.model  — explicit pin, for when an admin needs a
//      specific model (set from Admin -> API Settings, no redeploy needed)
//   2. ListModels                — newest usable flash model the key can reach
//   3. STATIC_FALLBACK_MODELS    — only if ListModels itself is unreachable
// Verified working against the live API on 2026-08-25. Only consulted when
// ListModels itself is unreachable — never as a silent default, since this is
// the exact kind of list that rots.
const STATIC_FALLBACK_MODELS = ['gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-flash-lite-latest'];
const MODEL_CACHE_TTL = 60 * 60 * 1000; // 1h per instance

let _modelCache = { name: null, at: 0 };
// Separate caches for the tier resolvers: `fast` (newest flash-lite) and `power`
// (newest pro, KaTuroDesk's PowerPoint Maker). `none` marks "this key has no
// usable model of that kind" so discovery isn't repeated on every call while true.
const emptyTierCache = () => ({ name: null, none: false, at: 0 });
let _tierModelCache = { fast: emptyTierCache(), power: emptyTierCache() };
const LITE_NEGATIVE_TTL = 5 * 60 * 1000;

// ListModels is NOT proof a model is usable. Two distinct failures were seen
// on 2026-08-25, both from models the API happily listed:
//   404 - 'gemini-2.5-flash is no longer available to new users' (retired)
//   503 - 'gemini-3.7-flash is experiencing high demand'         (congested)
// The newest model is often the most congested, so ranking purely by version
// would keep steering every request into the one model that cannot serve it.
// A model that fails this way is benched, and resolution skips it until the
// cooldown expires — 24h for a retirement, 10min for a capacity blip.
const RETIRED_COOLDOWN_MS   = 24 * 60 * 60 * 1000;
const CONGESTED_COOLDOWN_MS = 10 * 60 * 1000;
const MAX_COOLDOWN_MS       = 6 * 60 * 60 * 1000;
const _benched = new Map();     // model -> benched-until timestamp
const _benchStrikes = new Map(); // model -> consecutive bench count

function invalidateModelCache() {
  _modelCache = { name: null, at: 0 };
  _tierModelCache = { fast: emptyTierCache(), power: emptyTierCache() };
}

/**
 * Bench a model. A repeat offender is benched for longer each time.
 *
 * A flat cooldown re-probes a persistently bad model forever: gemini-3.7-flash
 * answered a trivial ping in 1.6s but returned 503 on every real generation
 * workload across 2026-08-25 and 08-26, so a fixed 10min bench meant one
 * unlucky teacher every 10 minutes paid ~19-35s discovering that again.
 * Doubling per strike drops a genuinely broken model out of rotation while
 * still letting a briefly-congested one back in quickly.
 *
 * Strike counts live in instance memory, so a cold start forgives them — which
 * is the right bias: better to occasionally re-probe a recovered model than to
 * permanently exile one on stale evidence.
 */
// Bench windows are mirrored to Firestore. Cloud Run cycles instances
// constantly, and an in-memory-only bench means every fresh instance
// re-discovers the same broken model at full price — gemini-3.7-flash was
// taking 148s to admit it was congested, so each cold start burned ~100s of a
// teacher's wait before switching. Sharing the window means one instance pays
// that once and the rest skip straight to a model that works.
//
// Only the window is shared, not the strike count: strikes stay per-instance so
// a cold start still forgives them, which keeps the bias toward re-probing a
// recovered model rather than exiling one on stale evidence.
const MODEL_HEALTH_DOC = 'adminConfig/modelHealth';
const HEALTH_TTL_MS    = 60000;
let _healthLoadedAt    = 0;

async function loadSharedBench() {
  if (Date.now() - _healthLoadedAt < HEALTH_TTL_MS) return;
  _healthLoadedAt = Date.now();
  try {
    const snap = await db.doc(MODEL_HEALTH_DOC).get();
    const data = snap.exists ? (snap.data()?.benched ?? {}) : {};
    for (const [model, until] of Object.entries(data)) {
      const ts = Number(until) || 0;
      // Keep whichever window runs longer — a local strike may be harsher than
      // what another instance recorded.
      if (ts > (_benched.get(model) ?? 0)) _benched.set(model, ts);
    }
  } catch {
    // A health-doc read failure must never block generation.
  }
}

function benchModel(model, baseMs) {
  const strikes = (_benchStrikes.get(model) ?? 0) + 1;
  _benchStrikes.set(model, strikes);
  const ms    = Math.min(MAX_COOLDOWN_MS, baseMs * (2 ** (strikes - 1)));
  const until = Date.now() + ms;
  _benched.set(model, until);
  invalidateModelCache();
  console.warn(`[benchModel] ${model} benched for ${Math.round(ms / 60000)}min (strike ${strikes})`);
  // Fire-and-forget: sharing the bench is an optimisation, not a correctness
  // requirement, so a write failure must not fail the generation.
  db.doc(MODEL_HEALTH_DOC)
    .set({ benched: { [model]: until }, updatedAt: new Date() }, { merge: true })
    .catch(() => {});
}

/** A model that served a request successfully has earned its record back. */
function clearBenchStrikes(model) {
  if (_benchStrikes.delete(model)) {
    console.info(`[benchModel] ${model} succeeded — strike count reset`);
    // Clear the shared window too, so other instances stop skipping a model
    // that has demonstrably recovered.
    _benched.delete(model);
    db.doc(MODEL_HEALTH_DOC)
      .set({ benched: { [model]: 0 }, updatedAt: new Date() }, { merge: true })
      .catch(() => {});
  }
}

function isBenched(model) {
  const until = _benched.get(model);
  if (!until) return false;
  if (Date.now() > until) { _benched.delete(model); return false; }
  return true;
}

// 'gemini-2.5-flash' -> {major:2, minor:5, lite:false}; null if not a flash model.
function scoreFlashModel(id) {
  const m = /^gemini-(\d+)(?:\.(\d+))?-flash(-lite)?$/.exec(id);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2] || 0), lite: !!m[3] };
}

async function listGeminiModels(key) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?key=${key}&pageSize=200`,
    { signal: AbortSignal.timeout(15000) }
  );
  if (!res.ok) throw new Error(`ListModels ${res.status}`);
  const data = await res.json();
  return (data.models || [])
    .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => String(m.name).replace('models/', ''))
    // Preview/experimental builds get withdrawn without notice, and the
    // specialised variants can't serve general text generation.
    .filter(id => !/(preview|-exp|experimental|tts|image|audio|live|embedding|vision|learnlm)/i.test(id))
    // ALLOW-list, not just a block-list: only general Gemini text models. On
    // 2026-09-28, with the flash models out of quota, resolution fell through
    // to gemini-3.5-transcribe (speech) and gemma-4-* — neither supports JSON
    // mode, and 30 ilaw_unpack requests failed with "JSON mode is not enabled
    // for this model". A new specialised model must never be picked by accident.
    .filter(isGeneralTextModel);
}

function isGeneralTextModel(id) {
  return /^gemini-\d+(\.\d+)?-(flash|flash-lite|pro)$/.test(id) || /^gemini-(flash|flash-lite|pro)-latest$/.test(id);
}

/**
 * Resolve the model to use, preferring the newest non-lite flash model the key
 * can actually reach. `exclude` skips models already known to be dead this
 * request (a 404 on the resolved model re-resolves rather than giving up).
 */
async function resolveGeminiModel(key, exclude = [], { preferLite = false, preferPro = false } = {}) {
  // tier:'fast' — try the newest flash-lite first; tier:'power' — the newest pro.
  // Anything that goes wrong in that lookup (none listed, all benched/excluded,
  // discovery failed) returns null and we fall through to the normal resolution
  // below, so a tier can never be LESS available than the standard one.
  if (preferLite || preferPro) {
    const picked = await resolveTierGeminiModel(key, exclude, preferPro ? 'power' : 'fast');
    if (picked) return picked;
  }
  await loadSharedBench();
  const skip = id => exclude.includes(id) || isBenched(id);

  if (!exclude.length && _modelCache.name && Date.now() - _modelCache.at < MODEL_CACHE_TTL) {
    return _modelCache.name;
  }

  // 1. Explicit admin pin always wins.
  try {
    const pinned = (await db.doc('adminConfig/gemini').get()).data()?.model;
    if (pinned && !skip(pinned)) {
      _modelCache = { name: pinned, at: Date.now() };
      return pinned;
    }
  } catch {
    // Firestore unreachable — fall through to discovery.
  }

  // 2. Ask the API what exists.
  try {
    const available = (await listGeminiModels(key)).filter(id => !skip(id));
    const flash = available
      .map(id => ({ id, s: scoreFlashModel(id) }))
      .filter(x => x.s)
      .sort((a, b) =>
        b.s.major - a.s.major ||
        b.s.minor - a.s.minor ||
        (a.s.lite ? 1 : 0) - (b.s.lite ? 1 : 0)   // full flash before -lite
      );
    const picked = flash[0]?.id
      || available.find(id => /^gemini-flash(-lite)?-latest$/.test(id))
      || available.find(id => /^gemini-[\d.]+-pro$/.test(id))
      || available[0];
    if (picked) {
      const benched = [..._benched.keys()].filter(isBenched);
      console.info(`[resolveGeminiModel] Using ${picked} (${available.length} usable${exclude.length ? `, excluded: ${exclude.join(', ')}` : ''}${benched.length ? `, benched: ${benched.join(', ')}` : ''})`);
      _modelCache = { name: picked, at: Date.now() };
      return picked;
    }
    console.error('[resolveGeminiModel] ListModels returned no usable model!');
  } catch (err) {
    console.warn(`[resolveGeminiModel] Discovery failed (${err.message}) — using static fallback list.`);
  }

  // 3. Last resort.
  const fallback = STATIC_FALLBACK_MODELS.find(m => !skip(m)) || STATIC_FALLBACK_MODELS[0];
  _modelCache = { name: fallback, at: Date.now() };
  return fallback;
}

/** 'gemini-3.5-pro' -> {major:3, minor:5}; null if not a numbered pro model. */
function scoreProModel(id) {
  const m = /^gemini-(\d+)(?:\.(\d+))?-pro$/.exec(id);
  return m ? { major: Number(m[1]), minor: Number(m[2] || 0) } : null;
}

// What each tier prefers, newest first, from the ListModels ids.
const TIER_PICK = {
  fast: (available) => available
    .map(id => ({ id, s: scoreFlashModel(id) }))
    .filter(x => x.s && x.s.lite)
    .sort((a, b) => b.s.major - a.s.major || b.s.minor - a.s.minor)[0]?.id
    || available.find(id => id === 'gemini-flash-lite-latest'),
  power: (available) => available
    .map(id => ({ id, s: scoreProModel(id) }))
    .filter(x => x.s)
    .sort((a, b) => b.s.major - a.s.major || b.s.minor - a.s.minor)[0]?.id
    || available.find(id => id === 'gemini-pro-latest'),
};

/**
 * Tier resolver: `fast` (small JSON jobs: planning, layout recognition, column
 * mapping, short remarks) prefers the newest `gemini-X.Y-flash-lite`; `power`
 * (KaTuroDesk's PowerPoint Maker) prefers the newest `gemini-X.Y-pro`. Same
 * authority order as resolveGeminiModel — the admin pin still wins, because a
 * pin is how an admin steers ALL traffic away from a misbehaving model.
 * Benched/excluded models are skipped exactly like the standard path, so a
 * model that 404s/503s/stalls gets benched by callGeminiRaw and the next call
 * moves on (and every model switch there drops the tier preference).
 * Returns null when no model of that kind is usable.
 */
async function resolveTierGeminiModel(key, exclude = [], tier = 'fast') {
  await loadSharedBench();
  const skip = id => exclude.includes(id) || isBenched(id);
  const cache = _tierModelCache[tier];

  if (!exclude.length && Date.now() - cache.at < (cache.none ? LITE_NEGATIVE_TTL : MODEL_CACHE_TTL)) {
    if (cache.none) return null;
    if (cache.name && !skip(cache.name)) return cache.name;
  }

  try {
    const pinned = (await db.doc('adminConfig/gemini').get()).data()?.model;
    if (pinned && !skip(pinned)) {
      _tierModelCache[tier] = { name: pinned, none: false, at: Date.now() };
      return pinned;
    }
  } catch {
    // Firestore unreachable — fall through to discovery.
  }

  try {
    const available = (await listGeminiModels(key)).filter(id => !skip(id));
    const picked = TIER_PICK[tier](available);
    if (picked) {
      console.info(`[resolveTierGeminiModel] Using ${picked} for tier=${tier}${exclude.length ? ` (excluded: ${exclude.join(', ')})` : ''}`);
      if (!exclude.length) _tierModelCache[tier] = { name: picked, none: false, at: Date.now() };
      return picked;
    }
    console.warn(`[resolveTierGeminiModel] No usable model for tier=${tier} — it uses the standard model.`);
  } catch (err) {
    console.warn(`[resolveTierGeminiModel] Discovery failed (${err.message}) — tier=${tier} uses the standard model.`);
  }
  if (!exclude.length) _tierModelCache[tier] = { name: null, none: true, at: Date.now() };
  return null;
}

// ── Model capability matrix ───────────────────────────────────────────────────
// thinkingConfig (thinkingBudget) is ONLY supported by gemini-2.5-flash and
// gemini-2.5-pro. Sending it to any other model causes HTTP 400 "Unknown field"
// errors that break ALL AI generation. Add new models here only after verifying
// the capability in the Gemini API documentation.
const THINKING_CAPABLE_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.5-flash-preview',
  'gemini-2.5-pro',
  'gemini-2.5-pro-preview',
]);

// Fails closed on purpose: an unknown or newer model simply doesn't get
// thinkingConfig, which is always a VALID request. Guessing the other way
// would send an unsupported field and 400 the whole generation.
function supportsThinking(model) {
  return THINKING_CAPABLE_MODELS.has(model);
}

// Startup validation — logs the active model at cold-start so any accidental
// model change is immediately visible in Cloud Logging without reproducing an error.
console.info('[kaTuro] AI model: resolved per-request from ListModels (admin pin: adminConfig/gemini.model)');

// Read API key from adminConfig/gemini in Firestore (set via Admin Dashboard)
// Supports dedicated deskApiKey for KaTuroDesk to isolate quotas from KaTuro Web
// The key doc is read at most once a minute per instance (it was one read per AI call).
// A key changed in the Admin Dashboard is picked up within a minute.
const GEMINI_CONFIG_TTL_MS = 60 * 1000;
let _geminiConfigCache = null; // { data, at }

// The Admin's universal AI key (any service: Gemini, OpenAI, Claude, OpenAI-compatible).
// When it is on it answers first; the Gemini chain below is the automatic backup.
// Logic and tests: functions/universalAI.js, tests/universalAI.server.test.js.
const universalAI = createUniversalAI({ db, fetchFn: (...a) => fetch(...a) });

async function getGeminiKey(isDesk = false) {
  let data = _geminiConfigCache && Date.now() - _geminiConfigCache.at < GEMINI_CONFIG_TTL_MS ? _geminiConfigCache.data : undefined;
  if (data === undefined) {
    const snap = await db.doc('adminConfig/gemini').get();
    data = snap.exists ? snap.data() || {} : null;
    // A missing key is not cached, so a freshly saved key works on the next call.
    _geminiConfigCache = data ? { data, at: Date.now() } : null;
  }
  if (!data) {
    throw new HttpsError('failed-precondition', 'Gemini API key not configured. Set it in the Admin Dashboard → API Settings.');
  }
  if (isDesk && data.deskApiKey) {
    return data.deskApiKey;
  }
  if (!data.apiKey) {
    throw new HttpsError('failed-precondition', 'Gemini API key not configured. Set it in the Admin Dashboard → API Settings.');
  }
  return data.apiKey;
}

// Read NVIDIA API key from adminConfig/nvidia in Firestore
const NVIDIA_DEFAULT_MODEL = 'nvidia/llama-3.1-nemotron-70b-instruct';

async function getNvidiaConfigServer() {
  try {
    const snap = await db.doc('adminConfig/nvidia').get();
    if (snap.exists && snap.data()?.apiKey) {
      return {
        apiKey: snap.data().apiKey,
        model:  snap.data().model || NVIDIA_DEFAULT_MODEL,
      };
    }
  } catch {
    // Fall back to Gemini if reading nvidia config fails
  }
  return null;
}

function extractPromptFromContents(contents) {
  if (typeof contents === 'string') return contents;
  if (!Array.isArray(contents)) return '';
  return contents
    .map((c) => {
      if (typeof c === 'string') return c;
      if (Array.isArray(c?.parts)) {
        return c.parts.map((p) => (typeof p === 'string' ? p : p?.text || '')).filter(Boolean).join('\n');
      }
      if (c?.text) return c.text;
      return '';
    })
    .filter(Boolean)
    .join('\n\n');
}

async function callNvidiaServer(nvidiaConfig, prompt, { temperature = 0.4, maxTokens = 2048, responseMimeType, _attempt = 0 } = {}) {
  const url = 'https://integrate.api.nvidia.com/v1/chat/completions';

  // An HTTP header can only carry ByteString (U+0000-U+00FF). A key pasted with
  // a stray decorative character makes fetch() throw before the request is even
  // sent, with a message that names a character code and nothing else:
  //   "Cannot convert argument to a ByteString because the character at index
  //    50 has a value of 9889 which is greater than 255"
  // 9889 is U+26A1 (a lightning-bolt emoji) picked up in a copy-paste. Catch it
  // here and say plainly what is wrong, instead of surfacing that to a teacher
  // as a failed lesson generation.
  const apiKey = String(nvidiaConfig?.apiKey ?? '').trim();
  if (!apiKey) {
    throw new HttpsError('failed-precondition', 'NVIDIA API key is not configured.');
  }
  const badChar = [...apiKey].find(ch => ch.codePointAt(0) > 255);
  if (badChar) {
    throw new HttpsError(
      'failed-precondition',
      `The saved NVIDIA API key contains an invalid character (${badChar}). Re-copy the key in Admin → API Settings — it should be plain text starting with "nvapi-".`
    );
  }
  const payload = {
    model: nvidiaConfig.model || NVIDIA_DEFAULT_MODEL,
    messages: [{ role: 'user', content: prompt }],
    temperature,
    max_tokens: maxTokens,
  };
  if (responseMimeType === 'application/json') {
    payload.response_format = { type: 'json_object' };
  }

  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
      // 40s per attempt, at most 2 attempts (~82s worst case) — this fallback
      // runs AFTER Gemini has already spent up to 180s, and the whole function
      // must still return inside its 300s timeout.
      signal: AbortSignal.timeout(40000),
    });
  } catch (err) {
    const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    throw new HttpsError(
      timedOut ? 'deadline-exceeded' : 'unavailable',
      timedOut ? 'NVIDIA NIM did not respond in time.' : `Could not reach NVIDIA NIM: ${err?.message || 'network error'}`
    );
  }

  if ((res.status === 429 || res.status === 503) && _attempt < 1) {
    const delay = 1500 + Math.random() * 500;
    await new Promise(r => setTimeout(r, delay));
    return callNvidiaServer(nvidiaConfig, prompt, { temperature, maxTokens, responseMimeType, _attempt: _attempt + 1 });
  }

  // 404/410 means the SAVED model was retired by NVIDIA. adminConfig/nvidia
  // .model overrides the code default, so updating the default in a release
  // does not rescue an instance whose stored model has since died — which is
  // exactly how meta/llama-3.3-70b-instruct kept being used long after it began
  // returning 410 Gone. Retry once on the current default rather than failing.
  if ((res.status === 404 || res.status === 410) && payload.model !== NVIDIA_DEFAULT_MODEL && _attempt < 2) {
    console.warn(`[callNvidiaServer] Saved model ${payload.model} is retired (${res.status}) — retrying on ${NVIDIA_DEFAULT_MODEL}`);
    return callNvidiaServer(
      { ...nvidiaConfig, apiKey, model: NVIDIA_DEFAULT_MODEL },
      prompt,
      { temperature, maxTokens, responseMimeType, _attempt: _attempt + 1 }
    );
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const isRateLimit = res.status === 429;
    throw new HttpsError(
      isRateLimit ? 'resource-exhausted' : 'internal',
      isRateLimit
        ? 'The NVIDIA AI service is busy right now. Please try again in a moment.'
        : `NVIDIA NIM ${res.status} (${payload.model}): ${err?.error?.message ?? res.statusText}`
    );
  }

  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content ?? '';
  return text;
}
const CACHE_TTL_DAYS = 30;

// Subjects that need Tagalog output
const TAGALOG_SUBJECTS = ['filipino', 'araling panlipunan'];
// Values/character-education subjects call for a warmer, conversational
// register than the more academic-formal Filipino used for Araling Panlipunan.
const CONVERSATIONAL_TAGALOG_SUBJECTS = ['gmrc', 'epp', 'esp', 'edukasyon sa pagpapakatao'];

function isTagalog(subject) {
  const s = (subject || '').toLowerCase();
  return TAGALOG_SUBJECTS.some(t => s.includes(t)) || CONVERSATIONAL_TAGALOG_SUBJECTS.some(t => s.includes(t));
}
function isConversationalTagalog(subject) {
  const s = (subject || '').toLowerCase();
  return CONVERSATIONAL_TAGALOG_SUBJECTS.some(t => s.includes(t));
}
function langLabel(subject) {
  if (isConversationalTagalog(subject)) return 'formal conversational Tagalog';
  return isTagalog(subject) ? 'Filipino/Tagalog' : 'English';
}

// model is always resolved by the caller now — no hardcoded default to rot.
function geminiUrl(key, model) {
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
}

async function callGemini(key, prompt, { temperature = 0.5, maxTokens = 2048, model, _attempt = 0, _tried = [] } = {}) {
  // First try (not a retry): the Admin's universal AI key answers first when it is on.
  if (_attempt === 0 && !_tried.length && !model) {
    const viaUniversal = await universalAI.textIfActive(prompt, { temperature, maxTokens });
    if (viaUniversal !== null) return viaUniversal;
  }
  // Callers may skip reading the Gemini key (it is only needed when Gemini answers).
  if (!key) key = await getGeminiKey();
  const activeModel = model || await resolveGeminiModel(key, _tried);
  // PREVENTIVE: Only add thinkingConfig for models that support it — sending it
  // to a model that doesn't causes a 400 that breaks the whole generation.
  const genConfig = {
    temperature,
    maxOutputTokens: withThinkingHeadroom(maxTokens),
    ...(supportsThinking(activeModel) ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
  };
  const res = await fetch(geminiUrl(key, activeModel), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: genConfig,
    }),
  });

  // 404 = this model was retired. Drop it, re-resolve against the live model
  // list, and try the next best — never fall through to another hardcoded name.
  if (res.status === 404) {
    const tried = [..._tried, activeModel];
    benchModel(activeModel, RETIRED_COOLDOWN_MS);
    if (tried.length < 4) {
      console.warn(`[callGemini] Model ${activeModel} returned 404 (retired) — re-resolving (tried: ${tried.join(', ')})`);
      return callGemini(key, prompt, { temperature, maxTokens, _attempt, _tried: tried });
    }
  }

  // 503 = this model has no capacity; bench it and switch rather than retrying
  // into the same wall. See the matching comment in callGeminiRaw.
  if (res.status === 503) {
    const tried = [..._tried, activeModel];
    benchModel(activeModel, CONGESTED_COOLDOWN_MS);
    if (tried.length < 4) {
      console.warn(`[callGemini] Model ${activeModel} is congested (503) — switching model (tried: ${tried.join(', ')})`);
      return callGemini(key, prompt, { temperature, maxTokens, _attempt: 0, _tried: tried });
    }
  }

  // Retry on 429 (rate limit) or 503 (overloaded) with exponential backoff
  if (res.status === 429 && _attempt < 4) {
    const delay = (2 ** _attempt) * 1000 + Math.random() * 500; // 1s, 2s, 4s, 8s + jitter
    await new Promise(r => setTimeout(r, delay));
    return callGemini(key, prompt, { temperature, maxTokens, model: activeModel, _attempt: _attempt + 1, _tried });
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const isRateLimit = res.status === 429;
    // Log 400 errors with full detail — these are almost always a model/param mismatch
    if (res.status === 400) {
      console.error(`[callGemini] 400 Bad Request for model ${activeModel}:`, JSON.stringify(err?.error));
    }
    throw new HttpsError(
      isRateLimit ? 'resource-exhausted' : 'internal',
      isRateLimit
        ? 'The AI service is busy right now. Please try again in a moment.'
        : `Gemini ${res.status} (${activeModel}): ${err?.error?.message ?? res.statusText}`
    );
  }

  const data  = await res.json();
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  return parts.map(p => p.text ?? '').join('');
}

// FIX: Added trailing-comma strip and truncation repair — mirrors the client's parseAIJson
// multi-layer repair chain. The old single-parse was causing hard failures from Gemini's
// most common output quirk (trailing comma before } or ]) on DLL, outline, and slide generation.
function stripTrailingCommas(s) {
  return s.replace(/,(\s*[}\]])/g, '$1');
}
function parseJSON(text, label) {
  const m = text.match(/```json\s*([\s\S]*?)```/) ||
            text.match(/```\s*([\s\S]*?)```/)     ||
            text.match(/(\{[\s\S]*\}|\[[\s\S]*\])/s);
  const raw = m ? (m[1] ?? m[0]).trim() : text.trim();
  if (!raw) throw new HttpsError('internal', `AI returned no JSON for ${label}`);
  // Layer 1: direct parse
  try { return JSON.parse(raw); } catch { /* not valid JSON yet; try next repair layer */ }
  // Layer 2: trailing-comma strip (most common Gemini quirk)
  try { return JSON.parse(stripTrailingCommas(raw)); } catch { /* still invalid; try next repair layer */ }
  // Layer 3: strip + dangling-quote / bracket close
  try {
    let s = raw.replace(/,(\s*[}\]])/g, '$1').trimEnd();
    // Close any dangling quote
    const qCount = (s.match(/(?<!\\)"/g) || []).length;
    if (qCount % 2 !== 0) s += '"';
    // Close unclosed brackets/braces
    const stack = [];
    let inStr = false, esc = false;
    for (const c of s) {
      if (esc)                    { esc = false; continue; }
      if (c === '\\' && inStr)   { esc = true;  continue; }
      if (c === '"')              { inStr = !inStr; continue; }
      if (inStr)                  continue;
      if (c === '{' || c === '[') stack.push(c === '{' ? '}' : ']');
      else if ((c === '}' || c === ']') && stack.length) stack.pop();
    }
    s += stack.reverse().join('');
    return JSON.parse(s);
  } catch { /* all repair layers failed; fall through to throw below */ }
  throw new HttpsError('internal', `AI returned malformed JSON for ${label}. Please try again.`);
}

function cacheKey(obj) {
  return crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex').slice(0, 32);
}

// ── Per-user daily limits: these are the Subscription (full) limits; the Free plan uses FREE_DAILY_LIMITS ──
const DAILY_LIMITS = {
  outline_gen:      15,  // generateOutline
  expand_slides:     5,  // expandSlides (most expensive)
  dll_gen:          10,  // DLL generation (client calls server via usageLimit, but also guard here)
  cot_gen:           8,
  quiz_gen:         10,
  gamification_gen: 10,
};

// ── generateAI proxy — actions accepted, each with its own daily ceiling ──────
// This is the ONLY set of actions the generic proxy (below) will run — keeps it
// from becoming an open "run any prompt" endpoint. Reuses dll_gen/cot_gen/
// quiz_gen/gamification_gen above so those features have exactly one limit.
const PROXY_LIMITS = {
  ilaw_unpack:         20,  // unpackCompetency — one call per lesson plan
  // FIX: Raised from 60 → 120. A 5-day ILAW plan = 5 calls; teachers regenerate
  // multiple times. 60/day was causing "daily limit" blocks by mid-morning in active schools.
  ilaw_session:        120, // generateIlawSession — one call per session, several per plan
  quiz_title:         100,  // suggestQuizTitle — tiny, cheap, near-free
  // FIX: Raised from 10 → 20. Morning testing sessions (whole class = many retries) hit 10 fast.
  quiz_gen:            20,
  // FIX: Raised from 8 → 15. Observation week requires drafts + revisions.
  cot_gen:             15,
  dll_gen:             10,
  gamification_gen:    10,  // shared across all 6 worksheet generators
  test_builder_blooms: 30,  // suggestCognitiveWeights
  test_builder_items:  60,  // generateItemsForCompetency — one call per TOS row
  action_research_ai:  30,  // shared across all 6 AR generation phases (matches existing client limit)
  ar_problem_suggest:  60,  // live-as-you-type problem-statement suggestion in AR Phase 1 — cheap (512 tokens), debounced, but was previously calling Gemini directly from the client with no limit at all
  scan_answer_sheet:   80,  // one call per photographed sheet — a class set can be 40-60
  protect_chat:        40,  // kaTuro Protect chat + collabAIReply — shared 40/day limit
  melc_validate:       50,  // validateMelcCode — one call per lesson-plan save, generous headroom
  desk_agent_run:      50,  // KaTuroDesk Co-Teacher Assistant operations (one per teacher turn: the planner call)
  desk_agent_task:    300,  // KaTuroDesk sub-tasks inside a turn (parallel document generation, vision reads) — a batch of 4 sections = ~5 calls
  desk_voice:         150,  // KaTuroDesk voice input: one short spoken clip (WAV, <= 90 s) turned into text
};
Object.assign(DAILY_LIMITS, PROXY_LIMITS);

// ── Voice input (desk_voice) ──────────────────────────────────────────────
// One user turn: text instructions + exactly one 16 kHz mono WAV clip. 90 s of
// 16-bit audio is 2.9 MB (3.9 MB as base64); anything bigger is refused before
// it costs a Gemini call.
const VOICE_MAX_BASE64 = 4 * 1024 * 1024;
function checkVoiceContents(contents) {
  const parts = contents.length === 1 && Array.isArray(contents[0]?.parts) ? contents[0].parts : null;
  const audio = parts ? parts.filter((p) => p && p.inlineData) : [];
  const onlyTextOtherwise = parts && parts.every((p) => p && (p.inlineData || typeof p.text === 'string'));
  if (!parts || audio.length !== 1 || !onlyTextOtherwise) {
    throw new HttpsError('invalid-argument', 'Voice input needs exactly one audio clip.');
  }
  // The only text is the fixed transcription prompt (~1 KB): voice is not a general text call.
  const textChars = parts.reduce((n, p) => n + (typeof p.text === 'string' ? p.text.length : 0), 0);
  if (textChars > 4000) {
    throw new HttpsError('invalid-argument', 'Voice input instructions are too long.');
  }
  const { mimeType, data } = audio[0].inlineData;
  if (mimeType !== 'audio/wav' || typeof data !== 'string' || !data) {
    throw new HttpsError('invalid-argument', 'Voice input must be WAV audio.');
  }
  if (data.length > VOICE_MAX_BASE64) {
    throw new HttpsError('invalid-argument', 'That recording is too long. Please keep it under 90 seconds.');
  }
}

// ── Per-call size caps ────────────────────────────────────────────────────
// A handful of actions have a per-call "size" that the UI already bounds
// (e.g. ILAW's number of teaching days, capped at 5 by the Step 1 calendar)
// but that bound is enforced client-side only — a modified/replayed request
// could otherwise ask for far more per call while staying under the daily
// call-count limit above. Callers that have such a size pass it as
// `unitCount`; this re-checks it server-side. Not listed = no such cap.
const MAX_UNITS = {
  ilaw_unpack: 5, // numberOfDays — matches Step1.jsx's 5-day teaching calendar cap
};

// `new Date().toISOString()` is UTC — Philippine time is UTC+8, so that date
// flips at 8 AM local time, not midnight, leaving teachers blocked for hours
// after their own clock says "tomorrow." Every daily-limit bucket must use
// the Manila calendar date instead.
function todayInManila() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }); // en-CA formats as YYYY-MM-DD
}

// ── Plans: Free / Subscription (admin-assigned), replaces the old token currency ──
// teachers/{uid}.access = { mode: 'free'|'subscription', subscriptionUntil: Timestamp|null, ... }
// Only admins (via adminSetAccess) or this server write `access` — see firestore.rules.
// adminConfig/billing.freeMode is the global "free for everyone" promo switch:
// while it is ON, every teacher gets Subscription-level limits.

// Daily limits on the Free plan. Subscription uses DAILY_LIMITS (the full limits).
const FREE_DAILY_LIMITS = {
  outline_gen:          5,
  expand_slides:        2,
  dll_gen:              3,
  cot_gen:              3,
  quiz_gen:             4,
  gamification_gen:     4,
  ilaw_unpack:          5,
  ilaw_session:        30,
  quiz_title:          40,
  test_builder_blooms: 10,
  test_builder_items:  20,
  action_research_ai: 10,
  ar_problem_suggest:  20,
  desk_agent_run:      15,
  desk_agent_task:     80,
  // Same on every plan: scanning a class set of answer sheets, child protection, MELC checks.
  scan_answer_sheet:   80,
  protect_chat:        40,
  melc_validate:       50,
};

let _freeModeCache = null;
let _freeModeExpiry = 0;

async function isFreeForAll() {
  const now = Date.now();
  if (_freeModeCache !== null && now < _freeModeExpiry) return _freeModeCache;
  const snap = await db.doc('adminConfig/billing').get();
  _freeModeCache  = snap.data()?.freeMode === true;
  _freeModeExpiry = now + 5 * 60 * 1000; // 5-min TTL
  return _freeModeCache;
}

/** 'subscription' while an admin-granted subscription is active (or free-for-all is on), else 'free'. */
function effectivePlan(teacher, freeForAll, now = Date.now()) {
  if (freeForAll) return 'subscription';
  const access = teacher?.access;
  if (access?.mode !== 'subscription') return 'free';
  const until = access.subscriptionUntil?.toMillis ? access.subscriptionUntil.toMillis() : null;
  return until === null || until >= now ? 'subscription' : 'free';
}

// Per-instance cache of each teacher's `access` field, so a burst of AI calls
// (a KaTuroDesk turn fans out ~5 generateAI calls) costs one teachers/{uid}
// read instead of one per call. Only `access` is cached — effectivePlan() is
// still evaluated on every call, so the free-for-all switch (its own 5-min
// cache, busted by adminSetFreeMode) and a subscription's expiry time apply
// immediately. adminSetAccess deletes the entry on the instance that handles
// it; OTHER warm instances may serve the old plan for up to PLAN_CACHE_TTL_MS
// (60s) — acceptable for a daily-limit tier. The usage-counter transaction in
// checkAndIncrementDailyUsage is deliberately NOT cached.
const PLAN_CACHE_TTL_MS = 60 * 1000;
const _planAccessCache = new Map(); // uid -> { access, expiresAt }

function invalidatePlanCache(uid) {
  _planAccessCache.delete(uid);
}

async function getPlan(uid) {
  const now = Date.now();
  const cached = _planAccessCache.get(uid);
  if (cached && cached.expiresAt > now) {
    return effectivePlan({ access: cached.access }, await isFreeForAll(), now);
  }
  const [teacherSnap, freeForAll] = await Promise.all([db.doc(`teachers/${uid}`).get(), isFreeForAll()]);
  const teacher = teacherSnap.data();
  if (_planAccessCache.size > 5000) _planAccessCache.clear(); // bound memory on a long-lived instance
  _planAccessCache.set(uid, { access: teacher?.access ?? null, expiresAt: now + PLAN_CACHE_TTL_MS });
  return effectivePlan(teacher, freeForAll, now);
}

function dailyLimitFor(action, plan) {
  const full = DAILY_LIMITS[action];
  if (!full) return 0;
  if (plan === 'subscription') return full;
  return Math.min(full, FREE_DAILY_LIMITS[action] ?? Math.max(1, Math.round(full / 3)));
}

// ── Fair share: AI calls in flight per teacher ───────────────────────────
// One teacher (or a runaway script) can't take all the capacity at peak. A full Desk
// batch is up to 25 calls at once (5 tasks x up to 5 parallel drafts, e.g. DLL days),
// plus its planner and the web generator's 3, so 32 never refuses normal use. Leases live in
// a server-only collection (no client rules) and expire on their own after the
// function timeout, so a crashed call never blocks a teacher. If the lease store
// itself fails, the call is allowed (fail open): this is fairness, not security.
const MAX_AI_IN_FLIGHT = 32;
const AI_LEASE_MS = 330 * 1000; // generateAI timeout (300 s) + margin

async function acquireAiLease(uid) {
  const now = Date.now();
  let col;
  let active;
  try {
    col = db.collection(`aiLeases/${uid}/active`);
    active = await col.where('expiresAt', '>', now).limit(MAX_AI_IN_FLIGHT).get();
  } catch (err) {
    console.warn('[aiLease] check skipped:', err?.message);
    return null;
  }
  if (active.size >= MAX_AI_IN_FLIGHT) {
    throw new HttpsError(
      'resource-exhausted',
      'You have many AI requests running at the same time. Please wait a few seconds, then send it once more.',
      { tooManyAtOnce: true, retryAfter: 5 },
    );
  }
  try {
    const ref = col.doc();
    await ref.set({ expiresAt: now + AI_LEASE_MS });
    return ref;
  } catch (err) {
    console.warn('[aiLease] not recorded:', err?.message);
    return null;
  }
}

async function releaseAiLease(ref) {
  if (!ref) return;
  try {
    await ref.delete();
  } catch {
    // expires on its own
  }
}

/**
 * Counts one use against today's limit. Returns a charge to pass to
 * refundDailyUsage() if the generation then fails, or null when nothing was counted.
 */
async function checkAndIncrementDailyUsage(uid, action) {
  if (!DAILY_LIMITS[action]) return null;
  const plan  = await getPlan(uid);
  const limit = dailyLimitFor(action, plan);
  const today = todayInManila();
  const ref   = db.doc(`teachers/${uid}/usage/${today}`);

  await db.runTransaction(async tx => {
    const snap    = await tx.get(ref);
    const current = snap.data()?.[action] ?? 0;
    if (current >= limit) {
      throw new HttpsError(
        'resource-exhausted',
        plan === 'free'
          ? `You've reached today's Free plan limit (${limit}) for this feature. It resets at midnight — ask your admin about a Subscription for higher limits.`
          : `You've reached today's limit (${limit}) for this feature. kaTuro resets at midnight. Come back tomorrow!`,
        { dailyLimit: true, plan, limit } // lets the client skip retrying — this won't clear up in the next few seconds
      );
    }
    tx.set(ref, {
      [action]:  admin.firestore.FieldValue.increment(1),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
  });
  return { ref, action };
}

/** A failed generation gives the teacher's unit back (never below zero). */
async function refundDailyUsage(charge) {
  if (!charge) return;
  try {
    await db.runTransaction(async tx => {
      const snap = await tx.get(charge.ref);
      const current = snap.data()?.[charge.action] ?? 0;
      if (current > 0) tx.set(charge.ref, { [charge.action]: current - 1 }, { merge: true });
    });
  } catch (err) {
    console.warn(`[refundDailyUsage] Could not refund ${charge.action}: ${err.message}`);
  }
}

/** Runs `work` with one daily use counted; a failure gives the use back. */
async function withDailyCharge(uid, action, work) {
  const charge = await checkAndIncrementDailyUsage(uid, action);
  try {
    return await work();
  } catch (err) {
    await refundDailyUsage(charge);
    throw err;
  }
}

// ── adminChangePassword ──────────────────────────────────────────────────────
exports.adminChangePassword = onCall(
  { region: 'us-central1' },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');

    const callerSnap = await db.doc(`teachers/${req.auth.uid}`).get();
    if (!callerSnap.exists || !callerSnap.data().isAdmin) {
      throw new HttpsError('permission-denied', 'Admins only.');
    }

    const { uid, password } = req.data;
    if (!uid || !password || password.length < 6) {
      throw new HttpsError('invalid-argument', 'uid and password (min 6 chars) are required.');
    }

    // Update Firebase Auth — the only safe place to store credentials.
    // BUG-FIX: Do NOT write plaintext password to Firestore; Firebase Auth
    // already stores it hashed. Writing it to Firestore exposes it to any
    // client that can read the teacher doc (including the teacher themselves).
    await admin.auth().updateUser(uid, { password });
    await db.doc(`teachers/${uid}`).update({
      // Remove plain-text copies written by the old client-side flow.
      password:        admin.firestore.FieldValue.delete(),
      pendingPassword: admin.firestore.FieldValue.delete(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return { success: true };
  }
);

// ── generateOutline ─────────────────────────────────────────────────────────
// Free to call — lets teachers iterate on the outline before expanding (expand has its own daily limit).
exports.generateOutline = onCall(
  { region: 'us-central1', timeoutSeconds: 60 },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');
    return withDailyCharge(req.auth.uid, 'outline_gen', async () => {

    const { subject, gradeLevel, melcCode, topic, slideCount = 12 } = req.data;
    if (!subject || !gradeLevel || !topic) {
      throw new HttpsError('invalid-argument', 'subject, gradeLevel, and topic are required.');
    }

    // Cache check
    const key      = cacheKey({ subject, gradeLevel, melcCode, topic, slideCount });
    const cacheRef = db.doc(`presentationOutlineCache/${key}`);
    const cached   = await cacheRef.get();

    if (cached.exists) {
      const d   = cached.data();
      const age = (Date.now() - d.createdAt.toMillis()) / 86_400_000;
      if (age < CACHE_TTL_DAYS) {
        cacheRef.update({ hitCount: admin.firestore.FieldValue.increment(1) }).catch(() => {});
        return { outline: d.outline, cached: true };
      }
    }

    const lang = langLabel(subject);
    const nvidiaConfig = await getNvidiaConfigServer();
    let text;

    const prompt = `You are kaTuro, an AI lesson outline planner for Philippine public school teachers following the K–12 MELC curriculum.
Generate a structured slide OUTLINE only — not full content. Output ONLY valid JSON, no markdown, no explanation.

Rules:
- Start with a title slide and an objectives slide (expand: false for both)
- End with a summary slide and an activity/assessment slide
- Middle slides cover topic content based on the MELC competency
- Assign each slide a type: title | objectives | concept | example | illustration | activity | assessment | summary
- title, objectives, summary → expand: false
- All others → expand: true
- keyPoints: 2–3 short phrases hinting at the slide content (used as AI expansion seed)
- Total slides: exactly ${slideCount}
- Language: ALL text output in ${lang}

Subject: ${subject}
Grade Level: ${gradeLevel}
MELC Code: ${melcCode || 'N/A'}
Topic: ${topic}
Number of slides: ${slideCount}

Return ONLY this JSON:
{
  "lesson": { "subject": "${subject}", "gradeLevel": "${gradeLevel}", "melcCode": "${melcCode || ''}", "topic": "${topic}" },
  "slides": [
    { "id": 1, "type": "title", "title": "${topic}", "keyPoints": [], "expand": false }
  ]
}`;

    // PPT runs on NVIDIA first, Gemini second — the reverse of every other
    // generator.
    //
    // The binding constraint is Gemini's per-model PER-DAY cap, which the whole
    // app shares; NVIDIA's free tier is a per-minute allowance (40 RPM) that
    // kaTuro comes nowhere near. So every outline served by NVIDIA is one more
    // COT/DLL/ILAW/Test generation that Gemini can still serve later that day.
    // expandSlides has always worked this way; generateOutline was the odd one
    // out, spending the scarce quota on the workload with the least need of it.
    //
    // Gemini remains the fallback, so a bad NVIDIA day degrades to the previous
    // behaviour rather than failing.
    let outlineEngine = 'gemini';
    const outlineViaUniversal = await universalAI.textIfActive(prompt, { temperature: 0.3, maxTokens: 2500 });
    if (outlineViaUniversal !== null) {
      text = outlineViaUniversal;
      outlineEngine = 'universal';
    } else try {
      if (nvidiaConfig?.apiKey) {
        outlineEngine = 'nvidia';
        text = await callNvidiaServer(nvidiaConfig, prompt, { temperature: 0.3, maxTokens: 2500 });
      } else {
        text = await callGemini(null, prompt, { temperature: 0.3, maxTokens: 2048 });
      }
    } catch (primaryErr) {
      if (outlineEngine === 'nvidia') {
        console.warn('[generateOutline] NVIDIA failed, falling back to Gemini:', primaryErr.message);
        text = await callGemini(null, prompt, { temperature: 0.3, maxTokens: 2048 });
        outlineEngine = 'gemini';
      } else {
        throw primaryErr;
      }
    }
    console.info(`[generateOutline] served by ${outlineEngine}`);

    const parsed = parseJSON(text, 'outline');

    if (!Array.isArray(parsed.slides)) {
      throw new HttpsError('internal', 'Outline missing slides array.');
    }

    const outline = parsed.slides.map((s, i) => ({
      id:         s.id        ?? i + 1,
      type:       s.type      ?? 'concept',
      title:      String(s.title ?? ''),
      keyPoints:  Array.isArray(s.keyPoints) ? s.keyPoints.map(String) : [],
      expand:     s.expand !== false,
    }));

    await cacheRef.set({
      outline, subject, gradeLevel, melcCode, topic, slideCount,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      hitCount:  0,
    });

    return { outline, cached: false };
    });
  }
);

// ── expandSlides ─────────────────────────────────────────────────────────────
// Counts against the expand_slides daily limit. Parallel-expands all slides marked expand: true.
// FIX: Raised timeout 180s→300s and memory 512MiB→1GiB.
// 14 slides × ~1.2s each = ~17s minimum, but under Gemini load spikes can reach
// 250s+. The old 180s cap caused deadline-exceeded errors for large slide sets.
exports.expandSlides = onCall(
  { region: 'us-central1', timeoutSeconds: 300, memory: '1GiB' },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');

    const { subject, gradeLevel, melcCode, topic, slides, style = 'Academic' } = req.data;
    if (!subject || !gradeLevel || !topic || !Array.isArray(slides)) {
      throw new HttpsError('invalid-argument', 'subject, gradeLevel, topic, and slides array are required.');
    }

    return withDailyCharge(req.auth.uid, 'expand_slides', async () => {

    const lang         = langLabel(subject);
    const nvidiaConfig = await getNvidiaConfigServer();
    let geminiKey      = null;
    // Read only when Gemini answers (callGemini reads it then); the universal key may answer first.
    const styleGuide = {
      Academic:  'formal, define terms precisely, include DepEd module examples',
      Modern:    'clear direct sentences, bold key terms, professional and readable',
      Engaging:  'conversational, connect to student experience, use analogies and questions',
    }[style] ?? 'clear and informative';

    const needsExpansion = slides.filter(s => s.expand !== false);
    const templateSlides = slides.filter(s => s.expand === false);

    async function expandOne(slide) {
      // Per-slide cache
      const slideKey = cacheKey({ subject, gradeLevel, melcCode, topic, id: slide.id, title: slide.title, type: slide.type });
      const slCacheRef = db.doc(`presentationSlideCache/${slideKey}`);
      const slCached   = await slCacheRef.get();

      if (slCached.exists) {
        const d   = slCached.data();
        const age = (Date.now() - d.createdAt.toMillis()) / 86_400_000;
        if (age < CACHE_TTL_DAYS) {
          slCacheRef.update({ hitCount: admin.firestore.FieldValue.increment(1) }).catch(() => {});
          return { ...d.slide, id: slide.id };
        }
      }

      const useBody    = ['example', 'illustration', 'activity', 'assessment'].includes(slide.type);
      const useBullets = !useBody;

      const prompt = `You are kaTuro, an AI lesson content writer for Philippine DepEd K–12 MELC curriculum.
Expand this ${slide.type} slide for a lesson on "${topic}", ${gradeLevel}, ${subject}${melcCode ? `, MELC: ${melcCode}` : ''}.
Style: ${style} — ${styleGuide}
Language: Write ALL content in ${lang}.

Slide scaffold: ${JSON.stringify(slide)}

Rules:
- Body/bullets combined: 60–120 words maximum (this is a presentation)
- Short declarative sentences only
- Always bold key concepts and terms using markdown **Key Term** syntax
${useBullets ? '- bullets: 3–5 items, each a complete explanatory sentence with **Key Terms** bolded (15–25 words)\n- body: leave empty ""' : '- body: short paragraph (3–5 sentences explaining the concept/activity with **Key Terms** bolded)\n- bullets: leave as []'}
- teacherNote: 1–2 sentences the teacher says aloud while showing this slide
- suggestedVisual: ultra-relevant, topic-specific educational diagram/visual description (clean vector/infographic/photo, pure white background, lightweight classroom visual aid)
- headline: a short subtitle (5–8 words) reinforcing the slide title

Return ONLY this JSON (no markdown, no explanation):
{
  "id": ${slide.id},
  "type": "${slide.type}",
  "title": "",
  "headline": "",
  "body": "",
  "bullets": [],
  "teacherNote": "",
  "suggestedVisual": ""
}`;

      let text = await universalAI.textIfActive(prompt, { temperature: 0.5, maxTokens: 1200 });
      if (text !== null) {
        // answered by the Admin's universal AI key
      } else if (nvidiaConfig) {
        try {
          text = await callNvidiaServer(nvidiaConfig, prompt, { temperature: 0.5, maxTokens: 1200 });
        } catch (err) {
          console.warn('NVIDIA NIM slide expansion failed on server, falling back to Gemini:', err);
          text = await callGemini(geminiKey, prompt, { temperature: 0.6, maxTokens: 1024 });
        }
      } else {
        text = await callGemini(geminiKey, prompt, { temperature: 0.6, maxTokens: 1024 });
      }

      const expanded = parseJSON(text, `slide ${slide.id}`);

      const result = {
        id:              slide.id,
        type:            String(expanded.type            ?? slide.type),
        title:           String(expanded.title           ?? slide.title),
        headline:        String(expanded.headline        ?? ''),
        body:            String(expanded.body            ?? ''),
        bullets:         Array.isArray(expanded.bullets) ? expanded.bullets.map(String) : [],
        teacherNote:     String(expanded.teacherNote     ?? ''),
        suggestedVisual: String(expanded.suggestedVisual ?? ''),
      };

      await slCacheRef.set({
        slide: result, subject, gradeLevel, melcCode, topic,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        hitCount:  0,
      });

      return result;
    }

    // Parallel expansion
    const results = await Promise.allSettled(needsExpansion.map(expandOne));

    const expanded = results.map((r, i) => {
      if (r.status === 'fulfilled') return r.value;
      // Graceful fallback — slide shows key points as bullets
      return {
        id:              needsExpansion[i].id,
        type:            needsExpansion[i].type,
        title:           needsExpansion[i].title,
        headline:        '',
        body:            '',
        bullets:         needsExpansion[i].keyPoints ?? [],
        teacherNote:     '',
        suggestedVisual: '',
        _error:          r.reason?.message ?? 'Expansion failed',
      };
    });

    // Fill template slides without AI
    const filled = templateSlides.map(s => ({
      id:              s.id,
      type:            s.type,
      title:           s.title,
      headline:        s.type === 'objectives' ? `MELC: ${melcCode || 'See competency'}` : '',
      body:            '',
      bullets:         s.keyPoints ?? [],
      teacherNote:     '',
      suggestedVisual: '',
    }));

    // Return all slides sorted by original id
    const allSlides = [...expanded, ...filled].sort((a, b) => a.id - b.id);
    return { slides: allSlides };
    });
  }
);

// ── generateAI — generic Gemini proxy for every AI feature not (yet) split
// into its own dedicated function like generateOutline/expandSlides above.
//
// The Gemini key never leaves the server, and this is a single chokepoint for
// per-user daily limits across every feature — closing both the "key exposed
// to the browser" gap and the "one heavy user exhausts the shared quota for
// everyone" gap in one piece of infrastructure.
//
// Deliberately thin: the client still builds `contents` (the exact prompt/
// image payload it always built) and still parses the returned text with its
// own JSON-repair logic — only the network hop to Gemini itself moves here,
// so no prompt is duplicated/transcribed server-side and business logic for
// each feature stays exactly where it already was reviewed and tested.
const MAX_TOKENS_CEILING = 20000; // hard ceiling regardless of what a client requests — COT's full PPST lesson plan needs up to 16384

// ── Thinking-token headroom ──────────────────────────────────────────────────
// Gemini 3.x models emit internal "thinking" tokens that count against
// maxOutputTokens, and on these models thinking CANNOT be turned off —
// thinkingConfig:{thinkingBudget:0} returns HTTP 400 on gemini-3.6-flash.
//
// Every budget in this file was sized for gemini-2.0-flash, which did not
// think, so they now describe the total rather than the answer. Measured on
// 2026-08-26 with gemini-3.6-flash: a 14-slide PPT outline spent 1509 thinking
// tokens of a 2048 budget, leaving 535 for the answer — MAX_TOKENS, truncated
// JSON, zero slides. A DLL spent 2187.
//
// Rather than re-tune every call site (and the budgets clients send us, which
// this file cannot reach), thinking gets its own allowance on top of whatever
// the caller asked for, so a caller's number still means "room for the answer".
const THINKING_HEADROOM_TOKENS = 2600;
const HARD_MAX_OUTPUT_TOKENS   = 24000;

function withThinkingHeadroom(maxTokens) {
  return Math.min(HARD_MAX_OUTPUT_TOKENS, (Number(maxTokens) || 2048) + THINKING_HEADROOM_TOKENS);
}

// Time budget for a whole Gemini call, derived from how much text was asked
// for. generateContent is non-streaming, so wall time tracks output length:
// ~10ms/token at flash speeds, plus ~30s of headroom for connection + TTFT.
// Capped at 180s so the NVIDIA fallback below still fits inside generateAI's
// 300s function timeout (worst case: 180s Gemini + ~82s NVIDIA + overhead).
// Hard ceiling for ALL Gemini attempts in one request, including model
// switches. 200s leaves room for the NVIDIA fallback (~82s worst case) inside
// generateAI's 300s function timeout.
const OVERALL_GEMINI_MS    = 200000;
const GEMINI_MIN_BUDGET_MS = 45000;
const GEMINI_MAX_BUDGET_MS = 180000;
function geminiBudgetMs(maxTokens) {
  const scaled = 30000 + (Number(maxTokens) || 2048) * 10;
  return Math.min(GEMINI_MAX_BUDGET_MS, Math.max(GEMINI_MIN_BUDGET_MS, scaled));
}

// PREVENTIVE: Only add thinkingConfig for models that support it — sending it
// to a model that doesn't causes HTTP 400. Also: thinkingConfig is
// incompatible with responseMimeType=application/json on most models — omit
// it entirely when a JSON response is requested.
//
// tier:'fast' DECISION (2026-10-03): fast calls get NO extra thinkingConfig.
// The rules above already decide it, and they are the only evidence this file
// has: (a) supportsThinking() is a fail-closed allow-list of 2.5 models —
// flash-lite models are not on it, and the headroom comment below records
// thinkingBudget:0 returning HTTP 400 on gemini-3.6-flash; (b) fast calls are
// JSON jobs, and thinkingConfig is omitted with responseMimeType JSON. Lite
// models do not think by default, so nothing is consumed anyway. Forcing
// thinkingBudget:0 here could only add a 400 risk, so fast == standard config.
function buildGenerationConfig(activeModel, { temperature, maxTokens, responseMimeType }) {
  return {
    temperature,
    maxOutputTokens: withThinkingHeadroom(maxTokens),
    ...(supportsThinking(activeModel) && !responseMimeType ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    ...(responseMimeType ? { responseMimeType } : {}),
  };
}

// preferLite (tier:'fast'): only the FIRST attempt prefers flash-lite. Every
// model-switch below passes preferLite:false, so a lite model that 404s / 503s /
// stalls / hits its daily cap is benched (by the same logic as any model) and
// the request continues on the normal standard model — a bad lite model can
// cost one attempt, never the whole call.
// preferPro (tier:'power', the PowerPoint Maker) works the same way: only the first
// attempt prefers the newest pro model; every switch leaves it out (false).
// "High demand" spikes on Gemini usually last seconds. When EVERY model we tried is
// congested, wait briefly and try the best one again (bounded by the overall budget)
// instead of failing the teacher on the first round. Seen 2026-09-28..10-02:
// dll_gen / ilaw_unpack / test_builder_items failing with "Gemini 503 (gemini-3.5-flash)".
const BUSY_RETRY_DELAYS_MS = [4000, 10000];
const BUSY_MESSAGE = "Google's AI servers are very busy right now. Please try again in a minute. Nothing was lost, and this try did not count against your daily limit.";

function busyError(activeModel) {
  return new HttpsError('unavailable', BUSY_MESSAGE, { busy: true, retryable: true, model: activeModel });
}

async function callGeminiRaw(key, contents, { temperature = 0.5, maxTokens = 2048, responseMimeType, preferLite = false, preferPro = false, model, _attempt = 0, deadlineAt, overallDeadlineAt, _tried = [], _busyRetry = 0 } = {}) {
  const activeModel = model || await resolveGeminiModel(key, _tried, { preferLite, preferPro });
  const effectiveMaxTokens = withThinkingHeadroom(maxTokens);
  const genConfig = buildGenerationConfig(activeModel, { temperature, maxTokens, responseMimeType });

  // BUG-FIX: a flat 20s abort (60s above 8k tokens) aborted essentially every
  // real generation — Gemini's non-streaming generateContent only returns once
  // the WHOLE response is written, so wall time scales with maxOutputTokens
  // (~10ms/token at flash speeds). A 4096-token DLL/ILAW/test-item payload
  // needs 40-70s and a 16384-token COT plan needs 2-3 minutes; both were being
  // killed mid-write and reported as deadline-exceeded, which is why COT, DLL,
  // ILAW and Test Builder all stopped producing output. The budget is now
  // derived from the requested size, and it is a budget for the WHOLE call
  // (retries included) so backup attempts can never overrun the function's own
  // 300s ceiling and leave no room for the NVIDIA fallback below.
  // BUG-FIX: these were one and the same, so time burned on a model that turned
  // out to be dead was charged to its replacement. Observed in production on
  // 2026-08-26: gemini-3.7-flash sat for 35s before returning 503, the switch
  // to gemini-3.6-flash inherited the exhausted budget, and the request failed
  // with "did not respond within the time budget" without the healthy model
  // ever being called. A replacement model must start with a full budget.
  //   budgetEndsAt  — this model's own allowance, fresh on every model switch
  //   overallEndsAt — hard ceiling for the whole call, so switching can never
  //                   run past the function timeout and starve the NVIDIA fallback
  const overallEndsAt = overallDeadlineAt ?? Date.now() + OVERALL_GEMINI_MS;
  // Cap any one model at half the remaining overall budget (floor 45s) so a
  // stall always leaves room to try a healthy model. COT asks for 180s of a
  // 200s overall, which previously let a single stalled model consume nearly
  // everything and leave its replacement ~20s — not enough to generate.
  const perModelCapMs = Math.max(45000, Math.floor((overallEndsAt - Date.now()) * 0.5));
  const budgetEndsAt  = deadlineAt ?? Date.now() + Math.min(geminiBudgetMs(effectiveMaxTokens), perModelCapMs);
  const remainingMs   = Math.min(budgetEndsAt, overallEndsAt) - Date.now();
  if (remainingMs <= 2000) {
    throw new HttpsError('deadline-exceeded', 'Gemini did not respond within the time budget for this request.');
  }

  let res;
  try {
    res = await fetch(geminiUrl(key, activeModel), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents,
        generationConfig: genConfig,
      }),
      signal: AbortSignal.timeout(remainingMs),
    });
  } catch (err) {
    const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    console.warn(`[callGeminiRaw] Fetch ${timedOut ? 'timed out' : 'failed'} (${err?.name || err?.message}) for model ${activeModel} after ${Math.round(remainingMs / 1000)}s budget`);

    // BUG-FIX (2026-09-01): a model that STALLS used to get neither a bench nor
    // a model switch — it threw straight past the healthy models to the NVIDIA
    // fallback, which is itself dead (410 Gone), so the teacher just saw a
    // failure. This is what broke DLL/COT/ILAW/TEST generation:
    //   [generateAI] dll_gen ... Gemini did not finish within 138s
    //   [generateAI] NVIDIA fallback also failed: NVIDIA NIM 410: Gone
    // A stall is at least as strong a signal of a bad model as a 503 (which we
    // already bench and switch on), so treat the two the same. gemini-3.7-flash
    // was taking 148s to admit it was congested.
    if (timedOut) {
      const tried = [..._tried, activeModel];
      benchModel(activeModel, CONGESTED_COOLDOWN_MS);
      if (tried.length < 4 && overallEndsAt - Date.now() > 20000) {
        console.warn(`[callGeminiRaw] ${activeModel} stalled — switching model (tried: ${tried.join(', ')})`);
        return callGeminiRaw(key, contents, { temperature, maxTokens, responseMimeType, preferLite: false, _attempt: 0, overallDeadlineAt: overallEndsAt, _tried: tried, _busyRetry });
      }
    }

    throw new HttpsError(
      timedOut ? 'deadline-exceeded' : 'unavailable',
      timedOut
        ? `Gemini did not finish within ${Math.round(remainingMs / 1000)}s.`
        : `Could not reach Gemini: ${err?.message || 'network error'}`
    );
  }

  // 404 = this model was retired out from under us. Drop it, re-resolve against
  // the live model list, and try the next best. Never fall through to another
  // hardcoded name — that is exactly what failed on 2026-08-24, when the
  // primary AND its "backup" had both been retired.
  if (res.status === 404) {
    const tried = [..._tried, activeModel];
    benchModel(activeModel, RETIRED_COOLDOWN_MS);
    if (tried.length < 4) {
      console.warn(`[callGeminiRaw] Model ${activeModel} returned 404 (retired) — re-resolving (tried: ${tried.join(', ')})`);
      return callGeminiRaw(key, contents, { temperature, maxTokens, responseMimeType, preferLite: false, _attempt, overallDeadlineAt: overallEndsAt, _tried: tried, _busyRetry });
    }
  }

  // 503 means THIS MODEL has no capacity — retrying it just burns the budget
  // (gemini-3.7-flash sat for 35s before 503ing). One quick retry in case it is
  // a blip, then bench it and move to the next-best model. 429 is handled
  // separately below: that is the key's quota, and switching model won't help.
  // 500/502/504 from Gemini are its own transient server faults: same handling as 503.
  if (res.status === 503 || res.status === 500 || res.status === 502 || res.status === 504) {
    // No same-model retry here on purpose. A congested model takes its time
    // saying so — gemini-3.7-flash measured 35.7s before returning 503 — so a
    // retry burns another 35s of budget to be told the same thing, while a
    // healthy model is sitting right there in the list. Bench it and move on.
    const tried = [..._tried, activeModel];
    benchModel(activeModel, CONGESTED_COOLDOWN_MS);
    // resolveGeminiModel returns an already-tried model once every candidate is
    // benched, so "nothing new left" is either 4 tries or a repeat.
    const exhausted = tried.length >= 4 || _tried.includes(activeModel);
    if (!exhausted) {
      console.warn(`[callGeminiRaw] Model ${activeModel} is congested (503) — switching model (tried: ${tried.join(', ')})`);
      return callGeminiRaw(key, contents, { temperature, maxTokens, responseMimeType, preferLite: false, _attempt: 0, overallDeadlineAt: overallEndsAt, _tried: tried, _busyRetry });
    }
    const delay = BUSY_RETRY_DELAYS_MS[_busyRetry];
    if (delay !== undefined && overallEndsAt - Date.now() > delay + 30000) {
      const retryModel = tried[0];
      console.warn(`[callGeminiRaw] Every model is congested (${tried.join(', ')}) — waiting ${delay / 1000}s, then retrying ${retryModel} (busy retry ${_busyRetry + 1}/${BUSY_RETRY_DELAYS_MS.length})`);
      await new Promise(r => setTimeout(r, delay));
      return callGeminiRaw(key, contents, { temperature, maxTokens, responseMimeType, preferLite: false, model: retryModel, _attempt: 0, overallDeadlineAt: overallEndsAt, _tried: tried, _busyRetry: _busyRetry + 1 });
    }
    throw busyError(activeModel);
  }

  // Not all 429s mean the same thing, and the difference decides whether
  // waiting can possibly help:
  //   GenerateRequestsPerDayPerProjectPerModel — the DAILY cap for THIS model
  //     is spent. Backing off is useless (it resets tomorrow), but the cap is
  //     per-model, so another model may well have quota left. Bench and switch.
  //   anything else (per-minute bursts, project-wide) — genuinely transient,
  //     so back off and retry the same model.
  // Observed 2026-08-26: gemini-3.6-flash returned the per-day variant while
  // gemini-3.7-flash was serving normally, so the old blanket "429 means the
  // key's quota, switching won't help" was wrong and would have failed a
  // request that a sibling model could have answered.
  if (res.status === 429) {
    const body    = await res.clone().json().catch(() => ({}));
    const quotaId = (body?.error?.details ?? [])
      .flatMap(d => d?.violations ?? [])
      .map(v => v?.quotaId ?? '')
      .join(',');
    const perModelDailyCap = /PerDay.*PerModel|PerModel.*PerDay/i.test(quotaId);

    if (perModelDailyCap) {
      const tried = [..._tried, activeModel];
      // Until the daily window rolls over; capped by MAX_COOLDOWN_MS.
      benchModel(activeModel, MAX_COOLDOWN_MS);
      if (tried.length < 4) {
        console.warn(`[callGeminiRaw] ${activeModel} hit its per-day quota (${quotaId}) — switching model (tried: ${tried.join(', ')})`);
        return callGeminiRaw(key, contents, { temperature, maxTokens, responseMimeType, preferLite: false, _attempt: 0, overallDeadlineAt: overallEndsAt, _tried: tried });
      }
    } else if (_attempt < 3) {
      const delay = (2 ** _attempt) * 1000 + Math.random() * 500; // 1s, 2s, 4s + jitter
      if (budgetEndsAt - Date.now() > delay + 5000) {
        await new Promise(r => setTimeout(r, delay));
        return callGeminiRaw(key, contents, { temperature, maxTokens, responseMimeType, preferLite, model: activeModel, _attempt: _attempt + 1, deadlineAt: budgetEndsAt, overallDeadlineAt: overallEndsAt, _tried });
      }
    }
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const isRateLimit = res.status === 429;
    // Log 400 errors in detail — almost always a model/param mismatch (e.g. thinkingConfig on unsupported model)
    if (res.status === 400) {
      console.error(`[callGeminiRaw] 400 Bad Request for model ${activeModel}:`, JSON.stringify(err?.error));
    }

    // Reaching here on a 429 means the switch loop above already tried every
    // model it could and they were ALL rate-limited. Telling the teacher to
    // "try again in a moment" is then actively wrong when the cause is the
    // per-day cap: the window reopens at midnight Pacific, not in a moment, and
    // each retry burns more of their in-app daily allowance for nothing. This
    // was the message behind the five 186-314s Test Builder failures on
    // 2026-08-25/26. Say which kind it is, and hand the caller Google's own
    // retry delay instead of making it guess.
    const details    = err?.error?.details ?? [];
    const quotaId    = details.flatMap(d => d?.violations ?? []).map(v => v?.quotaId ?? '').join(',');
    const exhausted  = /PerDay/i.test(quotaId);
    const retryInfo  = details.find(d => String(d?.['@type'] ?? '').includes('RetryInfo'));
    const retryAfter = Number(String(retryInfo?.retryDelay ?? '').replace('s', '')) || null;

    throw new HttpsError(
      isRateLimit ? 'resource-exhausted' : 'internal',
      isRateLimit
        ? (exhausted
            ? "Today's AI quota for this account is used up. It resets at midnight (Pacific). Your work so far has been kept."
            : 'The AI service is busy right now. Please try again in a moment.')
        : `Gemini ${res.status} (${activeModel}): ${err?.error?.message ?? res.statusText}`,
      isRateLimit ? { quotaExhausted: exhausted, retryAfter } : undefined
    );
  }

  clearBenchStrikes(activeModel);
  const data      = await res.json();
  const candidate = data.candidates?.[0];
  const parts     = candidate?.content?.parts ?? [];
  const text      = parts.map(p => p.text ?? '').join('');
  // finishReason (e.g. "MAX_TOKENS", "SAFETY") lets callers tell a truncated
  // response apart from a genuinely malformed one, and a safety block apart
  // from an empty response — the same distinctions the old direct-fetch
  // client code made from the raw Gemini payload.
  return { text, finishReason: candidate?.finishReason ?? null };
}

function geminiStreamUrl(key, model) {
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${key}`;
}

/**
 * Streams one Gemini generation to a streaming callable client.
 *
 * Outcomes:
 *   { result: { text, finishReason } }  — success (possibly ended by an error
 *                                         AFTER Gemini reported finishReason)
 *   { fallback: true, overallEndsAt }   — failed BEFORE any chunk reached the
 *                                         client; generateAI re-runs the normal
 *                                         callGeminiRaw path (model switching +
 *                                         NVIDIA) inside the same overall budget
 *   throws HttpsError                    — client disconnected ('cancelled'), or
 *                                         the stream broke mid-way with no
 *                                         finishReason ('internal', flagged
 *                                         midStream so generateAI does not run a
 *                                         second engine after chunks were shown)
 *
 * Time budget: same per-model/overall budget as callGeminiRaw's first attempt,
 * applied to the WHOLE stream (connect + body) via AbortSignal, combined with
 * the callable's own signal so a client disconnect also stops the Gemini fetch.
 */
async function streamGeminiToClient(key, contents, res, { temperature, maxTokens, responseMimeType, preferLite = false, preferPro = false }) {
  const overallEndsAt = Date.now() + OVERALL_GEMINI_MS;
  const fallback = { fallback: true, overallEndsAt };
  const clientSignal = res?.signal;
  const clientGone = () => Boolean(clientSignal?.aborted);
  const cancelled = () => new HttpsError('cancelled', 'The request was cancelled by the client.');

  let activeModel;
  try {
    activeModel = await resolveGeminiModel(key, [], { preferLite, preferPro });
  } catch {
    return fallback;
  }
  const genConfig = buildGenerationConfig(activeModel, { temperature, maxTokens, responseMimeType });
  const perModelCapMs = Math.max(45000, Math.floor((overallEndsAt - Date.now()) * 0.5));
  const budgetMs = Math.min(geminiBudgetMs(withThinkingHeadroom(maxTokens)), perModelCapMs);
  const timeoutSignal = AbortSignal.timeout(budgetMs);
  const signal = clientSignal ? AbortSignal.any([timeoutSignal, clientSignal]) : timeoutSignal;

  let sentAny = false;
  const parser = createGeminiSseParser();
  const midStreamError = (message) => {
    const e = new HttpsError('internal', message);
    e.midStream = true;
    return e;
  };

  let response;
  try {
    response = await fetch(geminiStreamUrl(key, activeModel), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents, generationConfig: genConfig }),
      signal,
    });
  } catch (err) {
    if (clientGone()) throw cancelled();
    if (timeoutSignal.aborted) benchModel(activeModel, CONGESTED_COOLDOWN_MS); // stall == congested, as in callGeminiRaw
    console.warn(`[streamGemini] connect failed for ${activeModel} (${err?.name || err?.message}) — falling back to non-streaming`);
    return fallback;
  }

  if (!response.ok || !response.body) {
    // Mirror callGeminiRaw's benching for the unambiguous model-level failures
    // so the non-streaming retry resolves straight to a different model. 429 and
    // everything else are left for callGeminiRaw to classify on its own call.
    if (response.status === 404) benchModel(activeModel, RETIRED_COOLDOWN_MS);
    else if (response.status === 503) benchModel(activeModel, CONGESTED_COOLDOWN_MS);
    console.warn(`[streamGemini] ${activeModel} returned ${response.status} before streaming — falling back to non-streaming`);
    try { await response.body?.cancel(); } catch { /* body already closed */ }
    return fallback;
  }

  const decoder = new TextDecoder();
  try {
    const reader = response.body.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      const events = done ? parser.end() : parser.push(decoder.decode(value, { stream: true }));
      for (const ev of events) {
        if (ev.error) {
          throw new Error(`Gemini stream error: ${ev.error.message || ev.error.status || 'unknown'}`);
        }
        if (ev.text) {
          sentAny = true;
          await res.sendChunk({ text: ev.text });
        }
      }
      if (done) break;
    }
  } catch (err) {
    if (clientGone()) throw cancelled();
    if (!sentAny) {
      if (timeoutSignal.aborted) benchModel(activeModel, CONGESTED_COOLDOWN_MS);
      console.warn(`[streamGemini] ${activeModel} failed before the first chunk (${err?.message}) — falling back to non-streaming`);
      return fallback;
    }
    if (parser.finishReason) {
      console.warn(`[streamGemini] ${activeModel} errored after finishReason=${parser.finishReason} — returning what was streamed`);
      return { result: { text: parser.text, finishReason: parser.finishReason } };
    }
    console.error(`[streamGemini] ${activeModel} broke mid-stream (${err?.message})`);
    // Too slow to finish in its budget (a pro model on a long deck): the next calls skip it for a while.
    // Only a pro model (never the standard or pinned model a power request fell back to).
    if (timeoutSignal.aborted && preferPro && scoreProModel(activeModel)) benchModel(activeModel, CONGESTED_COOLDOWN_MS);
    throw midStreamError(
      timeoutSignal.aborted
        ? `The AI stopped responding mid-reply (${activeModel}). Please try again.`
        : `The AI reply was interrupted mid-stream (${activeModel}): ${err?.message || 'connection lost'}. Please try again.`
    );
  }

  if (!sentAny && !parser.finishReason) {
    console.warn(`[streamGemini] ${activeModel} closed the stream with no output — falling back to non-streaming`);
    return fallback;
  }
  if (!parser.finishReason) {
    throw midStreamError(`The AI reply stream from ${activeModel} ended without finishing. Please try again.`);
  }
  clearBenchStrikes(activeModel);
  return { result: { text: parser.text, finishReason: parser.finishReason } };
}

// ── Backup engine: Gemini on Vertex AI (now "Gemini Enterprise Agent Platform") ──
// When the AI Studio key route fails (Google busy, quota, timeout), the same request
// is sent to the same Gemini model family through Vertex AI, which has its own
// capacity. No API key: the function's own Google identity is used (service account
// with the Agent Platform User role, API aiplatform.googleapis.com enabled).
// Admin switch: adminConfig/vertex { enabled (default true), model?, location? }.
const VERTEX_CONFIG_TTL_MS = 60 * 1000;
// Deadlines from the start of the request (generateAI times out at 300 s): Vertex must
// stop early enough that the NVIDIA fallback (~82 s worst case) can still finish.
const VERTEX_DEADLINE_MS = 270 * 1000;           // when NVIDIA will not run (not set up, or voice)
const VERTEX_DEADLINE_BEFORE_NVIDIA_MS = 205 * 1000;
let _vertexConfigCache = null; // { data, at }
let _vertexToken = null; // { token, exp }

function gcpProjectId() {
  if (process.env.GCLOUD_PROJECT) return process.env.GCLOUD_PROJECT;
  if (process.env.GOOGLE_CLOUD_PROJECT) return process.env.GOOGLE_CLOUD_PROJECT;
  try {
    return JSON.parse(process.env.FIREBASE_CONFIG || '{}').projectId || null;
  } catch {
    return null;
  }
}

async function getVertexConfig() {
  if (_vertexConfigCache && Date.now() - _vertexConfigCache.at < VERTEX_CONFIG_TTL_MS) return _vertexConfigCache.data;
  let data;
  try {
    const snap = await db.doc('adminConfig/vertex').get();
    data = snap.exists ? snap.data() || {} : {};
  } catch {
    data = {}; // unreadable settings: defaults (backup on)
  }
  _vertexConfigCache = { data, at: Date.now() };
  return data;
}

// Daily limit on backup answers (cost safety: Gemini credit is prepaid, Vertex is not).
// adminConfig/vertex.dailyLimit (default 300; 0 = backup never used). Counted per
// Manila day in aiBackupUsage/{date} (server-only; admins can read it). If the counter
// can't be read, the backup is NOT used: it never runs uncounted.
const VERTEX_DEFAULT_DAILY_LIMIT = 300;

function vertexDailyLimit(cfg) {
  const n = Number(cfg?.dailyLimit);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : VERTEX_DEFAULT_DAILY_LIMIT;
}

/** Reserves one backup answer for today. Returns the counter ref, or null (off / limit reached / unreadable). */
async function reserveVertexBackup() {
  const cfg = await getVertexConfig();
  if (cfg.enabled === false) return null;
  const limit = vertexDailyLimit(cfg);
  if (limit === 0) return null;
  const ref = db.doc(`aiBackupUsage/${todayInManila()}`);
  try {
    const used = (await ref.get()).data()?.count || 0;
    if (used >= limit) {
      console.warn(`[vertexBackup] daily limit reached (${used}/${limit}); backup paused until midnight`);
      return null;
    }
    await ref.set({ count: MsgFieldValue.increment(1), limit, updatedAt: new Date() }, { merge: true });
    return ref;
  } catch (err) {
    console.warn('[vertexBackup] usage counter unavailable; backup not used:', err?.message);
    return null;
  }
}

/** A backup attempt that produced nothing gives its slot back. */
async function releaseVertexBackup(ref) {
  if (!ref) return;
  try {
    await ref.set({ count: MsgFieldValue.increment(-1) }, { merge: true });
  } catch {
    // counted once too many: harmless (the limit only gets stricter)
  }
}

/** Access token of the function's own service account (Cloud Run metadata server). */
async function vertexAccessToken() {
  if (_vertexToken && _vertexToken.exp - 60000 > Date.now()) return _vertexToken.token;
  const res = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', {
    headers: { 'Metadata-Flavor': 'Google' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`Could not get the server's Google identity (${res.status}).`);
  const json = await res.json();
  _vertexToken = { token: json.access_token, exp: Date.now() + (Number(json.expires_in) || 300) * 1000 };
  return _vertexToken.token;
}

/** Newest general Gemini Flash models first (Vertex uses the same model IDs; no "-latest" aliases). */
async function vertexModelCandidates(key, cfg) {
  const list = [];
  if (cfg.model) list.push(String(cfg.model));
  if (_modelCache.name && isGeneralTextModel(_modelCache.name) && !/-latest$/.test(_modelCache.name)) list.push(_modelCache.name);
  if (list.length < 3 && key) {
    try {
      (await listGeminiModels(key))
        .map((id) => ({ id, s: scoreFlashModel(id) }))
        .filter((x) => x.s && !x.s.lite)
        .sort((a, b) => b.s.major - a.s.major || b.s.minor - a.s.minor)
        .forEach((x) => list.push(x.id));
    } catch {
      // the model list is optional here
    }
  }
  return [...new Set(list)].slice(0, 3);
}

/**
 * One generation through Vertex AI. Tries up to 3 models within the deadline.
 * Returns { text, finishReason, engine: 'vertex', model }.
 */
async function callVertexGemini(contents, { temperature = 0.5, maxTokens = 2048, responseMimeType, deadlineAt, key, ignoreSwitch = false } = {}) {
  const cfg = await getVertexConfig();
  if (cfg.enabled === false && !ignoreSwitch) throw new Error('The Vertex AI backup is turned off in the Admin Dashboard.');
  const project = gcpProjectId();
  if (!project) throw new Error('Google Cloud project ID not found.');
  const location = String(cfg.location || 'global');
  const host = location === 'global' ? 'aiplatform.googleapis.com' : `${location}-aiplatform.googleapis.com`;
  const models = await vertexModelCandidates(key, cfg);
  if (!models.length) throw new Error('No Gemini model to try on Vertex AI (set adminConfig/vertex.model).');
  const token = await vertexAccessToken();
  // AI Studio accepts a turn without a role; Vertex requires one ("user" | "model").
  const vertexContents = contents.map((c) => (c && !c.role ? { ...c, role: 'user' } : c));

  let lastErr = null;
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const remaining = deadlineAt - Date.now();
    if (remaining < 8000) break;
    // One stalled model may use at most half of what is left (unless it is the last one).
    const share = i === models.length - 1 ? remaining : Math.max(30000, Math.floor(remaining / 2));
    try {
      const res = await fetch(`https://${host}/v1/projects/${project}/locations/${location}/publishers/google/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ contents: vertexContents, generationConfig: buildGenerationConfig(model, { temperature, maxTokens, responseMimeType }) }),
        signal: AbortSignal.timeout(Math.min(remaining, share, geminiBudgetMs(withThinkingHeadroom(maxTokens)))),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        lastErr = new Error(`Vertex AI ${res.status} (${model}): ${body?.error?.message || res.statusText}`);
        // A bad request or missing permission fails the same way on every model.
        if ([400, 401, 403].includes(res.status)) break;
        continue; // next model (unknown model, busy, quota)
      }
      const data = await res.json();
      if (!data.candidates?.length && data.promptFeedback?.blockReason) {
        return { text: '', finishReason: 'SAFETY', engine: 'vertex', model }; // blocked prompt: same on every model
      }
      const candidate = data.candidates?.[0];
      const text = (candidate?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
      if (!text && candidate?.finishReason !== 'SAFETY') {
        lastErr = new Error(`Vertex AI returned an empty reply (${model}).`);
        continue;
      }
      return { text, finishReason: candidate?.finishReason ?? null, engine: 'vertex', model };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Vertex AI did not answer in time.');
}

exports.generateAI = onCall(
  // BUG-FIX: COT and Action Research plans need up to ~250s — raised from 120s
  // to 300s so DEADLINE_EXCEEDED never interrupts a legitimate generation.
  // 512MiB memory prevents OOM on large parallel slide expansions.
  //
  // Deployed to TWO regions: asia-southeast1 (Singapore — closest to PH
  // teachers, used opt-in by KaTuroDesk via the client `region` option) and
  // us-central1 (every existing caller, unchanged). firebase-functions v7
  // HttpsOptions.region accepts an array for HTTP/callable functions. Both
  // regions share this one handler, Firestore and the per-user daily counters.
  //
  // Sizing for peak evenings: each call mostly waits on Gemini, but a call can carry a
  // photo or a voice clip (up to ~4 MB, held a few times while parsing and sending).
  // The default 80 calls per 512 MiB instance could run out of memory; 40 per 1 GiB
  // leaves ~25 MB per call. maxInstances caps runaway cost (50 x 40 = 2,000 calls at
  // once per region, far above what Gemini's rate limits allow anyway).
  { region: ['us-central1', 'asia-southeast1'], timeoutSeconds: 300, memory: '1GiB', cpu: 1, concurrency: 40, maxInstances: 50 },
  // `res` (CallableResponse: sendChunk/signal) is only used for opt-in streaming.
  async (req, res) => {
    const startedAt = Date.now();
    if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');

    const { action, contents, temperature, maxTokens, responseMimeType, isRetry, unitCount } = req.data || {};
    // Opt-in, additive request fields (absent = exactly the previous behavior):
    //   tier:   'fast' -> prefer the newest flash-lite model; 'power' -> the newest
    //           pro model (KaTuroDesk's PowerPoint Maker); anything else = standard
    //   stream: true   -> stream text deltas via res.sendChunk({ text }) when the
    //                     client used httpsCallable(...).stream(); the return
    //                     value is the same { text, finishReason } either way
    const preferLite = req.data?.tier === 'fast';
    const preferPro = req.data?.tier === 'power' && action === 'desk_agent_task';
    const wantsStream = req.data?.stream === true && req.acceptsStreaming === true && typeof res?.sendChunk === 'function';

    if (!action || !(action in PROXY_LIMITS)) {
      throw new HttpsError('invalid-argument', 'Unknown or missing action.');
    }
    if (!Array.isArray(contents) || contents.length === 0) {
      throw new HttpsError('invalid-argument', 'contents array is required.');
    }
    if (action === 'desk_voice') checkVoiceContents(contents);
    const maxUnits = MAX_UNITS[action];
    if (maxUnits) {
      const n = Number(unitCount);
      // Missing/non-numeric unitCount must also be rejected, not just an
      // over-limit one — omitting the field entirely would otherwise skip
      // this check silently (Number(undefined) > maxUnits is false).
      if (!Number.isFinite(n) || n < 1 || n > maxUnits) {
        throw new HttpsError('invalid-argument', `unitCount is required for this action and must be between 1 and ${maxUnits}.`);
      }
    }

    // Callers retry a single logical generation up to 3x internally on
    // transient failures (truncated/malformed JSON, 429s) — without this,
    // one "Generate" click that needed 2 retries burned 3 units of the daily
    // budget instead of 1, and teachers were hitting "today's limit" after
    // only a handful of real clicks. isRetry is client-declared and thus not
    // airtight against a user editing their own request, but this endpoint
    // already trusts authenticated accounts for `action`/`maxTokens` the same
    // way — daily limits here are abuse-prevention, not a security boundary.
    // Fair share (checked before the daily count, so a refused call is never charged).
    const lease = await acquireAiLease(req.auth.uid);
    let charge;
    try {
      charge = isRetry ? null : await checkAndIncrementDailyUsage(req.auth.uid, action);
    } catch (err) {
      await releaseAiLease(lease);
      throw err;
    }

    const clampedMaxTokens = Math.min(Number(maxTokens) || 2048, MAX_TOKENS_CEILING);

    try {
      return await runGeneration();
    } catch (err) {
      // The teacher got nothing usable: don't charge them for it.
      await refundDailyUsage(charge);
      throw err;
    } finally {
      await releaseAiLease(lease);
    }

    async function runGeneration() {
    // The Admin's universal AI key answers first when it is on; any problem with it (or a
    // voice clip it cannot hear) → the usual Gemini chain below, inside the same budget.
    const viaUniversal = await universalAI.callIfActive({ contents, temperature: temperature ?? 0.5, maxTokens: clampedMaxTokens, responseMimeType });
    if (viaUniversal) {
      if (wantsStream) {
        try { res.sendChunk({ text: viaUniversal.text }); } catch { /* the full reply is still returned below */ }
      }
      return viaUniversal;
    }
    const isDesk = action === 'desk_agent_run' || action === 'desk_agent_task' || action === 'desk_voice';
    let key = null;
    try {
      key = await getGeminiKey(isDesk);
      let overallDeadlineAt;
      if (wantsStream) {
        const streamed = await streamGeminiToClient(key, contents, res, {
          temperature: temperature ?? 0.5,
          maxTokens: clampedMaxTokens,
          responseMimeType,
          preferLite,
          preferPro,
        });
        if (streamed.result) return streamed.result;
        // Failed before any chunk was sent: the normal path below runs inside
        // the SAME overall Gemini budget, so the NVIDIA fallback still fits.
        overallDeadlineAt = streamed.overallEndsAt;
      }
      return await callGeminiRaw(key, contents, {
        temperature: temperature ?? 0.5,
        maxTokens: clampedMaxTokens,
        responseMimeType,
        preferLite,
        // The stream already tried the pro model: the non-streaming call does not try it again.
        preferPro: preferPro && !overallDeadlineAt,
        ...(overallDeadlineAt ? { overallDeadlineAt } : {}),
      });
    } catch (geminiErr) {
      // Partial text already reached the client, or the client hung up: running
      // a second engine now would only produce a reply nobody sees (cancelled)
      // or one that contradicts what was already shown (midStream).
      if (geminiErr?.midStream || geminiErr?.code === 'cancelled') throw geminiErr;
      // 1st backup: the same Gemini models through Vertex AI (separate capacity;
      // hears audio and sees images, so voice and photo calls are covered too).
      const nvidiaConfig = action === 'desk_voice' ? null : await getNvidiaConfigServer();
      const backupSlot = await reserveVertexBackup();
      if (backupSlot) {
        try {
          const viaVertex = await callVertexGemini(contents, {
            temperature: temperature ?? 0.5,
            maxTokens: clampedMaxTokens,
            responseMimeType,
            deadlineAt: startedAt + (nvidiaConfig?.apiKey ? VERTEX_DEADLINE_BEFORE_NVIDIA_MS : VERTEX_DEADLINE_MS),
            key,
          });
          console.warn(`[generateAI] "${action}" answered by the Vertex AI backup (${viaVertex.model}) after: ${geminiErr.message}`);
          return { text: viaVertex.text, finishReason: viaVertex.finishReason, engine: 'vertex' };
        } catch (vertexErr) {
          await releaseVertexBackup(backupSlot);
          console.warn(`[generateAI] Vertex AI backup failed for "${action}":`, vertexErr.message);
        }
      }
      // The NVIDIA engine only gets the text prompt: for a voice clip it would
      // invent a transcript, so voice input fails honestly instead.
      if (action === 'desk_voice') throw geminiErr;
      console.warn(`[generateAI] Gemini call failed for action "${action}". Checking NVIDIA fallback:`, geminiErr.message);
      if (nvidiaConfig?.apiKey) {
        try {
          console.log(`[generateAI] Swapping to NVIDIA NIM API fallback (${nvidiaConfig.model || 'default'})...`);
          const prompt = extractPromptFromContents(contents);
          // BUG-FIX: the old 4096 cap GUARANTEED a truncated (and therefore
          // unparseable) response for COT, which asks for 16384 — the fallback
          // could never produce a usable plan. Llama 3.3 70B on NIM handles far
          // more than 4096 output tokens; 12288 keeps a sane ceiling while
          // leaving COT's full PPST structure room to finish.
          const nvidiaTokens = Math.min(clampedMaxTokens, 12288);
          const nvidiaText = await callNvidiaServer(nvidiaConfig, prompt, {
            temperature: temperature ?? 0.5,
            maxTokens: nvidiaTokens,
            responseMimeType,
          });
          return {
            text: nvidiaText,
            finishReason: 'STOP',
            engine: 'nvidia',
          };
        } catch (nvidiaErr) {
          console.error(`[generateAI] NVIDIA fallback also failed:`, nvidiaErr.message);
          throw geminiErr;
        }
      }
      throw geminiErr;
    }
    }
  }
);

// Admin Dashboard → "Test backup": one tiny real request through Vertex AI.
exports.adminTestVertex = onCall({ region: 'us-central1', timeoutSeconds: 120 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');
  const callerSnap = await db.doc(`teachers/${req.auth.uid}`).get();
  if (!callerSnap.exists || !callerSnap.data()?.isAdmin) {
    throw new HttpsError('permission-denied', 'Admin access required.');
  }
  const t0 = Date.now();
  try {
    const key = await getGeminiKey().catch(() => null);
    const r = await callVertexGemini([{ role: 'user', parts: [{ text: 'Reply with exactly the word: OK' }] }], {
      temperature: 0, maxTokens: 50, deadlineAt: Date.now() + 90000, key, ignoreSwitch: true,
    });
    const cfg = await getVertexConfig();
    return { ok: true, model: r.model, ms: Date.now() - t0, reply: String(r.text).trim().slice(0, 40), enabled: cfg.enabled !== false, dailyLimit: vertexDailyLimit(cfg) };
  } catch (err) {
    return { ok: false, error: String(err?.message || err), ms: Date.now() - t0 };
  }
});

// Admin Dashboard → Universal AI key: list a key's models, test the saved settings, or read
// the key's health. The key itself is saved by the admin in adminConfig/aiProvider.
exports.adminUniversalAi = onCall({ region: 'us-central1', timeoutSeconds: 90 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');
  const callerSnap = await db.doc(`teachers/${req.auth.uid}`).get();
  if (!callerSnap.exists || !callerSnap.data()?.isAdmin) {
    throw new HttpsError('permission-denied', 'Admin access required.');
  }
  const { op, provider, baseUrl, apiKey } = req.data || {};
  try {
    if (op === 'models') return { ok: true, ...(await universalAI.models({ provider, baseUrl, apiKey })) };
    if (op === 'test') return await universalAI.test();
    if (op === 'saved') { universalAI.forget(); return { ok: true, ...(await universalAI.health()) }; }
    if (op === 'health') return { ok: true, ...(await universalAI.health()) };
    throw new HttpsError('invalid-argument', 'Unknown operation.');
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    return { ok: false, error: String(err?.message || err).slice(0, 300) };
  }
});

// ── Email codes (website sign-up, and website sign-in every 30 days) ─────────
// Logic and tests: functions/emailCode.js, tests/emailCode.server.test.js.
// ── KaTuroDesk personas speak with natural voices (5 minutes a day per teacher) ──
// Logic and tests: functions/deskSpeech.js, tests/deskSpeech.server.test.js.
const deskSpeech = createDeskSpeech({
  db, admin, fetchFn: (...a) => fetch(...a), getKey: () => getGeminiKey(true), HttpsError, today: () => todayInManila(),
  // Google Chirp 3 HD uses the function's own Google identity, like the Vertex backup.
  getGoogleToken: () => vertexAccessToken(),
});
exports.deskSpeak = onCall(
  { region: ['us-central1', 'asia-southeast1'], timeoutSeconds: 120, memory: '512MiB', maxInstances: 20 },
  (req) => deskSpeech.speak(req),
);

// Admin > KaTuroDesk AI > Persona voice: "Test each service" (one short sentence each).
exports.adminTestDeskVoice = onCall({ region: 'us-central1', timeoutSeconds: 120 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');
  const callerSnap = await db.doc(`teachers/${req.auth.uid}`).get();
  if (!callerSnap.exists || !callerSnap.data()?.isAdmin) throw new HttpsError('permission-denied', 'Admin access required.');
  deskSpeech.forget(); // read the newly saved settings
  return { results: await deskSpeech.test() };
});

const emailCodes = createEmailCodes({ db, fetchFn: (...a) => fetch(...a), HttpsError });

async function emailHasAccount(email) {
  try {
    await admin.auth().getUserByEmail(email);
    return true;
  } catch (err) {
    if (err?.code === 'auth/user-not-found') return false;
    throw err;
  }
}

exports.sendEmailCode = onCall({ region: 'us-central1', maxInstances: 20 }, (req) =>
  emailCodes.sendCode(req, { userExists: emailHasAccount }));

exports.verifyEmailCode = onCall({ region: 'us-central1', maxInstances: 20 }, (req) =>
  emailCodes.verifySignIn(req));

// Admin Dashboard → "Send test email": sends a sample code email to the admin.
exports.adminTestEmail = onCall({ region: 'us-central1' }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');
  const callerSnap = await db.doc(`teachers/${req.auth.uid}`).get();
  if (!callerSnap.exists || !callerSnap.data()?.isAdmin) {
    throw new HttpsError('permission-denied', 'Admin access required.');
  }
  const to = String(req.auth.token?.email || '').trim().toLowerCase();
  // ip: what the server sees as the caller's network — the sign-up limit per network relies on it.
  const ip = req.rawRequest?.ip || '';
  if (!to) return { ok: false, error: 'Your account has no email address.', ip };
  try {
    await emailCodes.sendMail(to, codeEmail('123456'));
    return { ok: true, to, ip };
  } catch (err) {
    return { ok: false, error: String(err?.message || err), ip };
  }
});

// ── Self-registration (server-enforced, multi-layer) ─────────────────────────
// Same as admin.firestore.FieldValue (that namespace is missing inside the functions emulator).
const { FieldValue: RegFieldValue } = require('firebase-admin/firestore');
exports.registerUser = onCall(
  { region: 'us-central1' },
  async (req) => {
    const { email, password, surname, givenName, mi, school, code } = req.data || {};

    // Layer 1: Server-side field validation — cannot be bypassed by any client or cached bundle
    if (!surname?.trim())                 throw new HttpsError('invalid-argument', 'Last name (Surname) is required.');
    if (!givenName?.trim())               throw new HttpsError('invalid-argument', 'First name (Given Name) is required.');
    if (!school?.trim())                  throw new HttpsError('invalid-argument', 'School name is required.');
    if (!email?.trim())                   throw new HttpsError('invalid-argument', 'Email address is required.');
    if (!password || password.length < 6) throw new HttpsError('invalid-argument', 'Password must be at least 6 characters.');

    // Email code (when switched on): the website emails a code first; KaTuroDesk sends teachers to the website.
    const { verified: emailVerified } = await emailCodes.checkSignup(email, code);

    const MAX_ACCOUNTS   = 1000;

    const countSnap   = await db.collection('teachers').get();
    const activeCount = countSnap.docs.filter(d => !d.data().disabled).length;

    // Hard cap — registration is rejected outright once full. No more
    // disabled/pending-approval waitlist state: every account created past
    // this point is auto-approved and starts on the Free plan.
    if (activeCount >= MAX_ACCOUNTS) {
      throw new HttpsError('resource-exhausted', `kaTuro is at capacity (${MAX_ACCOUNTS} accounts). Please try again later.`);
    }

    const displayName = [givenName.trim(), mi?.trim() ? mi.trim() + '.' : '', surname.trim()]
      .filter(Boolean).join(' ');

    // Layer 2: Pre-generate the UID and write Firestore BEFORE creating the Auth user.
    // This ensures the enforceRegistrationSecurity trigger always finds a complete doc.
    const uid = crypto.randomBytes(14).toString('hex'); // 28-char hex — valid Firebase UID format

    await db.doc(`teachers/${uid}`).set({
      email:           email.trim().toLowerCase(),
      displayName,
      surname:         surname.trim(),
      givenName:       givenName.trim(),
      mi:              mi?.trim() || '',
      school:          school.trim(),
      access:          { mode: 'free', subscriptionUntil: null, note: 'New account', setAt: RegFieldValue.serverTimestamp() },
      isAdmin:         false,
      disabled:        false,
      pendingApproval: false,
      createdAt:       RegFieldValue.serverTimestamp(),
      _registeredViaFunction: true, // marker — enforceRegistrationSecurity checks this
    });

    // Create Auth user with the pre-determined UID — if this fails, clean up Firestore
    try {
      await admin.auth().createUser({ uid, email: email.trim().toLowerCase(), password, displayName });
    } catch (err) {
      await db.doc(`teachers/${uid}`).delete().catch(() => {});
      if (err.code === 'auth/email-already-exists') {
        throw new HttpsError('already-exists', 'An account with this email already exists.');
      }
      if (err.code === 'auth/invalid-email') {
        throw new HttpsError('invalid-argument', 'The email address is not valid.');
      }
      throw new HttpsError('internal', err.message || 'Registration failed. Please try again.');
    }

    await emailCodes.finishSignup(email, uid, emailVerified).catch((e) => console.warn('[registerUser] email code cleanup:', e?.message));

    // Admin notification — non-fatal
    try {
      await db.collection('adminNotifications').add({
        type: 'new_user', uid,
        email:           email.trim().toLowerCase(),
        displayName,
        givenName:       givenName.trim(),
        surname:         surname.trim(),
        school:          school.trim(),
        pendingApproval: false,
        read:            false,
        createdAt:       RegFieldValue.serverTimestamp(),
      });
    } catch { /* admin notification is best-effort — registration already succeeded */ }

    // Client will sign in with email+password — no custom token needed
    return { pendingApproval: false };
  }
);

// ── Layer 3: Auth onCreate guard — auto-delete rogue accounts ────────────────
// Fires every time a Firebase Auth user is created.
// Any user NOT created through registerUser (e.g. direct REST API call, old
// cached bundle, or external tool) will have no valid Firestore teacher doc
// and gets immediately deleted.
const functionsV1 = require('firebase-functions/v1');
exports.enforceRegistrationSecurity = functionsV1.auth.user().onCreate(async (user) => {
  const uid  = user.uid;
  const snap = await db.doc(`teachers/${uid}`).get();
  const data = snap.exists ? snap.data() : null;

  // Self-registered: must have _registeredViaFunction + all required fields
  const isSelfRegistered = data?._registeredViaFunction === true &&
    data?.surname?.trim()   &&
    data?.givenName?.trim() &&
    data?.school?.trim()    &&
    data?.email?.trim();

  // Admin-created: must have _registeredViaFunction + createdBy (admin uid)
  const isAdminCreated = data?._registeredViaFunction === true &&
    data?.createdBy &&
    data?.email?.trim();

  if (!isSelfRegistered && !isAdminCreated) {
    if (snap.exists) await db.doc(`teachers/${uid}`).delete().catch(() => {});
    await admin.auth().deleteUser(uid).catch(() => {});
  }
});

// ── Admin: permanently delete a user account and all their data ───────────────
exports.adminDeleteUser = onCall(
  { region: 'us-central1' },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');

    const callerSnap = await db.doc(`teachers/${req.auth.uid}`).get();
    if (!callerSnap.exists || !callerSnap.data()?.isAdmin) {
      throw new HttpsError('permission-denied', 'Admin access required.');
    }

    const { uid } = req.data;
    if (!uid) throw new HttpsError('invalid-argument', 'uid is required.');
    if (uid === req.auth.uid) throw new HttpsError('invalid-argument', 'You cannot delete your own account.');

    const targetSnap = await db.doc(`teachers/${uid}`).get();
    if (targetSnap.exists && targetSnap.data()?.isAdmin) {
      throw new HttpsError('permission-denied', 'Admin accounts cannot be deleted.');
    }

    // Everything of the account, everywhere, and the login (accountPurge.js).
    const res = await purgeAccounts([{ uid, teacher: targetSnap.exists ? targetSnap.data() : null }], purgeDeps('deleted_by_admin', req.auth.uid));
    if (res.failed.length) throw new HttpsError('internal', `The account was only partly deleted: ${res.failed[0].error}. Please try again.`);

    return { success: true };
  }
);

// ── Admin: permanently delete any kaTuro Shares post (bypasses Firestore client rules) ──
exports.adminDeleteSharePost = onCall(
  { region: 'us-central1' },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');

    const callerSnap = await db.doc(`teachers/${req.auth.uid}`).get();
    if (!callerSnap.exists || !callerSnap.data()?.isAdmin) {
      throw new HttpsError('permission-denied', 'Admin access required.');
    }

    const { postId, authorUid } = req.data;
    if (!postId) throw new HttpsError('invalid-argument', 'postId is required.');

    // Fetch the post to determine author if not provided
    const postRef = db.doc(`shares_posts/${postId}`);
    const postSnap = await postRef.get();
    const finalAuthorUid = authorUid || (postSnap.exists ? postSnap.data()?.authorUid : null);

    // Recursively delete the post document and all its subcollections
    if (postSnap.exists) {
      await db.recursiveDelete(postRef);
    }

    // Delete associated reactions
    const reactionsRef = db.doc(`shares_reactions/${postId}`);
    const reactionsSnap = await reactionsRef.get();
    if (reactionsSnap.exists) {
      await db.recursiveDelete(reactionsRef);
    }

    // Decrement author's post count in shares_profiles
    if (finalAuthorUid) {
      try {
        await db.doc(`shares_profiles/${finalAuthorUid}`).update({
          postCount: admin.firestore.FieldValue.increment(-1),
        });
      } catch (err) {
        console.warn('Could not update author postCount:', err);
      }
    }

    return { success: true };
  }
);

// ── Admin: permanently delete any kaTuro Shares comment ───────────────────────
exports.adminDeleteShareComment = onCall(
  { region: 'us-central1' },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');

    const callerSnap = await db.doc(`teachers/${req.auth.uid}`).get();
    if (!callerSnap.exists || !callerSnap.data()?.isAdmin) {
      throw new HttpsError('permission-denied', 'Admin access required.');
    }

    const { postId, commentId } = req.data;
    if (!postId || !commentId) throw new HttpsError('invalid-argument', 'postId and commentId are required.');

    const commentRef = db.doc(`shares_posts/${postId}/comments/${commentId}`);
    const commentSnap = await commentRef.get();
    if (commentSnap.exists) {
      await db.recursiveDelete(commentRef);
    }

    // Decrement commentCount on the post
    try {
      await db.doc(`shares_posts/${postId}`).update({
        commentCount: admin.firestore.FieldValue.increment(-1),
      });
    } catch (err) {
      console.warn('Could not decrement post commentCount:', err);
    }

    return { success: true };
  }
);

// ── Admin: set any user's password directly via Admin SDK ─────────────────────
// BUG-FIX: Added { region: 'us-central1' } — previously missing, causing this
// function to potentially deploy to a different region from everything else.
exports.adminSetPassword = onCall({ region: 'us-central1' }, async (request) => {
  // Verify caller is an admin
  const callerUid = request.auth?.uid;
  if (!callerUid) throw new HttpsError('unauthenticated', 'Must be signed in.');

  const callerSnap = await db.doc(`teachers/${callerUid}`).get();
  if (!callerSnap.exists || !callerSnap.data()?.isAdmin) {
    throw new HttpsError('permission-denied', 'Admin access required.');
  }

  const { targetUid, newPassword } = request.data;
  if (!targetUid || !newPassword || newPassword.length < 6) {
    throw new HttpsError('invalid-argument', 'targetUid and newPassword (min 6 chars) are required.');
  }

  // BUG-FIX: Only update Firebase Auth — do NOT write plaintext password to
  // Firestore. The teacher doc updatedAt is bumped so the admin can see when
  // the password was last changed, without exposing the credential itself.
  await admin.auth().updateUser(targetUid, { password: newPassword });
  await db.doc(`teachers/${targetUid}`).update({
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  return { success: true };
});

// ── Admin: create a new user account (server-side, bypasses client Firestore rules) ──
exports.adminCreateUserFn = onCall(
  { region: 'us-central1' },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');

    const callerSnap = await db.doc(`teachers/${req.auth.uid}`).get();
    if (!callerSnap.exists || !callerSnap.data()?.isAdmin) {
      throw new HttpsError('permission-denied', 'Admin access required.');
    }

    const { email, password, plan = 'free', subscriptionUntil = null } = req.data || {};
    if (!email?.trim())                   throw new HttpsError('invalid-argument', 'Email is required.');
    if (!password || password.length < 6) throw new HttpsError('invalid-argument', 'Password must be at least 6 characters.');

    const access = buildAccess(plan, subscriptionUntil, req.auth.uid, 'Created by admin');
    const uid    = crypto.randomBytes(14).toString('hex');

    // Write Firestore BEFORE creating Auth user (same ordering as registerUser).
    // BUG-FIX: Removed plaintext `password` field — Firebase Auth already
    // stores credentials securely; copying it to Firestore exposes it to any
    // client that can read the teacher doc.
    await db.doc(`teachers/${uid}`).set({
      email:           email.trim().toLowerCase(),
      displayName:     email.trim().toLowerCase(),
      access,
      isAdmin:         false,
      disabled:        false,
      pendingApproval: false,
      createdBy:       req.auth.uid,
      createdAt:       admin.firestore.FieldValue.serverTimestamp(),
      _registeredViaFunction: true,
    });

    try {
      await admin.auth().createUser({ uid, email: email.trim().toLowerCase(), password });
    } catch (err) {
      await db.doc(`teachers/${uid}`).delete().catch(() => {});
      if (err.code === 'auth/email-already-exists') {
        throw new HttpsError('already-exists', 'An account with this email already exists.');
      }
      if (err.code === 'auth/invalid-email') {
        throw new HttpsError('invalid-argument', 'The email address is not valid.');
      }
      throw new HttpsError('internal', err.message || 'Failed to create account.');
    }

    return { uid, email: email.trim().toLowerCase() };
  }
);

// ── Admin: toggle global free mode ───────────────────────────────────────────
exports.adminSetFreeMode = onCall(
  { region: 'us-central1' },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');
    const callerSnap = await db.doc(`teachers/${req.auth.uid}`).get();
    if (!callerSnap.exists || !callerSnap.data()?.isAdmin) {
      throw new HttpsError('permission-denied', 'Admin access required.');
    }
    const { enabled, note = '' } = req.data;
    await db.doc('adminConfig/billing').set({
      freeMode:      enabled === true,
      freeModeNote:  note || (enabled ? 'Launch phase — all AI features free' : 'Free mode ended'),
      freeModeSetBy: req.auth.uid,
      freeModeSetAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    _freeModeCache  = null; // bust instance cache immediately
    _freeModeExpiry = 0;
    return { freeMode: enabled === true };
  }
);

// ── Plans: admin assigns Free / Subscription per teacher ─────────────────────
function buildAccess(plan, subscriptionUntil, setBy, note = '') {
  if (!['free', 'subscription'].includes(plan)) {
    throw new HttpsError('invalid-argument', 'Plan must be "free" or "subscription".');
  }
  let until = null;
  if (plan === 'subscription' && subscriptionUntil) {
    // "YYYY-MM-DD" means the end of that day, Philippine time.
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(String(subscriptionUntil)) ? `${subscriptionUntil}T23:59:59+08:00` : String(subscriptionUntil);
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) throw new HttpsError('invalid-argument', 'Subscription end date is not valid.');
    until = admin.firestore.Timestamp.fromMillis(ms);
  }
  return {
    mode: plan,
    subscriptionUntil: until,
    note: String(note || '').slice(0, 200),
    setBy,
    setAt: admin.firestore.FieldValue.serverTimestamp(),
  };
}

exports.adminSetAccess = onCall(
  { region: 'us-central1' },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');
    const callerSnap = await db.doc(`teachers/${req.auth.uid}`).get();
    if (!callerSnap.exists || !callerSnap.data()?.isAdmin) {
      throw new HttpsError('permission-denied', 'Admin access required.');
    }
    const { uid, plan, subscriptionUntil = null, note = '' } = req.data || {};
    if (!uid || typeof uid !== 'string') throw new HttpsError('invalid-argument', 'Teacher id is required.');
    const ref = db.doc(`teachers/${uid}`);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError('not-found', 'Teacher not found.');
    const access = buildAccess(plan, subscriptionUntil, req.auth.uid, note);
    await ref.update({ access, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    // Only clears THIS instance's cached plan; other instances expire theirs
    // within PLAN_CACHE_TTL_MS (60s). See getPlan.
    invalidatePlanCache(uid);
    await db.collection(`teachers/${uid}/accessLogs`).add({
      plan: access.mode,
      subscriptionUntil: access.subscriptionUntil,
      note: access.note,
      previous: snap.data()?.access?.mode || 'free',
      setBy: req.auth.uid,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    }).catch(() => {});
    return { uid, plan: access.mode, subscriptionUntil: access.subscriptionUntil ? access.subscriptionUntil.toDate().toISOString() : null };
  }
);

// ── Trigger: roll up last-activity timestamp on the teacher doc ──────────────
// Fires on every usageEvents write (login + every feature action already logs
// here — see src/services/usageTracker.js), so no new client-side tracking
// hooks are needed. Throttled to ~once/hour per user to avoid write
// amplification. Also reactivates an account this same cleanup pipeline
// auto-deactivated for inactivity — any sign of life un-deactivates it. Never
// touches an account an admin disabled manually (no deactivatedForInactivityAt
// marker means this job didn't disable it, so it isn't this job's to enable).
exports.onUsageEventCreated = onDocumentCreated(
  { document: 'usageEvents/{eventId}', region: 'us-central1' },
  async (event) => {
    const uid = event.data?.data()?.uid;
    if (!uid) return;

    const teacherRef  = db.doc(`teachers/${uid}`);
    const teacherSnap = await teacherRef.get();
    if (!teacherSnap.exists) return;
    const teacher = teacherSnap.data();

    const wasDeactivatedForInactivity = !!teacher.deactivatedForInactivityAt;
    const lastActiveMs = teacher.lastActiveAt?.toMillis?.() ?? 0;
    if (!wasDeactivatedForInactivity && Date.now() - lastActiveMs < 3600000) return; // throttle

    const update = { lastActiveAt: admin.firestore.FieldValue.serverTimestamp() };
    if (wasDeactivatedForInactivity) {
      update.disabled = false;
      update.deactivatedForInactivityAt = admin.firestore.FieldValue.delete();
    }
    await teacherRef.update(update).catch(() => {});
  }
);

// ── Account deletion: everything of the account, everywhere (accountPurge.js) ──
// Used by the admin "Delete account", the nightly inactivity cleanup, "Delete all
// now" and the leftover cleanup, so every path removes exactly the same data.
const PURGE_CHUNK = 10;
function purgeDeps(reason, deletedBy = null) {
  return {
    db, admin, bucket: admin.storage().bucket(), reason, deletedBy,
    // What this server keeps in memory about the account goes too.
    onPurged: (uid) => { _planAccessCache.delete(uid); _directoryCache = { at: 0, list: null }; },
  };
}

/**
 * Deletes these accounts completely, in rounds, stopping before the time limit.
 * → { deleted, failed, done: [uid] } (accounts not reached are left for the next run)
 */
async function deleteAccountsFully(list, reason, { deletedBy = null, deadline = Date.now() + 450000 } = {}) {
  let deleted = 0;
  let failed = 0;
  const done = [];
  for (let i = 0; i < list.length; i += PURGE_CHUNK) {
    if (Date.now() > deadline) break;
    const res = await purgeAccounts(list.slice(i, i + PURGE_CHUNK), purgeDeps(reason, deletedBy));
    deleted += res.purged.length;
    failed += res.failed.length;
    done.push(...res.purged, ...res.failed.map((f) => f.uid));
  }
  return { deleted, failed, done };
}

// ── Scheduled: inactivity policy — deactivate at 90 days, delete at 120 ──────
// (90 days inactive -> disabled, 30-day grace window -> permanently deleted).
// Deliberately NOT an immediate hard-delete at 90 days: a 30-day recoverable
// window means a bug in the inactivity calculation disables accounts instead
// of destroying them outright. Announced to users via
// InactivityAnnouncementModal.jsx ("simply logging in keeps your account
// active" — matches the reactivation behavior in onUsageEventCreated above).
exports.cleanupInactiveUsers = onSchedule(
  { schedule: 'every 24 hours', timeZone: 'Asia/Manila', region: 'us-central1', timeoutSeconds: 540 },
  async () => {
    const now                = Date.now();
    const DEACTIVATE_AFTER_MS = 90 * 86400000;
    const DELETE_AFTER_MS     = 30 * 86400000; // additional days after deactivation (120 total)

    // ── Pass 1: hard-delete accounts already deactivated 30+ days ago ──────
    const toDeleteSnap = await db.collection('teachers')
      .where('deactivatedForInactivityAt', '<', admin.firestore.Timestamp.fromMillis(now - DELETE_AFTER_MS))
      .get();

    const { deleted: deletedCount } = await deleteAccountsFully(
      toDeleteSnap.docs.filter((d) => !d.data().isAdmin).map((d) => ({ uid: d.id, teacher: d.data() })),
      'inactivity_90d_plus_30d_grace',
      { deadline: now + 300000 }, // leaves time for pass 2; the rest is deleted tomorrow
    );

    // ── Pass 2: deactivate accounts inactive 90+ days (not already flagged) ─
    const activeSnap = await db.collection('teachers')
      .where('isAdmin', '==', false)
      .where('disabled', '==', false)
      .get();

    let deactivatedCount = 0;
    let batch = db.batch();
    let batchCount = 0;
    for (const doc of activeSnap.docs) {
      const t = doc.data();
      let lastActiveMs = t.lastActiveAt?.toMillis?.() ?? null;
      const updateFields = {};

      // Lazy backfill — this teacher pre-dates onUsageEventCreated and has no
      // rolled-up lastActiveAt yet. Look up their real most-recent usageEvent
      // once so a long-time active user isn't misjudged by their old
      // registration date instead of when they actually last used the app.
      if (lastActiveMs === null) {
        // Needs the usageEvents (uid asc, ts desc) index in firestore.indexes.json.
        // If the lookup fails, this teacher is skipped (never deactivated on a guess);
        // before this, one failure stopped the whole job every night.
        try {
          const evSnap = await db.collection('usageEvents')
            .where('uid', '==', doc.id).orderBy('ts', 'desc').limit(1).get();
          lastActiveMs = evSnap.empty
            ? (t.createdAt?.toMillis?.() ?? now)
            : evSnap.docs[0].data().ts.toMillis();
          updateFields.lastActiveAt = admin.firestore.Timestamp.fromMillis(lastActiveMs);
        } catch (err) {
          console.error(`[cleanupInactiveUsers] activity lookup failed for ${doc.id}; skipped:`, err?.message);
          continue;
        }
      }

      if (now - lastActiveMs >= DEACTIVATE_AFTER_MS) {
        updateFields.disabled = true;
        updateFields.deactivatedForInactivityAt = admin.firestore.FieldValue.serverTimestamp();
        deactivatedCount++;
      }

      if (Object.keys(updateFields).length > 0) {
        batch.update(doc.ref, updateFields);
        batchCount++;
      }
      if (batchCount >= 400) {
        await batch.commit();
        batch = db.batch();
        batchCount = 0;
      }
    }
    if (batchCount > 0) await batch.commit();

    if (deletedCount > 0 || deactivatedCount > 0) {
      await db.collection('adminNotifications').add({
        type: 'inactivity_cleanup',
        message: `Inactivity cleanup: ${deactivatedCount} account(s) deactivated (90+ days inactive), ${deletedCount} account(s) permanently deleted (120+ days).`,
        read: false,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
  }
);

// ── Admin: delete every account in the Inactivity Cleanup list now ────────────
// Skips the rest of the 30-day grace window for accounts ALREADY deactivated for
// inactivity. Only accounts the admin saw in the list (uids) AND still pending
// on the server are deleted: anyone who logged back in (reactivated) or appeared
// after the admin looked is never touched. Admins and the caller are never deleted.
exports.adminDeleteInactiveNow = onCall(
  { region: 'us-central1', timeoutSeconds: 540 },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');
    const callerSnap = await db.doc(`teachers/${req.auth.uid}`).get();
    if (!callerSnap.exists || !callerSnap.data()?.isAdmin) {
      throw new HttpsError('permission-denied', 'Admin access required.');
    }
    const seen = Array.isArray(req.data?.uids) ? [...new Set(req.data.uids.filter((u) => typeof u === 'string' && u))] : [];
    if (!seen.length) throw new HttpsError('invalid-argument', 'No accounts were selected.');
    if (seen.length > 1000) throw new HttpsError('invalid-argument', 'Too many accounts at once.');

    const pendingSnap = await db.collection('teachers')
      .where('deactivatedForInactivityAt', '>', admin.firestore.Timestamp.fromMillis(0))
      .get();
    const wanted = new Set(seen);
    let skipped = 0;
    const todo = [];
    for (const doc of pendingSnap.docs) {
      if (!wanted.has(doc.id)) continue;
      wanted.delete(doc.id);
      const t = doc.data();
      if (t.isAdmin || doc.id === req.auth.uid) { skipped++; continue; }
      todo.push({ uid: doc.id, teacher: t });
    }
    // Listed by the admin but no longer pending (logged back in, or already deleted).
    skipped += wanted.size;
    const { deleted, failed, done } = await deleteAccountsFully(todo, 'inactivity_deleted_by_admin', { deletedBy: req.auth.uid });
    const remaining = todo.length - done.length; // not reached in time: the button runs again

    if (deleted > 0 || failed > 0) {
      await db.collection('adminNotifications').add({
        type: 'inactivity_cleanup',
        message: `Inactivity cleanup (by an admin): ${deleted} deactivated account(s) permanently deleted${failed ? `, ${failed} failed (see the audit log)` : ''}.`,
        read: false,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
    return { deleted, failed, skipped, remaining };
  }
);

// ── Admin: leftovers of accounts deleted before the complete purge existed ────
// Finds IDs that still have data somewhere but no teacher record and no login,
// then removes those leftovers. dryRun only counts.
exports.adminPurgeLeftovers = onCall(
  { region: 'us-central1', timeoutSeconds: 540, memory: '512MiB' },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');
    const callerSnap = await db.doc(`teachers/${req.auth.uid}`).get();
    if (!callerSnap.exists || !callerSnap.data()?.isAdmin) {
      throw new HttpsError('permission-denied', 'Admin access required.');
    }
    const uids = (await findLeftoverUids({ db, admin })).filter((u) => u !== req.auth.uid);
    if (req.data?.dryRun) return { found: uids.length };
    const { deleted, failed, done } = await deleteAccountsFully(uids.map((uid) => ({ uid })), 'leftovers_of_deleted_account', { deletedBy: req.auth.uid });
    return { found: uids.length, deleted, failed, remaining: uids.length - done.length };
  }
);

// ── KaTuro Collab: AI reply when @KaTuro is mentioned ─────────────────────────
exports.collabAIReply = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (req) => {
    const uid = req.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Sign in required.');

    // BUG-FIX: Add daily rate limiting. Without this, any authenticated user
    // could spam @KaTuro mentions in a loop and exhaust the shared Gemini
    // quota for all teachers. Reuses the protect_chat 40/day bucket.
    return withDailyCharge(uid, 'protect_chat', async () => {

    const { channelId, dmId, messageText } = req.data || {};
    if (!messageText) return { ok: true };

    const key = null; // read by callGemini only when Gemini answers (the universal key may answer first)

    // Get caller's display name for personalised response
    let callerName = 'Teacher';
    try {
      const snap = await db.doc(`teachers/${uid}`).get();
      callerName = snap.data()?.displayName || snap.data()?.givenName || 'Teacher';
    } catch { /* fall back to the generic "Teacher" greeting */ }

    const prompt = `You are KaTuro AI, the intelligent assistant inside KaTuro Collab — a real-time collaboration workspace for Filipino public school teachers in the Philippines DepEd system.

The teacher "${callerName}" mentioned you in a chat and said:
"${messageText.replace(/@KaTuro/gi, '').trim()}"

Respond helpfully and concisely as if chatting in a group channel. Rules:
- Keep your response under 150 words
- Use Filipino/Tagalog naturally when it fits
- Be warm and collegial (these are your ka-teachers)
- If it's a DepEd/curriculum/lesson plan question, give a specific, useful answer
- Do NOT add "KaTuro AI:" or any prefix — just the response text`;

    const reply = await callGemini(key, prompt, { temperature: 0.7, maxTokens: 350 });

    const msg = {
      uid:         'katuro-ai',
      displayName: 'KaTuro AI',
      photoURL:    null,
      text:        reply.trim(),
      isAI:        true,
      replyTo:     uid,
      createdAt:   admin.firestore.FieldValue.serverTimestamp(),
    };

    if (channelId) {
      await db.collection('collabChannels').doc(channelId).collection('messages').add(msg);
      await db.doc(`collabChannels/${channelId}`).update({
        lastMessage: reply.slice(0, 80),
        lastMessageAt: admin.firestore.FieldValue.serverTimestamp(),
      }).catch(() => {});
    } else if (dmId) {
      await db.collection('collabDMs').doc(dmId).collection('messages').add(msg);
      await db.doc(`collabDMs/${dmId}`).update({
        lastMessage: reply.slice(0, 80),
        lastMessageAt: admin.firestore.FieldValue.serverTimestamp(),
      }).catch(() => {});
    }

    return { ok: true };
    });
  }
);

// ── MELC code validation — AI checks whether generated MELC codes look real ───
exports.validateMelcCode = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (req) => {
    if (!req.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in required.');
    // BUG-FIX: Add daily rate limiting. Previously unlimited — any auth user
    // could call this in a loop and drain shared Gemini API quota.
    return withDailyCharge(req.auth.uid, 'melc_validate', async () => {
    const { subject, gradeLevel, quarter, melcCodes } = req.data || {};
    if (!melcCodes?.length || !subject) return { results: [] };

    const key = null; // read by callGemini only when Gemini answers (the universal key may answer first)
    const codeList = melcCodes.map((c, i) => `${i + 1}. ${c}`).join('\n');

    const prompt = `You are a DepEd Philippines curriculum expert with knowledge of the official Most Essential Learning Competencies (MELC) document released in 2020.

A teacher used these MELC codes in a lesson plan:
Subject: ${subject}
Grade Level: ${gradeLevel || 'Not specified'}
Quarter: ${quarter || 'Not specified'}

MELC codes to validate:
${codeList}

DepEd MELC code format examples:
- Math Grade 5: M5NS-Ia-93.1 (Subject+Grade+Strand-Quarter/Week-Item)
- English Grade 6: EN6RC-IIIa-2.6.2
- Science Grade 5: S5LT-Ia-1
- Filipino Grade 5: F5PN-Ia-a-5
- Araling Panlipunan Grade 5: AP5PKB-Ia-6
- MAPEH: MUSIC5-Ia-h-1

For each code, evaluate:
1. Is the format consistent with DepEd MELC naming conventions?
2. Is it appropriate for this subject and grade level?
3. Does it look like a real code (not hallucinated)?

Respond ONLY with valid JSON — no markdown, no explanation outside the JSON:
{
  "results": [
    {
      "code": "exact code as provided",
      "isValid": true,
      "confidence": "high",
      "suggestedCode": null,
      "note": "Brief note under 12 words"
    }
  ]
}`;

    try {
      const raw    = await callGemini(key, prompt, { temperature: 0.1, maxTokens: 400 });
      const parsed = parseJSON(raw, 'melc-validation');
      return { results: parsed.results ?? [] };
    } catch {
      return { results: melcCodes.map(code => ({ code, isValid: null, confidence: 'low', suggestedCode: null, note: 'Validation unavailable.' })) };
    }
    });
  }
);

// ── Create a shareable read-only plan snapshot ────────────────────────────────
exports.createSharedPlan = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (req) => {
    const uid = req.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Sign in required.');

    const { planType, ownerName, school, subject, gradeLevel, term, melc, preview } = req.data || {};
    if (!planType || !subject) throw new HttpsError('invalid-argument', 'planType and subject are required.');

    const shareRef = db.collection('sharedPlans').doc();
    await shareRef.set({
      type:      planType,
      ownerUid:  uid,
      ownerName: ownerName || 'A kaTuro Teacher',
      school:    school    || '',
      subject, gradeLevel, term,
      melc:      melc      || '',
      preview:   preview   || {},
      viewCount: 0,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return { shareId: shareRef.id };
  }
);

// ── Messages: unique usernames + school/division directory ───────────────────
// Usernames are claimed here, inside a transaction, so two teachers can never hold
// the same one ("That username is taken."). The directory is a small card (username,
// name, school, division, photo) that signed-in teachers can open one at a time (names
// in chats); it cannot be listed, and search returns only username, school and photo.
// Teacher documents themselves stay private. Clients cannot write either collection.
// Modular import: works in production and in the emulator (where the legacy
// admin.firestore.FieldValue namespace is not always present).
const { FieldValue: MsgFieldValue } = require('firebase-admin/firestore');
const USERNAME_RE = /^[a-z0-9](?:[a-z0-9._]{1,18})[a-z0-9]$/; // 3-20 chars
const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'katuro', 'katuroai', 'support', 'help', 'deped', 'system',
  'moderator', 'mod', 'root', 'official', 'staff', 'security', 'teacher', 'principal',
]);

const tidy = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/**
 * Division key: "Schools Division of Laguna" / "SDO Laguna" / "Province of Laguna" -> "laguna".
 * "City" is kept but moved to the end, so "City of San Pablo" = "San Pablo City" ("sanpablocity")
 * while "Cebu City" and "Cebu Province" stay different divisions.
 */
function orgKey(text) {
  const t = String(text || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
  const isCity = /\bcity\b/.test(t);
  const core = t.replace(/\b(schools?|divisions?|of|the|sdo|deped|province|city)\b/g, ' ').replace(/[^a-z0-9]/g, '');
  return core ? core + (isCity ? 'city' : '') : '';
}

function normalizeUsername(raw) {
  return String(raw || '').trim().toLowerCase().replace(/^@+/, '');
}

function directoryEntry(uid, t, username) {
  const name = tidy(t.name) || tidy(t.fullName) || tidy(t.displayName)
    || [tidy(t.givenName), tidy(t.surname)].filter(Boolean).join(' ');
  const schoolId = String(t.schoolId || '').replace(/\D/g, '');
  const school = tidy(t.school) || tidy(t.schoolName);
  const division = tidy(t.division);
  const divisionKey = orgKey(division);
  // School names keep every word ("High School" matters); only case and punctuation are ignored.
  const schoolNameKey = school.toLowerCase().replace(/[^a-z0-9]/g, '');
  return {
    uid,
    username,
    usernameKey: username,
    displayName: name || username,
    school,
    schoolId,
    division,
    schoolKey: schoolId ? `id:${schoolId}` : (schoolNameKey ? `name:${schoolNameKey}` : ''),
    divisionKey,
    photoURL: typeof t.photoURL === 'string' ? t.photoURL : '',
  };
}

exports.claimUsername = onCall({ region: 'us-central1' }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');
  const uid = req.auth.uid;
  const username = normalizeUsername(req.data?.username);
  if (!USERNAME_RE.test(username) || /[._]{2}/.test(username)) {
    throw new HttpsError('invalid-argument', 'Use 3 to 20 letters, numbers, dots or underscores. Start and end with a letter or number.');
  }
  if (RESERVED_USERNAMES.has(username)) {
    throw new HttpsError('already-exists', 'That username is taken.');
  }
  return db.runTransaction(async (tx) => {
    const nameRef = db.doc(`usernames/${username}`);
    const dirRef = db.doc(`directory/${uid}`);
    const teacherRef = db.doc(`teachers/${uid}`);
    const [nameSnap, dirSnap, teacherSnap] = await Promise.all([tx.get(nameRef), tx.get(dirRef), tx.get(teacherRef)]);
    if (!teacherSnap.exists) throw new HttpsError('failed-precondition', 'Your teacher profile was not found.');
    if (nameSnap.exists && nameSnap.data().uid !== uid) throw new HttpsError('already-exists', 'That username is taken.');
    const oldKey = dirSnap.exists ? dirSnap.data().usernameKey : null;
    const oldRef = oldKey && oldKey !== username ? db.doc(`usernames/${oldKey}`) : null;
    const oldSnap = oldRef ? await tx.get(oldRef) : null;

    const entry = directoryEntry(uid, teacherSnap.data(), username);
    tx.set(nameRef, { uid, username, claimedAt: MsgFieldValue.serverTimestamp() });
    if (oldSnap?.exists && oldSnap.data().uid === uid) tx.delete(oldRef); // free the previous name
    tx.set(dirRef, { ...entry, updatedAt: MsgFieldValue.serverTimestamp() });
    return entry;
  });
});

/**
 * One time per teacher: everyone they already have a one-to-one chat with becomes a
 * contact (chats started before invites existed keep working, and those colleagues can
 * be added to teams). Blocked pairs are skipped.
 */
async function backfillContactsFromDms(uid) {
  const inbox = await db.collection(`chatInbox/${uid}/chats`).where('type', '==', 'dm').limit(300).get();
  const convs = await Promise.all(inbox.docs.map((d) => db.doc(`conversations/${d.id}`).get()));
  const others = [...new Set(convs.flatMap((c) => (c.exists && Array.isArray(c.get('members')) ? c.get('members') : [])).filter((m) => m && m !== uid))];
  const blocked = await Promise.all(others.map((o) => blockedBetween(uid, o)));
  const pairs = others.filter((_, i) => !blocked[i]);
  // Firestore batches hold at most 500 writes: 2 per partner, in chunks.
  for (let i = 0; i < pairs.length; i += 200) {
    const batch = db.batch();
    for (const other of pairs.slice(i, i + 200)) {
      batch.set(db.doc(`chatContacts/${uid}/list/${other}`), { uid: other, since: MsgFieldValue.serverTimestamp(), fromExistingChat: true }, { merge: true });
      batch.set(db.doc(`chatContacts/${other}/list/${uid}`), { uid, since: MsgFieldValue.serverTimestamp(), fromExistingChat: true }, { merge: true });
    }
    await batch.commit();
  }
  await db.doc(`directory/${uid}`).set({ contactsBackfilled: true }, { merge: true });
}

/** Refreshes the caller's directory card from their profile (school/division/name may have changed). */
exports.syncDirectory = onCall({ region: 'us-central1' }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');
  const uid = req.auth.uid;
  const [dirSnap, teacherSnap] = await Promise.all([db.doc(`directory/${uid}`).get(), db.doc(`teachers/${uid}`).get()]);
  if (!dirSnap.exists) return { entry: null };
  if (!teacherSnap.exists) throw new HttpsError('failed-precondition', 'Your teacher profile was not found.');
  const entry = directoryEntry(uid, teacherSnap.data(), dirSnap.data().usernameKey);
  const old = dirSnap.data();
  const changed = Object.keys(entry).some((k) => old[k] !== entry[k]);
  if (changed) await db.doc(`directory/${uid}`).set({ ...entry, updatedAt: MsgFieldValue.serverTimestamp() }, { merge: true });
  if (!old.contactsBackfilled) {
    try {
      await backfillContactsFromDms(uid);
    } catch (err) {
      console.warn('[syncDirectory] contacts backfill skipped (retried next time):', err?.message);
    }
  }
  return { entry };
});

// ── Messages: find teachers by @username, invite, accept (2026-10-06) ───────
// Anyone can be found by username (fuzzy: "@ban" suggests "@ben"); messaging opens
// only after the other teacher accepts an invite (they become contacts). Invites and
// contacts are written here only (clients read their own; see firestore.rules).
// Against copying the teacher list: at least 3 characters, 300 searches a day per
// teacher, at most 8 results, and no real names in results (username, school, photo).
const { normalizeQuery: chatQuery, searchUsernames } = require('./chatSearch');
const DIRECTORY_CACHE_MS = 5 * 60 * 1000;
const SEARCH_MIN_CHARS = 3;
const SEARCHES_PER_DAY = 300;
const INVITES_PER_DAY = 30;
const REINVITE_AFTER_MS = 3 * 86400000;
const MAX_DECLINES = 2; // after two declines the same teacher cannot invite again
let _directoryCache = { at: 0, list: null };
let _directoryLoading = null;

function loadDirectory() {
  _directoryLoading ||= db.collection('directory').select('username', 'school', 'photoURL').get()
    .then((snap) => {
      const list = snap.docs
        .map((d) => ({ uid: d.id, username: d.get('username') || '', school: d.get('school') || '', photoURL: d.get('photoURL') || '' }))
        .filter((e) => e.username);
      _directoryCache = { at: Date.now(), list };
      return list;
    })
    .finally(() => { _directoryLoading = null; });
  return _directoryLoading;
}

/** One shared load per instance; a stale list is used while a fresh one loads. */
async function directoryForSearch() {
  const fresh = _directoryCache.list && Date.now() - _directoryCache.at < DIRECTORY_CACHE_MS;
  if (fresh) return _directoryCache.list;
  if (_directoryCache.list) {
    loadDirectory().catch(() => {});
    return _directoryCache.list;
  }
  return loadDirectory();
}

/** Counts one use of a per-day allowance in the server-only usage ledger; throws when it is used up. */
async function takeDailyAllowance(uid, field, limit, message) {
  const ref = db.doc(`teachers/${uid}/usage/${todayInManila()}`);
  await db.runTransaction(async (tx) => {
    const used = (await tx.get(ref)).data()?.[field] ?? 0;
    if (used >= limit) throw new HttpsError('resource-exhausted', message);
    tx.set(ref, { [field]: MsgFieldValue.increment(1), updatedAt: MsgFieldValue.serverTimestamp() }, { merge: true });
  });
}

/** For each other teacher: 'contact' | 'invited' (I asked) | 'invited_me' (they asked) | 'none' | 'blocked'. */
async function relationStates(me, uids) {
  if (!uids.length) return {};
  const refs = uids.flatMap((u) => [
    db.doc(`chatBlocks/${me}/blocked/${u}`), db.doc(`chatBlocks/${u}/blocked/${me}`),
    db.doc(`chatContacts/${me}/list/${u}`), db.doc(`chatInvites/${me}_${u}`), db.doc(`chatInvites/${u}_${me}`),
  ]);
  const snaps = await db.getAll(...refs);
  const out = {};
  uids.forEach((u, i) => {
    const [b1, b2, contact, mine, theirs] = snaps.slice(i * 5, i * 5 + 5);
    if (b1.exists || b2.exists) out[u] = 'blocked';
    else if (contact.exists) out[u] = 'contact';
    else if (theirs.exists && theirs.get('status') === 'pending') out[u] = 'invited_me';
    else if (mine.exists && mine.get('status') === 'pending') out[u] = 'invited';
    else out[u] = 'none';
  });
  return out;
}

exports.searchTeachers = onCall({ region: 'us-central1' }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');
  const me = req.auth.uid;
  const q = chatQuery(req.data?.q);
  if (q.length < SEARCH_MIN_CHARS) return { query: q, results: [], tooShort: true };
  await takeDailyAllowance(me, 'chat_searches', SEARCHES_PER_DAY, `You can search up to ${SEARCHES_PER_DAY} times a day. Try again tomorrow.`);
  const hits = searchUsernames(q, (await directoryForSearch()).filter((e) => e.uid !== me), { limit: 12 });
  const states = await relationStates(me, hits.map((h) => h.uid));
  const results = hits
    .filter((h) => states[h.uid] !== 'blocked') // either side blocked: never shown
    .slice(0, 8)
    .map((h) => ({ uid: h.uid, username: h.username, school: h.school, photoURL: h.photoURL, score: Math.round(h.score * 100) / 100, state: states[h.uid] }));
  return { query: q, results };
});

exports.sendChatInvite = onCall({ region: 'us-central1' }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');
  const from = req.auth.uid;
  const to = String(req.data?.uid || '');
  if (!to || to === from || to.includes('/')) throw new HttpsError('invalid-argument', 'Choose a teacher to invite.');
  const [meDir, toDir] = await Promise.all([db.doc(`directory/${from}`).get(), db.doc(`directory/${to}`).get()]);
  if (!meDir.exists) throw new HttpsError('failed-precondition', 'Choose your username first.');
  if (!toDir.exists) throw new HttpsError('not-found', 'That teacher was not found.');
  if (await blockedBetween(from, to)) throw new HttpsError('permission-denied', 'You cannot invite this teacher.');

  const m = meDir.data();
  const ref = db.doc(`chatInvites/${from}_${to}`);
  const usageRef = db.doc(`teachers/${from}/usage/${todayInManila()}`);
  // One transaction: the state checks, the daily allowance and the invite itself.
  return db.runTransaction(async (tx) => {
    const [contact, mine, theirs, usage] = await Promise.all([
      tx.get(db.doc(`chatContacts/${from}/list/${to}`)), tx.get(ref), tx.get(db.doc(`chatInvites/${to}_${from}`)), tx.get(usageRef),
    ]);
    if (contact.exists) return { state: 'contact' };
    if (theirs.exists && theirs.get('status') === 'pending') return { state: 'invited_me' };
    if (mine.exists && mine.get('status') === 'pending') return { state: 'invited' };
    const declines = mine.exists ? mine.get('declines') || 0 : 0;
    if (declines >= MAX_DECLINES) throw new HttpsError('failed-precondition', 'This teacher declined your invites.');
    const respondedAt = mine.exists ? mine.get('respondedAt') : null;
    if (mine.exists && mine.get('status') === 'declined' && respondedAt?.toMillis && Date.now() - respondedAt.toMillis() < REINVITE_AFTER_MS) {
      throw new HttpsError('failed-precondition', 'This teacher declined your invite. You can invite them again after 3 days.');
    }
    if ((usage.data()?.chat_invites ?? 0) >= INVITES_PER_DAY) {
      throw new HttpsError('resource-exhausted', `You can send up to ${INVITES_PER_DAY} invites a day. Try again tomorrow.`);
    }
    tx.set(usageRef, { chat_invites: MsgFieldValue.increment(1), updatedAt: MsgFieldValue.serverTimestamp() }, { merge: true });
    tx.set(ref, {
      from, to, status: 'pending', createdAt: MsgFieldValue.serverTimestamp(), respondedAt: null, declines,
      fromUsername: m.username || '', fromSchool: m.school || '', fromPhotoURL: m.photoURL || '',
      toUsername: toDir.get('username') || '',
    });
    return { state: 'invited' };
  });
});

exports.respondChatInvite = onCall({ region: 'us-central1' }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');
  const to = req.auth.uid;
  const from = String(req.data?.from || '');
  const accept = req.data?.accept === true;
  if (!from || from === to || from.includes('/')) throw new HttpsError('invalid-argument', 'Invite not found.');
  const ref = db.doc(`chatInvites/${from}_${to}`);
  const reverseRef = db.doc(`chatInvites/${to}_${from}`);
  return db.runTransaction(async (tx) => {
    const [snap, reverse, b1, b2] = await Promise.all([
      tx.get(ref), tx.get(reverseRef), tx.get(db.doc(`chatBlocks/${from}/blocked/${to}`)), tx.get(db.doc(`chatBlocks/${to}/blocked/${from}`)),
    ]);
    if (!snap.exists || snap.get('to') !== to) {
      // Nothing to answer (e.g. "decline and block" with no pending invite): not an error.
      if (!accept) return { state: 'declined' };
      throw new HttpsError('not-found', 'Invite not found.');
    }
    if (snap.get('status') !== 'pending') return { state: snap.get('status') === 'accepted' ? 'contact' : snap.get('status') };
    if (accept && (b1.exists || b2.exists)) throw new HttpsError('permission-denied', 'You cannot accept this invite.');
    const now = MsgFieldValue.serverTimestamp();
    if (!accept) {
      tx.update(ref, { status: 'declined', respondedAt: now, declines: (snap.get('declines') || 0) + 1 });
      return { state: 'declined' };
    }
    tx.update(ref, { status: 'accepted', respondedAt: now });
    // Both invited each other: the other invite is settled too (no leftover in the bell).
    if (reverse.exists && reverse.get('status') === 'pending') tx.update(reverseRef, { status: 'accepted', respondedAt: now });
    tx.set(db.doc(`chatContacts/${to}/list/${from}`), { uid: from, since: now });
    tx.set(db.doc(`chatContacts/${from}/list/${to}`), { uid: to, since: now });
    return { state: 'contact' };
  });
});

// ── Messages Phase 2: files, media, links, blocks, division suggestions ─────
// Files travel through these functions, never straight between the app and
// storage: the server checks membership, blocks, type (by extension AND content),
// and the 25 MB limit, writes the file message itself, and streams files back only
// to chat members (or the admin). No public download links are ever created.
const CHAT_FILE_MAX = 25 * 1024 * 1024;
const isZip = (b) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b; // docx/xlsx/pptx
const isOle = (b) => b.length > 8 && b.readUInt32BE(0) === 0xd0cf11e0 && b.readUInt32BE(4) === 0xa1b11ae1; // doc/xls/ppt
const isJpeg = (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const CHAT_FILE_TYPES = {
  pdf:  { mime: 'application/pdf', kind: 'file', ok: (b) => b.slice(0, 5).toString('latin1') === '%PDF-' },
  doc:  { mime: 'application/msword', kind: 'file', ok: isOle },
  xls:  { mime: 'application/vnd.ms-excel', kind: 'file', ok: isOle },
  ppt:  { mime: 'application/vnd.ms-powerpoint', kind: 'file', ok: isOle },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'file', ok: isZip },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', kind: 'file', ok: isZip },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', kind: 'file', ok: isZip },
  jpg:  { mime: 'image/jpeg', kind: 'image', ok: isJpeg },
  jpeg: { mime: 'image/jpeg', kind: 'image', ok: isJpeg },
  png:  { mime: 'image/png', kind: 'image', ok: (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47 },
  webp: { mime: 'image/webp', kind: 'image', ok: (b) => b.length > 12 && b.slice(0, 4).toString('latin1') === 'RIFF' && b.slice(8, 12).toString('latin1') === 'WEBP' },
};

class ChatHttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function chatCors(req, res) {
  res.set('Access-Control-Allow-Origin', '*'); // auth is a bearer token, never a cookie
  res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Chat-Id, X-File-Name');
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.set('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length');
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return true;
  }
  return false;
}

async function chatCaller(req) {
  const m = /^Bearer (.+)$/.exec(req.get('Authorization') || '');
  if (!m) throw new ChatHttpError(401, 'Please sign in again.');
  try {
    return await admin.auth().verifyIdToken(m[1]);
  } catch {
    throw new ChatHttpError(401, 'Please sign in again.');
  }
}

/** Windows-safe, path-free file name (keeps the extension). */
function safeChatFileName(raw) {
  const base = String(raw || '').split(/[\\/]/).pop();
  // Drop control characters and characters Windows does not allow in file names.
  const name = [...base].filter((ch) => ch.charCodeAt(0) >= 32 && !'<>:"|?*'.includes(ch)).join('')
    .replace(/\s+/g, ' ')
    .trim();
  return name.slice(-120) || 'file';
}

async function blockedBetween(a, b) {
  const [x, y] = await Promise.all([db.doc(`chatBlocks/${a}/blocked/${b}`).get(), db.doc(`chatBlocks/${b}/blocked/${a}`).get()]);
  return x.exists || y.exists;
}

function sendChatError(res, err, label) {
  if (err instanceof ChatHttpError) return res.status(err.status).json({ error: err.message });
  console.error(`[${label}]`, err);
  return res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

// concurrency 8: each upload holds its file (up to 25 MB) in memory twice; 8 x ~50 MB fits 1 GiB.
exports.uploadChatFile = onRequest({ region: 'us-central1', timeoutSeconds: 540, memory: '1GiB', maxInstances: 20, concurrency: 8 }, async (req, res) => {
  if (chatCors(req, res)) return;
  try {
    if (req.method !== 'POST') throw new ChatHttpError(405, 'Use POST.');
    const caller = await chatCaller(req);
    const uid = caller.uid;
    const cid = String(req.get('X-Chat-Id') || '');
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(cid)) throw new ChatHttpError(400, 'Unknown chat.');
    let rawName = '';
    try { rawName = decodeURIComponent(req.get('X-File-Name') || ''); } catch { rawName = ''; }
    const name = safeChatFileName(rawName);
    const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
    const type = CHAT_FILE_TYPES[ext];
    if (!type) throw new ChatHttpError(415, 'Only Word, Excel, PowerPoint, PDF and images (JPG, PNG, WEBP) can be sent.');
    const body = req.rawBody;
    if (!body || !body.length) throw new ChatHttpError(400, 'The file is empty.');
    if (body.length > CHAT_FILE_MAX) throw new ChatHttpError(413, 'Files can be at most 25 MB.');
    if (!type.ok(body)) throw new ChatHttpError(415, `This file does not look like a real ${ext.toUpperCase()} file.`);

    const convRef = db.doc(`conversations/${cid}`);
    const [convSnap, memberSnap, dirSnap] = await Promise.all([
      convRef.get(), convRef.collection('chatMembers').doc(uid).get(), db.doc(`directory/${uid}`).get(),
    ]);
    if (!convSnap.exists || !memberSnap.exists || !dirSnap.exists) throw new ChatHttpError(403, 'You are not a member of this chat.');
    const conv = convSnap.data();
    if (conv.type === 'dm') {
      const other = (conv.members || []).find((u) => u !== uid);
      if (other && await blockedBetween(uid, other)) throw new ChatHttpError(403, 'You cannot send messages in this chat.');
    }

    const assetRef = convRef.collection(type.kind === 'image' ? 'media' : 'files').doc();
    const storagePath = `chatFiles/${cid}/${assetRef.id}/${name}`;
    const file = admin.storage().bucket().file(storagePath);
    await file.save(body, { contentType: type.mime, resumable: false, metadata: { metadata: { uploaderUid: uid, cid } } });

    const msgRef = convRef.collection('messages').doc();
    const senderName = dirSnap.data().displayName;
    const attachment = { assetId: assetRef.id, kind: type.kind, name, size: body.length, contentType: type.mime };
    const now = MsgFieldValue.serverTimestamp();
    const batch = db.batch();
    batch.set(msgRef, { senderUid: uid, senderName, text: '', attachment, createdAt: now });
    batch.set(assetRef, { ...attachment, path: storagePath, messageId: msgRef.id, senderUid: uid, senderName, createdAt: now });
    batch.update(convRef, {
      lastMessage: { text: (type.kind === 'image' ? 'Sent a photo' : `Sent a file: ${name}`).slice(0, 140), senderUid: uid, senderName },
      lastMessageAt: now,
    });
    try {
      await batch.commit();
    } catch (err) {
      await file.delete().catch(() => {}); // never leave an orphan file behind
      throw err;
    }
    res.json({ messageId: msgRef.id, attachment });
  } catch (err) {
    sendChatError(res, err, 'uploadChatFile');
  }
});

exports.downloadChatFile = onRequest({ region: 'us-central1', timeoutSeconds: 300, memory: '512MiB', maxInstances: 40 }, async (req, res) => {
  if (chatCors(req, res)) return;
  try {
    if (req.method !== 'GET') throw new ChatHttpError(405, 'Use GET.');
    const caller = await chatCaller(req);
    const cid = String(req.query.cid || '');
    const assetId = String(req.query.asset || '');
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(cid) || !/^[A-Za-z0-9]{1,60}$/.test(assetId)) throw new ChatHttpError(400, 'Unknown file.');
    const convRef = db.doc(`conversations/${cid}`);
    const [memberSnap, teacherSnap, mediaSnap, fileSnap] = await Promise.all([
      convRef.collection('chatMembers').doc(caller.uid).get(),
      db.doc(`teachers/${caller.uid}`).get(),
      convRef.collection('media').doc(assetId).get(),
      convRef.collection('files').doc(assetId).get(),
    ]);
    if (!memberSnap.exists && teacherSnap.data()?.isAdmin !== true) throw new ChatHttpError(403, 'You are not a member of this chat.');
    const asset = mediaSnap.exists ? mediaSnap.data() : fileSnap.exists ? fileSnap.data() : null;
    if (!asset) throw new ChatHttpError(404, 'This file was deleted.');
    const file = admin.storage().bucket().file(asset.path);
    const [exists] = await file.exists();
    if (!exists) throw new ChatHttpError(404, 'This file was deleted.');
    const inline = req.query.download !== '1' && (asset.kind === 'image' || asset.contentType === 'application/pdf');
    res.set('Content-Type', asset.contentType);
    res.set('Content-Length', String(asset.size));
    res.set('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(asset.name)}`);
    res.set('Cache-Control', 'private, no-store');
    await new Promise((resolve, reject) => {
      file.createReadStream().on('error', reject).on('end', resolve).pipe(res);
    });
  } catch (err) {
    if (!res.headersSent) sendChatError(res, err, 'downloadChatFile');
    else res.end();
  }
});

/** The sender (or the admin) deletes a message: text, file, and its Media/Files/Links entries. */
exports.deleteChatMessage = onCall({ region: 'us-central1' }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');
  const { cid, messageId } = req.data || {};
  if (typeof cid !== 'string' || typeof messageId !== 'string' || !cid || !messageId) throw new HttpsError('invalid-argument', 'Missing message.');
  const convRef = db.doc(`conversations/${cid}`);
  const msgRef = convRef.collection('messages').doc(messageId);
  const [msgSnap, teacherSnap] = await Promise.all([msgRef.get(), db.doc(`teachers/${req.auth.uid}`).get()]);
  if (!msgSnap.exists) throw new HttpsError('not-found', 'That message no longer exists.');
  const msg = msgSnap.data();
  const isAdminCaller = teacherSnap.data()?.isAdmin === true;
  if (msg.senderUid !== req.auth.uid && !isAdminCaller) throw new HttpsError('permission-denied', 'You can only delete your own messages.');

  const batch = db.batch();
  let storagePath = null;
  if (msg.attachment?.assetId) {
    const col = msg.attachment.kind === 'image' ? 'media' : 'files';
    const assetSnap = await convRef.collection(col).doc(msg.attachment.assetId).get();
    if (assetSnap.exists) {
      storagePath = assetSnap.data().path;
      batch.delete(assetSnap.ref);
    }
  }
  const links = await convRef.collection('links').where('messageId', '==', messageId).get();
  links.docs.forEach((d) => batch.delete(d.ref));
  batch.update(msgRef, { text: '', deleted: true, attachment: MsgFieldValue.delete() });
  await batch.commit();
  if (storagePath) await admin.storage().bucket().file(storagePath).delete().catch(() => {});
  return { ok: true };
});

// Division names teachers already use, the most common spelling per division.
// Only names and counts leave the server (no teacher details). Cached for an hour.
let _divisionCache = { at: 0, list: [] };
exports.listDivisions = onCall({ region: 'us-central1' }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in.');
  if (Date.now() - _divisionCache.at < 60 * 60 * 1000) return { divisions: _divisionCache.list };
  const snap = await db.collection('teachers').select('division').get();
  const groups = new Map(); // key -> { total, spellings }
  snap.docs.forEach((d) => {
    const name = tidy(d.get('division'));
    const key = orgKey(name);
    if (!key) return;
    const g = groups.get(key) || { total: 0, spellings: new Map() };
    g.total += 1;
    g.spellings.set(name, (g.spellings.get(name) || 0) + 1);
    groups.set(key, g);
  });
  const list = [...groups.values()]
    .map((g) => ({ name: [...g.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0], count: g.total }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 300);
  _divisionCache = { at: Date.now(), list };
  return { divisions: list };
});
