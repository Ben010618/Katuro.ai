/**
 * testTools.js — make_test: a whole Test for one class in one go.
 *
 *   "Make a 20-item quiz for Grade 7 - Rizal - Science on mixtures, counts as Written Work 3"
 *     → the AI writes the questions (JSON; topic and instructions masked), code checks them,
 *     → Lessons/Tests/<class>/<title>/ (in the KaTuro folder; elsewhere Bubble Quizzes/…):
 *         <title> - Test.docx, <title> - Answer Key.docx, <title> - Bubble Sheets.pdf (one per learner
 *         of the class record), KaTuro bubble quiz.json (the manifest: class, record file and column),
 *         KaTuro check.json (the key), Photos/
 *
 * Nothing is guessed: the class (a ready E-Class Record in Records), the topic, the number of
 * items and the record column must be given, or KaTuro asks.
 */

import { normalizeDocumentSpec } from '../docSpec.js';
import { readClassRecord, columnLabelOf } from '../records/recordSheet.js';
import { isClassRecordPath, classNameOfRecord, parseClassRecordFileName, checkClassList, readinessText } from '../records/classRecords.js';
import { needsInfo, gatherSourceText, headerFor, teacherSignatures, baseMeta } from './tools.js';
import { GROUNDING_RULES } from './grounding.js';
import { matchLearnerName } from '../generators/fillTemplates.js';
import { readPlan } from './interventionTools.js';
import { findLesson, lessonSkills, lessonBrief } from '../agents/lessonHandoff.js';

const LETTERS = ['A', 'B', 'C', 'D', 'E'];
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const stripLetter = (s) => clean(s).replace(/^\(?[A-Ea-e][.)]\s+/, '');

/**
 * The AI's test, checked: N items, each with a question, `choices` distinct non-empty choices
 * and an answer that is one of the letters. Each item keeps the skill (learning competency) it
 * checks, for the learner log; an item without one is tagged '' (the test's title counts then).
 *   raw: { title, directions, items: [{ question, choices: [...], answer: 'A', skill?: string }] }
 * → { ok: true, test: { title, directions, items } } or { ok: false, problems: [text] }
 */
export function validateTestJson(raw, { items, choices }) {
  const problems = [];
  const letters = LETTERS.slice(0, choices);
  const list = Array.isArray(raw?.items) ? raw.items : [];
  if (list.length < items) problems.push(`There are ${list.length} items, but ${items} were asked for.`);
  const out = list.slice(0, items).map((it, i) => {
    const n = i + 1;
    const question = clean(it?.question);
    const opts = (Array.isArray(it?.choices) ? it.choices : []).map(stripLetter);
    if (!question) problems.push(`Item ${n} has no question.`);
    if (opts.length !== choices || opts.some((c) => !c)) problems.push(`Item ${n} needs exactly ${choices} choices.`);
    else if (new Set(opts.map((c) => c.toLowerCase())).size !== opts.length) problems.push(`Item ${n} has the same choice twice.`);
    // The answer: a letter ("B", "b.", "(B)"), or the text of one of the choices.
    const a = clean(it?.answer);
    let answer = (a.match(/^\(?([A-Ea-e])\)?\.?$/) || [])[1]?.toUpperCase() || null;
    if (!answer && a) {
      const j = opts.findIndex((c) => c.toLowerCase() === stripLetter(a).toLowerCase());
      if (j >= 0) answer = letters[j];
    }
    if (!answer || !letters.includes(answer)) problems.push(`Item ${n}: the answer must be one of ${letters.join(', ')}.`);
    return { question, choices: opts, answer, skill: clean(it?.skill).slice(0, 120) };
  });
  if (problems.length) return { ok: false, problems };
  return { ok: true, test: { title: clean(raw?.title), directions: clean(raw?.directions), items: out } };
}

