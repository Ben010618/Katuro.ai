/**
 * testParts.js — the Test Maker's parts (docs/AGENT_RULES_PLAN.md): I. multiple choice,
 * II. true or false, III. matching type (all on the bubble sheet), IV. identification and
 * V. essay (written on the test paper). Pure code: the AI's JSON checked, the paper, the key
 * and the Table of Specifications laid out.
 */

const LETTERS = 'ABCDEFGHIJ'.split('');
export const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** "B. Gold" / "(b) Gold" → "Gold" */
export const stripLetter = (s) => clean(s).replace(/^\(?[A-Ja-j][.)]\s+/, '');
const LEVELS = ['easy', 'average', 'difficult'];
/** An item's level for the TOS: easy, average or difficult ("hard" is difficult; anything else average). */
export const level = (v) => {
  const t = clean(v).toLowerCase();
  if (LEVELS.includes(t)) return t;
  return /hard|difficult/.test(t) ? 'difficult' : /easy/.test(t) ? 'easy' : 'average';
};
const skillOf = (it) => clean(it?.skill).slice(0, 120);

/** The parts asked for, checked. A matching part has two more choices than items (up to J). */
export function partCounts({ items = 0, choices = 4, tfItems = 0, matchItems = 0, idItems = 0, essayItems = 0, essayPoints = 10 } = {}) {
  const int = (v, max) => Math.min(max, Math.max(0, Math.round(Number(v) || 0)));
  const match = int(matchItems, 8);
  return {
    mc: int(items, 100),
    choices: Number(choices) === 5 ? 5 : 4,
    tf: int(tfItems, 50),
    match,
    matchChoices: match ? Math.min(10, match + 2) : 0,
    id: int(idItems, 30),
    essay: int(essayItems, 5),
    essayPoints: Math.min(30, Math.max(2, Math.round(Number(essayPoints) || 10))),
  };
}

/** Items on the bubble sheet (multiple choice, true or false, matching). */
export const objectiveCount = (c) => c.mc + c.tf + c.match;

/** True when the test has more than multiple choice (the paper gets part headings). */
export const hasParts = (c) => Boolean(c.tf || c.match || c.id || c.essay);

/**
 * The AI's parts beyond multiple choice, checked (multiple choice: validateTestJson).
 *   raw: { tf: [{ statement, answer, skill, level }], match: { columnA: [{ prompt, answer, skill, level }], columnB: [text] },
 *          identification: [{ question, answer, skill, level }], essay: [{ prompt, skill }] }
 * → { problems, tf, match: { items, choices }, id, essay }
 */
export function checkParts(raw, c) {
  const problems = [];
  const list = (v) => (Array.isArray(v) ? v : []);

  const tfRaw = list(raw?.tf);
  if (c.tf && tfRaw.length < c.tf) problems.push(`True or false: ${tfRaw.length} statements, but ${c.tf} were asked for.`);
  const tf = tfRaw.slice(0, c.tf).map((it, i) => {
    const statement = clean(it?.statement ?? it?.question);
    const a = clean(it?.answer).toLowerCase();
    const answer = /^(t|true|tama|yes)$/.test(a) ? 'T' : /^(f|false|mali|no)$/.test(a) ? 'F' : null;
    if (!statement) problems.push(`True or false ${i + 1} has no statement.`);
    if (!answer) problems.push(`True or false ${i + 1}: the answer must be T or F.`);
    return { question: statement, answer, skill: skillOf(it), level: level(it?.level) };
  });

  let match = { items: [], choices: [] };
  if (c.match) {
    const colA = list(raw?.match?.columnA);
    const colB = list(raw?.match?.columnB).map(stripLetter);
    const letters = LETTERS.slice(0, c.matchChoices);
    if (colA.length < c.match) problems.push(`Matching type: ${colA.length} items in Column A, but ${c.match} were asked for.`);
    if (colB.length !== c.matchChoices || colB.some((x) => !x)) problems.push(`Matching type: Column B needs exactly ${c.matchChoices} choices.`);
    else if (new Set(colB.map((x) => x.toLowerCase())).size !== colB.length) problems.push('Matching type: Column B has the same choice twice.');
    const items = colA.slice(0, c.match).map((it, i) => {
      const prompt = clean(it?.prompt ?? it?.question);
      const a = clean(it?.answer);
      let answer = (a.match(/^\(?([A-Ja-j])\)?\.?$/) || [])[1]?.toUpperCase() || null;
      if (!answer && a) {
        const j = colB.findIndex((x) => x.toLowerCase() === stripLetter(a).toLowerCase());
        if (j >= 0) answer = letters[j];
      }
      if (!prompt) problems.push(`Matching item ${i + 1} has no prompt.`);
      if (!answer || !letters.includes(answer)) problems.push(`Matching item ${i + 1}: the answer must be one of ${letters.join(', ')}.`);
      return { question: prompt, answer, skill: skillOf(it), level: level(it?.level) };
    });
    const used = items.map((it) => it.answer).filter(Boolean);
    if (new Set(used).size !== used.length) problems.push('Matching type: each choice of Column B may be the answer of one item only.');
    match = { items, choices: colB };
  }

  const idRaw = list(raw?.identification);
  if (c.id && idRaw.length < c.id) problems.push(`Identification: ${idRaw.length} items, but ${c.id} were asked for.`);
  const id = idRaw.slice(0, c.id).map((it, i) => {
    const question = clean(it?.question);
    const answer = clean(it?.answer);
    if (!question || !answer) problems.push(`Identification ${i + 1} needs a question and its answer.`);
    return { question, answer, skill: skillOf(it), level: level(it?.level) };
  });

  const esRaw = list(raw?.essay);
  if (c.essay && esRaw.length < c.essay) problems.push(`Essay: ${esRaw.length} questions, but ${c.essay} were asked for.`);
  const essay = esRaw.slice(0, c.essay).map((it, i) => {
    const prompt = clean(it?.prompt ?? it?.question);
    if (!prompt) problems.push(`Essay ${i + 1} has no question.`);
    return { question: prompt, skill: skillOf(it), level: 'difficult' };
  });

  return { problems, tf, match, id, essay };
}

