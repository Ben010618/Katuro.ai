/**
 * learnerList.js — does a parsed file hold learners' names? A class list or class record must never be sent to
 * the AI as if it were a curriculum guide.
 */
import { learnersFromRows } from '../generators/privacyCopy.js';
import { readClassRecord } from './recordSheet.js';
import { classRecordOfParsed } from './recordDetect.js';
import { isCompetency } from '../teaching/competencyPlaces.js';

// An LRN (12 digits, its school ID first), also written "1234 5678 9012" or "123456-789012"; not a phone number.
const LRN = /(?<![\d+.-])[1-5](?:\d{11}|\d{5}[ -]\d{6}|\d{3}[ -]\d{4}[ -]\d{4})(?![\d-])/;
const TITLE = /\b(?:class\s*(?:list|record)|master\s*list|school\s+register|list\s+of\s+(?:learners|students|pupils)|SF\s?[1259]\b|LRN)\b/i;
const WORD = "(?:\\p{Lu}[\\p{L}.'’-]*|de|del|dela|delos|la|las|los|ng|y)";
// "12. DELA CRUZ, Juan P. M 123…": a line or a cell that is a name and nothing else (but its number, sex and scores).
const NAME_LINE = new RegExp(`^(?:\\d{1,3}[.)]?\\s+)?(${WORD}(?: ${WORD}){0,3}, ?\\p{Lu}[\\p{L}.'’-]*(?: ${WORD}){0,4})(?:\\s+(?:M|F|Male|Female))?[\\s\\d./%-]*$`, 'u');
const isPerson = (s) => NAME_LINE.test(s) || new RegExp(`^${WORD}(?: ${WORD}){1,5}$`, 'u').test(s);
// "1. REYES ANA M.", "Ana Reyes", "Juan Dela Cruz,90": a list of these alone is a class too.
const PLAIN_NAME = new RegExp(`^(?:\\d{1,3}[.)]?\\s+)?${WORD}(?: ${WORD}){1,5}(?:[\\s,;]+(?:M|F|Male|Female|[\\d./%-]+))*$`, 'u');

