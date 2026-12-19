/**
 * privacy.js — learner name masking (RA 10173, Data Privacy Act of 2012).
 *
 * Before any text leaves the teacher's PC for the AI, the learners' names KaTuro knows, 12-digit LRNs, and the e-mail
 * addresses, usernames, links and file names with such a name in them are replaced with codes; the AI's reply is turned
 * back here, so the files still carry the real ones. nameForms.js finds a name however it is written; the names come
 * from the class records (knownLearners.js) and from the tables the tools read (addNames).
 *
 *   mask()   on this PC a hidden word is a token no text can hold (TOKEN): which one, and how it was written.
 *   guard()  the one way out, for every AI call of a turn (system text, history, prompt, text parts). It writes the
 *            tokens as "LearnerQX003b" (b: another way to write learner 3), with two letters that stand before no number in
 *            that very request. So in the answer these letters and a number are always ours, however the AI writes
 *            them, and the teacher's own "Z1", "room Z001" or "Learner 12" never are.
 * A text the AI copies comes back to the letter. A number it was not sent is "a learner", and the teacher is told (lost).
 */
import { nameIndex, wordsOf } from './nameForms.js';

const SENTENCE = /^(\p{Lu}\S*\s+.*?\p{L}\.?)\s+(?!(?:de|del|dela|delos|delas|la|las|los|ng|y|van|von)\s)\p{Ll}{2,}\s+\S.*$/u;
// Not inside a longer number or a 0.xxx decimal; right after an encoded mark of a link (%20) it is one.
const LRN = /(?:(?<!\d)|(?<=%[0-9a-f]{2}))(?<!(?<!\d)0\.)(?:\d{12}|[1-5]\d{5}[ \u00a0\u2013-]\d{6}|[1-5]\d{3}[ \u00a0\u2013-]\d{4}[ \u00a0\u2013-]\d{4})(?!\d)/gi;
const OPEN = '\uFDD0'; // characters that Unicode keeps out of every text
const CLOSE = '\uFDD1';
const TOKEN = /\uFDD0(\d+):(\d+)\uFDD1/g;
const TOKENS = /\uFDD0(\d+):(\d+)\uFDD1|\uFDD0[\d:]*|[\d:]*\uFDD1/g; // also what a limit left of one
const tokenOf = (n, form = 0) => `${OPEN}${n}:${form}${CLOSE}`;
const MARKS = ['QX', 'ZQ', 'XJ', 'VQ', 'JX', 'KQ', 'WX', 'QZ', 'XK', 'QJ'];
const NOBODY = { Learner: 'a learner', LRN: 'an LRN', Item: '(address or file name)' };

/** Two letters (or more) that stand before no number in the text. */
function markFor(text) {
  const free = (m) => !new RegExp(`${m}[\\s_-]*\\d`, 'i').test(text);
  for (let more = ''; ; more += 'Q') for (const m of MARKS) if (free(more + m)) return more + m;
}
const aboutCodes = (m) => `A word such as Learner${m} with a number after it stands for one learner, LRN${m} with a number for an LRN, and Item${m} with a number for an e-mail address, a link or a file name. A small letter right after the number is the same learner written another way: keep it when you copy a text, leave it out in new text. Copy each one exactly as it is written, every time; never shorten, join, translate or explain it.`;

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const keyOf = (name) => wordsOf(name).join(' ');
const isFile = (s) => /\.[a-z0-9]{2,5}$/i.test(s);