/**
 * The learners a re-test is for, from the names the teacher (or the Intervention Teacher's plan) gave: each name must
 * match exactly one learner of the class record (the same name check as recording scores).
 * → { picked: [learners of the record, in its order] } or { unknown: [names] }
 */
export function pickLearners(names, learners) {
  const unknown = [];
  const chosen = new Set();
  for (const name of names.map(clean).filter(Boolean)) {
    const hits = learners.filter((l) => matchLearnerName(name, l.name) >= 0.85);
    if (hits.length === 1) chosen.add(hits[0]);
    else unknown.push(name);
  }
  return unknown.length ? { unknown } : { picked: learners.filter((l) => chosen.has(l)) };
}

/** The skills a re-test is on: short, distinct, at most 8. */
export const cleanSkills = (skills) => [...new Map((Array.isArray(skills) ? skills : []).map((x) => clean(x).slice(0, 120)).filter(Boolean).map((x) => [x.toLowerCase(), x])).values()].slice(0, 8);

/** "ww3", "WW 3", "Written Work 3", "Written Works 3", "PT1", "Quarterly Assessment", "QA" → a column key. */
export function columnKeyFrom(text) {
  let t = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  t = t.replace(/^writtenworks?/, 'ww').replace(/^performancetasks?/, 'pt').replace(/^(quarterlyassessment|quarterlyexam(ination)?|periodicaltest|periodicalexam|quarterlytest)/, 'qa');
  if (t === 'qa') return 'qa1';
  return /^(ww|pt|qa)\d{1,2}$/.test(t) ? t : '';
}

/** One of the per-page settings that fits this many items (bigger sheets when needed). */
async function sheetSettings(items, choices) {
  const { capacities } = await import('../bubble/layout.js');
  const caps = capacities('a4', choices);
  const perPage = [4, 2, 1].find((k) => items <= caps[k]) || 1;
  return { paper: 'a4', perPage };
}

