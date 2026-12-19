/**
 * requestWeeks.js: the weeks a teacher's request names ("a test covering weeks 1 to 4, 20 items"), read once from left
 * to right. The words become tokens; after a week word the reader takes numbers, range words and joiners, and stops at
 * the first token that does not fit. The same reading says the terms of the weeks, and whether a number was left out
 * that may be a week ("week 3 and 5 essay"): then the request is not sure, and the teacher is told what was used.
 * Every wording it must read is in requestWeeks.test.js. (learningAreas.weeksIn reads a guide's own words.) Pure.
 */
import { periodsIn } from './learningAreas.js';

const LAST_WEEK = 14; // no term has more
const ORDINALS = ['first|una|unang', 'second|ikalawa|ikalawang|pangalawa|pangalawang', 'third|ikatlo|ikatlong|pangatlo|pangatlong', 'fourth|ikaapat|ika-apat|pang-apat', 'fifth|ikalima|ikalimang|panlima|panlimang', 'sixth|ikaanim|ika-anim', 'seventh|ikapito|ikapitong', 'eighth|ikawalo|ikawalong', 'ninth|ikasiyam', 'tenth|ikasampu|ikasampung'];
const NUMBERS = ['one|isa', 'two|dalawa', 'three|tatlo', 'four|apat', 'five|lima', 'six|anim', 'seven|pito', 'eight|walo', 'nine|siyam', 'ten|sampu'];
const wordMap = (lists) => new Map(lists.flatMap((x, i) => x.split('|').map((w) => [w, i + 1])));
const ORDINAL = wordMap(ORDINALS);
const NUMBER = wordMap(NUMBERS);
const COUNT_ONLY = new Map([['dalawang', 2], ['tatlong', 3], ['limang', 5], ['pitong', 7], ['walong', 8], ['sampung', 10]]); // "unang dalawang linggo"
const setOf = (s) => new Set(s.split(' '));