// "Juan Dela Cruz - below the performance standard", "Ana: absent for a week": what is said about a learner.
const REMARK = new RegExp(`^(?:\\d{1,3}[.)]?\\s+)?(${WORD}(?:,? ${WORD}){0,5})\\s*(?::|\\s[-–—]|[–—])\\s*(\\S.*)$`, 'u');
const NOT_A_NAME = /\b(?:standards?|pamantayan\p{L}*|learning|competenc\p{L}*|kasanayan\p{L}*|curriculum|budget|weeks?|linggo|term\p{L}*|quarter|markahan|grade|baitang|subject|units?|lessons?|topics?|days?|domains?|skills?|music|arts?|science|math\p{L}*|english|filipino|content|note|source|references?|education|theme|strand)\b/iu;
// What teachers say about a learner, in English and Filipino.
const SAID = /\b(?:needs?|absent|absences|late|tardy|below|above|meets?|met|did not|does not|didn't|doesn't|slow(?:ly)?|struggl\p{L}*|poor|weak|excellent|very good|improv\p{L}*|pass(?:ed)?|fail(?:ed|ing)?|scored?|behaviou?r|attentive|inattentive|shy|cannot|can't|non-?reader|transferred|dropped|sick|(?:mother|father|parents?|guardian) (?:was|were|called)|kailangan|mahina|magaling|mahusay|hindi|lumiban|liban|mabagal|kulang|pumasa|bagsak|matamlay|tahimik|\d{2,3}%?$)(?!\p{L})/iu;
const POSITION = /^(?:writer|author|reviewer|editor|illustrator|layout|consultant|teacher|master teacher|head|principal|supervisor|director|chief|EPS|SEPS)\b/i; // the guide's own makers

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

const LEARNER_HEAD = /learner|student|pupil|pangalan|mag-?aaral/i;
const THINGS_HEAD = /material|activit|output|task|response|role|outcome|resource|gawain|needs/i;
const NOT_PEOPLE = /\b(?:scores?|total|average|mean|highest|lowest|possible|rating|items?|male|female|class|section)\b/i;
const rosters = new WeakMap(); // parsed file → its names (a file is read once)

/**
 * The learners named in a file's own tables and lists (a class record, a class list, "1. Dela Cruz, Juan P."), to hide
 * from the AI. Only what is clearly a list of learners: a table of parts of a cell is not one. → ["Dela Cruz, Juan P.", …]
 */
export function rosterNames(parsed) {
  if (!parsed || typeof parsed !== 'object') return [];
  if (rosters.has(parsed)) return rosters.get(parsed);
  const names = new Set((parsed.sheets?.length ? readClassRecord(parsed).learners || [] : []).map((l) => l.name));
  for (const rows of [...(parsed.tables || []).map((t) => (Array.isArray(t) ? t : t?.rows || [])), ...(parsed.sheets || []).map((s) => s?.rows || [])]) {
    const { learners, header, columns } = learnersFromRows(rows);
    const heads = (rows[header] || []).map(clean);
    const head = clean(heads[columns.name >= 0 ? columns.name : columns.last]);
    const people = learners.filter((l) => (l.lrn || isPerson(l.name)) && !NOT_PEOPLE.test(l.name));
    if (people.some((l) => l.lrn) || (columns.last >= 0 && columns.first >= 0) || (LEARNER_HEAD.test(head) && !THINGS_HEAD.test(head)) || people.filter((l) => l.name.includes(',')).length * 2 > people.length) people.forEach((l) => names.add(l.name));
  }
  const lines = String(parsed.text || '').split('\n').map((l) => (l.length < 160 ? clean(l).match(NAME_LINE)?.[1] : '')).filter(Boolean);
  if (lines.length >= 3) lines.forEach((n) => names.add(n));
  const out = [...names].filter(Boolean);
  rosters.set(parsed, out);
  return out;
}

/** → { isList: a class list, class record or anything with learners' LRNs, sure: not from the look of its names alone, names: ["Dela Cruz, Juan", …] (to mask) } */
export function learnersInFile(parsed, name = '') {
  const tables = [...(parsed?.tables || []).map((t) => (Array.isArray(t) ? t : t?.rows || [])), ...(parsed?.sheets || []).map((s) => s?.rows || [])];
  const lines = [...tables.flat().flatMap((r) => (Array.isArray(r) ? r : [])), ...String(parsed?.text || '').split(/\n+/)].map(clean).filter(Boolean);
  const names = new Set(lines.map((l) => l.match(NAME_LINE)?.[1]).filter(Boolean));
  const rosters = tables.map((rows) => learnersFromRows(rows).learners.filter((l) => l.lrn || isPerson(l.name))).filter((l) => l.length >= 2);
  rosters.flat().forEach((l) => names.add(l.name));
  const remarks = lines.flatMap((l) => {
    const [, who, said] = l.match(REMARK) || [];
    return !who || said.length > 160 || NOT_A_NAME.test(who) || POSITION.test(said) || (isCompetency(said) && !/^\p{L}+s\b/u.test(said)) ? [] : [[who, SAID.test(said)]];
  });
  const about = [...new Set(remarks.filter(([, sure]) => sure).map(([who]) => who))];
  about.forEach((n) => names.add(n));
  const told = about.length >= 2 || (remarks.length >= 3 && remarks.length * 2 >= lines.length);
  const plain = lines.filter((l) => PLAIN_NAME.test(l)).length;
  // Sure signs of a class: an LRN, a table of learners, remarks about them, a class record, or its title.
  const sure = Boolean(rosters.length || told || lines.some((l) => LRN.test(l)) || classRecordOfParsed(parsed)
    || TITLE.test(name.replace(/_+/g, ' ')) || TITLE.test(lines.slice(0, 12).join('\n')));
  const isList = Boolean(sure || names.size >= 5 || (plain >= 3 && plain * 2 >= lines.length));
  return { isList, sure, names: [...names] };
}
