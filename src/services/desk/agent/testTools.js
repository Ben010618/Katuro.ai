/**
 * testTools.js — make_test: a whole Test for one class in one go.
 *
 *   "Make a 20-item quiz for Grade 7 - Rizal - Science on mixtures, counts as Written Work 3"
 *     → the AI writes the questions (JSON; topic and instructions masked), code checks them,
 *     → in the KaTuro folder, four folders with one name ("Grade 7 Rizal - Quiz 1"; the subject only when that
 *       section has more than one), elsewhere one Bubble Quizzes/… folder:
 *         4. Tests/Test Questions/<name>/    <title> - Test.docx (A4)
 *         4. Tests/Answer Keys/<name>/       <title> - Answer Key.docx
 *         4. Tests/TOS/<name>/               <title> - TOS.docx
 *         4. Tests/Test BubbleSheets/<name>/ <title> - Bubble Sheets.pdf (one per learner of the class record,
 *           in its order), KaTuro bubble quiz.json (the manifest: class, record file and column),
 *           KaTuro check.json (the key), Photos/
 *
 * Nothing is guessed: the class (a ready E-Class Record in 6. Score Sheets), the topic, the number of
 * items and the record column must be given, or KaTuro asks.
 */

import { normalizeDocumentSpec } from '../docSpec.js';
import { readClassRecord, studentNumbers, columnLabelOf, findRecordColumn, NO_LEARNERS_YET } from '../records/recordSheet.js';
import { termSheetsIn } from '../records/currentTerm.js';
import { classNameOfRecord, checkClassList, readinessText } from '../records/classRecords.js';
import { detectClassRecords, recordClassOf } from '../records/recordDetect.js';
import { needsInfo, gatherSourceText, handedBudget, headerFor, teacherSignatures, baseMeta } from './tools.js';
import { GROUNDING_RULES } from './grounding.js';
import { matchLearnerName } from '../generators/fillTemplates.js';
import { readPlan } from './interventionTools.js';
import { findLesson, followedText, lessonBrief, lessonOfGrade, lessonSkills, lessonsOf, skillsFor } from '../agents/lessonHandoff.js';
import { clean, stripLetter, level, partCounts, objectiveCount, hasParts, checkParts, partsPrompt, objectiveItems, bubbleParts, paperBlocks, keyBlocks, buildTos } from './testParts.js';

const LETTERS = ['A', 'B', 'C', 'D', 'E'];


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
    return { question, choices: opts, answer, skill: clean(it?.skill).slice(0, 120), level: level(it?.level) };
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

/** The skills a re-test is on: short, distinct, at most 8 (a lesson's own: 12, lessonHandoff). */
export const cleanSkills = (skills, max = 8) => [...new Map((Array.isArray(skills) ? skills : []).map((x) => clean(x).slice(0, 120)).filter(Boolean).map((x) => [x.toLowerCase(), x])).values()].slice(0, max);

/**
 * "ww3", "WW 3", "Written Work 3", "Written Works 3", "PT1", "Quarterly Assessment", "QA" → a column key.
 * The Examinations of DO 015 s.2026 (the Class Record Template): "ST 1"/"Summative Test 1" → qa1,
 * "ST 2" → qa2, "TE"/"Term Exam" → qa3 (findRecordColumn finds them in a record by their headers).
 */
export function columnKeyFrom(text) {
  let t = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (/^(st|summativetests?)([12])$/.test(t)) return `qa${t.slice(-1)}`;
  if (/^(te|termexam(ination)?)$/.test(t)) return 'qa3';
  t = t.replace(/^writtenworks?/, 'ww').replace(/^performancetasks?/, 'pt').replace(/^(quarterlyassessment|quarterlyexam(ination)?|periodicaltest|periodicalexam|quarterlytest)/, 'qa');
  if (t === 'qa') return 'qa1';
  return /^(ww|pt|qa)\d{1,2}$/.test(t) ? t : '';
}

/** "20 multiple choice (A to D), 10 true or false, 5 matching type" */
function describeParts(c) {
  return [
    c.mc && `${c.mc} multiple choice (A to ${LETTERS[c.choices - 1]})`,
    c.tf && `${c.tf} true or false`,
    c.match && `${c.match} matching type (${c.matchChoices} choices)`,
    c.id && `${c.id} identification`,
    c.essay && `${c.essay} essay (${c.essayPoints} points each)`,
  ].filter(Boolean).join(', ');
}

