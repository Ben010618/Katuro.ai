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

// "first", "unang", "ika-3" before "week": as numbers.
const WEEK_WORDS = ['first|una(?:ng)?', 'second|(?:ika|pang?a)lawa(?:ng)?', 'third|(?:ika|pang?a)tlo(?:ng)?', 'fourth|(?:ika-?|pang-?)apat', 'fifth|(?:ika|pan)lima(?:ng)?', 'sixth|ika-?anim', 'seventh|(?:ika|pam)pito(?:ng)?', 'eighth|(?:ika|pang)walo(?:ng)?', 'ninth|(?:ika|pan)siyam', 'tenth|ika-?sampu(?:ng)?'];
const COUNT_WORDS = ['one|isang?', 'two|dalawang?', 'three|tatlong?', 'four|apat', 'five|limang?', 'six|anim', 'seven|pitong?', 'eight|walong?', 'nine|siyam', 'ten|sampung?'];
const nth = (words, s) => Number(String(s).replace(/\D/g, '')) || words.findIndex((w) => new RegExp(`^(?:${w})$`, 'i').test(s)) + 1;
const TO = '(?:-|–|—|to|through|thru|until|up to|hanggang(?: sa)?)';
const AND = '(?:,?\\s*(?:and|&|at)|,)';
const A_WEEK = '(?:weeks?|wks?\\.?|w|linggo(?:ng)?)';
const NTH_WEEK = `(?:\\d{1,2}(?:st|nd|rd|th)|ika-?\\s?\\d{1,2}(?:ng)?|${WEEK_WORDS.join('|')})`;
// "week 3 and 20 items", "week 3, 10-item quiz", "week 3 at 7:30": that number counts something else.
const NO_WEEK = '(?!-\\w|[.:]\\d|\\s*%|\\s*(?:mcqs?|items?|questions?|tanong|aytems?|slides?|points?|pts|puntos|marks?|minut\\w*|mins?|hours?|oras|sessions?|days?|araw|meetings?|copies|kopya|learners?|students?|pupils?|pages?|choices?|blanks?|bubble|sheets?|true|matching|multiple|identification|essays?|parts?|sections?|classes|groups?|[ap]\\.?m)\\b)';
/**
 * Every week a teacher's request names: "weeks 1 to 4", "week 2 to week 4", "week 3 and 4", "linggo 1 hanggang 4",
 * "ika-1 hanggang ika-4 na linggo", "the first 3 weeks". (weeksIn reads a guide's own words.)
 */
export function weeksAsked(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ')
    .replace(new RegExp(`\\b${NTH_WEEK}(?:\\s*(?:${TO}|${AND})\\s*${NTH_WEEK})*(?= (?:na )?(?:weeks?|linggo)\\b)`, 'gi'), (m) => `week ${m.replace(new RegExp(NTH_WEEK, 'gi'), (x) => nth(WEEK_WORDS, x))};`)
    .replace(new RegExp(`\\b(?:first|unang) (\\d{1,2}|${COUNT_WORDS.join('|')})(?: na)? (?:weeks|linggo)\\b`, 'gi'), (m, n) => `week 1 to ${nth(COUNT_WORDS, n)};`);
  const out = [];
  for (const m of t.matchAll(new RegExp(`\\b(${A_WEEK})\\s*[-:#]?\\s*(\\d{1,2})\\b`, 'gi'))) {
    let last = Number(m[2]);
    let at = m.index + m[0].length;
    out.push(last);
    // A comma goes on with more weeks after "weeks"; after "week 5," a number is a week only at the list's end.
    const more = new RegExp(`\\s*(${TO}|${AND})\\s*(${A_WEEK}\\s*)?(\\d{1,2})\\b${NO_WEEK}`, 'iy');
    for (;;) {
      more.lastIndex = at;
      const x = more.exec(t);
      if (!x || (x[1] === ',' && !x[2] && !/^(?:weeks|wks)/i.test(m[1]) && !/^\s*(?:$|[.,;:)!?&]|and\b|at\b)/i.test(t.slice(more.lastIndex)))) break;
      const n = Number(x[3]);
      if (new RegExp(`^${TO}$`, 'i').test(x[1])) for (let i = Math.min(last, n); i <= Math.max(last, n); i += 1) out.push(i);
      else out.push(n);
      last = n;
      at = more.lastIndex;
    }
  }
  return [...new Set(out)].filter((n) => n >= 1 && n <= 45).sort((a, b) => a - b);
}
/** [1, 2, 3, 4] → "Weeks 1 to 4"; [3] → "Week 3"; [1, 3] → "Weeks 1 and 3" */
export function weeksLabel(weeks) {
  const runs = [];
  for (const n of weeks) if (runs.at(-1)?.at(-1) === n - 1) runs.at(-1).push(n); else runs.push([n]);
  const parts = runs.flatMap((r) => (r.length > 2 ? [`${r[0]} to ${r.at(-1)}`] : r.map(String)));
  return weeks.length ? `Week${weeks.length > 1 ? 's' : ''} ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}` : '';
}