// What comes right after a number: something counted, a kind of item or work, or words that go on with the sentence.
const COUNTED = '(?:items?|questions?|tanong|aytems?|points?|pts|puntos|marks?|minut\\w*|mins?|hours?|oras|sessions?|days?|araw|meetings?|copies|copy|kopya|learners?|students?|pupils?|mag-aaral|pages?|pahina|(?<!multiple )choices?|versions?|percent|[ap]\\.?m)\\b';
const IS_COUNTED = new RegExp(`^(?:[.:]\\d|\\s*%|\\s?-?\\s?(?:na )?${COUNTED})`);
const COUNTED_SOON = new RegExp(`^(?: [a-z-]+){1,3} ${COUNTED}`); // "5 bonus items", "5 multiple choice questions"
const ITEMS = setOf('mc mcq mcqs multiple true tama t tf matching identification enumeration essay essays blank blanks part parts short topics slides quizzes tests exams activities worksheets sheets groups sections classes problems');
const GOES_ON = setOf('for of in on with to covering from about worth only lang lamang please pls po para sa ng ang using by is are as be quiz test exam summative formative long unit periodical quarterly review reviewer assessment activity gawain worksheet lesson lessons plan plans slide powerpoint ppt presentation group bubble competencies competency performance combined science math mathematics maths english filipino ap araling esp tle mapeh');

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|enero|pebrero|marso|abril|mayo|hunyo|hulyo|agosto|setyembre|oktubre|nobyembre|disyembre)\\b';
const DAYS = '\\d{1,2}(?: ?(?:-|–|to|hanggang) ?\\d{1,2})?';
const LEX = [
  ['skip', new RegExp(`${MONTH} \\d{1,2}(?: ?(?:-|–|to|hanggang) ?(?:${MONTH} )?\\d{1,2})?\\b(?:,? 20\\d\\d)?`, 'y')], // "June 29 to July 3"
  ['date', new RegExp(`${DAYS} ${MONTH}(?! \\d{1,2}\\b)(?!(?<=may) [a-z])`, 'y')], // "13-17 July"
  ['term', /(?:(?:terms?|termino|quarters?|markahan|grading) ?[1-4](?!\d)|[qt] ?[1-4](?=w ?\d|[^a-z\d]|$)|(?:[1-4](?:st|nd|rd|th)|first|second|third|fourth|unang|ikalawang|ikatlong|ika-?apat na) (?:term|quarter|markahan|grading)\b)/y],
  ['week', /(?:mga linggo(?:ng)?|weeks|wks\.?)(?![a-z])/y, 'many'],
  ['week', /(?:week|wk\.?|linggo(?:ng)?)(?![a-z])|w(?= ?\d)/y],
  ['not', /(?:except(?: for)?|excluding|without|but not|not including|skip(?:ping)?|maliban(?: sa)?|puwera|hindi kasama(?: ang)?)\b/y],
  ['to', /(?:up to|to|through|thru|until|till|hanggang(?: sa)?)(?![a-z])|[-–—]/y],
  ['and', /(?:, ?)?(?:(?:and|plus|at|pati)(?![a-z])|[&+])|(?<! )\//y],
  ['comma', /[,/]/y],
  ['nth', /(\d{1,2})(?:st|nd|rd|th)\b|ika-? ?(\d{1,2})(?:ng)?\b/y],
  ['num', /\d+/y],
  ['word', /[a-zñ]+(?:-[a-zñ]+)*/y],
];
const SMALL = setOf('the ang mga po na');

/** The request as tokens { k, n?, w, at, end, many? }; "ika-1 hanggang ika-4 na linggo" and "the first 3 weeks" as "weeks 1 to 4". */
function tokensOf(t) {
  const out = [];
  for (let at = 0; at < t.length;) {
    if (t[at] === ' ') { at += 1; continue; }
    let hit = null;
    for (const [k, re, many] of LEX) {
      re.lastIndex = at;
      const m = re.exec(t);
      if (m) { hit = { k, w: m[0], at, end: re.lastIndex, n: Number(m[1] || m[2] || (k === 'num' && m[0])) || 0, many: Boolean(many) }; break; }
    }
    if (!hit) hit = { k: 'stop', w: t[at], at, end: at + 1 };
    at = hit.end;
    if (hit.k === 'word' && NUMBER.has(hit.w)) Object.assign(hit, { k: 'num', n: NUMBER.get(hit.w), said: true });
    else if (hit.k === 'word' && ORDINAL.has(hit.w)) Object.assign(hit, { k: 'nth', n: ORDINAL.get(hit.w) });
    if (hit.k !== 'skip') out.push(hit);
  }
  // Ordinals come before their "week": put the week word first.
  const done = [];
  for (let i = 0; i < out.length;) {
    let j = i;
    const list = [];
    while (out[j]?.k === 'nth') {
      list.push({ ...out[j], k: 'num' });
      const next = out[j + 1]?.k;
      const after = out[j + 2]?.w === 'the' || out[j + 2]?.w === 'ang' ? j + 3 : j + 2;
      if ((next === 'to' || next === 'and' || next === 'comma') && out[after]?.k === 'nth') { list.push(out[j + 1]); j = after; } else { j += 1; break; }
    }
    const read = Math.max(j, i + 1);
    const count = list.length === 1 && list[0].n === 1 && (out[j]?.k === 'num' ? out[j].n : COUNT_ONLY.get(out[j]?.w));
    if (count) j += 1;
    if (out[j]?.w === 'na') j += 1;
    const unit = list.length && out[j]?.k === 'week' ? out[j] : null; // a number after it is how many ("the 3rd week 20 items")
    if (unit) {
      if (count) list.push({ k: 'to', w: 'to' }, { ...list[0], n: count });
      list.at(-1).end = unit.end; // what follows the number is what follows "week"
      done.push({ ...unit, many: list.length > 1 }, ...list);
      i = j + 1;
    } else while (i < read) done.push(out[i++]);
  }
  return done;
}

const termOf = (token) => periodsIn(token.w.replace(/^(term|quarter)s/, '$1'))[0] || '';
const kind = (term) => term.split(' ')[0];

/**
 * → { weeks: [in order], terms: [the terms said with weeks], several (weeks or a list of more than one term), unsure, vague }
 * vague: a week is in the words and none was understood ("this week", "every week so far").
 * unsure: several weeks are in the words and fewer were understood, or a number that may be a week was left out.
 */
export function readRequest(text) {
  const t = String(text ?? '').toLowerCase().replace(/[()[\]"“”]/g, ' ').replace(/’/g, "'").replace(/\s+/g, ' ').trim();
  const T = tokensOf(t);
  const weeks = new Set();
  const off = new Set();
  const terms = new Set();
  let several = false;
  let unsure = false;
  let all = false; // "every week so far", "lahat ng linggo"
  const k = (i) => T[i]?.k;
  const small = (i) => { while (T[i] && SMALL.has(T[i].w)) i += 1; return i; };
  const follow = (i) => {
    const rest = t.slice(T[i].end);
    if (IS_COUNTED.test(rest)) return 'counted';
    if (/^-[a-zñ]/.test(rest)) return 'tied'; // "7-Rizal"
    const j = small(i + 1);
    return k(j) !== 'word' || GOES_ON.has(T[j].w) ? 'end' : ITEMS.has(T[j].w) ? 'item' : 'word';
  };
  const soon = (i) => COUNTED_SOON.test(t.slice(T[i].end, T[i].end + 80));
  const addTerm = (token, had) => {
    const term = termOf(token);
    if (had && kind(had) === kind(term) && had !== term) several = true;
    terms.add(term);
    return had || term;
  };

  /** One list of weeks from its first number on. → the index after it */
  function readList(i, many, into, term) {
    let last = T[i].n;
    into.add(last);
    let len = 1;
    let range = false; // a range was read: the list may end here
    let closed = false; // an "and" was read: it ends here
    i += 1;
    for (;;) {
      // "week 1 of Term 1 to week 4": the term of the weeks, not the end of the list.
      const p = ['of', 'in', 'ng', 'sa', 'for'].includes(T[i]?.w) ? i + 1 : i;
      if (k(p) === 'term') { term = addTerm(T[p], term); i = p + 1; continue; }
      const joint = T[i];
      if (!['to', 'and', 'comma'].includes(joint?.k)) break;
      let j = small(i + 1);
      if (k(j) === 'term') {
        if (joint.k === 'to') addTerm(T[j], term);
        if (k(j + 1) !== 'week' || termOf(T[j]) !== term) break;
        j += 1;
      }
      const unit = k(j) === 'week' ? T[j] : null;
      if (unit) j = small(j + 1);
      const x = T[j];
      const dash = /^[-–—]$/.test(joint.w);
      if (x?.k !== 'num') {
        // "weeks 1 to IV", "to kwatro", "week 1 to the last one", "week 1 onwards"
        if (joint.k === 'to' && /^(?:i{1,3}|iv|vi{0,3}|ix|x|uno|dos|tres|kwatro|singko|sais|siyete|otso|nuwebe|diyes|last|latest|now|ngayon|huli|pinakahuli)$/.test(x?.w || '')) unsure = true;
        break;
      }
      const n = x.n;
      const then = follow(j);
      const isRange = k(small(j + 1)) === 'to' && (() => { let e = small(small(j + 1) + 1); if (k(e) === 'week') e = small(e + 1); return k(e) === 'num' && T[e].n > n && T[e].n <= LAST_WEEK && follow(e) !== 'counted'; })();
      const left = () => { if (n >= 1 && n <= LAST_WEEK && !x.said) unsure = true; };
      let week = false;
      if (joint.k === 'to') {
        const always = unit || (many && len === 1); // "weeks 1 to 4 questions": "weeks" needs two
        if (n > LAST_WEEK) { if (many || (then !== 'counted' && !dash)) unsure = true; } else if (always) week = true;
        else if (then === 'counted' || then === 'tied' || n <= last || (joint.w === '-' && t[joint.at - 1] === ' ' && then !== 'end')) { if (then !== 'counted' || !dash) left(); } else week = true;
      } else if (n < 1 || n > LAST_WEEK) week = false; // a number of items
      else if (unit) week = true;
      else if (then === 'counted') week = false;
      else if (n <= last) {
        week = many && len === 1 && joint.k === 'and' && then === 'end';
        if (!week && then !== 'item' && !soon(j)) left();
      } else if (isRange) week = true;
      else if (soon(j) && then !== 'end' && (closed || range || (!many && n !== last + 1))) week = false;
      else if (then === 'tied') left();
      else if (joint.w === '/' && !many && n !== last + 1) left();
      else if (then === 'end') week = true;
      else if (soon(j) && len > 1) { week = n === last + 1; left(); } // "weeks 1, 2 and 3 essay questions"
      else {
        const listed = len > 1 && !closed && !range; // "week 1, 3 and 5 essay"
        const and = joint.k === 'and';
        const near = n - last <= 3;
        if (then === 'item') {
          // "5 essay" is five essays or Week 5; "multiple choice" never comes in threes.
          const few = and && /^(?:mcq?|multiple)/.test(T[small(j + 1)].w) && n < 5 && !closed && !range;
          week = (many && len === 1) || (near && (few || (n === last + 1 && and) || (listed && and) || (and && range && !closed)));
          if (week ? range : near || and) left(); // "weeks 1 to 3 and 5 essay": used, and told
        } else {
          week = and ? !closed && (many || len > 1 || n === last + 1) : many && len === 1;
          if (!week || range) left();
        }
      }
      if (!week) break;
      if (joint.k === 'to') for (let w = Math.min(last, n); w <= Math.max(last, n); w += 1) into.add(w); else into.add(n);
      range = joint.k === 'to';
      closed = closed || joint.k === 'and';
      many = many || Boolean(unit?.many);
      last = n;
      len += 1;
      i = j + 1;
    }
    if (/^(?:onwards?|onward|pataas|up)$/.test(T[i]?.w || '')) unsure = true;
    if (many && len < 2) unsure = true;
    if (term) terms.add(term);
    return i;
  }

  for (let i = 0; i < T.length;) {
    const x = T[i];
    if (x.k === 'not') {
      let j = small(i + 1);
      if (k(j) === 'week') j = small(j + 1);
      if (k(j) === 'num' && T[j].n >= 1 && T[j].n <= LAST_WEEK && follow(j) !== 'counted') {
        const before = unsure;
        i = readList(j, false, off, '');
        unsure = before;
      } else i += 1;
      continue;
    }
    if (x.k === 'term') {
      // "Term 1 to Term 2", "Terms 1 and 2", "Term 1 and 2 test"
      const j = small(i + 2);
      if (['to', 'and', 'comma'].includes(k(i + 1))) {
        if (k(j) === 'term' && kind(termOf(T[j])) === kind(termOf(x)) && termOf(T[j]) !== termOf(x)) several = true;
        if (k(j) === 'num' && T[i + 1].k !== 'comma' && T[j].n <= 4 && T[j].n !== Number(termOf(x).split(' ')[1]) && follow(j) === 'end') several = true;
      }
    }
    if (x.k === 'nth' && ['to', 'and'].includes(k(i + 1)) && k(small(i + 2)) === 'term' && /^(?:\d|[a-z-]+ (?:na )?(?:term|quarter|markahan|grading))/.test(T[small(i + 2)].w)) several = true; // "1st and 2nd quarter"
    if (x.k !== 'week') { i += 1; continue; }
    if (/^(?:all|every|each|whole|entire|bawat|buong|lahat)$/.test(T[i - 1]?.w === 'ng' || T[i - 1]?.w === 'the' ? T[i - 2]?.w : T[i - 1]?.w)) all = true;
    let j = i + 1;
    if (['stop', 'to'].includes(k(j)) && /^[-:#]$/.test(T[j].w)) j += 1;
    if (['no', 'nos', 'number', 'numbers', 'ng', 'bilang'].includes(T[j]?.w)) { j += 1; if (T[j]?.w === '.') j += 1; }
    const many = x.many;
    if (k(j) !== 'num') {
      // "weeks uno to kwatro", "all the weeks so far"; not "in two weeks", "weeks 13-17 July"
      if (many && k(j) !== 'date' && !(k(i - 1) === 'num' && !/^(?:last|past|previous|nakaraang)$/.test(T[i - 2]?.w || ''))) unsure = true;
      i += 1;
      continue;
    }
    if (T[j].n < 1 || T[j].n > LAST_WEEK) { if (T[j].w.length < 3 && follow(j) !== 'counted') unsure = true; i = j + 1; continue; }
    // "week 1 on atoms to week 4 on salt": the weeks between are not read.
    if (weeks.size && k(i - 1) === 'to') unsure = true;
    const b = k(i - 1) === 'comma' ? i - 2 : i - 1;
    const term = k(b) === 'term' ? addTerm(T[b], '') : '';
    if (k(i - 1) === 'term' && k(i - 2) === 'to' && terms.size > 1) several = true;
    // "between weeks 1 and 4"
    if ((T[i - 1]?.w === 'between' || (T[i - 1]?.w === 'ng' && T[i - 2]?.w === 'pagitan')) && k(j + 1) === 'and') T[j + 1] = { ...T[j + 1], k: 'to', w: 'to' };
    i = readList(j, many, weeks, term);
  }
  for (const n of off) weeks.delete(n);
  if (all && weeks.size === 1) unsure = true;
  const said = [...terms];
  several = several || ['Term', 'Quarter'].some((u) => said.filter((x) => kind(x) === u).length > 1);
  return { weeks: [...weeks].sort((a, b) => a - b), terms: said, several, unsure, vague: !weeks.size && T.some((x) => x.k === 'week') };
}

/** Every week a request names, in order. */
export const weeksAsked = (text) => readRequest(text).weeks;

/** [1, 2, 3] → "1, 2 and 3" */
export const weeksList = (weeks) => (weeks.length > 1 ? `${weeks.slice(0, -1).join(', ')} and ${weeks.at(-1)}` : weeks.join());
/** [1, 2, 3, 4] → "Weeks 1 to 4"; [3] → "Week 3"; [1, 3] → "Weeks 1 and 3" */
export function weeksLabel(weeks) {
  const runs = [];
  for (const n of weeks) if (runs.at(-1)?.at(-1) === n - 1) runs.at(-1).push(n); else runs.push([n]);
  return weeks.length ? `Week${weeks.length > 1 ? 's' : ''} ${weeksList(runs.flatMap((r) => (r.length > 2 ? [`${r[0]} to ${r.at(-1)}`] : r.map(String))))}` : '';
}
