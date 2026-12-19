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
 */
import { nameIndex, wordsOf } from './nameForms.js';

const SENTENCE = /^(\p{Lu}\S*\s+.*?\p{L}\.?)\s+(?!(?:de|del|dela|delos|delas|la|las|los|ng|y|van|von)\s)\p{Ll}{2,}\s+\S.*$/u;
const LRN = /(?<!\d)(?<!\d[.,])(?:\d{12}|[1-5]\d{5}[ -]\d{6}|[1-5]\d{3}[ -]\d{4}[ -]\d{4})(?!\d)/g;
const CODE = /(Learner|LRN)Z(\d{3,})/g;
// How the AI may write them: "Learner Z3", "learner-z003", "Learners Z001, Z002 and Z003".
const Z = 'z[\\s_-]?\\d{1,5}(?!\\d)';
const SAID = new RegExp(`(learner|lrn)(s?)[\\s_-]*${Z}(?:(?:\\s*[,;/&]\\s*|\\s+)(?:(?:and|at|or|o|&)\\s+)?(?:(?:learner|lrn)s?[\\s_-]*)?${Z})*`, 'gi');
const BARE = /(?<![\p{L}\p{N}])Z(\d{3})(?![\p{L}\p{N}])/gu;
const ABOUT_CODES = 'A word such as LearnerZ with a number after it stands for one learner, and LRNZ with a number for an LRN. Copy each one exactly as it is written, every time; never shorten, join, translate or explain it.';
const NOBODY = { Learner: 'a learner', LRN: 'an LRN' };

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const keyOf = (name) => wordsOf(name).join(' ');
const codeText = (kind, n) => `${kind}Z${String(n).padStart(3, '0')}`;
const kindOf = (word) => (/^lrn/i.test(word) ? 'LRN' : 'Learner');
const isFile = (s) => /\/|\.[a-z0-9]{2,5}$/i.test(s); // a path or a file name; a bare folder name is only a name
const byLength = (map) => [...map].sort((a, b) => b[0].length - a[0].length);

