/**
 * nameForms.js — finds a learner's name in a text however it is written: any order and case, run together in a
 * file name ("JuanDelaCruz_Essay.docx"), "Ma." or "Maria" or without it, with or without the middle initial and
 * "Jr.", "Delos Reyes" or "de los Reyes", "Juan (JP) Dela Cruz", "Surname: Dela Cruz / First name: Juan".
 * Used by the name masker (privacy.js). A surname or a first name alone is never a match.
 */

const WORD = /\p{L}[\p{L}\p{M}]*/gu;
// "JuanPDelaCruz" → Juan, P, Dela, Cruz.
const HUMP = /(?<=\p{Ll}\p{M}?)(?=\p{Lu})|(?<=\p{Lu}\p{M}?)(?=\p{Lu}\p{M}?\p{Ll})/u;
// The marks that may stand between the words of one name ("Juan P. Dela_Cruz", "Dela Cruz | Juan").
const GAP = /^[\s.,'’`_|;\-–]{0,6}$/;
const ESCAPED = /\\[nrt]/g; // a line break inside JSON text: "\\nJuan"
const NICKNAME = /^\s*(?:\([^()\n]{1,20}\)|"[^"\n]{1,20}"|“[^”\n]{1,20}”)[\s,]*/;
const FIRST_LABEL = /^[\s,;/|]*(?:middle\s*(?:names?|initial)\s*[:|\n][^\n|:;/]{0,24}[\s,;/|]+)?(?:first|given)\s*names?\s*[:|\n]\s*/i;
const LAST_LABEL = /^[\s,;/|]*(?:middle\s*(?:names?|initial)\s*[:|\n][^\n|:;/]{0,24}[\s,;/|]+)?(?:last\s*names?|surnames?|family\s*names?|apelyido)\s*[:|\n]\s*/i;
// Text that was cut short right here ("… (truncated)"): the name before it may be cut too.
const CUT = /^[\s,]*\(?…/;
const FILE = /\.(?:docx?|xlsx?|xlsm|pptx?|pdf|jpe?g|png|heic|txt|csv|rtf)\b/i;
const JOINED_MIN = 10; // "juandelacruz" in a sentence; a shorter one ("leading") only in a file's name

export const SUFFIX = new Set(['jr', 'sr', 'ii', 'iii', 'iv']);
const PARTICLE = new Set(['de', 'del', 'dela', 'delos', 'delas', 'la', 'las', 'los', 'san', 'santa', 'sta', 'sto', 'santo', 'van', 'von']);
const MARIA = new Set(['ma', 'maria']);
// Words after a name that only look like its middle name ("Dela Cruz, Juan Passed").
const REMARK = /^(?:pass|prom|pres|poor|perf|pend|part|male|fem|fail|grade|section|abs|late|need|math|sci|eng|fil|week|good|very|incom|comp|drop|trans|term|total|score|average|lrn)/;

export const fold = (w) => (/^[A-Za-z]*$/.test(w) ? w : w.normalize('NFD').replace(/\p{M}/gu, '')).toLowerCase();
export const wordsOf = (s) => (String(s).match(WORD) || []).map(fold);
const isInitial = (w) => /^\p{L}\p{M}?\.?$/u.test(w);
const suffixOf = (w) => { const s = fold(w.replace(/\./g, '')); return SUFFIX.has(s) ? s : ''; };

/**
 * The ways one name is written: [{ first, then, lastFirst, mid, suffix, loose }], first and then: the joined letters of
 * the surname or the given names. loose: how much of the name it leaves out (3: only the first of two given names).
 */
const forms = new Map(); // name → its forms: the same class lists every turn
export function formsOf(name) {
  if (!forms.has(name)) {
    if (forms.size > 6000) forms.clear();
    forms.set(name, readForms(name));
  }
  return forms.get(name);
}
function readForms(name) {
  const said = String(name).replace(/^\s*\d{1,3}\s*[.)-]\s*/, '');
  const words = said.split(/[\s,]+/).filter((w) => /\p{L}/u.test(w));
  const suffix = words.slice(1).map(suffixOf).find(Boolean) || '';
  const parts = (s) => s.split(/[\s,]+/).filter((w) => /\p{L}/u.test(w) && !suffixOf(w));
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
    if (mid < 0 && at !== 1 && lastFirst > 0) splits.push([all.slice(0, lastFirst), all.slice(lastFirst)]); // DELA CRUZ JUAN P.
  }
  const out = [];
  for (const [last, given] of splits) {
    const own = given.length > 1 && isInitial(given[given.length - 1]) ? given.slice(0, -1) : given;
    const L = last.flatMap(wordsOf);
    const G = own.flatMap(wordsOf);
    if (!L.length || !G.length) continue;
    const mid = own.length < given.length ? given.slice(-1).flatMap(wordsOf) : [];
    const surname = L.join('');
    const surnames = /^st[ao]$/.test(L[0]) && L[1] ? [surname, `san${surname.slice(1)}`] : /^sant[ao]$/.test(L[0]) && L[1] ? [surname, `s${surname.slice(3)}`] : [surname];
    const add = (g, rest, loose) => surnames.forEach((l) => out.push({ first: l, then: g, lastFirst: true, mid: rest, suffix, loose }, { first: g, then: l, lastFirst: false, mid: rest, suffix, loose }));
    const rest = MARIA.has(G[0]) ? G.slice(1) : G;
    const firsts = MARIA.has(G[0]) ? (rest.length ? [`maria${rest.join('')}`, `ma${rest.join('')}`, rest.join('')] : ['maria', 'ma']) : [G.join('')];
    firsts.forEach((g) => add(g, mid, 0));
    if (rest.length > 1) add(rest[0], [...rest.slice(1), ...mid], 3); // only the first of several given names
    if (rest.length && MARIA.has(G[0])) MARIA.forEach((m) => add(m, [...rest, ...mid], 3));
  }
  if (!out.length && all.length === 1 && all[0].length >= 3) out.push({ first: wordsOf(all[0]).join(''), then: '', mid: [], suffix: '', loose: 0 });
  return out;
}

