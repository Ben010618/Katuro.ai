/**
 * privacy.js — learner name masking (RA 10173, Data Privacy Act of 2012).
 *
 * Before any text leaves the teacher's PC for the AI, the learners' names KaTuro knows are replaced with codes
 * ("LearnerZ003") and 12-digit LRNs with "LRNZ001"; the AI's reply is turned back here, so the files still carry
 * the real names. guard(llm) is the one way out: every AI call of a turn goes through it (system text, history,
 * prompt and text parts; also file names and paths).
 *
 * Names come from the class records (knownLearners.js) and from the tables the tools read (addNames); nameForms.js
 * finds them however they are written. A code is turned back only in the answer to a request it was sent in:
 *   - a code the teacher's own file already has (an anonymous copy) is nobody's: it stays as it is (sees);
 *   - one the AI made up is "a learner", and the teacher is told (lost). "Learner 12" is never a code.
 * A text that comes back as it was sent is the same to the letter: each way a learner is written has a small letter of
 * its own ("LearnerZ003b"), and an e-mail address, a username, a link or a file name with a name in it is one ItemZ001.
 */
import { nameIndex, wordsOf } from './nameForms.js';

const SENTENCE = /^(\p{Lu}\S*\s+.*?\p{L}\.?)\s+(?!(?:de|del|dela|delos|delas|la|las|los|ng|y|van|von)\s)\p{Ll}{2,}\s+\S.*$/u;
const LRN = /(?<!\d)(?<!\d[.,])(?:\d{12}|[1-5]\d{5}[ -]\d{6}|[1-5]\d{3}[ -]\d{4}[ -]\d{4})(?!\d)/g;
const CODE = /(Learner|LRN|Item)Z(\d{3,})((?:[a-z]{1,2}(?![a-z]))?)/g;
// How the AI may write them: "Learner Z3", "learner-z003", "Learners Z001, Z002 and Z003".
const Z = 'z[\\s_-]?\\d{1,5}(?!\\d)(?:[a-z]{1,2}(?![a-z0-9]))?';
const SAID = new RegExp(`(learner|lrn|item)(s?)[\\s_-]*${Z}(?:[\\s,;/&*]+(?:(?:and|at|or|o)\\s+)?(?:(?:learner|lrn|item)s?[\\s_-]*)?${Z})*`, 'gi');
const ONE = new RegExp(`(?:(learner|lrn|item)s?[\\s_-]*)?z[\\s_-]?(\\d{1,5})(?!\\d)((?:[a-z]{1,2}(?![a-z0-9]))?)`, 'gi');
// "LearnerZ001, 002 and 003", "LearnerZ001-003": the rest of a list without its Z; and "studentZ001", "Learner 001".
const REST = /((?:Learner|LRN)Z\d{3,}(?:[a-z]{1,2}(?![a-z]))?)((?:(?:\s*[,;/&–-]\s*(?:(?:and|at|or|o)\s+)?|\s+(?:and|at|or|o|to|hanggang)\s+)\d{3}(?![\d%\p{L}]|[.,]\d))+)/gu;
const ALMOST = /(?<!\p{L})(?:learner|student|pupil)s?[\s_-]*(?:z[\s_-]?(\d{1,5})|(0\d\d))[a-z]?(?![\p{L}\d])/giu;
const ABOUT_CODES = 'A word such as LearnerZ with a number after it stands for one learner, LRNZ with a number for an LRN, and ItemZ with a number for an e-mail address, a link or a file name. A small letter right after the number is the same learner written another way: keep it when you copy a text, leave it out in new text. Copy each one exactly as it is written, every time; never shorten, join, translate or explain it.';
const NOBODY = { Learner: 'a learner', LRN: 'an LRN', Item: '(address or file name)' };

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const keyOf = (name) => wordsOf(name).join(' ');
const codeText = (kind, n) => `${kind}Z${String(n).padStart(3, '0')}`;
const kindOf = (word) => (/^lrn/i.test(word) ? 'LRN' : /^item/i.test(word) ? 'Item' : 'Learner');
const isFile = (s) => /\/|\.[a-z0-9]{2,5}$/i.test(s); // a path or a file name; a bare folder name is only a name
const byLength = (map) => [...map].sort((a, b) => b[0].length - a[0].length);