// "Juan Dela Cruz" before "DELA CRUZ, JUAN" before "juan dela cruz": the spelling a reply is turned back to.
const spellingRank = (s) => (s === s.toLowerCase() ? 0 : s === s.toUpperCase() ? 1 : 2);
const titled = (s) => (spellingRank(s) ? s : s.replace(/(?<![\p{L}\p{M}'’])\p{L}/gu, (c) => c.toUpperCase()));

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
  const codes = { Learner: new Map(), LRN: new Map() };
  const next = { Learner: 0, LRN: 0 };
  // Codes that are in the teacher's own files: "LearnerZ012" of an anonymous copy is nobody's.
  const foreign = { Learner: new Set(), LRN: new Set() };
  const lrns = new Map(); // LRN as written → its number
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
  const nameOf = (p) => (p.read || p.shared ? p.name : titled(p.said || p.name));

  /** The names in a text, each with its person (two learners it fits just as well: neither). */
  function find(text, options) {
    return index.find(text, options).map((hit) => {
      const others = hit.others.filter((p) => root(p) !== root(hit.person));
      if (!others.length) return hit;
      const raw = text.slice(hit.at, hit.end);
      const key = keyOf(raw);
      if (!shared.has(key)) shared.set(key, { name: clean(raw), shared: true });
      return { ...hit, person: shared.get(key) };
    });
  }

  /** Who a whole name is, when it is another way to write a known one. */
  function samePerson(name) {
    const [hit, more] = find(name);
    return hit && !more && !hit.person.shared && hit.loose < 3 && hit.at === 0 && !/\p{L}/u.test(name.slice(hit.end)) ? hit.person : null;
  }

  function replaceNames(text, put, options) {
    if (!enabled || !index.size || typeof text !== 'string') return text;
    let out = '';
    let from = 0;
    for (const hit of find(text, options)) {
      const raw = text.slice(hit.at, hit.end);
      // Cells and lines stay apart: "Dela Cruz | Juan | 88" → "LearnerZ003 |  | 88".
      const marks = raw.replace(/[^|\n\t]+/g, (x) => (/\S/.test(x) ? '' : x));
      out += text.slice(from, hit.at) + put(raw, hit.person) + (/[|\n\t]/.test(marks) ? ` ${marks} ` : /^\d/.test(text.slice(hit.end)) ? '-' : '');
      from = hit.end;
    }
    return from ? out + text.slice(from) : text;
  }

  function maskText(text, { path = false } = {}) {
    // A code nobody was given: it is in the text itself, so nobody is given it.
    for (const [, kind, n] of text.matchAll(CODE)) if (!codes[kind].has(Number(n))) foreign[kind].add(Number(n));
    return replaceNames(text, (raw, person) => {
      // How it is written, for the reply (a file name's "Juan_Dela_Cruz", a table's cells and labels do not count).
      const said = clean(raw);
      const p = root(person);
      if (!path && !p.read && !p.shared && /^[^_|:(")]*[\s,][^_|:(")]*$/.test(said) && (!p.said || spellingRank(said) > spellingRank(p.said))) p.said = said;
      return codeOf(person);
    }, { file: path }).replace(LRN, (x) => {
      if (!lrns.has(x)) lrns.set(x, give('LRN', x));
      return codeText('LRN', lrns.get(x));
    });
  }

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
    const put = all.replace(new RegExp(`(?:(learner|lrn)s?[\\s_-]*)?z[\\s_-]?(\\d{1,5})(?!\\d)`, 'gi'), (one, own, n) => {
      const k = own ? kindOf(own) : kind;
      return foreign[k].has(Number(n)) && !sent?.[k].has(Number(n)) ? one : codeText(k, Number(n));
    });
    return plural && /^(?:Learner|LRN)Z/.test(put) && /[\s_-]/.test(all.slice(0, word.length + 2)) ? `${word}s ${put}` : put;
  });

  /** A text with its codes turned back. sent: what one request sent ({ Learner, LRN: Map, files, bare }); else all there is now. */
  function restore(text, sent = null, quiet = false) {
    if (!/z[\s_-]?\d/i.test(text)) return text;
    let out = tidyCodes(text, sent);
    if (sent?.bare) out = out.replace(BARE, (z, n) => (sent.Learner.has(Number(n)) ? codeText('Learner', Number(n)) : z));
    const files = sent ? sent.files : (readPaths(), byLength(aliases).filter(([m]) => isFile(m)));
    for (const [masked, real] of files) if (out.includes(masked)) out = out.split(masked).join(real);
    return out.replace(CODE, (code, kind, digits) => {
      const n = Number(digits);
      const what = (sent || codes)[kind].get(n);
      if (what) return kind === 'LRN' ? what : nameOf(what);
      if (foreign[kind].has(n)) return code;
      if (!quiet) lost += 1;
      return NOBODY[kind];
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
        const person = { name, read: true };
        if (known && !known.read && !known.owner) {
          known.owner = person;
          person.code = known.code;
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
    /** A text of the teacher as it is in the file: a code in it (an anonymous copy) is nobody's from now on, so whoever had that number gets another. */
    sees(text) {
      if (!enabled || !/z[\s_-]?\d/i.test(String(text || ''))) return;
      for (const [all, word] of String(text).matchAll(SAID)) {
        for (const [, n] of all.matchAll(/z[\s_-]?(\d{1,5})/gi)) {
          const kind = kindOf(word);
          const had = codes[kind].get(Number(n));
          foreign[kind].add(Number(n));
          codes[kind].delete(Number(n));
          if (had && kind === 'LRN') lrns.delete(had);
          else if (had) had.code = 0;
          version += 1;
        }
      }
    },
    /** Learner names read from tables this turn (also used to spot names the AI made up). */
    names() {
      return [...new Set([...codes.Learner.values()].filter((p) => p.read).map((p) => p.name))];
    },
    /** The text with put(name as written) in the place of every learner's name. */
    replaceNames: (text, put) => replaceNames(text, (raw) => put(raw)),
    mask(text) {
      if (!enabled || typeof text !== 'string') return text;
      readPaths();
      let out = text;
      for (const [real, masked] of realAlias) if (out.includes(real)) out = out.split(real).join(masked);
      return maskText(out);
    },
    /** Restores real names, LRNs and paths in a string or (deeply) in a JSON value. */
    unmask: (value) => (enabled ? mapStrings(value, (s) => restore(s)) : value),
    /** True when two texts are the same but for how their learners are written. */
    same: (a, b) => masker.mask(clean(a)).toLowerCase() === masker.mask(clean(b)).toLowerCase(),
    /**
     * A reply (unmasked) with each learner written as in the teacher's own text: a string that is the same as one of
     * `source` is that one; else a name takes the spelling it has there.
     */
    respell(value, source) {
      if (!enabled || !index.size) return value;
      const whole = new Map();
      const spelled = new Map();
      mapStrings(source, (s) => {
        let has = false;
        replaceNames(s, (raw, person) => { has = true; const k = codeOf(person); if (!spelled.has(k)) spelled.set(k, raw); return raw; });
        if (has) whole.set(maskText(s), s);
        return s;
      });
      if (!spelled.size) return value;
      return mapStrings(value, (s) => whole.get(maskText(s)) ?? replaceNames(s, (raw, person) => spelled.get(codeOf(person)) || raw));
    },
    /** The AI call with everything it sends masked, and its answer turned back. llm: callDeskLLM's shape. */
    guard(llm) {
      if (!enabled) return llm;
      return async (opts) => {
        // A code cut short by a limit ("LearnerZ01" of 012) would be another learner's.
        const m = (text) => (typeof text === 'string' ? masker.mask(text).replace(/(Learner|LRN)Z(\d{1,2})(?!\d)/g, (code, kind, n) => (foreign[kind].has(Number(n)) ? code : NOBODY[kind])) : text);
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
        const sent = { Learner: new Map(), LRN: new Map(), files: byLength(aliases).filter(([x]) => isFile(x) && all.includes(x)), bare: !new RegExp(BARE.source, 'u').test(all) };
        for (const [, kind, n] of all.matchAll(CODE)) if (codes[kind].has(Number(n)) && !foreign[kind].has(Number(n))) sent[kind].set(Number(n), codes[kind].get(Number(n)));
        if (sent.Learner.size || sent.LRN.size) masked.system = [masked.system, ABOUT_CODES].filter(Boolean).join('\n');
        return mapStrings(await llm({
          ...opts,
          ...masked,
          // Word by word: a code that is still coming in is not shown.
          ...(typeof onText === 'function' ? { onText: (full) => onText(restore(full.replace(/(?:learner|lrn)s?[\s_-]*z[\s_-]?\d{0,3}$/i, ''), sent, true)) } : {}),
        }), (s) => restore(s, sent));
      };
    },
  };
  return masker;
}