/** What the AI must return for the parts beyond multiple choice (one line each). */
export function partsPrompt(c) {
  const lines = [];
  if (c.tf) lines.push(`"tf": exactly ${c.tf} [{"statement": string, "answer": "T"|"F", "skill": string, "level": "easy"|"average"|"difficult"}] (about half true, half false; no "always/never" giveaways)`);
  if (c.match) lines.push(`"match": {"columnA": exactly ${c.match} [{"prompt": string, "answer": one letter of A to ${LETTERS[c.matchChoices - 1]}, "skill": string, "level": string}], "columnB": exactly ${c.matchChoices} strings without letters (each answer used once; ${c.matchChoices - c.match} extra choices)}`);
  if (c.id) lines.push(`"identification": exactly ${c.id} [{"question": string, "answer": string (one word or a short phrase), "skill": string, "level": string}]`);
  if (c.essay) lines.push(`"essay": exactly ${c.essay} [{"prompt": string (worth ${c.essayPoints} points), "skill": string}]`);
  return lines;
}

/** The objective items in bubble-sheet order: multiple choice, true or false, matching. */
export const objectiveItems = (mc, parts) => [...mc, ...parts.tf, ...parts.match.items];

/** The bubble sheet's parts (layout.js), or null for a multiple-choice-only test. */
export function bubbleParts(c) {
  if (!c.tf && !c.match) return null;
  return [
    c.mc && { type: 'mc', items: c.mc, choices: c.choices },
    c.tf && { type: 'tf', items: c.tf, choices: 2 },
    c.match && { type: 'match', items: c.match, choices: c.matchChoices },
  ].filter(Boolean);
}