// "Juan Dela Cruz" before "DELA CRUZ, JUAN" before "juan dela cruz": the spelling a reply is turned back to.
const spellingRank = (s) => (s === s.toLowerCase() ? 0 : s === s.toUpperCase() ? 1 : 2);
const titled = (s) => (spellingRank(s) ? s : s.replace(/(?<![\p{L}\p{M}'’])\p{L}/gu, (c) => c.toUpperCase()));

// The letter of each other way a name is written; never an s ("LearnerZ001s" is the AI's plural).
const LETTERS = 'abcdefghijklmnopqrtuvwxyz';
const letterOf = (i) => (i < 25 ? '' : LETTERS[Math.floor(i / 25) - 1]) + LETTERS[i % 25];
// The cells and lines of a name stay apart: "Dela Cruz | Juan" (also a line break inside JSON text).
const CELLS = /((?:\s*(?:\||\\[nrt]|[\n\r\t]))+\s*)/;
const LABEL = /^(?:(?:first|given|middle|last|family)\s*)?(?:names?|surnames?|initial|apelyido)\s*:?$/i;
const ATTACHED = /[\p{L}\p{M}\p{N}@._%+~-]/u;
const LINK = /(?<!\\)(?:[a-z][a-z0-9+.-]*:\/\/|www\.|mailto:|[a-z0-9-]+(?:\.[a-z0-9-]+)+\/)[^\s"'<>|\\()[\]{}]+/gi;

/** Everything in a text that looks like a code: [[kind, number]] */
const codesIn = (text) => (/z[\s_-]?\d/i.test(text) ? [...text.matchAll(SAID)] : []).flatMap(([all, word]) => {
  let kind = kindOf(word);
  return [...all.matchAll(ONE)].map(([, own, n]) => { kind = own ? kindOf(own) : kind; return [kind, Number(n)]; });
});

/** A name that is only a part of an e-mail address, a username, a link or a file name: all of that. → [at, end] or null */
function itemAround(text, at, end, from, links) {
  const link = links.find(([a, b]) => at < b && end > a);
  if (link) return [Math.max(from, Math.min(at, link[0])), Math.max(end, link[1])];
  let a = at;
  let b = end;
  while (a > from && ATTACHED.test(text[a - 1])) a -= 1;
  if (a < at && text[a - 1] === '\\' && /[nrt]/.test(text[a])) a += 1; // "\\n" of JSON text
  while (b < text.length && ATTACHED.test(text[b])) b += 1;
  while (a < at && /[.%+~-]/.test(text[a])) a += 1;
  while (b > end && /[.%+~-]/.test(text[b - 1])) b -= 1;
  if (/^\d{1,3}[.-]$/.test(text.slice(a, at))) a = at; // "1.Juan Dela Cruz" of a list
  if (a === at && b === end) return null;
  const whole = text.slice(a, b);
  const touches = (a < at && /[^.%+~-]/.test(text[at - 1])) || (b > end && /[^.%+~-]/.test(text[end]));
  return touches || whole.includes('@') || isFile(whole) || !/\s/.test(text.slice(at, end)) ? [a, b] : null;
}

/** Every string in a value, deeply (keys too). */
const mapStrings = (v, fn) => {
  if (typeof v === 'string') return fn(v);
  if (Array.isArray(v)) return v.map((x) => mapStrings(x, fn));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [fn(k), mapStrings(x, fn)]));
  return v;
};

export function createNameMasker({ enabled = true } = {}) {
  const index = nameIndex();
  const byKey = new Map(); // the words of a name → person { name, read, said, code, owner }
  const shared = new Map(); // "maria santos" of two learners → a code of its own, turned back as it was written
  // What each number stands for now, by kind: a person, or an LRN as written.
  const codes = { Learner: new Map(), LRN: new Map(), Item: new Map() };
  const next = { Learner: 0, LRN: 0, Item: 0 };
  // Codes that are in the teacher's own files: "LearnerZ012" of an anonymous copy is nobody's.
  const foreign = { Learner: new Set(), LRN: new Set(), Item: new Set() };
  // Codes in texts a tool holds; one that is then met in a file too stands for two: nobody's, and told (retired).
  const held = { Learner: new Set(), LRN: new Set(), Item: new Set() };
  const retired = { Learner: new Set(), LRN: new Set(), Item: new Set() };
  const written = { LRN: new Map(), Item: new Map() }; // an LRN or an item as written → its number
  const paths = new Set(); // the folder's file paths, folders and file names
  let aliases = new Map(); // masked path → real path
  let realAlias = []; // [real path, masked path] where the mask of the words alone is not enough
  let pathsAt = -1;
  let version = 0;
  let lost = 0;

  const give = (kind, what) => {
    do next[kind] += 1; while (foreign[kind].has(next[kind]));
    codes[kind].set(next[kind], what);
    return next[kind];
  };
  const root = (person) => person.owner || person;
  const codeOf = (person) => {
    const p = root(person);
    p.code ||= give('Learner', p);
    return codeText('Learner', p.code);
  };
  const nameOf = (person) => { const p = root(person); return p.base || titled(p.name); };
  /** The code of a name as it is written here: the learner's own for the first good spelling, else with its letter. */
  function codeAs(person, raw, quiet) {
    const p = root(person);
    const code = codeOf(p);
    // Not a file name's "Juan_Dela_Cruz", a label or one cell of a name; nor all capitals, unless the record is.
    if (!p.base && !quiet && raw === clean(raw) && /^[^_|:(")]*[\s,][^_|:(")]*$/.test(raw) && (spellingRank(raw) !== 1 || spellingRank(p.name) === 1)) p.base = titled(raw);
    if (raw === p.base) { p.used = true; return code; }
    p.forms ||= new Map();
    if (!p.forms.has(raw)) p.forms.set(raw, letterOf(p.forms.size));
    return code + p.forms.get(raw);
  }
  const codeFor = (kind, raw) => {
    if (!written[kind].has(raw)) written[kind].set(raw, give(kind, raw));
    return codeText(kind, written[kind].get(raw));
  };

  /** The names in a text, each with its person (two learners it fits just as well: neither). */
  function find(text, options) {
    return index.find(text, options).map((hit) => {
      const others = hit.others.filter((p) => root(p) !== root(hit.person));
      if (!others.length) return hit;
      const raw = text.slice(hit.at, hit.end);
      const key = keyOf(raw);
      if (!shared.has(key)) shared.set(key, { name: clean(raw), base: raw, shared: true });
      return { ...hit, person: shared.get(key) };
    });
  }

  /** Who a whole name is, when it is another way to write a known one. */
  function samePerson(name) {
    const [hit, more] = find(name);
    return hit && !more && !hit.person.shared && hit.loose < 3 && hit.at === 0 && !/\p{L}/u.test(name.slice(hit.end)) ? hit.person : null;
  }

  /** put(raw, person): a name as written, or one cell of it (cell); person null: an item. whole: an item is left. */
  function replaceNames(text, put, options) {
    if (!enabled || !index.size || typeof text !== 'string') return text;
    let out = '';
    let from = 0;
    const hits = find(text, options);
    const links = hits.length && !options?.file ? [...text.matchAll(LINK)].map((m) => [m.index, m.index + m[0].replace(/[.,;:!?]+$/, '').length]) : [];
    for (let i = 0; i < hits.length; i += 1) {
      const hit = hits[i];
      let span = options?.file ? null : itemAround(text, hit.at, hit.end, from, links);
      // Two names in one ("Juan Dela Cruz_Maria Santos").
      for (; span && hits[i + 1]?.at < span[1]; i += 1) span = [span[0], Math.max(span[1], itemAround(text, hits[i + 1].at, hits[i + 1].end, from, links)?.[1] || hits[i + 1].end)];
      const [at, end] = span || [hit.at, hit.end];
      const raw = text.slice(at, end);
      const cells = span ? [raw] : raw.split(CELLS);
      out += text.slice(from, at) + (span ? put(raw, null) : cells.map((x, k) => (k % 2 || !x || LABEL.test(x) ? x : put(x, hit.person, cells.length > 1))).join(''));
      from = end;
    }
    return from ? out + text.slice(from) : text;
  }

  function maskText(text, { path = false, quiet = path } = {}) {
    // A code nobody was given: it is in the text itself, so nobody is given it.
    for (const [kind, n] of codesIn(text)) if (n && !codes[kind].has(n)) foreign[kind].add(n);
    return replaceNames(text, (raw, person, cell) => (person ? codeAs(person, raw, quiet || cell) : codeFor('Item', raw)), { file: path }).replace(LRN, (x) => codeFor('LRN', x));
  }
  /** The text masked, each learner with one code however written: to compare two texts. */
  const plainMask = (text) => maskText(withPaths(text), { quiet: true }).replace(CODE, (_, kind, n) => `${kind}Z${n}`);
  const withPaths = (text) => {
    readPaths();
    let out = text;
    for (const [real, masked] of realAlias) if (out.includes(real)) out = out.split(real).join(masked);
    return out;
  };

  /** The masked name of every path that has a learner in it, so the real one is found again. */
  function readPaths() {
    if (pathsAt === version) return;
    pathsAt = version;
    aliases = new Map();
    realAlias = [];
    const parts = new Map(); // a folder or a file name → masked (a name is never in two of them)
    const part = (s) => { if (!parts.has(s)) parts.set(s, maskText(s, { path: true })); return parts.get(s); };
    for (const real of paths) {
      const plain = real.split('/').map(part).join('/');
      if (plain === real) continue;
      let masked = plain;
      for (let n = 2; aliases.has(masked); n += 1) masked = plain.replace(/(\.[^./]+)?$/, (ext) => ` (${n})${ext}`); // two files, one mask
      aliases.set(masked, real);
      if (isFile(real) && maskText(real) !== masked) realAlias.push([real, masked]);
    }
    realAlias.sort((a, b) => b[0].length - a[0].length);
  }

  /** The AI's ways to write a code → the code as it was sent ("learner z12" → "LearnerZ012"); one of the teacher's own file is left. */
  const tidyCodes = (s, sent) => s.replace(SAID, (all, word, plural) => {
    const kind = kindOf(word);
    const put = all.replace(ONE, (one, own, n, letter) => {
      const k = own ? kindOf(own) : kind;
      return foreign[k].has(Number(n)) && !retired[k].has(Number(n)) && !sent?.[k].has(Number(n)) ? one : codeText(k, Number(n)) + letter.toLowerCase();
    });
    return plural && /^(?:Learner|LRN|Item)Z/.test(put) && /[\s_-]/.test(all.slice(0, word.length + 2)) ? `${word}s ${put}` : put;
  });

  /** A text with its codes turned back. sent: what one request sent ({ Learner, LRN, Item: Map, files, text }); else all there is now. */
  function restore(text, sent = null, quiet = false) {
    if (!/z[\s_-]?\d/i.test(text) && !(sent?.Learner.size && /(?:learner|student|pupil)s?[\s_-]*0\d\d/i.test(text))) return text;
    const nobody = (kind) => { if (!quiet) lost += 1; return NOBODY[kind]; };
    const known = sent || codes;
    let out = tidyCodes(text, sent).replace(REST, (all, first, rest) => {
      const kind = kindOf(first);
      if (sent?.text.includes(all) || !known[kind].has(Number(first.match(/\d+/)[0]))) return all;
      return first + rest.replace(/(\D+)(\d{3})/g, (x, sep, n) => {
        const range = /[–-]|to|hanggang/.test(sep);
        if (n[0] === '0') return sep + (known[kind].has(Number(n)) && !range ? codeText(kind, Number(n)) : nobody(kind));
        if (known[kind].has(Number(n)) && !quiet) lost += 1; // "LearnerZ101, 102": a learner, or a number?
        return x;
      });
    });
    out = tidyCodes(out, sent); // "LearnerZ001, 002 and Z003"
    if (sent) out = out.replace(ALMOST, (all, z, n) => (/^LearnerZ\d{3}/.test(all) || !sent.Learner.has(Number(z || n)) || sent.text.includes(all) ? all : nobody('Learner')));
    const files = sent ? sent.files : (readPaths(), byLength(aliases).filter(([m]) => isFile(m)));
    for (const [masked, real] of files) if (out.includes(masked)) out = out.split(masked).join(real);
    return out.replace(CODE, (code, kind, digits, letter) => {
      const n = Number(digits);
      const what = known[kind].get(n);
      if (what && kind !== 'Learner') return what + letter;
      if (what) {
        for (const [raw, l] of root(what).forms || []) if (l === letter) return raw;
        return nameOf(what) + (letter.length === 1 && letter !== 's' ? '' : letter); // a letter it made up
      }
      return foreign[kind].has(n) && !retired[kind].has(n) ? code : nobody(kind) + letter.replace(/^[^s]$/, '');
    });
  }

  const masker = {
    get enabled() {
      return enabled;
    },
    /** Codes in the AI's answers that were nobody's: those files say "a learner" (the teacher checks them). */
    get lost() {
      return lost;
    },
    /** Learner names a tool read from a table: a code each, turned back exactly as given here. */
    addNames(names = []) {
      if (!enabled) return;
      for (const raw of names) {
        // "Dela Cruz, Juan P. was absent today" read as one name: the name is what is before the sentence.
        const name = clean(raw).replace(SENTENCE, '$1');
        const key = keyOf(name);
        if (name.length < 3 || !key) continue;
        const there = byKey.get(key);
        if (there?.read) continue;
        // Known from a class record: the same learner, the same code.
        const known = there || samePerson(name);
        const person = { name, read: true, base: name };
        if (known && !known.read && !known.owner) {
          known.forms ||= new Map();
          Object.assign(person, { code: known.code, forms: known.forms, used: known.used, ...(known.used ? { base: known.base } : {}) });
          known.owner = person;
          if (person.code) codes.Learner.set(person.code, person);
        }
        byKey.set(key, person);
        index.add(person, name);
        codeOf(person);
        version += 1;
      }
    },
    /** Every learner of the teacher's records: a code only when the name is met, turned back as it was written. One word alone is not a name here. */
    addKnown(names = []) {
      if (!enabled) return;
      for (const raw of names) {
        const name = clean(raw);
        const key = keyOf(name);
        if (!key.includes(' ') || byKey.has(key)) continue;
        const person = { name, read: false };
        byKey.set(key, person);
        index.add(person, name);
        version += 1;
      }
    },
    /** The folder's files: a path with a learner's name in it is masked too, and the real path found again. */
    addPaths(list = []) {
      if (!enabled) return;
      masker.sees(list.join('\n'));
      for (const p of list) {
        const parts = String(p || '').split('/');
        for (let i = 1; i <= parts.length; i += 1) paths.add(parts.slice(0, i).join('/'));
        paths.add(parts[parts.length - 1]);
      }
      version += 1;
    },
    /** A text of the teacher as it is in the file: a code in it (an anonymous copy) is nobody's from now on, so whoever had that number gets another.
     *  If a tool already holds a text with that number, it can be told apart no more: "a learner", and told. */
    sees(text) {
      if (!enabled || !/z[\s_-]?\d/i.test(String(text || ''))) return;
      for (const [kind, n] of codesIn(String(text))) {
        const had = codes[kind].get(n);
        foreign[kind].add(n);
        codes[kind].delete(n);
        if (had && held[kind].has(n)) retired[kind].add(n);
        if (had && kind !== 'Learner') written[kind].delete(had);
        else if (had) had.code = 0;
        version += 1;
      }
    },
    /** Learner names read from tables this turn (also used to spot names the AI made up). */
    names() {
      return [...new Set([...codes.Learner.values()].filter((p) => p.read).map((p) => p.name))];
    },
    /** The text with put(name as written) in the place of every learner's name. */
    replaceNames: (text, put) => replaceNames(text, (raw) => put(raw)),
    /** hold: the caller keeps the masked text (see sees). */
    mask(text, { hold = true } = {}) {
      if (!enabled || typeof text !== 'string') return text;
      const out = maskText(withPaths(text));
      if (hold) for (const [, kind, n] of out.matchAll(CODE)) held[kind].add(Number(n));
      return out;
    },
    /** The text as it is compared: each learner with one code, however written. */
    plain: (text) => (enabled ? plainMask(text) : text),
    /** Restores real names, LRNs and paths in a string or (deeply) in a JSON value. */
    unmask: (value) => (enabled ? mapStrings(value, (s) => restore(s)) : value),
    /** True when two texts are the same but for how their learners are written. */
    same: (a, b) => masker.plain(clean(a)).toLowerCase() === masker.plain(clean(b)).toLowerCase(),
    /**
     * A reply (unmasked) with each learner written as in the teacher's own text: a string that is the same as one of
     * `source` is that one; else a name takes the spelling it has there.
     */
    respell(value, source) {
      if (!enabled || !index.size) return value;
      const whole = new Map();
      const exact = new Set();
      const spelled = new Map();
      const there = new Set(); // every spelling it has: one of these is right as it is
      mapStrings(source, (s) => {
        let has = false;
        replaceNames(s, (raw, person, cell) => { has = true; there.add(raw); if (person && !cell && !spelled.has(codeOf(person))) spelled.set(codeOf(person), raw); return raw; });
        exact.add(s);
        if (has && !whole.has(plainMask(s))) whole.set(plainMask(s), s);
        return s;
      });
      if (!there.size) return value;
      return mapStrings(value, (s) => (exact.has(s) ? s : whole.get(plainMask(s)) ?? replaceNames(s, (raw, person, cell) => (!person || cell || there.has(raw) ? raw : spelled.get(codeOf(person)) || raw))));
    },
    /** The AI call with everything it sends masked, and its answer turned back. llm: callDeskLLM's shape. */
    guard(llm) {
      if (!enabled) return llm;
      return async (opts) => {
        // A code cut short by a limit ("LearnerZ01" of 012) would be another learner's.
        const m = (text) => (typeof text === 'string' ? masker.mask(text, { hold: false }).replace(/(Learner|LRN|Item)Z(\d{1,2})(?!\d)/g, (code, kind, n) => (foreign[kind].has(Number(n)) ? code : NOBODY[kind])) : text);
        const { system, prompt, history, parts, onText } = opts;
        // The teacher's own words first: the reply writes a name as they did.
        const masked = {
          prompt: m(prompt),
          ...(history ? { history: history.map((h) => ({ ...h, content: m(h.content) })) } : {}),
          ...(system ? { system: m(system) } : {}),
          ...(parts ? { parts: parts.map((p) => (typeof p?.text === 'string' ? { ...p, text: m(p.text) } : p)) } : {}),
        };
        // What this request sent, as it is now: an answer is never read with codes given later.
        const all = [masked.system, masked.prompt, ...(masked.history || []).map((h) => h.content), ...(masked.parts || []).map((p) => p?.text)].filter(Boolean).join('\n');
        const sent = { Learner: new Map(), LRN: new Map(), Item: new Map(), files: byLength(aliases).filter(([x]) => isFile(x) && all.includes(x)), text: all };
        for (const [, kind, n] of all.matchAll(CODE)) if (codes[kind].has(Number(n)) && !foreign[kind].has(Number(n))) sent[kind].set(Number(n), codes[kind].get(Number(n)));
        if (sent.Learner.size || sent.LRN.size || sent.Item.size) masked.system = [masked.system, ABOUT_CODES].filter(Boolean).join('\n');
        return mapStrings(await llm({
          ...opts,
          ...masked,
          // Word by word: a code that is still coming in is not shown.
          ...(typeof onText === 'function' ? { onText: (full) => onText(restore(full.replace(/(?:learner|lrn|item)s?[\s_-]*z[\s_-]?\d*[a-z]?$/i, ''), sent, true)) } : {}),
        }), (s) => restore(s, sent));
      };
    },
  };
  return masker;
}