export const TEST_TOOLS = {
  make_test: {
    label: 'Make a test',
    description: "Make a whole TEST (or quiz) for one of the teacher's classes, ready to give and check with the KaTuro App: AI writes the multiple-choice questions (4 or 5 choices) on the topic or lesson, then KaTuroDesk saves the test paper (Word), the answer key (Word) and bubble sheets printed with each learner's name and LRN from the class record (PDF) in the test's own folder (Lessons/Tests/<class>/<title>), with the key and the record column remembered so the phone can scan the sheets and record the scores. recordPath = the class's E-Class Record in Records; column = where the scores go (e.g. \"Written Work 3\", \"PT 1\", \"Quarterly Assessment\").",
    args: '{ "recordPath": string, "topic": string, "items": number, "choices"?: 4|5, "column": string, "title"?: string, "instructions"?: string, "sourcePaths"?: [string], "subject"?: string, "gradeLevel"?: string, "skills"?: [string] (a re-test on these skills only), "learners"?: [string] (only these learners get sheets), "fromPlan"?: true (a re-test from the class\'s intervention plan: its skills, or those of `skills`, and their learners), "lessonPath"?: string (a lesson plan (DLL/DLP): items on its competencies, each tagged with one; or depend on the write_document task that writes it) }',
    async run({ recordPath, topic = '', items, choices = 4, column, title = '', instructions = '', sourcePaths = [], subject, gradeLevel, skills = [], learners: named = [], fromPlan = false, lessonPath = '' }, ctx, report, deps) {
      let focus = cleanSkills(skills);
      // From the Lesson Plan Maker: the lesson's competencies are the test's skills (not a re-test).
      const lesson = await findLesson({ lessonPath, deps, ctx });
      const lessonFocus = !focus.length && !fromPlan ? cleanSkills(lessonSkills(lesson)) : [];
      if (lesson?.path) sourcePaths = [...new Set([...sourcePaths, lesson.path])];
      if (!clean(topic) && lesson) topic = lesson.title;
      let only = named;
      // 1. What the teacher must say (never guessed).
      const records = ctx.allFiles().map((f) => f.path).filter(isClassRecordPath);
      if (!isClassRecordPath(recordPath)) {
        throw needsInfo(records.length
          ? `Which class is this test for? Your class records: ${records.slice(0, 6).map(classNameOfRecord).join('; ')}.`
          : 'Which class is this test for? Set up the class record first (Records/Grade 7 - Rizal - Science.xlsx): tell me the grade, section and subject, and attach your class list.');
      }
      if (!clean(topic) && !sourcePaths.length && !focus.length && !fromPlan) throw needsInfo('What topic or lesson should the test cover?');
      const n = Number(items);
      if (!Number.isInteger(n) || n < 1 || n > 100) throw needsInfo('How many items should the test have (1 to 100)?');
      const k = Number(choices) === 5 ? 5 : 4;

      // 2. The class record: its learners (for the sheets) and the column the scores go to.
      report(`Reading ${recordPath.split('/').pop()}…`);
      const record = readClassRecord(await ctx.readParsed(recordPath));
      if (record.error) throw needsInfo(`${recordPath.split('/').pop()}: ${record.error} Tests are made for a class with a DepEd E-Class Record in Records.`);
      if (!record.ready) throw needsInfo(readinessText(recordPath.split('/').pop(), checkClassList(record.learners)));
      const choicesText = record.columns.filter((c) => c.component !== 'qa' || c.n === 1).slice(0, 25).map(columnLabelOf);
      const key = columnKeyFrom(column);
      const col = key ? record.columns.find((c) => c.key === key) : null;
      if (!col) {
        throw needsInfo(`${column ? `I could not find "${column}" in ${recordPath.split('/').pop()}. ` : ''}Which column should this test's scores go to? For example: ${choicesText.filter((_, i) => i % 3 === 0).slice(0, 5).join(', ')}.`);
      }
      const columnLabel = columnLabelOf(col);
      // A re-test from the Intervention Teacher's plan: its skills (or the ones asked for) and the learners on them.
      if (fromPlan) {
        const plan = await readPlan(classNameOfRecord(recordPath), ctx);
        if (!plan) throw needsInfo(`There is no intervention plan for ${classNameOfRecord(recordPath)} yet. Ask "Who needs intervention in ${classNameOfRecord(recordPath)}?" first.`);
        const groups = focus.length ? plan.skills.filter((g) => focus.some((x) => x.toLowerCase() === String(g.skill).toLowerCase())) : plan.skills;
        if (!groups.length) throw needsInfo(`The intervention plan of ${classNameOfRecord(recordPath)} has these skills: ${plan.skills.map((g) => g.skill).join('; ')}. Which one should the re-test cover?`);
        focus = cleanSkills(groups.map((g) => g.skill));
        only = [...new Set(groups.flatMap((g) => g.learners || []))];
      }
      // A re-test for some learners only (the Intervention Teacher's plan): every name must be a learner of this class.
      let sheetLearners = record.learners;
      if (Array.isArray(only) && only.some((x) => clean(x))) {
        const res = pickLearners(only, record.learners);
        if (res.unknown) throw needsInfo(`I could not find ${res.unknown.slice(0, 5).map((x) => `"${x}"`).join(', ')} in ${recordPath.split('/').pop()}. Use the names as they are in the class record.`);
        sheetLearners = res.picked;
      }
      const className = classNameOfRecord(recordPath);
      const cls = parseClassRecordFileName(recordPath) || {};
      const area = subject || cls.subject;
      const grade = gradeLevel || cls.gradeLevel;

      // 3. The questions (AI; the teacher's words masked), checked by code; one retry.
      report(sourcePaths.length ? `Reading ${sourcePaths.length} source file(s)…` : 'Writing the questions…');
      const { text, visionParts } = await gatherSourceText(sourcePaths, ctx);
      const curriculum = ctx.curriculumHint(area, grade, `${topic} ${instructions}`);
      const letters = LETTERS.slice(0, k).join(', ');
      const ask = (fix = '') => ctx.llm({
        system: `You are KaTuro, a DepEd (Philippines) co-teacher who writes fair, clear multiple-choice tests aligned with the MATATAG curriculum.\n${GROUNDING_RULES}`,
        prompt: [
          `Write a ${n}-item multiple-choice test${area ? ` in ${area}` : ''}${grade ? ` for ${grade}` : ''}.`,
          clean(topic) ? `Topic / lesson: ${ctx.masker.mask(clean(topic))}` : '',
          focus.length ? `This is a RE-TEST: write items ONLY on these skills, spread evenly, and use exactly these texts as each item's "skill": ${focus.map((x) => `"${ctx.masker.mask(x)}"`).join(', ')}.` : '',
          lessonFocus.length ? `${lessonBrief(lesson, ctx.masker.mask)}\nWrite the items on these competencies, spread evenly, and use exactly these texts as each item's "skill": ${lessonFocus.map((x) => `"${ctx.masker.mask(x)}"`).join(', ')}.` : '',
          instructions ? `Teacher's instructions: ${ctx.masker.mask(instructions)}` : '',
          title ? `Title: ${ctx.masker.mask(title)}` : '',
          curriculum,
          text ? `\nSource files (use their actual content):\n${text}` : '',
          `\nReturn ONLY JSON: {"title": string, "directions": string, "items": [{"question": string, "choices": [${k} strings, without letters], "answer": one of ${letters}, "skill": string}]}.`,
          'Each item\'s "skill" is the learning competency it checks, in at most 10 words (use the curriculum\'s competency when one is given). Items that check the same competency use exactly the same "skill" text; aim for 2 to 5 skills in the test.',
          `Exactly ${n} items, each with exactly ${k} different choices and exactly one correct answer. Spread the correct letters across ${letters}. No "all of the above" or "none of the above". Age-appropriate language.`,
          fix ? `\nYour last answer had these problems; fix them: ${fix}` : '',
        ].filter(Boolean).join('\n'),
        parts: visionParts,
        json: true,
        maxTokens: Math.min(16000, 1500 + n * 220),
      });
      let checked = validateTestJson(ctx.masker.unmask(await ask()), { items: n, choices: k });
      if (!checked.ok) {
        report('Fixing a few questions…');
        checked = validateTestJson(ctx.masker.unmask(await ask(checked.problems.slice(0, 8).join(' '))), { items: n, choices: k });
      }
      if (!checked.ok) throw new Error(`The questions did not come out right (${checked.problems.slice(0, 3).join(' ')}). Please try again.`);
      const test = checked.test;
      // On a re-test, an item's skill is written as the teacher's skill (the learner log groups them).
      const given = focus.length ? focus : lessonFocus;
      if (given.length) for (const it of test.items) it.skill = given.find((x) => x.toLowerCase() === it.skill.toLowerCase()) || it.skill;
      const testTitle = clean(title) || (focus.length && !clean(topic) ? `Re-test - ${focus[0]}` : '') || test.title || `${clean(topic) || 'Test'}`;
      const answerKey = test.items.map((it) => it.answer);

      // 4. The folder: Lessons/Tests/<class>/<title> in the KaTuro folder, a free name.
      const B = await import('../bubble/quiz.js');
      const made = B.newQuiz({
        title: testTitle,
        section: className,
        className,
        recordPath,
        column: col.key,
        columnLabel,
        items: n,
        choices: k,
        ...(await sheetSettings(n, k)),
        blanks: 0,
        learners: sheetLearners.map((l) => ({ name: l.name, lrn: l.lrn })),
        listPath: recordPath,
      });
      if (!made.ok) throw new Error(made.problems.join(' '));
      const quiz = made.quiz;
      const name = B.fileTitle(testTitle);

      // 5. The test paper, the answer key, the bubble sheets.
      report('Building the test paper and the answer key…');
      const { buildDocx } = await import('../generators/docxFromSpec.js');
      const meta = baseMeta(ctx, [{ label: 'Class', value: className }, { label: 'Learning Area', value: area || '' }]);
      const paperSpec = normalizeDocumentSpec({
        title: testTitle,
        header: headerFor(ctx),
        meta,
        blocks: [
          { type: 'paragraph', text: `**Directions:** ${test.directions || `Read each question carefully. Shade the circle of the letter of the correct answer on your bubble sheet.`}` },
          { type: 'questions', items: test.items.map(({ question, choices: c }) => ({ question, choices: c })), showAnswers: false },
        ],
        signatures: teacherSignatures(ctx),
      });
      const keySpec = normalizeDocumentSpec({
        title: `${testTitle} - Answer Key`,
        header: headerFor(ctx),
        meta: [...meta, { label: 'Counts as', value: columnLabel }],
        blocks: [
          { type: 'table', columns: ['Item', 'Answer', 'Correct choice', 'Skill'], rows: test.items.map((it, i) => [String(i + 1), it.answer, it.choices[LETTERS.indexOf(it.answer)], it.skill]) },
          { type: 'paragraph', text: `Key: ${answerKey.join('')}` },
        ],
        signatures: teacherSignatures(ctx),
      });
      // Chosen against the disk and held, so two tests made at once never share a folder.
      const folder = await B.claimQuizFolder(quiz, { home: Boolean(ctx.katuroHome), exists: (p) => ctx.exists(p) });
      let paperFile;
      let keyFile;
      try {
        paperFile = await ctx.saveOutput(`${name} - Test.docx`, await buildDocx(paperSpec), 'docx', folder);
        keyFile = await ctx.saveOutput(`${name} - Answer Key.docx`, await buildDocx(keySpec), 'docx', folder);
      } catch (err) {
        B.releaseQuizFolder(folder);
        throw err;
      }

      // 6. The bubble sheets, the manifest (never over another test's), the key, the Photos folder.
      report(`Making ${quiz.learners.length} bubble sheets…`);
      const { pdf: pdfFile } = await B.writeQuizFolder({
        quiz,
        folder,
        write: (p, content, mime, opts) => ctx.writeData(p, content, mime, opts),
        writePdf: (p, bytes) => ctx.saveOutput(p.split('/').pop(), bytes, 'pdf', folder),
        remove: (p) => ctx.removeOwnOutput?.(p),
        // The skill of every item, for the learner log (the Test Checker, Test Encoder and Intervention Teacher read it).
        extra: { testPaper: paperFile.path, answerKeyDoc: keyFile.path, skills: test.items.map((it) => it.skill) },
        key: answerKey,
      });

      const warnings = [];
      if (col.filled) warnings.push(`${columnLabel} already has ${col.filled} score(s) in ${className}; recording will ask before replacing them.`);
      if (col.hps !== null && col.hps !== n) warnings.push(`${columnLabel} has ${col.hps} as its highest possible score, not ${n}.`);
      return {
        summary: `Made "${testTitle}" for ${className}: ${n} items (A to ${LETTERS[k - 1]}), counts as ${columnLabel}. Everything is in ${folder}: the test paper (${paperFile.name}), the answer key (${keyFile.name}) and the bubble sheets for ${quiz.learners.length} learners (${pdfFile.name}). Print the bubble sheets; then scan them with the KaTuro App (Camera → Test papers).${warnings.length ? ` Note: ${warnings.join(' ')}` : ''}`,
        warnings,
        artifacts: [{ type: 'files', title: `Test: ${testTitle}`, subtitle: `${className} · ${n} items · ${columnLabel}`, files: [paperFile, keyFile, pdfFile] }],
        data: { folder, quizPath: `${folder}/${B.QUIZ_FILE}` },
      };
    },
  },
};
