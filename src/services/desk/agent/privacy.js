/**
 * privacy.js — learner name masking (RA 10173, Data Privacy Act of 2012).
 *
 * Before any text leaves the teacher's PC for the AI, the learners' names KaTuro knows are replaced
 * with codes ("Learner 03") and 12-digit LRNs with "[LRN 01]"; the AI's reply is turned back here, so the
 * files still carry the real names. guard(llm) is the one way out: every AI call of a turn goes through it
 * (system text, history, prompt and text parts; also file names and paths).
 *
 * Names come from the class records (knownLearners.js) and from the tables the tools read (addNames).
 * A name is found in any order and case ("Dela Cruz, Juan P.", "Juan Dela Cruz"); a surname or a first name
 * alone is ordinary text ("Santos", "Grade 7 Rizal") and is sent as it is, like a name KaTuro has never seen.
 */

// A letter word; the marks that may stand between the words of one name ("Juan P. Dela_Cruz", "Dela Cruz | Juan").
const WORD = /\p{L}[\p{L}\p{M}]*/gu;
const GAP = /^[\s.,'’`_|;\-–]{1,6}$/;
const ESCAPED = /\\[nrt]/g; // a line break inside JSON text: "\\nJuan"
// Text that was cut short right here ("… (truncated)"): the name before it may be cut too.
const CUT = /^[\s,]*\(?…/;
const SUFFIX = new Set(['jr', 'sr', 'ii', 'iii', 'iv']);
const PARTICLE = new Set(['de', 'del', 'dela', 'delos', 'delas', 'la', 'las', 'los', 'san', 'santa', 'sta', 'sto', 'santo', 'van', 'von']);
// Words after a name that only look like its middle name ("Dela Cruz, Juan Passed").
const REMARK = /^(?:pass|prom|pres|poor|perf|pend|part|male|fem|fail|grade|section|abs|late|need|math|sci|eng|fil|week|good|very|incom|comp|drop|trans|term|total|score|average)/;
const SENTENCE = /^(\p{Lu}\S*\s+.*?\p{L}\.?)\s+(?!(?:de|del|dela|delos|delas|la|las|los|ng|y|van|von)\s)\p{Ll}{2,}\s+\S.*$/u;
const LRN = /(?<!\d)(?<!\d[.,])(?:\d{12}|[1-5]\d{5}[ -]\d{6}|[1-5]\d{3}[ -]\d{4}[ -]\d{4})(?!\d)/g;
const CODE = /(Learner|LEARNER)[\s_]+(\d{2,})/g;

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const fold = (w) => (/^[A-Za-z]*$/.test(w) ? w : w.normalize('NFD').replace(/\p{M}/gu, '')).toLowerCase();
const wordsOf = (s) => (String(s).match(WORD) || []).map(fold);
const keyOf = (name) => wordsOf(name).join(' ');
const isInitial = (w) => /^\p{L}\p{M}?\.?$/u.test(w);

/**
 * The orders one name is written in: [{ words, mid, loose }]. A null word is the place of the middle name, which
 * may be left out or be an initial; loose: only the first of several given names.
 */
const orders = new Map(); // name → its orders: the same class lists every turn
function ordersOf(name) {
  if (!orders.has(name)) {
    if (orders.size > 5000) orders.clear();
    orders.set(name, readOrders(name));
  }
  return orders.get(name);
}
function readOrders(name) {
  const said = String(name).replace(/^\s*\d{1,3}\s*[.)-]\s*/, '');
  const parts = (s) => s.split(/[\s,]+/).filter((w) => /\p{L}/u.test(w) && !SUFFIX.has(fold(w.replace(/\./g, ''))));
  const comma = said.indexOf(',');
  const all = parts(said);
  const splits = []; // [surname words, given words]
  if (comma > 0 && parts(said.slice(comma)).length) splits.push([parts(said.slice(0, comma)), parts(said.slice(comma))]);
  else if (all.length > 1) {
    const mid = all.findIndex((w, i) => i > 0 && i < all.length - 1 && isInitial(w));
    const at = all.findIndex((w, i) => i > 0 && PARTICLE.has(fold(w)));
    const lastFirst = all.findIndex((w, i) => i >= 1 && !PARTICLE.has(fold(all[i - 1])));
    if (mid > 0) splits.push([all.slice(mid + 1), all.slice(0, mid + 1)]); // Juan P. Dela Cruz
    else if (!PARTICLE.has(fold(all[0])) && !isInitial(all[all.length - 1])) splits.push(at > 0 ? [all.slice(at), all.slice(0, at)] : [all.slice(-1), all.slice(0, -1)]); // Juan Dela Cruz
    if (mid < 0 && at !== 1) splits.push([all.slice(0, lastFirst), all.slice(lastFirst)]); // DELA CRUZ JUAN P.
  }
  const flat = (list) => list.flatMap(wordsOf);
  const out = [];
  for (const [last, given] of splits) {
    const own = given.length > 1 && isInitial(given[given.length - 1]) ? given.slice(0, -1) : given;
    const L = flat(last);
    const G = flat(own);
    if (!L.length || !G.length) continue;
    const mid = own.length < given.length ? flat(given.slice(-1)) : [];
    out.push({ words: [...L, ...G, null], mid, loose: 0 }, { words: [...G, null, ...L], mid, loose: 0 });
    if (own.length > 1) {
      const first = flat(own.slice(0, 1));
      const rest = [...flat(own.slice(1)), ...mid];
      out.push({ words: [...first, null, ...L], mid: rest, loose: 3 }, { words: [...L, ...first, null], mid: rest, loose: 3 });
    }
  }
  if (!out.length && all.length === 1 && all[0].length >= 3) out.push({ words: flat(all), mid: [], loose: 0 });
  return out;
}

/** Where a name in this order ends in the text, from word i. → { end (word index), loose, cut } or null */
function matchAt(text, words, i, order) {
  const gap = (k) => text.slice(words[k - 1].end, words[k].at).replace(ESCAPED, ' ');
  const { mid } = order;
  let j = i;
  let loose = order.loose;
  for (let k = 0; k < order.words.length; k += 1) {
    const want = order.words[k];
    if (j > i && CUT.test(text.slice(words[j - 1].end, words[j - 1].end + 8)) && j - i >= 2) return { end: j, loose };
    if (want === null) {
      const w = words[j];
      if (!w || j === i || !GAP.test(gap(j))) continue;
      const one = [...w.word].length === 1;
      const last = k === order.words.length - 1;
      const initialOfMid = mid.some((m) => m[0] === w.word[0]);
      if (last) {
        // After the name: its initial ("Dela Cruz, Juan P."), or the middle name written out.
        const raw = text.slice(w.at, w.end);
        if (!/^[\s.,]+$/.test(gap(j)) || !/^\p{Lu}/u.test(raw)) continue;
        if (one ? initialOfMid || (!mid.length && text[w.end] === '.') : mid.includes(w.word) || (gap(j) === ' ' && mid.length === 1 && mid[0].length === 1 && initialOfMid && !REMARK.test(w.word))) {
          if (!mid.includes(w.word)) loose += 1;
          j += 1;
        }
      } else if (w.word !== order.words[k + 1] && (mid.length ? initialOfMid : one)) {
        if (!mid.includes(w.word)) loose += 1; // a guess: the one whose middle name this is wins
        j += 1;
      }
      continue;
    }
    if (j > i && words[j] && words[j].word !== want && SUFFIX.has(words[j].word) && GAP.test(gap(j))) j += 1; // "Dela Cruz Jr., Juan"
    const w = words[j];
    if (!w || (w.word !== want && !want.startsWith(w.word)) || (j > i && !GAP.test(gap(j)))) return null;
    if (w.word !== want) return j > i && want.startsWith(w.word) && CUT.test(text.slice(w.end, w.end + 8)) ? { end: j + 1, loose } : null;
    j += 1;
  }
  if (words[j] && SUFFIX.has(words[j].word) && /^[\s.,]+$/.test(gap(j)) && order.words.length > 1) j += 1;
  return { end: j, loose };
}

// "Juan Dela Cruz" before "DELA CRUZ, JUAN" before "juan dela cruz": the spelling a reply is turned back to.
const spellingRank = (s) => (s === s.toLowerCase() ? 0 : s === s.toUpperCase() ? 1 : 2);
const titled = (s) => (spellingRank(s) ? s : s.replace(/(?<![\p{L}\p{M}'’])\p{L}/gu, (c) => c.toUpperCase()));

const isFile = (s) => /\/|\.[a-z0-9]{2,5}$/i.test(s); // a path or a file name; a bare folder name is only a name

/** Every string in a value, deeply (keys too). */
const mapStrings = (v, fn) => {
  if (typeof v === 'string') return fn(v);
  if (Array.isArray(v)) return v.map((x) => mapStrings(x, fn));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [fn(k), mapStrings(x, fn)]));
  return v;
};

export function createNameMasker({ enabled = true } = {}) {
  const byFirst = new Map(); // a name's first word → [{ order, person }]
  const byKey = new Map(); // the words of a name → person
  const byCode = new Map(); // number → person
  const lrns = new Map(); // LRN as written → its code
  const byLrn = new Map(); // number → LRN as written
  const literal = new Set(); // "Learner 12" already in a file: that number is not given to anyone
  const paths = new Set(); // the folder's file paths, folders and file names
  const aliases = new Map(); // masked path → real path
  const realAlias = new Map(); // real path → masked path, where the mask alone is not enough (two files, one mask)
  let pathsAt = -1;
  let version = 0;
  let batch = 0;
  let next = 0;

  const numberFor = (person) => {
    if (person.code) return person.code;
    do next += 1; while (literal.has(next));
    person.code = next;
    byCode.set(next, person);
    return next;
  };
  const codeOf = (person) => `Learner ${String(numberFor(person)).padStart(2, '0')}`;

  function index(person, name) {
    byKey.set(keyOf(name), person);
    for (const order of ordersOf(name)) {
      const first = order.words[0];
      if (!byFirst.has(first)) byFirst.set(first, []);
      byFirst.get(first).push({ order, person });
    }
  }

  /** The names in a text: [{ at, end, person, loose }], left to right, the longest first. */
  function find(text) {
    const words = [...text.matchAll(WORD)].map((m) => {
      const skip = text[m.index - 1] === '\\' && /^[nrt]./.test(m[0]) ? 1 : 0;
      return { word: fold(m[0].slice(skip)), at: m.index + skip, end: m.index + m[0].length };
    });
    const out = [];
    for (let i = 0; i < words.length; i += 1) {
      let best = null;
      for (const { order, person } of byFirst.get(words[i].word) || []) {
        const m = matchAt(text, words, i, order);
        if (!m) continue;
        const better = !best || m.end - best.end || best.loose - m.loose || Number(person.read) - Number(best.person.read);
        if (better === true || better > 0) best = { ...m, person };
      }
      if (!best) continue;
      let end = words[best.end - 1].end;
      // The "." of an initial or of "Jr." goes with it.
      if (text[end] === '.' && best.end - i > 1 && (words[best.end - 1].word.length === 1 || SUFFIX.has(words[best.end - 1].word))) end += 1;
      out.push({ at: words[i].at, end, person: best.person, loose: best.loose, words: best.end - i });
      i = best.end - 1;
    }
    return out;
  }

  /** Who a whole name is, when it is another way to write a known one. */
  function samePerson(name) {
    const [hit, more] = find(name);
    return hit && !more && hit.loose < 3 && hit.words === wordsOf(name).length ? hit : null;
  }

  function replaceNames(text, put) {
    if (!enabled || !byFirst.size || typeof text !== 'string') return text;
    let out = '';
    let from = 0;
    for (const hit of find(text)) {
      const raw = text.slice(hit.at, hit.end);
      // Cells and lines stay apart: "Dela Cruz | Juan | 88" → "Learner 03 |  | 88".
      const marks = raw.replace(/[^|\n\t]+/g, (x) => (/\S/.test(x) ? '' : x));
      out += text.slice(from, hit.at) + put(raw, hit.person) + (/[|\n\t]/.test(marks) ? ` ${marks} ` : '');
      from = hit.end;
    }
    return from ? out + text.slice(from) : text;
  }

  function maskText(text, { spelling = true } = {}) {
    for (const m of text.matchAll(CODE)) if (!byCode.has(Number(m[2]))) literal.add(Number(m[2]));
    let out = replaceNames(text, (raw, person) => {
      // How it is written, for the reply (a file name's "Juan_Dela_Cruz" and a table's cells do not count).
      const said = clean(raw);
      if (spelling && !person.read && !/[_|]/.test(said) && !/-.*-/.test(said) && (!person.said || spellingRank(said) > spellingRank(person.said))) person.said = said;
      return codeOf(person);
    });
    out = out.replace(LRN, (x) => {
      if (!lrns.has(x)) {
        lrns.set(x, `[LRN ${String(lrns.size + 1).padStart(2, '0')}]`);
        byLrn.set(lrns.size, x);
      }
      return lrns.get(x);
    });
    return out;
  }

  /** The masked name of every path that has a learner in it, so the real one is found again. */
  function readPaths() {
    if (pathsAt === version) return;
    pathsAt = version;
    for (const real of paths) {
      let masked = maskText(real, { spelling: false });
      if (masked === real) continue;
      for (let n = 2; aliases.has(masked) && aliases.get(masked) !== real; n += 1) {
        masked = maskText(real, { spelling: false }).replace(/(\.[^./]+)?$/, (ext) => ` (${n})${ext}`);
        realAlias.set(real, masked);
      }
      aliases.set(masked, real);
    }
  }
  const byLength = (map) => [...map].sort((a, b) => b[0].length - a[0].length);

  const masker = {
    get enabled() {
      return enabled;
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
        const known = there || samePerson(name)?.person;
        const person = { name, read: true };
        if (known && !known.read && !known.owner) {
          known.owner = person;
          person.code = known.code = numberFor(known);
          byCode.set(person.code, person);
        }
        index(person, name);
        numberFor(person);
        version += 1;
      }
    },
    /** Every learner of the teacher's records: a code only when the name is met, turned back as it was written. One word alone is not a name here. */
    addKnown(names = []) {
      if (!enabled) return;
      batch += 1;
      for (const raw of names) {
        const name = clean(raw);
        const key = keyOf(name);
        if (!key.includes(' ') || byKey.has(key)) continue;
        const same = samePerson(name);
        const person = same && same.person.batch !== batch ? same.person : { name, read: false, batch };
        index(person, name);
        version += 1;
      }
    },
    /** The folder's files: a path with a learner's name in it is masked too, and the real path found again. */
    addPaths(list = []) {
      if (!enabled) return;
      for (const p of list) {
        const parts = String(p || '').split('/');
        for (let i = 1; i <= parts.length; i += 1) paths.add(parts.slice(0, i).join('/'));
        paths.add(parts[parts.length - 1]);
      }
      version += 1;
    },
    /** Learner names read from tables this turn (also used to spot names the AI made up). */
    names() {
      return [...new Set([...byCode.values()].filter((p) => p.read).map((p) => p.name))];
    },
    /** The text with put(name as written) in the place of every learner's name. */
    replaceNames: (text, put) => replaceNames(text, (raw) => put(raw)),
    mask(text) {
      if (!enabled || typeof text !== 'string') return text;
      readPaths();
      let out = text;
      for (const [real, masked] of byLength(realAlias).filter(([r]) => isFile(r))) out = out.split(real).join(masked);
      return maskText(out);
    },
    /** Restores real names, LRNs and paths in a string or (deeply) in a JSON value. */
    unmask(value) {
      if (!enabled || !(byCode.size || lrns.size)) return value;
      let files = null;
      return mapStrings(value, (s) => {
        if (!/learner[\s_]+\d{2}|\[\s*LRN/i.test(s)) return s;
        // Whole file names and paths first; a name with no folder and no ending is only a name.
        files ||= byLength(aliases).filter(([m]) => isFile(m));
        let out = s;
        for (const [masked, real] of files) if (out.includes(masked)) out = out.split(masked).join(real);
        return out
          .replace(CODE, (m, _, n) => { const p = byCode.get(Number(n)); return p ? (p.read ? p.name : titled(p.said || p.name)) : m; })
          .replace(/\[\s*LRN\s+(\d{2,})\s*\]/gi, (m, n) => byLrn.get(Number(n)) || m);
      });
    },
    /** True when two texts are the same but for how their learners are written. */
    same: (a, b) => masker.mask(clean(a)).toLowerCase() === masker.mask(clean(b)).toLowerCase(),
    /**
     * A reply (unmasked) with each learner written as in the teacher's own text: a string that is the same as one of
     * `source` is that one; else a name takes the spelling it has there.
     */
    respell(value, source) {
      if (!enabled || !byFirst.size) return value;
      const own = [];
      mapStrings(source, (s) => { own.push(s); return s; });
      const whole = new Map();
      const spelled = new Map();
      for (const s of own) {
        let has = false;
        replaceNames(s, (raw, person) => { has = true; const k = codeOf(person); if (!spelled.has(k)) spelled.set(k, raw); return raw; });
        if (has) whole.set(maskText(s, { spelling: false }), s);
      }
      if (!spelled.size) return value;
      return mapStrings(value, (s) => whole.get(maskText(s, { spelling: false })) ?? replaceNames(s, (raw, person) => spelled.get(codeOf(person)) || raw));
    },
    /** The AI call with everything it sends masked, and its answer turned back. llm: callDeskLLM's shape. */
    guard(llm) {
      if (!enabled) return llm;
      return async (opts) => {
        const m = masker.mask;
        const { system, prompt, history, parts, onText } = opts;
        // The teacher's own words first: the reply writes a name as they did.
        const said = { prompt: m(prompt), history: history?.map((h) => ({ ...h, content: m(h.content) })) };
        return masker.unmask(await llm({
          ...opts,
          ...(history ? { history: said.history } : {}),
          prompt: said.prompt,
          ...(system ? { system: m(system) } : {}),
          ...(parts ? { parts: parts.map((p) => (typeof p?.text === 'string' ? { ...p, text: m(p.text) } : p)) } : {}),
          ...(typeof onText === 'function' ? { onText: (full) => onText(masker.unmask(full)) } : {}),
        }));
      };
    },
  };
  return masker;
}
