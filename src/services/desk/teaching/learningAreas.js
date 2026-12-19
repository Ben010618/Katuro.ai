/**
 * learningAreas.js — the subjects, grades and terms a lesson plan is for, and the many ways teachers and
 * curriculum guides write them ("Math 7", "G7", "AP", "1st Quarter", "Unang Markahan", "Week 1-2").
 * Pure; no imports.
 */

/** DepEd's learning areas, Kinder to Grade 10 (My classes and the Lesson Plan Maker's form). */
export const SUBJECTS = Object.freeze([
  'Mathematics', 'Science', 'English', 'Filipino', 'Araling Panlipunan', 'MAPEH', 'Music', 'Arts', 'Music and Arts',
  'Physical Education', 'Health', 'PE and Health', 'GMRC', 'Values Education', 'EsP', 'EPP', 'TLE', 'Makabansa', 'Language', 'Reading and Literacy',
]);

/** Senior High School subjects: the strengthened curriculum's core subjects first, then the K to 12 core and applied ones. */
export const SHS_SUBJECTS = Object.freeze([
  'Effective Communication', 'Mabisang Komunikasyon', 'Life and Career Skills', 'General Mathematics', 'General Science', 'Pag-aaral ng Kasaysayan at Lipunang Pilipino',
  'Oral Communication', 'Reading and Writing', 'Komunikasyon at Pananaliksik', 'Pagbasa at Pagsusuri', '21st Century Literature',
  'Contemporary Philippine Arts', 'Media and Information Literacy', 'Statistics and Probability', 'Earth and Life Science', 'Physical Science',
  'Understanding Culture, Society and Politics', 'Introduction to the Philosophy of the Human Person', 'Personal Development',
  'Practical Research 1', 'Practical Research 2', 'Filipino sa Piling Larang', 'Empowerment Technologies', 'Entrepreneurship',
]);

export const GRADES = Object.freeze(['Kindergarten', ...Array.from({ length: 12 }, (_, i) => `Grade ${i + 1}`)]);

/** The three terms of the school year, and the quarters older guides (and their codes) are written in. */
export const PERIODS = Object.freeze(['Term 1', 'Term 2', 'Term 3', 'Quarter 1', 'Quarter 2', 'Quarter 3', 'Quarter 4']);