/** The essay rubric for one question of `points`: content half, organization and language a quarter each. */
export function essayRubric(points) {
  const content = Math.round(points / 2);
  const organization = Math.round((points - content) / 2);
  return [['Content and ideas', content], ['Organization', organization], ['Language and mechanics', points - content - organization]];
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

/** The test paper's blocks (docSpec), every part numbered on from the last. */
export function paperBlocks(test, c, { directions = '' } = {}) {
  if (!hasParts(c)) {
    return [
      { type: 'paragraph', text: `**Directions:** ${directions || 'Read each question carefully. Shade the circle of the letter of the correct answer on your bubble sheet.'}` },
      { type: 'questions', items: test.mc.map(({ question, choices }) => ({ question, choices })), showAnswers: false },
    ];
  }
  const blocks = [];
  let part = 0;
  let next = 1;
  const head = (title, text) => {
    blocks.push({ type: 'heading', level: 2, text: `Part ${ROMAN[part]}. ${title}` });
    blocks.push({ type: 'paragraph', text: `**Directions:** ${text}` });
    part += 1;
  };
  if (c.mc) {
    head('Multiple Choice', 'Read each question carefully. Shade the circle of the letter of the correct answer on your bubble sheet.');
    blocks.push({ type: 'questions', items: test.mc.map(({ question, choices }) => ({ question, choices })), start: next });
    next += c.mc;
  }
  if (c.tf) {
    head('True or False', 'Shade T on your bubble sheet if the statement is true, and F if it is false.');
    blocks.push({ type: 'questions', items: test.tf.map(({ question }) => ({ question })), start: next });
    next += c.tf;
  }
  if (c.match) {
    head('Matching Type', `Match each item in Column A with its answer in Column B. Shade the letter on your bubble sheet. Each answer is used once; ${c.matchChoices - c.match} choices are not used.`);
    const rows = [];
    for (let i = 0; i < Math.max(c.match, c.matchChoices); i += 1) {
      const a = test.match.items[i];
      const b = test.match.choices[i];
      rows.push([a ? `${next + i}. ${a.question}` : '', b ? `${LETTERS[i]}. ${b}` : '']);
    }
    blocks.push({ type: 'table', columns: ['Column A', 'Column B'], rows });
    next += c.match;
  }
  if (c.id) {
    head('Identification', 'Write the answer on the blank before each number. Write on this test paper, not on the bubble sheet.');
    blocks.push({ type: 'questions', items: test.id.map(({ question }) => ({ question: `__________ ${question}` })), start: next });
  }
  if (c.essay) {
    head('Essay', `Answer in complete sentences on this test paper. Each question is worth ${c.essayPoints} points.`);
    test.essay.forEach((e, i) => {
      blocks.push({ type: 'paragraph', text: `**${i + 1}.** ${e.question} (${c.essayPoints} points)` });
      blocks.push({ type: 'answerLines', count: 6 });
    });
  }
  return blocks;
}

/** The answer key's blocks: every numbered item, then each essay's rubric. */
export function keyBlocks(test, c) {
  const rows = [];
  let n = 1;
  for (const it of test.mc) rows.push([String(n++), it.answer, it.choices[LETTERS.indexOf(it.answer)], it.skill]);
  for (const it of test.tf) rows.push([String(n++), it.answer, it.answer === 'T' ? 'True' : 'False', it.skill]);
  for (const it of test.match.items) rows.push([String(n++), it.answer, test.match.choices[LETTERS.indexOf(it.answer)], it.skill]);
  for (const it of test.id) rows.push([String(n++), '—', it.answer, it.skill]);
  const blocks = [{ type: 'table', columns: ['Item', 'Answer', 'Correct choice', 'Skill'], rows }];
  const key = objectiveItems(test.mc, test).map((it) => it.answer);
  blocks.push({ type: 'paragraph', text: `Bubble sheet key: ${key.join('')}` });
  if (c.id) blocks.push({ type: 'paragraph', text: `Identification (items ${objectiveCount(c) + 1} to ${objectiveCount(c) + c.id}) is written on the test paper: check it by hand. Accept the same answer with small spelling slips.` });
  if (c.essay) {
    blocks.push({ type: 'heading', level: 2, text: 'Essay rubric' });
    test.essay.forEach((e, i) => {
      blocks.push({ type: 'paragraph', text: `**Essay ${i + 1}** (${c.essayPoints} points): ${e.question}` });
      blocks.push({ type: 'table', columns: ['Criterion', 'Points'], rows: essayRubric(c.essayPoints).map(([k, p]) => [k, String(p)]) });
    });
  }
  return blocks;
}

/** "1-3, 7, 9-10" */
export function itemRanges(nums) {
  const out = [];
  for (let i = 0; i < nums.length; i += 1) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j += 1;
    out.push(j > i ? `${nums[i]}-${nums[j]}` : String(nums[i]));
    i = j;
  }
  return out.join(', ');
}

/** Whole-number shares of 100 that add up to 100 (largest remainder): [1, 1, 1] → [34, 33, 33]. */
export function sharesOf(counts) {
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  const exact = counts.map((c) => (c * 100) / total);
  const out = exact.map(Math.floor);
  const order = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; k < 100 - out.reduce((a, b) => a + b, 0); k += 1) out[order[k % order.length][1]] += 1;
  return out;
}

/**
 * The Table of Specifications, by code from the items: each skill, its number of items and
 * share, how many are easy / average / difficult, and where they are. → { columns, rows }
 */
export function buildTos(test) {
  const all = [];
  let n = 1;
  for (const it of [...objectiveItems(test.mc, test), ...test.id]) all.push({ ...it, n: n++ });
  test.essay.forEach((it, i) => all.push({ ...it, n: `E${i + 1}` }));
  const groups = new Map();
  for (const it of all) {
    const key = it.skill || 'Other';
    if (!groups.has(key.toLowerCase())) groups.set(key.toLowerCase(), { skill: key, items: [] });
    groups.get(key.toLowerCase()).items.push(it);
  }
  const total = all.length;
  const count = (items, lv) => String(items.filter((it) => it.level === lv).length);
  const percents = sharesOf([...groups.values()].map((g) => g.items.length));
  const rows = [...groups.values()].map(({ skill, items }, gi) => {
    const nums = items.map((it) => it.n).filter((x) => typeof x === 'number');
    const essays = items.map((it) => it.n).filter((x) => typeof x === 'string');
    return [skill, String(items.length), `${percents[gi]}%`, count(items, 'easy'), count(items, 'average'), count(items, 'difficult'), [itemRanges(nums), ...essays].filter(Boolean).join(', ')];
  });
  rows.push(['Total', String(total), '100%', count(all, 'easy'), count(all, 'average'), count(all, 'difficult'), '']);
  return { columns: ['Competency / skill', 'No. of items', '%', 'Easy', 'Average', 'Difficult', 'Item numbers'], rows };
}