/** A link's "Juan%20Dela%20Cruz" or "Pe%C3%B1a+Ana" as it reads, with where each letter is in the text. */
function decoded(text) {
  let out = '';
  const at = [];
  let from = 0;
  const add = (s, i, step) => { for (let k = 0; k < s.length; k += 1) at.push(i + (step ? k : 0)); out += s; };
  for (const m of text.matchAll(/(?:%[0-9a-f]{2})+|(?<=\S)\+(?=\S)/gi)) {
    let said = ' ';
    try { if (m[0] !== '+') said = decodeURIComponent(m[0]); } catch { continue; }
    add(text.slice(from, m.index), from, true);
    add(said, m.index, false);
    from = m.index + m[0].length;
  }
  add(text.slice(from), from, true);
  return { out, at: [...at, text.length] };
}

/** The words of a text, "JuanDelaCruz" as three. → [{ word, at, end }] */
function tokensOf(text) {
  const out = [];
  for (const m of text.matchAll(WORD)) {
    const skip = text[m.index - 1] === '\\' && /^[nrt]./.test(m[0]) ? 1 : 0;
    let at = m.index + skip;
    const word = m[0].slice(skip);
    for (const piece of /.\p{Lu}/u.test(word) ? word.split(HUMP) : [word]) {
      out.push({ word: fold(piece), at, end: at + piece.length });
      at += piece.length;
    }
  }
  return out;
}