const plain = (s) => String(s ?? '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/&/g, ' and ').replace(/[^a-z0-9ñ/]+/g, ' ').trim();

// Every other way a subject is written → the one it is. Only whole names ("General Mathematics" is not Mathematics).
const ALIASES = new Map(Object.entries({
  mathematics: 'math|maths|mathematics|matematika',
  science: 'sci|science|agham',
  english: 'eng|english',
  filipino: 'fil|filipino',
  ap: 'ap|araling panlipunan|araling panlipunan ap|social studies',
  gmrc: 'gmrc|esp|ve|values|values education|edukasyon sa pagpapakatao|good manners and right conduct',
  tle: 'epp|tle|technology and livelihood education|edukasyong pantahanan at pangkabuhayan',
  mapeh: 'mapeh',
  musicarts: 'music and arts',
  pehealth: 'pe and health|physical education and health',
  pe: 'pe|physical education',
  reading: 'reading and literacy|reading literacy',
}).flatMap(([key, names]) => names.split('|').map((n) => [n, key])));

/** One key per subject, however it is written: "AP" and "Araling Panlipunan (AP)" are the same one. '' when blank. */
export function subjectKey(name) {
  const t = plain(name).replace(/\s*\/\s*/g, '/');
  if (!t) return '';
  return ALIASES.get(t) || ALIASES.get(t.split('/')[0]) || t;
}

/** "Grade 7", "G7", "Gr. 7", "7", "Baitang 7" → '7'; Kinder → 'K'; anything else (a range too) → ''. */
export function gradeKey(grade) {
  const t = String(grade ?? '').trim();
  if (/^k(inder(garten)?)?$/i.test(t)) return 'K';
  const m = t.match(/^(?:grade|gr\.?|g|baitang)?\s*-?\s*(\d{1,2})$/i);
  const n = m ? Number(m[1]) : 0;
  return n >= 1 && n <= 12 ? String(n) : '';
}
export const MAX_MULTIGRADE = 3;
/**
 * The grades of a class: "Grade 7" → ['7']; a multigrade class, "Grade 5 and 6" or "Grade 4, 5 and 6" → ['5', '6'].
 * Multigrade classes are in Grades 1 to 6; anything else → [].
 */
export function gradesOf(grade) {
  const one = gradeKey(grade);
  if (one) return [one];
  const m = String(grade ?? '').trim().match(/^(?:grades?\s*)?([1-6](?:\s*(?:,|and|&)\s*(?:grade\s*)?[1-6])+)$/i);
  const all = m ? [...new Set(m[1].match(/[1-6]/g))].sort() : [];
  return all.length > 1 && all.length <= MAX_MULTIGRADE ? all : [];
}
/** '7' → "Grade 7", 'K' → "Kindergarten", a multigrade class → "Grade 5 and 6". */
export const gradeLabel = (grade) => {
  const all = gradesOf(Array.isArray(grade) ? grade.join(' and ') : grade);
  if (all.length > 1) return `Grade ${all.slice(0, -1).join(', ')} and ${all.at(-1)}`;
  const k = all[0];
  return k === 'K' ? 'Kindergarten' : k ? `Grade ${k}` : '';
};
/** A class folder's name ("Science 7") → { subject: 'science', grade: '7' } ("Science 5 and 6": '5+6'), or null when it is not one. */
export function folderClass(name) {
  const many = String(name || '').trim().match(/^(.+?)\s+(\d(?:,? \d)* and \d)$/);
  if (many && gradesOf(many[2]).length) return { subject: subjectKey(many[1]), grade: gradesOf(many[2]).join('+') };
  const m = String(name || '').trim().match(/^(.+?)\s+(kinder(?:garten)?|k|\d{1,2})$/i);
  return m && gradeKey(m[2]) ? { subject: subjectKey(m[1]), grade: gradeKey(m[2]) } : null;
}
/** A grade named somewhere in a title or a file name ("BOW_Science_Grade 7.docx"), when it names only one. */
export function gradeIn(text) {
  const t = String(text || '').replace(/_+/g, ' ');
  if (/\b(?:grades?|gr\.?|g|baitang)\s*-?\s*\d{1,2}\s*(?:-|–|to|and|&|,)\s*\d{1,2}\b/i.test(t)) return '';
  const all = [...new Set([...t.matchAll(/\b(?:grade|gr\.?|g|baitang)\s*-?\s*(\d{1,2})\b/gi)].map((m) => gradeKey(m[1])).filter(Boolean))];
  if (!all.length && /\bkinder(garten)?\b/i.test(t)) return 'K';
  return all.length === 1 ? all[0] : '';
}
/** A subject named somewhere in a title or a file name, as the app writes it, or ''. The longest name wins. */
export function subjectIn(text) {
  const t = ` ${plain(String(text || '').replace(/[_/]+/g, ' '))} `;
  const named = [...SHS_SUBJECTS, ...SUBJECTS].filter((s) => t.includes(` ${plain(s)} `)).sort((a, b) => b.length - a.length)[0];
  if (named) return named;
  const short = { math: 'Mathematics', maths: 'Mathematics', ap: 'Araling Panlipunan', sci: 'Science', fil: 'Filipino', eng: 'English', pe: 'Physical Education' };
  return Object.keys(short).filter((k) => t.includes(` ${k} `)).map((k) => short[k])[0] || '';
}

const oneOff = (a, b) => {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  return [[1, 0], [0, 1], [1, 1]].some(([x, y]) => a.slice(i + x) === b.slice(i + y));
};
/** A file's own heading with one letter wrong ("Life and Career Skils") → the subject it means, or ''. */
export function subjectNear(text) {
  const t = plain(text);
  return t.length < 8 ? '' : [...SHS_SUBJECTS, ...SUBJECTS].find((s) => !/\d/.test(s) && oneOff(t, plain(s))) || '';
}

const ORDINAL = { first: 1, second: 2, third: 3, fourth: 4, unang: 1, una: 1, ikalawang: 2, ikalawa: 2, pangalawang: 2, ikatlong: 3, ikatlo: 3, ikaapat: 4, 'ika-apat': 4, i: 1, ii: 2, iii: 3, iv: 4, one: 1, two: 2, three: 3, four: 4 };
const NUM = '([1-4]|iv|i{1,3}|one|two|three|four)';
const ORD = '([1-4](?:st|nd|rd|th)|first|second|third|fourth|unang|ikalawang|pangalawang|ikatlong|ika-?apat)';
const UNIT = '(term(?:ino)?|quarter|markahan|grading)';
const numberOf = (s) => ORDINAL[String(s).toLowerCase()] || ORDINAL[String(s).toLowerCase().replace('ikaapat', 'ika-apat')] || Number(String(s).replace(/\D/g, '')) || 0;
const labelOf = (unit, n) => {
  const term = /^t/i.test(unit);
  return n >= 1 && n <= (term ? 3 : 4) ? `${term ? 'Term' : 'Quarter'} ${n}` : '';
};

/**
 * Every term or quarter named in a text, in order: "Term 1", "T1", "Q2", "1st Quarter", "Unang Markahan" →
 * ["Term 1", "Quarter 2", …]. unit: what a bare number is ("Quarter" for a column headed Quarter).
 */
export function periodsIn(text, unit = '') {
  const t = String(text ?? '').replace(/_+/g, ' ').trim();
  if (unit) {
    const bare = t.match(new RegExp(`^(?:${NUM}|${ORD})$`, 'i'));
    if (bare) return [labelOf(unit, numberOf(bare[1] || bare[2]))].filter(Boolean);
  }
  const found = [];
  for (const m of t.matchAll(new RegExp(`\\b${UNIT}\\s*[-:]?\\s*${NUM}\\b`, 'gi'))) {
    // "this term i need…" is not Term 1: a Roman numeral is in capitals and not followed by a verb.
    if (/^[iv]+$/i.test(m[2]) && (m[2] !== m[2].toUpperCase() || /^\s+[a-z]/.test(t.slice(m.index + m[0].length)))) continue;
    found.push([m.index, labelOf(m[1], numberOf(m[2]))]);
  }
  for (const m of t.matchAll(new RegExp(`\\b${ORD}\\s+(?:na\\s+)?${UNIT}\\b`, 'gi'))) found.push([m.index, labelOf(m[2], numberOf(m[1]))]);
  for (const m of t.matchAll(/\b([qt])\s?([1-4])\b/gi)) found.push([m.index, labelOf(m[1], Number(m[2]))]);
  return [...new Set(found.sort((a, b) => a[0] - b[0]).map(([, l]) => l).filter(Boolean))];
}
/** One term or quarter as the app writes it ("Term 1"), or ''. A bare number is a term (the school year's). */
export const periodLabel = (text) => {
  const all = periodsIn(text, 'Term');
  return all.length === 1 ? all[0] : '';
};

const span = (a, b) => {
  const from = Number(a);
  const to = b === undefined ? from : Number(b);
  return from >= 1 && to >= from && to <= 45 ? Array.from({ length: to - from + 1 }, (_, i) => from + i) : [];
};
/**
 * The weeks a text names: "Week 3" → [3], "Weeks 1-2" → [1, 2], "W1" → [1], "Ika-3 linggo" → [3].
 * bare: the text is a week column's cell, so "1", "1-2" and "1, 2" count too.
 */
export function weeksIn(text, bare = false) {
  const t = String(text ?? '').trim();
  const RANGE = '(\\d{1,2})(?:\\s*(?:-|–|—|to|hanggang)\\s*(\\d{1,2}))?';
  const out = [];
  for (const m of t.matchAll(new RegExp(`\\b(?:weeks?|wks?\\.?|w|linggo)\\s*[-:#]?\\s*${RANGE}(?:\\s*(?:,|&|and|at)\\s*(\\d{1,2})\\b(?!\\s*(?:days?|meetings?|-)))?`, 'gi'))) {
    out.push(...span(m[1], m[2]), ...(m[3] ? span(m[3]) : []));
  }
  for (const m of t.matchAll(/\b(?:(\d{1,2})(?:st|nd|rd|th)\s+week|ika-?\s?(\d{1,2})(?:ng)?\s+(?:na\s+)?linggo)\b/gi)) out.push(...span(m[1] || m[2]));
  if (!out.length && bare && /^\d{1,2}(?:\s*(?:-|–|—|to|,|&|and)\s*\d{1,2})*\.?$/i.test(t)) {
    const n = t.match(/\d{1,2}/g);
    out.push(...(/[-–—]|to/i.test(t) && n.length === 2 ? span(n[0], n[1]) : n.flatMap((x) => span(x))));
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

// ── The weeks a teacher's request names ("a test covering weeks 1 to 4, 20 items") ──
const WEEK_WORDS = ['first|una(?:ng)?', 'second|(?:ika|pang?a)lawa(?:ng)?', 'third|(?:ika|pang?a)tlo(?:ng)?', 'fourth|(?:ika-?|pang-?)apat', 'fifth|(?:ika|pan)lima(?:ng)?', 'sixth|ika-?anim', 'seventh|(?:ika|pam)pito(?:ng)?', 'eighth|(?:ika|pang)walo(?:ng)?', 'ninth|(?:ika|pan)siyam', 'tenth|ika-?sampu(?:ng)?'];
const COUNT_WORDS = ['one|isa', 'two|dalawa', 'three|tatlo', 'four|apat', 'five|lima', 'six|anim', 'seven|pito', 'eight|walo', 'nine|siyam', 'ten|sampu'];
const nth = (words, s) => Number(String(s).replace(/\D/g, '')) || words.findIndex((w) => new RegExp(`^(?:${w})(?:ng)?$`).test(s)) + 1;
const LAST_WEEK = 14; // no term has more
const TO = '(?:-|–|—|up to|to|through|thru|until|till|hanggang(?: sa)?)';
const AND = '(?:(?:, ?)?(?:and\\b|plus\\b|at\\b|pati\\b|[&+])|,|\\/)';
const A_WEEK = '(?:mga linggo(?:ng)?|weeks?|wks?\\.?|w|linggo(?:ng)?)';
const NTH_WEEK = `(?:\\d{1,2}(?:st|nd|rd|th)|ika-?\\s?\\d{1,2}(?:ng)?|${WEEK_WORDS.join('|')})`;
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may(?=\\s*(?:$|[.,;:)\\d]))|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|enero|pebrero|marso|abril|mayo|hunyo|hulyo|agosto|setyembre|oktubre|nobyembre|disyembre)\\b';
const ONE_TERM = '(?:(?:of|ng|sa|in|for) )?(?:the )?(?:(?:term(?:ino)?|quarter|markahan|grading) ?[1-4]\\b|[qt] ?[1-4]\\b|(?:[1-4](?:st|nd|rd|th)|first|second|third|fourth|unang|ikalawang|ikatlong|ika-?apat na) (?:term|quarter|markahan|grading)\\b)';
// A number before one of these counts something. Before an ITEM or a WORK it may be a week ("weeks 1 to 4 multiple choice").
const COUNTED = /^(?:-[a-z]|[.:]\d|\s*%|\s*(?:na )?(?:items?|questions?|tanong|aytems?|points?|pts|puntos|marks|minut\w*|mins?|hours?|oras|sessions?|days?|araw|meetings?|copies|copy|kopya|learners?|students?|pupils?|mag-aaral|pages?|pahina|choices?|versions?|[ap]\.?m)\b)/;
const ITEM = /^\s*(?:na )?(?:mcqs?|mc|multiple|true|tama|t\/f|tf|matching|identification|enumeration|essays?|blanks?|parts?|short)\b/;
const WORK = /^\s*(?:na )?(?:slides?|quiz(?:zes)?|tests?|exams?|activit\w*|gawain|worksheets?|bubble|sheets?|groups?|sections?|classes|problems?|performance)\b/;
const LIST_END = /^\s*(?:$|[.,;:!?&+]|and\b|at\b)/;

/** The request in small letters, its dates and terms out, "ika-1 hanggang ika-4 na linggo" and "the first 3 weeks" as "weeks 1 to 4". */
function plainWeeks(text) {
  return String(text ?? '').toLowerCase().replace(/[()[\]]/g, ' ').replace(/(\d)(to|hanggang)(\d)/g, '$1 $2 $3').replace(/\s+/g, ' ')
    .replace(new RegExp(`\\b\\d{1,2}(?: ?(?:-|–|to|hanggang) ?\\d{1,2})? ${MONTH}(?! \\d{1,2}\\b)`, 'g'), '~') // "13-17 July"
    .replace(new RegExp(`\\b${MONTH} \\d{1,2}(?: ?(?:-|–|to|hanggang) ?(?:${MONTH} )?\\d{1,2})?\\b(?:,? 20\\d\\d)?`, 'g'), ' ')
    .replace(new RegExp(`(?<![\\w-])${ONE_TERM}`, 'g'), ' ').replace(/\s+/g, ' ')
    .replace(new RegExp(`\\b${NTH_WEEK}(?: ?(?:${TO}|${AND}) ?(?:the |ang )?${NTH_WEEK}){0,14} (?:na )?(?:weeks?|linggo)\\b`, 'g'), (m) => {
      const said = m.replace(/ (?:na )?(?:weeks?|linggo)$/, '').replace(new RegExp(NTH_WEEK, 'g'), (x) => nth(WEEK_WORDS, x));
      return `${/\d\D+\d/.test(said) ? 'weeks' : 'week'} ${said}`;
    })
    .replace(new RegExp(`\\b(?:first|unang) (\\d{1,2}|(?:${COUNT_WORDS.join('|')})(?:ng)?)(?: na)? (?:weeks|linggo)\\b`, 'g'), (m, n) => `weeks 1 to ${nth(COUNT_WORDS, n)}`)
    .replace(new RegExp(`\\b(?:between|sa pagitan ng) ${A_WEEK} ?(\\d{1,2}) (?:and|at) (?:week )?(\\d{1,2})\\b`, 'g'), 'weeks $1 to $2');
}
const A_NUMBER = `(\\d{1,2}|${COUNT_WORDS.join('|')})(?![a-z\\d])`;
const FIRST = new RegExp(`(?<![a-z\\d])(${A_WEEK}) ?(?:[-:#]|no\\.?|number|ng|bilang)? ?${A_NUMBER}`, 'g');
const MORE = new RegExp(` ?(?:(${TO})|(${AND})) ?(?:the |ang |sa )?(${A_WEEK} ?)?${A_NUMBER}`, 'y');
function readWeeks(t) {
  const out = [];
  let done = 0; // up to here the text is read
  for (const m of t.matchAll(FIRST)) {
    if (m.index < done) continue;
    const several = /^(?:weeks|wks|mga)/.test(m[1]);
    let last = nth(COUNT_WORDS, m[2]);
    if (last > LAST_WEEK) continue;
    out.push(last);
    let at = m.index + m[0].length;
    let closed = false; // after a range or an "and", a number before "essay" or "slides" is how many
    for (let i = 0; ; i += 1) {
      MORE.lastIndex = at;
      const x = MORE.exec(t);
      if (!x) break;
      const [, to, and, unit, said] = x;
      const n = nth(COUNT_WORDS, said);
      const rest = t.slice(MORE.lastIndex);
      if (n < 1 || n > LAST_WEEK || COUNTED.test(rest)) break;
      if (to) for (let k = Math.min(last, n); k <= Math.max(last, n); k += 1) out.push(k);
      else {
        const next = n === last + 1;
        const item = ITEM.test(rest);
        const work = WORK.test(rest);
        const comma = and.trim() === ',';
        const week = unit ? true
          : and.trim() === '/' ? several || next
            : item || work ? !closed && n <= 10 && (several ? i === 0 || n > last : next || (work && !comma && n > last))
              : !comma || LIST_END.test(rest) || (several && !closed);
        if (!week) break;
        out.push(n);
      }
      closed = Boolean(to) || (and.trim() !== ',' && !unit);
      last = n;
      at = MORE.lastIndex;
      done = at;
    }
  }
  return out;
}
const EXCEPT = new RegExp(`\\b(?:except(?: for)?|excluding|without|but not|not including|skip(?:ping)?|maliban sa|maliban|puwera|hindi kasama(?: ang)?) (?:the |ang |sa )?(?=${A_WEEK} ?\\d|\\d{1,2}\\b)(${A_WEEK} ?)?`);
/**
 * Every week a teacher's request names, in order: "weeks 1 to 4", "week 2 to week 4", "linggo 1 hanggang 4", "weeks 1 to 4
 * except week 3". (weeksIn reads a guide's own words.) The wordings it must read are listed in weeksAsked.test.js.
 */
export function weeksAsked(text) {
  const [said, , ...after] = plainWeeks(text).split(EXCEPT);
  const not = after.length ? after.join(' ') : '';
  const out = new Set(readWeeks(said));
  if (not) {
    const list = `week ${not}`;
    const first = new RegExp(`^week ${A_NUMBER}(?: ?(?:${TO}|${AND}) ?(?:${A_WEEK} ?)?${A_NUMBER})*`).exec(list)?.[0] || '';
    const off = readWeeks(first + (COUNTED.test(list.slice(first.length)) || ITEM.test(list.slice(first.length)) ? ' items' : ''));
    for (const n of readWeeks(list.slice(first.length))) out.add(n);
    for (const n of off) out.delete(n);
  }
  return [...out].sort((a, b) => a - b);
}
const MANY_WEEKS = new RegExp(`\\b(?:weeks|wks|mga linggo)\\b|(?<![a-z\\d])(?:week|wk|w|linggo) ?\\S{1,12} ?(?:–|—|-(?=\\S)|(?:up to|through|thru|until|till|hanggang|onwards?|pataas)\\b|to (?!(?:be|my|our|the class|grade|section|show|use|give|print|help|teach|make|record)\\b))`);
/** True when the words are about several weeks ("weeks", "week 1 to …") and weeksAsked found only one, none, or the two ends: the teacher is told which were used. */
export function weeksUnsure(text, found = weeksAsked(text)) {
  const t = plainWeeks(text);
  if (found.length < 2) return MANY_WEEKS.test(t);
  return found.length === 2 && found[1] > found[0] + 1 && /week ?\d.{1,40}\b(?:to|hanggang|through|until|till)\b.{0,15}\bweek ?\d/.test(t) && !EXCEPT.test(t);
}
/** True when a request names more than one term or quarter ("Term 1 week 3 to Term 2 week 2", "1st and 2nd quarter"). */
export function severalTerms(text) {
  const all = periodsIn(text);
  return ['Term', 'Quarter'].some((u) => all.filter((x) => x.startsWith(u)).length > 1)
    || /\b(?:terms|quarters)\s+[1-4]\s*(?:-|–|to|and|&|,)|\b(?:term|quarter|markahan)\s+[1-4]\s*(?:-|–|to|and|&|at|hanggang)\s*[1-4](?![\d-])(?!\s*(?:items?|quizzes|tests|slides))\b|\b(?:1st|2nd|3rd|first|second|third|unang?|ikalawang?)\s+(?:to|and|&|at|hanggang)\s+(?:the\s+)?(?:2nd|3rd|4th|second|third|fourth|ikalawang|ikatlong|ika-?apat na)\s+(?:term|quarter|markahan)/i.test(String(text ?? ''));
}
/** [1, 2, 3, 4] → "Weeks 1 to 4"; [3] → "Week 3"; [1, 3] → "Weeks 1 and 3" */
export function weeksLabel(weeks) {
  const runs = [];
  for (const n of weeks) if (runs.at(-1)?.at(-1) === n - 1) runs.at(-1).push(n); else runs.push([n]);
  const parts = runs.flatMap((r) => (r.length > 2 ? [`${r[0]} to ${r.at(-1)}`] : r.map(String)));
  return weeks.length ? `Week${weeks.length > 1 ? 's' : ''} ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}` : '';
}
