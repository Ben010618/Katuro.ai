/**
 * conditions.js — a condition on a wire of the Wiring Board (KaturoBot Automation): the card after
 * the wire runs only when it holds; otherwise it and the cards after it are "not needed" (skipped,
 * not an error). Pure data, checked like card settings: never code, never a web request.
 *
 * A condition looks at the result of the WORKING card before the wire (an "Ask me first" in
 * between passes the question back to the card before it), at the files that came along, or at
 * the day the routine runs. Auto suggestions: the conditions that fit the two cards the wire
 * joins, best first.
 */
import { cardDef, say } from './catalog.js';
import { DAY_NAMES } from '../schedule/schedule.js';

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const DAY_FIL = ['Linggo', 'Lunes', 'Martes', 'Miyerkules', 'Huwebes', 'Biyernes', 'Sabado'];

/** Cards whose result says how many learners are below 75% (item analysis, the intervention plan). */
const REPORTS_LEARNERS = new Set(['do.itemAnalysis', 'do.intervention']);
/** Cards whose result says whether every paper was read clearly. */
const REPORTS_CLEAR = new Set(['do.checkPapers']);
/** Cards that pass files along (photos, sheets, documents). */
const GIVES_FILES = (def) => Boolean(def && def.gives && def.gives !== 'start');

/**
 * How many learners the card's tools REPORTED (as numbers, never read from its words) to be below
 * 75%: the Intervention Teacher's learners needing help, or the item analysis' learners below 75%.
 * null when the card reported nothing (the condition then does not hold: nothing is assumed).
 */
export function learnersBelow(facts) {
  if (Number.isFinite(facts?.needsHelp)) return facts.needsHelp;
  if (Number.isFinite(facts?.below75)) return facts.below75;
  return null;
}

export const CONDITIONS = [
  {
    kind: 'someoneBelow',
    label: { en: 'Only when some learners are below 75%', fil: 'Kapag may mag-aaral na mababa sa 75%' },
    short: { en: 'someone below 75%', fil: 'may mababa sa 75%' },
    fits: (fromType) => REPORTS_LEARNERS.has(fromType),
    met: ({ step }) => (learnersBelow(step?.facts) || 0) > 0,
  },
  {
    kind: 'allClear',
    label: { en: 'Only when every paper was read clearly', fil: 'Kapag malinaw na nabasa ang lahat ng papel' },
    short: { en: 'all papers clear', fil: 'malinaw lahat' },
    fits: (fromType) => REPORTS_CLEAR.has(fromType),
    // The Test Checker's own counts: no sheet to look at again and none it could not read.
    met: ({ step }) => step?.facts?.flagged === 0 && step?.facts?.unread === 0 && step.facts.checked > 0,
  },
  {
    kind: 'minFiles',
    label: { en: 'Only when at least this many files came', fil: 'Kapag may ganito karaming file man lang' },
    short: { en: 'files', fil: 'file' },
    fields: [{ key: 'min', kind: 'number', min: 1, max: 200, default: 1, label: { en: 'At least', fil: 'Hindi bababa sa' } }],
    fits: (fromType) => GIVES_FILES(cardDef(fromType)),
    met: ({ output, cond }) => (output?.paths || []).length >= (cond.min || 1),
  },
  {
    kind: 'days',
    label: { en: 'Only on these days', fil: 'Sa mga araw na ito lamang' },
    short: { en: 'days', fil: 'araw' },
    fields: [{ key: 'days', kind: 'days', options: [0, 1, 2, 3, 4, 5, 6], default: [1], label: { en: 'Days', fil: 'Mga araw' } }],
    fits: () => true,
    met: ({ now, cond }) => (cond.days || []).includes(new Date(now).getDay()),
  },
  {
    kind: 'mentions',
    label: { en: 'Only when the result says these words', fil: 'Kapag sinasabi ng resulta ang mga salitang ito' },
    short: { en: 'says', fil: 'sinasabi' },
    fields: [{ key: 'text', kind: 'text', max: 60, default: '', label: { en: 'Words (looked for in the short result)', fil: 'Mga salita (hahanapin sa maikling resulta)' } }],
    fits: (fromType) => cardDef(fromType)?.kind === 'do',
    met: ({ step, cond }) => Boolean(cond.text) && String(step?.summary || '').toLowerCase().includes(String(cond.text).toLowerCase()),
  },
];

const BY_KIND = new Map(CONDITIONS.map((c) => [c.kind, c]));
export const conditionDef = (kind) => BY_KIND.get(kind) || null;