/** One form of a name from word i on. → { end (char), next (word index), loose, cut } or null */
function matchAt(text, words, i, form, file) {
  let j = i; // the word, and how many of its letters are taken
  let o = 0;
  let free = i; // a word whose gap needs no look (after a nickname or a label)
  let cut = false;
  const gapOk = (k) => k === free || (words[k].near ??= words[k].at === words[k - 1].end || (words[k].at - words[k - 1].end < 13 && GAP.test(text.slice(words[k - 1].end, words[k].at).replace(ESCAPED, ' '))));
  const eat = (want) => {
    let need = want;
    while (need) {
      const w = words[j];
      if (!w) return false;
      const rest = o ? w.word.slice(o) : w.word;
      if (rest.length > need.length) {
        if (!rest.startsWith(need) || (!o && !gapOk(j))) return false;
        o += need.length;
        return true;
      }
      if (!need.startsWith(rest) || (!o && !gapOk(j))) return false;
      need = need.slice(rest.length);
      j += 1;
      o = 0;
      if (need && want === form.then && CUT.test(text.slice(w.end, w.end + 8))) { cut = true; return true; }
    }
    return true;
  };
  const done = (loose) => {
    if (o) return null;
    let end = words[j - 1].end;
    // The "." of an initial or of "Jr." goes with it.
    if (text[end] === '.' && form.then && (words[j - 1].word.length === 1 || SUFFIX.has(words[j - 1].word)) && !FILE.test(text.slice(end, end + 6))) end += 1;
    return { end, next: j, loose };
  };
  if (!eat(form.first)) return null;
  if (!form.then) return done(0);
  if (!o && CUT.test(text.slice(words[j - 1].end, words[j - 1].end + 8)) && j - i >= 2) return done(form.loose + 1);
  let { loose } = form;
  let suffix = '';
  const takeSuffix = () => { if (!o && words[j] && SUFFIX.has(words[j].word) && gapOk(j)) { suffix = words[j].word; j += 1; } };
  const jump = (re) => {
    if (o) return;
    // Looked for once at each word, for all the names that may start there.
    const seen = (words[j - 1].jumps ||= new Map());
    if (!seen.has(re)) {
      const from = words[j - 1].end;
      const m = text.slice(from, from + 100).replace(ESCAPED, ' \n').match(re);
      let k = m ? j : 0;
      while (k && words[k]?.at < from + m[0].length) k += 1;
      seen.set(re, k && words[k]?.at === from + m[0].length ? k : 0);
    }
    if (seen.get(re)) { j = seen.get(re); free = j; }
  };
  if (!form.lastFirst) jump(NICKNAME);
  takeSuffix();
  jump(form.lastFirst ? FIRST_LABEL : LAST_LABEL);
  const { mid } = form;
  let saidMid = false;
  if (o) {
    // Run together, all in small letters or capitals.
    const whole = form.first.length + form.then.length;
    if (whole < JOINED_MIN && !(whole >= 6 && (file || text[words[i].at - 1] === '@' || /\.(?:docx?|xlsx?|xlsm|pptx?|pdf|jpe?g|png|heic|txt|csv|rtf)\b|^\d|@/i.test(text.slice(words[j].end).match(/^[^\s"'|,;:/\\]*/)[0])))) return null;
    if (!eat(form.then)) return null;
  } else {
    const at = [j, free];
    // "De Guzman, Ma. Theresa" of a learner whose record has no "Ma.".
    if (form.lastFirst && words[j] && MARIA.has(words[j].word) && !MARIA.has(form.then) && gapOk(j) && !form.then.startsWith(words[j].word)) { j += 1; at[0] = j; loose += 1; }
    if (!eat(form.then)) {
      if (form.lastFirst) return null;
      [j, free] = at;
      o = 0;
      // The middle name, its initial, or a middle surname of up to three words ("Juan de la Paz Reyes").
      const w = words[j];
      if (!w || !gapOk(j)) return null;
      const one = w.word.length === 1;
      if (mid.length ? !mid.some((m) => m[0] === w.word[0]) : !one) return null;
      if (!mid.includes(w.word)) loose += 1; // a guess: the one whose middle name this is wins
      saidMid = true;
      let ok = false;
      for (let n = 1; n <= (one ? 1 : 3) && !ok; n += 1) {
        j = at[0] + n;
        o = 0;
        if (n > 1 && words[j - 1] && !gapOk(j - 1)) return null;
        ok = eat(form.then);
      }
      if (!ok) return null;
    }
  }
  if (cut) return done(loose + 1);
  if (o) return null;
  if (form.lastFirst) {
    jump(NICKNAME);
    const w = words[j];
    const gap = w ? text.slice(words[j - 1].end, w.at) : '';
    // After the name: its initial ("Dela Cruz, Juan P."), or the middle name written out.
    if (w && (/^[\s.,_-]+$/.test(gap) || j === free || !gap) && /^\p{Lu}/u.test(text.slice(w.at, w.end))) {
      const initial = mid.some((m) => m[0] === w.word[0]);
      const one = w.word.length === 1;
      if (one ? initial || (!mid.length && text[w.end] === '.') : mid.includes(w.word) || (gap === ' ' && mid.length === 1 && mid[0].length === 1 && initial && !REMARK.test(w.word))) {
        if (!mid.includes(w.word)) loose += 1;
        saidMid = true;
        j += 1;
      }
    }
  }
  takeSuffix();
  if (suffix !== form.suffix) loose += suffix ? 1 : 0.25;
  if (mid.length && !saidMid && form.loose < 3) loose += 0.25;
  return done(loose);
}

/** An index of people by their names. add(person, name); find(text, { file }) → [{ at, end, person, loose, words, others }] */
export function nameIndex() {
  const byStart = new Map(); // the first six letters (or all, of a shorter one) → [{ form, person }]
  return {
    get size() { return byStart.size; },
    add(person, name) {
      for (const form of formsOf(name)) {
        const k = form.first.slice(0, 6);
        if (!byStart.has(k)) byStart.set(k, []);
        byStart.get(k).push({ form, person });
      }
    },
    /** Left to right, the longest first. others: the other people the same words fit just as little (loose > 0). file: the text is a path. */
    find(text, { file = false } = {}) {
      if (/%[0-9a-f]{2}|\S\+\S/i.test(text)) {
        const d = decoded(text);
        if (d.out !== text) return this.find(d.out, { file }).map((h) => ({ ...h, at: d.at[h.at], end: d.at[h.end] }));
      }
      const words = tokensOf(text);
      const cutText = text.includes('…');
      const out = [];
      for (let i = 0; i < words.length; i += 1) {
        let start = words[i].word;
        for (let k = i + 1; start.length < 6 && k < words.length && k < i + 6; k += 1) start += words[k].word;
        let best = null;
        let others = [];
        let near = ''; // the letters that follow: a name whose other half is not in them is not here (unless it was cut short)
        const isNear = (then) => { near ||= words.slice(i, i + 24).map((w) => w.word).join(''); return near.includes(then.slice(0, 3)) || cutText; };
        for (let n = Math.min(6, start.length); n > 0; n -= 1) {
          for (const { form, person } of byStart.get(start.slice(0, n)) || []) {
            if (!isNear(form.then)) continue;
            const m = matchAt(text, words, i, form, file);
            if (!m || (best && m.end < best.end)) continue;
            if (!best || m.end > best.end) { others = []; best = { ...m, person }; continue; }
            if (person === best.person) { if (m.loose < best.loose) best = { ...m, person }; continue; }
            const [win, lose] = m.loose < best.loose ? [{ ...m, person }, best] : [best, { ...m, person }];
            best = win;
            others.push(lose.person);
          }
        }
        if (!best) continue;
        out.push({ at: words[i].at, end: best.end, person: best.person, loose: best.loose, words: best.next - i, others: best.loose > 0 ? others.filter((p) => p !== best.person) : [] });
        i = best.next - 1;
      }
      return out;
    },
  };
}