/** The Test Maker's easy · average · difficult rule as a line for the AI. */
function mixLine(mix) {
  const [e, a, d] = (/^(\d+)-(\d+)-(\d+)$/.exec(String(mix || '')) || [null, 60, 30, 10]).slice(1).map(Number);
  return `About ${e}% easy, ${a}% average and ${d}% difficult items; give each item its "level".`;
}

export const TEST_TOOLS = {
  sort_scanned_papers: {
    label: 'Sort scanned papers',
    description: "Sort the bubble sheets the teacher scanned on a copier or scanner (a PDF or pictures, one sheet per page) that are in 5. Checked Papers › Scans (or 5. Checked Papers › a class › Scans): each page's KaTuro code names its test, so the page goes into that test's Photos, ready for the check in Tests. Read on this computer (no AI). Pages without a readable code go to Scans › Not read; the scanned file to Scans › Sorted. Use it for \"sort/check my scanned papers\", \"the papers I scanned on the copier\".",
    args: '{}',
    async run(_args, ctx, report) {
      const { sortScans, waitingScans, scanPages, codeOnPage, SCANS_FOLDER } = await import('../bubble/scanSort.js');
      const paths = ctx.allFiles().map((f) => f.path);
      if (!waitingScans(paths).length) {
        return { summary: `No scanned papers are waiting. Save the scans (PDF, one sheet per page) in ${SCANS_FOLDER.replace(/\//g, ' › ')} and ask again.` };
      }
      if (typeof ctx.moveFile !== 'function') throw new Error('Sorting scanned papers works in the KaTuroDesk app.');
      const res = await sortScans({
        paths,
        readBytes: (p) => ctx.readBytes(p),
        pagesOf: scanPages,
        codeOf: codeOnPage,
        writeData: (p, bytes) => ctx.writeData(p, bytes, /\.png$/i.test(p) ? 'image/png' : 'image/jpeg', { overwrite: false }),
        moveFile: (p, folder) => ctx.moveFile(p, folder),
      }, report);
      const tests = Object.entries(res.sorted);
      // "Grade 7 Rizal - Quiz 1" (its name tells the class), or a test made before: "Quiz 1 (Grade 7 - Rizal - Science)".
      const nameOf = (folder) => {
        const parent = folder.split('/').slice(-2, -1)[0] || '';
        return /^test bubblesheets$/i.test(parent) ? folder.split('/').pop() : `${folder.split('/').pop()} (${parent})`;
      };
      const lines = tests.map(([folder, n]) => `${nameOf(folder)}: ${n} sheet(s)`);
      const summary = res.files
        ? `${res.pages} page(s) from ${res.files} scan(s): ${tests.length ? `sorted into ${lines.join('; ')}. Open each test in Tests → Check to read and score them.` : 'none had a KaTuro code of a test in this folder.'}${res.report.length ? ` ${res.report.join(' ')}` : ''}`
        : res.report.join(' ') || 'No scan could be read.';
      return { summary, ...(res.report.length ? { warnings: res.report } : {}) };
    },
  },
  make_test: {
    label: 'Make a test',
    description: "Make a whole TEST (or quiz) for one of the teacher's classes, ready to give and check with the KaTuro App: AI writes the questions on the topic or lesson (multiple choice with 4 or 5 choices, and the parts the teacher's rules or words add: true or false, matching type, identification, essay), then KaTuroDesk saves the test paper (Word), the answer key (Word), a Table of Specifications when the rules ask, and bubble sheets printed with each learner's name (and LRN) and sheet code from the class record, in its order (PDF). In the KaTuro folder a test has four folders with one name (\"Grade 10 Dao - Science - Quiz 1\"; the subject only when that section has more than one): 4. Tests/Test Questions/<name> (the test paper), 4. Tests/Answer Keys/<name>, 4. Tests/TOS/<name> and 4. Tests/Test BubbleSheets/<name> (the bubble sheets, with the record column remembered so the phone and the Test Checker can scan the sheets and record the scores). A class record with no learners yet is asked back; blankSheets = a number of blank sheets without names, only when the teacher asks for them. recordPath = the class's E-Class Record in 6. Score Sheets; column = where the scores go (e.g. \"Written Work 3\", \"PT 1\", \"Quarterly Assessment\"); sheet = the term's sheet, only when the teacher names the term (\"Term 2\").",
    args: '{ "recordPath": string, "topic": string, "items": number, "choices"?: 4|5, "column": string, "sheet"?: string, "title"?: string, "instructions"?: string, "sourcePaths"?: [string], "subject"?: string, "gradeLevel"?: string, "skills"?: [string] (a re-test on these skills only), "learners"?: [string] (only these learners get sheets), "fromPlan"?: true (a re-test from the class\'s intervention plan: its skills, or those of `skills`, and their learners), "lessonPath"?: string (a lesson plan (DLL/DLP): items on its competencies, each tagged with one; or depend on the write_document task that writes it), "tfItems"?: number, "matchItems"?: number (up to 8), "idItems"?: number, "essayItems"?: number, "essayPoints"?: number (more parts: true or false, matching type, identification, essay; items = the multiple choice part), "blankSheets"?: number (blank sheets without names, only when the teacher asks: the class record has no learners yet) }',
    async run({ recordPath, topic = '', items, choices = 4, column, sheet = '', title = '', instructions = '', sourcePaths = [], subject, gradeLevel, skills = [], learners: named = [], fromPlan = false, lessonPath = '', lessonPaths = [], tfItems = 0, matchItems = 0, idItems = 0, essayItems = 0, essayPoints = 10, mix = '', tos = false, testsFolder = '', blankSheets = 0 }, ctx, report, deps) {
      let focus = cleanSkills(skills, 100);
      // From the Lesson Plan Maker: the lesson's competencies are the test's skills (not a re-test).
      const lesson = lessonOfGrade(await findLesson({ lessonPath, lessonPaths, deps, ctx }), (recordPath && recordClassOf(recordPath)?.gradeLevel) || gradeLevel);
      const ofLesson = !focus.length && !fromPlan;
      sourcePaths = [...new Set([...sourcePaths, ...lessonsOf(lesson).map((l) => l.path).filter(Boolean)])];
      if (!clean(topic) && lesson) topic = lesson.title;
      let only = named;
      // 1. What the teacher must say (never guessed).
      // The class records: named so, or told by their Grade & Section and Learning Area cells.
      const records = await detectClassRecords(ctx.allFiles(), (p) => ctx.readParsed(p));
      if (!recordPath || !records.includes(recordPath)) {
        throw needsInfo(records.length
          ? `Which class is this test for? Your class records: ${records.slice(0, 6).map(classNameOfRecord).join('; ')}.`
          : 'Which class is this test for? Set up the class record first (6. Score Sheets/Grade 7 - Rizal - Science.xlsx): tell me the grade, section and subject, and attach your class list.');
      }
      if (!clean(topic) && !sourcePaths.length && !focus.length && !fromPlan) throw needsInfo('What topic or lesson should the test cover?');
      const counts = partCounts({ items: Number.isInteger(Number(items)) ? items : 0, choices, tfItems, matchItems, idItems, essayItems, essayPoints });
      if (!objectiveCount(counts)) throw needsInfo('How many items should the test have (1 to 100)? The bubble sheet needs at least one multiple choice, true or false or matching item.');
      const n = counts.mc;
      const k = counts.choices;
      const total = objectiveCount(counts);
      // The bubble sheet's limits, checked before the AI writes anything (100 items; one A4 sheet).
      const sheetParts = bubbleParts(counts);
      const { sheetLayout, NUMBER_VERSION, studentNumber } = await import('../bubble/layout.js');
      const fit = sheetLayout({ layout: NUMBER_VERSION, items: total, choices: k, parts: sheetParts });
      if (total > 100 || !fit.ok) throw needsInfo(`A bubble sheet (half of an A4 page) holds up to 100 items; this test has ${total} (${describeParts(counts)}). ${fit.ok ? 'Use fewer items.' : fit.error}`);

      // 2. The class record: its learners (for the sheets) and the column the scores go to.
      report(`Reading ${recordPath.split('/').pop()}…`);
      const parsedRecord = await ctx.readParsed(recordPath).catch(() => null);
      if (!parsedRecord?.sheets?.length || parsedRecord.notWorkbook) throw needsInfo(`I could not read ${recordPath.split('/').pop()} (it may be open in Excel, locked or damaged). Close or fix it, or move it out of 6. Score Sheets, then ask me again.`);
      // A record with a sheet per term: the term named, else the current one. The scores go there, whenever they come.
      const terms = termSheetsIn(parsedRecord.sheets.map((s) => s.name));
      const plainName = (x) => String(x).toLowerCase().replace(/\s+/g, '');
      const term = sheet ? terms.find((n) => plainName(n) === plainName(sheet)) : '';
      if (sheet && !term) throw needsInfo(`I could not find the sheet "${sheet}" in ${recordPath.split('/').pop()}. Which term do the scores go to?`);
      const where = { sheet: term };
      let record = readClassRecord(parsedRecord, where);
      // The sheets carry the record's learners, in its order (boys, then girls, as the record has them): never
      // invented. A record with none yet is asked back; blank sheets (no names) only when the teacher says so.
      const blanks = Math.min(200, Math.max(0, Math.floor(Number(blankSheets) || 0)));
      const blankOnly = record.error === NO_LEARNERS_YET && blanks > 0;
      if (blankOnly) record = readClassRecord(parsedRecord, { ...where, emptyOk: true });
      else if (record.error === NO_LEARNERS_YET) throw needsInfo(`${recordPath.split('/').pop()}: ${record.error} The bubble sheets are printed with each learner's name from it. Or should I make blank sheets (no names; each learner writes theirs)? Then say how many, for example "with 40 blank sheets".`);
      if (record.error) throw needsInfo(`${recordPath.split('/').pop()}: ${record.error} Tests are made for a class with a DepEd E-Class Record in 6. Score Sheets.`);
      if (!blankOnly && !record.ready) throw needsInfo(readinessText(recordPath.split('/').pop(), checkClassList(record.learners)));
      const exams = record.columns.filter((c) => c.examLabel).map(columnLabelOf);
      const choicesText = record.columns.filter((c) => !c.examLabel && (c.component !== 'qa' || c.n === 1)).slice(0, 25).map(columnLabelOf);
      // By the record's own headers first (ST 1, ST 2, TE), else by the usual names (Written Work 3, PT 1, QA).
      const key = columnKeyFrom(column);
      const col = findRecordColumn(record, column) || (key && !exams.length ? record.columns.find((c) => c.key === key) : null);
      if (!col) {
        throw needsInfo(`${column ? `I could not find "${column}" in ${recordPath.split('/').pop()}. ` : ''}Which column should this test's scores go to? For example: ${[...choicesText.filter((_, i) => i % 3 === 0).slice(0, 5), ...exams].join(', ')}.`);
      }
      const recordSheet = terms.length > 1 && terms.includes(record.sheet) ? record.sheet : '';
      const columnLabel = `${columnLabelOf(col)}${recordSheet ? ` (${recordSheet})` : ''}`;
      // A re-test from the Intervention Teacher's plan: its skills (or the ones asked for) and the learners on them.
      if (fromPlan) {
        const plan = await readPlan(classNameOfRecord(recordPath), ctx);
        if (!plan) throw needsInfo(`There is no intervention plan for ${classNameOfRecord(recordPath)} yet. Ask "Who needs intervention in ${classNameOfRecord(recordPath)}?" first.`);
        const groups = focus.length ? plan.skills.filter((g) => focus.some((x) => x.toLowerCase() === String(g.skill).toLowerCase())) : plan.skills;
        if (!groups.length) throw needsInfo(`The intervention plan of ${classNameOfRecord(recordPath)} has these skills: ${plan.skills.map((g) => g.skill).join('; ')}. Which one should the re-test cover?`);
        focus = cleanSkills(groups.map((g) => g.skill), 100);
        only = [...new Set(groups.flatMap((g) => g.learners || []))];
      }
      // A re-test for some learners only (the Intervention Teacher's plan): every name must be a learner of this class.
      let sheetLearners = record.learners;
      if (!blankOnly && Array.isArray(only) && only.some((x) => clean(x))) {
        const res = pickLearners(only, record.learners);
        if (res.unknown) throw needsInfo(`I could not find ${res.unknown.slice(0, 5).map((x) => `"${x}"`).join(', ')} in ${recordPath.split('/').pop()}. Use the names as they are in the class record.`);
        sheetLearners = res.picked;
      }
      // One item at least for every competency; what has no room is told, never dropped in silence.
      const room = total + counts.id + counts.essay;
      const { skills: lessonFocus, left } = ofLesson ? skillsFor(lesson, room) : { skills: [], left: focus.slice(room) };
      focus = focus.slice(0, room);
      const className = classNameOfRecord(recordPath);
      const cls = recordClassOf(recordPath) || {}; // its cells' Grade & Section and Learning Area, else its name
      const area = subject || cls.subject;
      const grade = gradeLevel || cls.gradeLevel;

      // 3. The questions (AI; the teacher's words masked), checked by code; one retry.
      report(sourcePaths.length ? `Reading ${sourcePaths.length} source file(s)…` : 'Writing the questions…');
      const { text, visionParts } = await gatherSourceText(sourcePaths, ctx, handedBudget(deps));
      const curriculum = ctx.curriculumHint(area, grade, `${topic} ${instructions}`);
      const letters = LETTERS.slice(0, k).join(', ');
      const ask = (fix = '') => ctx.llm({
        system: `You are KaTuro, a DepEd (Philippines) co-teacher who writes fair, clear multiple-choice tests aligned with the MATATAG curriculum.\n${GROUNDING_RULES}`,
        prompt: [
          `Write a test${area ? ` in ${area}` : ''}${grade ? ` for ${grade}` : ''}: ${describeParts(counts)}.`,
          clean(topic) ? `Topic / lesson: ${ctx.masker.mask(clean(topic))}` : '',
          focus.length ? `This is a RE-TEST: write items ONLY on these skills, spread evenly, and use exactly these texts as each item's "skill": ${focus.map((x) => `"${ctx.masker.mask(x)}"`).join(', ')}.` : '',
          lessonFocus.length ? `${lessonBrief(lesson, ctx.masker.mask)}\nWrite the items on these competencies, spread evenly, at least one item for each, and use exactly these texts as each item's "skill": ${lessonFocus.map((x) => `"${ctx.masker.mask(x)}"`).join(', ')}.` : '',
          instructions ? `Teacher's instructions: ${ctx.masker.mask(instructions)}` : '',
          title ? `Title: ${ctx.masker.mask(title)}` : '',
          curriculum,
          text ? `\nSource files (use their actual content):\n${text}` : '',
          `\nReturn ONLY JSON: {"title": string, "directions": string, "items": ${n ? `exactly ${n} [{"question": string, "choices": [${k} strings, without letters], "answer": one of ${letters}, "skill": string, "level": "easy"|"average"|"difficult"}]` : '[]'}${partsPrompt(counts).map((l) => `, ${l}`).join('')}}.`,
          `Each item's "skill" is the learning competency it checks${focus.length || lessonFocus.length ? ', word for word as given above' : ", in at most 10 words (use the curriculum's competency when one is given)"}. Items that check the same competency use exactly the same "skill" text${focus.length || lessonFocus.length ? '' : '; aim for 2 to 5 skills in the test'}.`,
          n ? `Multiple choice: exactly ${n} items, each with exactly ${k} different choices and exactly one correct answer. Spread the correct letters across ${letters}. No "all of the above" or "none of the above".` : '',
          `${mixLine(mix)} Age-appropriate language.`,
          fix ? `\nYour last answer had these problems; fix them: ${fix}` : '',
        ].filter(Boolean).join('\n'),
        parts: visionParts,
        json: true,
        maxTokens: Math.min(16000, 1500 + (total + counts.id) * 220 + counts.essay * 300),
      });
      const given = focus.length ? focus : lessonFocus;
      const checkAll = (answer) => {
        const raw = ctx.masker.respell(answer, given);
        const mc = validateTestJson(raw, { items: n, choices: k });
        const more = checkParts(raw, counts);
        const problems = [...(mc.ok ? [] : mc.problems), ...more.problems];
        return problems.length ? { ok: false, problems } : { ok: true, test: { ...mc.test, mc: mc.test.items, tf: more.tf, match: more.match, id: more.id, essay: more.essay } };
      };
      let checked = checkAll(ctx.masker.unmask(await ask()));
      if (!checked.ok) {
        report('Fixing a few questions…');
        checked = checkAll(ctx.masker.unmask(await ask(checked.problems.slice(0, 8).join(' '))));
      }
      if (!checked.ok) throw new Error(`The questions did not come out right (${checked.problems.slice(0, 3).join(' ')}). Please try again.`);
      const test = checked.test;
      const objective = objectiveItems(test.mc, test);
      // On a re-test, an item's skill is written as the teacher's skill (the learner log groups them).
      // A learner's name in it may come back in another order: compared with the names hidden.
      const sameSkill = (a, b) => a.toLowerCase() === b.toLowerCase() || ctx.masker.same(a, b);
      if (given.length) for (const it of [...objective, ...test.id, ...test.essay]) it.skill = given.find((x) => sameSkill(x, it.skill)) || it.skill;
      const testTitle = clean(title) || (focus.length && !clean(topic) ? `Re-test - ${focus[0]}` : '') || test.title || `${clean(topic) || 'Test'}`;
      const answerKey = objective.map((it) => it.answer);

      // 4. The folders, one name for every part (the paper, the sheets, the key, the TOS): "Grade 10 Dao - Science - Quiz 1"; the
      // subject only when the teacher has this section in more than one subject (by the class records' cells).
      const B = await import('../bubble/quiz.js');
      const nameOfTest = cls.gradeLevel && cls.section ? B.testNameFor(cls, testTitle, records.map((p) => recordClassOf(p))) : B.testName({}, `${className} - ${testTitle}`);
      const numbers = studentNumbers(record.learners);
      const made = B.newQuiz({
        title: testTitle,
        testName: nameOfTest,
        section: cls.gradeLevel && cls.section ? [`${cls.gradeLevel} ${cls.section}`, cls.subject].filter(Boolean).join(' - ') : className, // printed on the sheets
        className,
        recordPath,
        column: col.key,
        columnLabel,
        recordSheet,
        items: total,
        choices: k,
        ...(sheetParts ? { parts: sheetParts } : {}),
        layout: NUMBER_VERSION, // A4 landscape, two sheets on a page, with the student number to shade
        paper: 'a4',
        perPage: 2,
        blanks: blankOnly ? blanks : 0,
        learners: sheetLearners.map((l) => ({ name: l.name, lrn: l.lrn, number: numbers.get(l) })),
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
        paper: 'a4',
        header: headerFor(ctx),
        meta,
        blocks: paperBlocks(test, counts, { directions: test.directions }),
        signatures: teacherSignatures(ctx),
      });
      const keySpec = normalizeDocumentSpec({
        title: `${testTitle} - Answer Key`,
        paper: 'a4',
        header: headerFor(ctx),
        meta: [...meta, { label: 'Counts as', value: columnLabel }],
        blocks: [
          ...keyBlocks(test, counts),
          ...(quiz.learners.length ? [
            { type: 'heading', level: 1, text: 'Student numbers (shaded on the bubble sheet)' },
            { type: 'table', columns: ['Student number', 'Learner'], rows: quiz.learners.map((l) => [studentNumber(l.n), l.name]) },
          ] : []),
        ],
        signatures: teacherSignatures(ctx),
      });
      // Chosen against the disk and held, so two tests made at once never share a name (" (2)" in both parts).
      // In the class's week folder when the Test Maker's rules say so (1. Learning Materials/Learning Materials/Math 7/Term 2 Week 3/Test - <title>): one folder.
      const folder = await B.claimQuizFolder(quiz, { home: Boolean(ctx.katuroHome), exists: (p) => ctx.exists(p), base: clean(testsFolder) });
      const questions = B.questionsFolderOf(folder);
      let paperFile;
      let keyFile;
      let tosFile = null;
      try {
        paperFile = await ctx.saveOutput(`${name} - Test.docx`, await buildDocx(paperSpec), 'docx', questions);
        keyFile = await ctx.saveOutput(`${name} - Answer Key.docx`, await buildDocx(keySpec), 'docx', B.keysFolderOf(folder));
        if (tos === true) {
          const tosSpec = normalizeDocumentSpec({
            title: `${testTitle} - Table of Specifications`,
            paper: 'a4',
            header: headerFor(ctx),
            meta,
            blocks: [{ type: 'table', ...buildTos(test) }],
            signatures: teacherSignatures(ctx),
          });
          tosFile = await ctx.saveOutput(`${name} - TOS.docx`, await buildDocx(tosSpec), 'docx', B.tosFolderOf(folder));
        }
      } catch (err) {
        B.releaseQuizFolder(folder);
        throw err;
      }

      // 6. The bubble sheets, the manifest (never over another test's), the key, the Photos folder.
      const sheetsText = blankOnly ? `${blanks} blank bubble sheets (no names: each learner writes theirs)` : `the bubble sheets for ${quiz.learners.length} learners`;
      report(`Making ${blankOnly ? blanks : quiz.learners.length} bubble sheets…`);
      const { pdf: pdfFile } = await B.writeQuizFolder({
        quiz,
        folder,
        write: (p, content, mime, opts) => ctx.writeData(p, content, mime, opts),
        writePdf: (p, bytes) => ctx.saveOutput(p.split('/').pop(), bytes, 'pdf', folder),
        remove: (p) => ctx.removeOwnOutput?.(p),
        // The skill of every item, for the learner log (the Test Checker, Test Encoder and Intervention Teacher read it).
        extra: { testPaper: paperFile.path, answerKeyDoc: keyFile.path, ...(tosFile ? { tosDoc: tosFile.path } : {}), skills: objective.map((it) => it.skill) },
        key: answerKey,
      });

      const warnings = [];
      if (col.filled) warnings.push(`${columnLabel} already has ${col.filled} score(s) in ${className}; recording will ask before replacing them.`);
      if (col.hps !== null && col.hps !== total) warnings.push(`${columnLabel} has ${col.hps} as its highest possible score, not ${total}. ${col.filled ? `The scores can only be recorded after that is the same: make the test ${col.hps} items, or use another column.` : `It has no scores yet, so it becomes ${total} when this test's scores go in.`}`);
      if (counts.id || counts.essay) warnings.push(`The bubble sheet scores the first ${total} items only; check the ${[counts.id && 'identification', counts.essay && 'essay'].filter(Boolean).join(' and ')} part on the test paper and add those points yourself.`);
      const quoted = (xs) => `${xs.slice(0, 8).map((x) => `"${x}"`).join('; ')}${xs.length > 8 ? `; and ${xs.length - 8} more` : ''}`;
      if (left.length) warnings.push(`${room} item${room === 1 ? '' : 's'} cannot check every competency, so ${left.length === 1 ? 'this one is' : 'these are'} not in the test: ${quoted(left)}. Ask for more items to add ${left.length === 1 ? 'it' : 'them'}.`);
      const tagged = new Set([...objective, ...test.id, ...test.essay].map((it) => it.skill.toLowerCase()));
      const unchecked = given.filter((x) => !tagged.has(x.toLowerCase()));
      if (unchecked.length) warnings.push(`No item is marked for ${quoted(unchecked)}. Please check the test paper.`);
      const unread = ofLesson ? lessonsOf(lesson).filter((l) => !lessonSkills(l).length) : [];
      if (unread.length) warnings.push(`I could not find the competencies of ${unread.map((l) => l.title).join('; ')}; I only read its text.`);
      const what = hasParts(counts) ? describeParts(counts) : `${n} items (A to ${LETTERS[k - 1]})`;
      return {
        summary: `Made "${testTitle}" for ${className}: ${what}, counts as ${columnLabel}${followedText(lesson)}. ${ctx.weeksLine ? `${ctx.weeksLine} ` : ''}${questions !== folder ? `In 4. Tests, under "${folder.split('/').pop()}": the test paper in Test Questions, ${sheetsText} in Test BubbleSheets, the answer key in Answer Keys${tosFile ? ', the Table of Specifications in TOS' : ''}.` : `Everything is in ${folder}: the test paper (${paperFile.name}), the answer key (${keyFile.name})${tosFile ? `, the Table of Specifications (${tosFile.name})` : ''} and ${sheetsText} (${pdfFile.name}).`} Print the bubble sheets; then scan them with the KaTuro App (Camera → Test papers).${warnings.length ? ` Note: ${warnings.join(' ')}` : ''}`,
        warnings,
        artifacts: [{ type: 'files', title: `Test: ${testTitle}`, subtitle: `${className} · ${total + counts.id} items${counts.essay ? ` + ${counts.essay} essay` : ''} · ${columnLabel}`, files: [paperFile, keyFile, ...(tosFile ? [tosFile] : []), pdfFile] }],
        data: { folder, questionsFolder: questions, quizPath: `${folder}/${B.QUIZ_FILE}` },
      };
    },
  },
};