/** A condition from a file or the AI → a clean one, or null (no condition: always). */
export function cleanCondition(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const def = conditionDef(raw.kind);
  if (!def) return null;
  const out = { kind: def.kind };
  for (const f of def.fields || []) {
    const v = raw[f.key];
    if (f.kind === 'number') {
      // An empty box stays empty (null), so the board asks for a number instead of quietly using 1.
      const n = v === '' || v == null ? NaN : Math.round(Number(v));
      out[f.key] = Number.isFinite(n) ? Math.max(f.min, Math.min(f.max, n)) : null;
    } else if (f.kind === 'days') {
      const days = Array.isArray(v) ? [...new Set(v.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [];
      out[f.key] = days; // none picked stays none, and the board asks for a day
    } else {
      out[f.key] = clip(v, f.max || 60);
    }
  }
  return out;
}

/** The condition in a few plain words, for the wire's label and the routine's description. */
export function describeCondition(cond, lang = 'en') {
  const def = conditionDef(cond?.kind);
  if (!def) return '';
  const fil = lang === 'fil';
  if (def.kind === 'minFiles') return fil ? `${cond.min || 1}+ file` : `${cond.min || 1}+ file${(cond.min || 1) > 1 ? 's' : ''}`;
  if (def.kind === 'days') return (cond.days || []).map((d) => (fil ? DAY_FIL[d] : DAY_NAMES[d]).slice(0, 3)).join(', ');
  if (def.kind === 'mentions') return `${fil ? 'sinasabi' : 'says'} "${cond.text || '…'}"`;
  return say(def.short, lang);
}

/** The working card whose result a wire's condition looks at: back through any "Ask me first". */
export function resultCardFor(routine, fromId) {
  let id = fromId;
  for (let i = 0; id && i < 25; i++) {
    const card = routine.cards.find((c) => c.id === id);
    if (cardDef(card?.type)?.kind !== 'ask') return card || null;
    id = routine.wires.find((w) => w.to === id)?.from || null;
  }
  return null;
}

/** Does the condition hold? ctx: { step (the result card's step), output (what came along the wire), now } */
export function conditionMet(cond, ctx) {
  const def = conditionDef(cond?.kind);
  if (!def) return true;
  try {
    return Boolean(def.met({ ...ctx, cond }));
  } catch {
    return false;
  }
}

/** Why a condition cannot work on this wire (plain words), or ''. */
export function conditionProblem(cond, fromType, lang = 'en') {
  const def = conditionDef(cond?.kind);
  if (!def) return '';
  if (def.kind === 'mentions' && !cond.text) return lang === 'fil' ? 'isulat ang mga salitang hahanapin sa resulta' : 'type the words to look for in the result';
  if (def.kind === 'days' && !(Array.isArray(cond.days) && cond.days.length)) return lang === 'fil' ? 'pumili ng kahit isang araw' : 'pick at least one day';
  if (def.kind === 'minFiles' && !(Number(cond.min) >= 1)) return lang === 'fil' ? 'mag-type ng bilang (1 o higit pa)' : 'type a number (1 or more)';
  if (def.fits(fromType)) return '';
  const card = say(cardDef(fromType)?.label, lang) || '?';
  return lang === 'fil'
    ? `hindi masasabi ng "${card}" kung "${say(def.label, lang).toLowerCase()}"`
    : `"${card}" cannot tell "${say(def.label, lang).toLowerCase()}"`;
}

/**
 * Auto suggestions for a wire: the conditions that fit, best first, with the reason in plain words.
 * fromType = the working card before the wire (resultCardFor), toType = the card after it.
 * → [{ cond, why: {en, fil} }]
 */
export function suggestConditions(fromType, toType) {
  const out = [];
  const add = (cond, en, fil) => out.push({ cond: cleanCondition(cond), why: { en, fil } });
  if (REPORTS_LEARNERS.has(fromType)) {
    add({ kind: 'someoneBelow' },
      toType === 'do.test' ? 'Make the re-test only when some learners need it.' : 'Go on only when some learners need help.',
      toType === 'do.test' ? 'Gumawa ng re-test kapag may nangangailangan lamang.' : 'Tumuloy kapag may nangangailangan ng tulong lamang.');
  }
  if (REPORTS_CLEAR.has(fromType)) {
    add({ kind: 'allClear' },
      'Type the scores in only when no sheet needs a second look.',
      'I-type ang iskor kapag walang sheet na kailangang tingnan muli.');
  }
  const from = cardDef(fromType);
  if ((from?.kind === 'when' && from.gives === 'folder') || fromType === 'get.folder') {
    add({ kind: 'minFiles', min: 5 }, 'Wait until a few papers came in (not one photo at a time).', 'Hintaying dumami ang papel (hindi isa-isang litrato).');
  }
  if (from?.makesLesson && (toType === 'do.slides' || toType === 'do.test')) {
    add({ kind: 'days', days: [1] }, 'Only on Mondays, for the week\'s lesson.', 'Tuwing Lunes lamang, para sa aralin ng linggo.');
  }
  if (!out.some((s) => s.cond.kind === 'days')) add({ kind: 'days', days: [1, 2, 3, 4, 5] }, 'Only on school days.', 'Tuwing may pasok lamang.');
  if (from?.kind === 'do' && !out.some((s) => s.cond.kind === 'mentions')) add({ kind: 'mentions', text: '' }, 'Only when its result says the words you type.', 'Kapag sinasabi ng resulta ang mga salitang i-type mo.');
  return out.filter((s) => conditionDef(s.cond.kind).fits(fromType));
}