// "Juan Dela Cruz", not "DELA CRUZ, JUAN" or "juan dela cruz": the spelling for new text.
const spellingRank = (s) => (s === s.toLowerCase() ? 0 : s === s.toUpperCase() ? 1 : 2);
const titled = (s) => (spellingRank(s) ? s : s.replace(/(?<![\p{L}\p{M}'’])\p{L}/gu, (c) => c.toUpperCase()));
// The letter of each other way a name is written; never an s ("LearnerQX001s" is the AI's plural).
const LETTERS = 'abcdefghijklmnopqrtuvwxyz';
const letterOf = (form) => (form ? (form < 26 ? '' : LETTERS[Math.floor((form - 1) / 25) - 1]) + LETTERS[(form - 1) % 25] : '');
// The cells and lines of a name stay apart: "Dela Cruz | Juan" (also a line break inside JSON text).
const CELLS = /((?:\s*(?:\||\\[nrt]|[\n\r\t]))+\s*)/;
const LABEL = /^(?:(?:first|given|middle|last|family)\s*)?(?:names?|surnames?|initial|apelyido)\s*:?$/i;
const ATTACHED = /[\p{L}\p{M}\p{N}@._%+~-]/u;
const LINK = /(?<!\\)(?:[a-z][a-z0-9+.-]*:\/\/|www\.|mailto:|[a-z0-9-]+(?:\.[a-z0-9-]+)+\/)[^\s"'<>|\\()[\]{}]+/gi;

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
  const byKey = new Map(); // the words of a name → person { name, read, base, forms, code, owner }
  const shared = new Map(); // "maria santos" of two learners → a code of its own
  const codes = [null]; // number → { person } | { kind: 'LRN' | 'Item', raw }
  const written = new Map(); // an LRN or an item as written → its number
  const names = new Set(); // the names of the folder's files and folders
  let inFiles = []; // [name, masked] where a file's name is masked another way than other text
  let filesAt = -1;
  let version = 0;
  let lost = 0;

  const root = (person) => person.owner || person;
  const codeOf = (person) => (root(person).code ||= codes.push({ person }) - 1);
  const kindOf = (entry) => entry.kind || 'Learner';
  const nameOf = (p, form = 0) => p.forms?.[form - 1] ?? p.base ?? titled(p.name);

  /** The token of a name as it is written here: the first good spelling is the learner's own, each other has a form. */
  function tokenFor(person, raw, { path, quiet }) {
    const p = root(person);
    const n = codeOf(p);
    // Not a file name's "Juan_Dela_Cruz", a label or one cell of a name; nor all capitals, unless the record is.
    if (!p.base && !quiet && raw === clean(raw) && /^[^_|:(")]*[\s,][^_|:(")]*$/.test(raw) && (spellingRank(raw) !== 1 || spellingRank(p.name) === 1)) p.base = titled(raw);
    if (raw === p.base && !path) { p.used = true; return tokenOf(n); }
    p.forms ||= [];
    const form = p.forms.indexOf(raw) + 1;
    return tokenOf(n, form || p.forms.push(raw));
  }
  const tokenAs = (kind, raw) => {
    if (!written.has(raw)) written.set(raw, codes.push({ kind, raw }) - 1);
    return tokenOf(written.get(raw));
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

  /** path: a file's or folder's name. quiet: the spelling is not taken for new text. */
  function maskText(text, { path = false, quiet = path } = {}) {
    return replaceNames(text, (raw, person, cell) => (person ? tokenFor(person, raw, { path, quiet: quiet || cell }) : tokenAs('Item', raw)), { file: path }).replace(LRN, (x) => tokenAs('LRN', x));
  }
  const maskPath = (p) => String(p).split('/').map((s) => maskText(s, { path: true })).join('/');
  /** The names of the folder's files first: the AI sees what each is ("LearnerQX001a_Essay.docx"), not one code. */
  function withFiles(text) {
    if (filesAt !== version) {
      filesAt = version;
      inFiles = [...names].map((name) => [name, maskText(name, { path: true })]).filter(([name, masked]) => masked !== name && maskText(name, { quiet: true }) !== masked).sort((a, b) => b[0].length - a[0].length);
    }
    return inFiles.reduce((s, [name, masked]) => (s.includes(name) ? s.split(name).join(masked) : s), text);
  }
  const oneForm = (masked) => masked.replace(TOKEN, (_, n) => tokenOf(n));
  const plain = (text) => oneForm(maskText(withFiles(text), { quiet: true }));

  /** Each token as write(entry, form, n) has it; a cut one is nobody's, one with a number nobody has is only text. */
  const readTokens = (text, write) => text.replace(TOKENS, (all, n, form) => (n === undefined ? NOBODY.Learner : codes[n] ? write(codes[n], Number(form), n) : all));
  /** What was masked on this PC, turned back. */
  const unmaskText = (text) => readTokens(text, (entry, form) => entry.raw ?? nameOf(root(entry.person), form));

  /** The answer to one request, turned back. mark: its letters; text: what was sent; numbers: those in it. */
  function restore(answer, { mark, text, numbers }, quiet = false) {
    const tell = () => { if (!quiet) lost += 1; };
    // "LearnerQX001, 002 and 003", "Learner 001": perhaps learners, perhaps not.
    for (const [all] of answer.matchAll(new RegExp(`(?:${mark}[\\s_-]*\\d+[a-z]?|\\blearners?)(?:[\\s,;/&–-]+(?:(?:and|at|or|o|to)\\s+)?\\d{3}(?![\\d%]|[.,]\\d))+`, 'gi'))) {
      if (!text.includes(all) && all.match(/(?<![\da-z])\d{3}(?!\d)/gi)?.some((n) => numbers.has(Number(n)))) tell();
    }
    // Our word with other letters ("LearnerXQ001") is a code it wrote wrong.
    const tidy = !numbers.size ? answer : answer.replace(new RegExp(`(Learner|LRN|Item)(?!${mark}\\d)[A-Z]{1,4}\\d+[a-z]?(?![a-z])`, 'g'), (all, kind) => { if (text.includes(all)) return all; tell(); return NOBODY[kind]; });
    return tidy.replace(new RegExp(`(?:(learner|student|pupil|lrn|item)(s?)([\\s_-]*))?${mark}[\\s_-]*(\\d+)((?:(?!learner|lrn|item)[a-z])*)`, 'gi'), (all, word = '', plural, gap, digits, letters, at) => {
      const before = gap && (plural || /^[sp]/i.test(word)) ? word + plural + gap : '';
      const kind = /^lrn/i.test(word) ? 'LRN' : /^item/i.test(word) ? 'Item' : 'Learner';
      const entry = numbers.has(Number(digits)) && codes[Number(digits)];
      // Not sent, or the number of another kind ("ItemQX001" of a learner).
      if (!entry || (word && kind !== kindOf(entry))) { tell(); return before + NOBODY[kind] + (letters.length > 1 ? letters : ''); }
      // One small letter the AI added goes; a plural s, and letters that were sent so, stay.
      const rest = /^[a-rt-z]$/.test(letters) && !(entry.raw && text.includes(all)) ? '' : letters;
      if (entry.raw) return before + entry.raw + rest;
      if (/^@\w/.test(tidy.slice(at + all.length))) tell(); // an address the AI made of a name
      const p = root(entry.person);
      for (const length of [2, 1]) {
        const letter = letters.slice(0, length);
        const form = (p.forms || []).findIndex((_, i) => letterOf(i + 1) === letter.toLowerCase()) + 1;
        // "LearnerQX001aFinal" of a file's name; else the letter stands alone.
        if (form && letter.length === length && (letters.length === length || /^[a-z]+[A-Z]/.test(letters.slice(0, length + 1)))) return before + nameOf(p, form) + letters.slice(length);
      }
      return before + nameOf(p) + rest;
    });
  }

  const masker = {
    get enabled() {
      return enabled;
    },
    /** Codes in the AI's answers that were nobody's, or not sure: the teacher checks those files. */
    get lost() {
      return lost;
    },
    /** Learner names a tool read from a table; new text has them as given here. */
    addNames(list = []) {
      if (!enabled) return;
      for (const raw of list) {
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
          known.forms ||= [];
          Object.assign(person, { code: known.code, forms: known.forms, used: known.used, ...(known.used ? { base: known.base } : {}) });
          known.owner = person;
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
    /** The folder's files, so one named after a learner is known in a text. */
    addPaths(list = []) {
      if (!enabled) return;
      for (const p of list) for (const name of String(p || '').split('/')) names.add(name);
      version += 1;
    },
    /** Learner names read from tables this turn (also used to spot names the AI made up). */
    names: () => [...new Set(codes.flatMap((c) => (c?.person && root(c.person).read ? [root(c.person).name] : [])))],
    /** The text with put(name as written) in the place of every learner's name. */
    replaceNames: (text, put) => replaceNames(text, (raw) => put(raw)),
    mask: (text) => (enabled && typeof text === 'string' ? maskText(withFiles(text)) : text),
    /** Turns masked text (or, deeply, a JSON value) back; an AI's answer is turned back already (guard). */
    unmask: (value) => (enabled ? mapStrings(value, unmaskText) : value),
    /** A path, or a text, as it is compared: each learner the same however written. */
    plainPath: (p) => (enabled ? oneForm(maskPath(p)) : p),
    plain: (text) => (enabled ? plain(text) : text),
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
        if (has && !whole.has(plain(s))) whole.set(plain(s), s);
        return s;
      });
      if (!there.size) return value;
      return mapStrings(value, (s) => (exact.has(s) ? s : whole.get(plain(s)) ?? replaceNames(s, (raw, person, cell) => (!person || cell || there.has(raw) ? raw : spelled.get(codeOf(person)) || raw))));
    },
    /** The AI call with everything it sends masked, and its answer turned back. llm: callDeskLLM's shape. */
    guard(llm) {
      if (!enabled) return llm;
      return async (opts) => {
        const { system, prompt, history, parts, onText } = opts;
        // The teacher's own words first: the reply writes a name as they did.
        const masked = [prompt, system, ...(history || []).map((h) => h.content), ...(parts || []).map((p) => p?.text)].map((s) => masker.mask(s));
        const all = masked.filter((s) => typeof s === 'string').join('\n');
        const mark = markFor(all);
        const numbers = new Set([...all.matchAll(TOKEN)].map((m) => Number(m[1])).filter((n) => codes[n]));
        const write = (s) => (typeof s === 'string' ? readTokens(s, (entry, form, n) => `${kindOf(entry)}${mark}${n.padStart(3, '0')}${letterOf(form)}`) : s);
        const sent = { mark, numbers, text: write(all) };
        const [p, s, ...others] = masked.map(write);
        const about = numbers.size ? [s, aboutCodes(mark)].filter(Boolean).join('\n') : s;
        const back = (s2) => restore(s2, sent);
        const unfinished = new RegExp(`(?:(?:learner|lrn|item)s?[\\s_-]*)?${mark[0]}(?:${mark.slice(1)}[\\s_-]*\\d*[a-z]?)?$`, 'i');
        try {
          return mapStrings(await llm({
            ...opts,
            prompt: p,
            ...(history ? { history: history.map((h, i) => ({ ...h, content: others[i] })) } : {}),
            ...(about ? { system: about } : {}),
            ...(parts ? { parts: parts.map((x, i) => (typeof x?.text === 'string' ? { ...x, text: others[(history || []).length + i] } : x)) } : {}),
            // Word by word: a code that is still coming in is not shown.
            ...(typeof onText === 'function' ? { onText: (full) => onText(restore(full.replace(unfinished, ''), sent, true)) } : {}),
          }), back);
        } catch (err) {
          if (typeof err?.rawText === 'string') err.rawText = back(err.rawText); // an answer that was cut off
          throw err;
        }
      };
    },
  };
  return masker;
}
