/**
 * interventionRunner.js — the Intervention Teacher runs by itself (numbered-workflow phase 7).
 *
 * After a test's scores are recorded (scoresRecorded.js; a few batches in a row give one run, after
 * `debounceMs`), on the KaTuro folder:
 *   1. the code part (exact, no AI; testIntervention.js): the item analysis, the class's mastery per
 *      competency, the learners below the line, the competencies to re-teach and their lessons
 *      (2. Lesson Plans)
 *   2. the AI part: strategies, a group activity and a remediation worksheet per competency. Never waited
 *      for: when the AI cannot answer, the code part is saved with a note and the AI part is tried again
 *      later (retryPending)
 *   3. saved in 7. Intervention Plans/<test name>/ (the name of 4. Tests and 5. Checked Papers; another
 *      test's folder of that name → "<test name> (2)"): <test name> - Item Analysis.xlsx, - Intervention
 *      Plan.docx, - Learning Materials.docx, and KaTuro intervention.json (what was made, from what).
 * Never twice for the same results (a fingerprint of the key and every learner's items). A run for new
 * results writes its files again, but a file the teacher changed is never overwritten: the new one is
 * saved beside it ("… (2).docx").
 *
 *   handle            the KaTuro folder (localFileSystem)
 *   enabled()         the Intervention Teacher's "Runs by itself" (agentRules autoRun)
 *   llm(request)      the AI (callDeskLLM: the teacher's own key first) → the JSON reply
 *   doc()             → Promise of { header, meta, signatures, fullName, eSignature } from the teacher's profile
 *                     (About you) and the saved e-signature (PNG bytes, or null): the plan's header and sign-off
 *   onDone(result)    one note per test (interventionAuto.js)
 */
import { flattenFileTree, readDirectoryRecursively, readFileBytes, writeFileToDirectory, fileExists, getAvailablePath, sha256Hex } from '../../localFileSystem.js';
import { loadTest, liveSheets } from '../bubble/tests.js';
import { checkedNameOf } from '../bubble/scanResults.js';
import { INTERVENTION_DIR, LESSON_PLANS_DIR, TEMPLATES_DIR } from '../katuroFolders.js';
import { MASTERY_THRESHOLD } from './learnerLog.js';
import { analyzeTest, resultsFingerprintText, lessonsFor, aiRequest, cleanAiPlan, planSpec, materialsSpec, MAX_WEAK } from './testIntervention.js';

export const STATE_FILE = 'KaTuro intervention.json';
const STATE_KIND = 'katuro-intervention';
const MAX_LESSON_FILES = 80;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const parseState = (text) => {
  try {
    const s = JSON.parse(text);
    return s?.kind === STATE_KIND ? s : null;
  } catch {
    return null;
  }
};

export function createInterventionRunner({
  handle,
  enabled = () => true,
  llm,
  doc = async () => ({ header: { deped: true }, meta: [], signatures: [], fullName: '', eSignature: null }),
  onDone = () => {},
  debounceMs = 2 * 60 * 1000,
  threshold = MASTERY_THRESHOLD,
  now = () => Date.now(),
  timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (t) => clearTimeout(t) },
}) {
  const readText = async (p) => new TextDecoder().decode(await readFileBytes(handle, p));
  const readIf = async (p) => ((await fileExists(handle, p)) ? readText(p) : '');
  const allPaths = async () => flattenFileTree(await readDirectoryRecursively(handle)).filter((f) => f.kind !== 'directory').map((f) => f.path);
  const waiting = new Map(); // testPath → timer
  let queue = Promise.resolve();
  const serial = (fn) => {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  };

  /** The test's folder in 7. Intervention Plans: its own (by its state file), else the first free name. */
  async function folderFor(testPath, quiz, paths) {
    const base = `${INTERVENTION_DIR}/${checkedNameOf(testPath, quiz)}`;
    for (let n = 1; n <= 50; n += 1) {
      const folder = n === 1 ? base : `${base} (${n})`;
      const raw = await readIf(`${folder}/${STATE_FILE}`);
      const state = raw ? parseState(raw) : null;
      if (state?.testPath === testPath) return { folder, state };
      // A folder of that name with other files (another test's, or the teacher's own): the next name.
      if (!raw && !paths.some((p) => p.startsWith(`${folder}/`))) return { folder, state: null };
    }
    throw new Error('7. Intervention Plans has too many folders with this test\'s name.');
  }

  /**
   * A file of the run: where it was saved before, overwritten only when it is still what KaTuroDesk wrote
   * (its hash); a file the teacher changed, or someone else's of that name, stays, and the new one goes beside it.
   */
  async function saveOwn(path, before, bytes, mime) {
    let target = before?.path || path;
    if (await fileExists(handle, target)) {
      const onDisk = await sha256Hex(await readFileBytes(handle, target));
      if (onDisk !== before?.sha) target = await getAvailablePath(handle, path);
    }
    await writeFileToDirectory(handle, target, bytes, mime);
    return { path: target, sha: await sha256Hex(bytes) };
  }

  /** The lesson plans of 2. Lesson Plans (not its templates), read. */
  async function lessonPlans(paths) {
    const { readDocument } = await import('../readers/index.js');
    const under = `${LESSON_PLANS_DIR.toLowerCase()}/`;
    const out = [];
    for (const path of paths.filter((p) => p.toLowerCase().startsWith(under) && !p.toLowerCase().startsWith(`${TEMPLATES_DIR.toLowerCase()}/`) && /\.docx$/i.test(p)).slice(0, MAX_LESSON_FILES)) {
      try {
        out.push({ path, parsed: await readDocument({ bytes: await readFileBytes(handle, path), name: path.split('/').pop() }) });
      } catch { /* a file that cannot be read teaches nothing here */ }
    }
    return out;
  }

  /**
   * One test, now. → { status: 'done' | 'unchanged' | 'nothing' | 'off', testPath, testName, folder, files, needHelp, reteach, aiPending }
   */
  async function runTest(testPath) {
    if (!enabled()) return { status: 'off', testPath };
    const paths = await allPaths();
    const have = new Set(paths);
    const { quiz, check, answerKey } = await loadTest({ path: testPath, readText });
    const testName = checkedNameOf(testPath, quiz);
    const sheets = liveSheets(check, (p) => have.has(p));
    const decisions = check?.decisions || {};
    const result = analyzeTest({ quiz, key: answerKey, sheets, decisions, threshold });
    if (!answerKey || !result.checked) return { status: 'nothing', testPath, testName };

    const fingerprint = await sha256Hex(new TextEncoder().encode(resultsFingerprintText(quiz, answerKey, sheets, decisions)));
    const { folder, state } = await folderFor(testPath, quiz, paths);
    if (state?.fingerprint === fingerprint && !state.aiPending) return { status: 'unchanged', testPath, testName, folder };

    // The AI part: never waited for (no answer → the code part is saved, tried again later).
    const weak = result.groups.slice(0, MAX_WEAK);
    const lessons = weak.length ? lessonsFor(weak, await lessonPlans(paths)) : new Map();
    let ai = null;
    if (weak.length) {
      try {
        ai = cleanAiPlan(await llm(aiRequest({ quiz, result, lessons, threshold })), weak.map((g) => g.skill));
        if (!ai.size) ai = null;
      } catch (err) {
        console.warn('The Intervention Teacher\'s AI part waits:', err?.message || err);
      }
    }
    const aiPending = Boolean(weak.length && !ai);

    const [{ buildDocx }, { buildItemAnalysisWorkbook }] = await Promise.all([import('../generators/docxFromSpec.js'), import('../generators/xlsxWriters.js')]);
    const d = await doc();
    const meta = { title: `Item Analysis - ${testName}`, testTitle: quiz.title, gradeSection: quiz.className || quiz.section || '', subject: '' };
    const docInfo = { header: d.header, signatures: d.signatures || [], meta: [...(d.meta || []), { label: 'Test', value: testName }] };
    const files = {};
    files.analysis = await saveOwn(`${folder}/${testName} - Item Analysis.xlsx`, state?.files?.analysis, await buildItemAnalysisWorkbook(result.analysis, meta), XLSX);
    let planBytes = await buildDocx(planSpec({ testName, result, lessons, ai, doc: docInfo, threshold }));
    if (d.eSignature && d.fullName) {
      try {
        const { signDocx } = await import('../generators/placeSignature.js');
        planBytes = (await signDocx(planBytes, d.eSignature, { fullName: d.fullName })).bytes;
      } catch { /* the plan without the e-signature */ }
    }
    files.plan = await saveOwn(`${folder}/${testName} - Intervention Plan.docx`, state?.files?.plan, planBytes, DOCX);
    const mSpec = materialsSpec({ testName, result, ai, doc: docInfo });
    if (mSpec) files.materials = await saveOwn(`${folder}/${testName} - Learning Materials.docx`, state?.files?.materials, await buildDocx(mSpec), DOCX);
    else if (state?.files?.materials) files.materials = state.files.materials;

    const reteach = weak.map((g) => g.skill);
    const next = { kind: STATE_KIND, version: 1, testPath, fingerprint, aiPending, madeAt: new Date(now()).toISOString(), needHelp: result.help.length, reteach, files };
    await writeFileToDirectory(handle, `${folder}/${STATE_FILE}`, JSON.stringify(next, null, 2), 'application/json');
    const out = { status: 'done', testPath, testName, folder, files: Object.values(files).map((f) => f.path), needHelp: result.help.length, checked: result.checked, reteach, aiPending };
    try { onDone(out); } catch { /* the files are saved */ }
    return out;
  }

  const runSafe = (testPath) => serial(() => runTest(testPath).catch((err) => {
    console.warn('The Intervention Teacher could not run:', err);
    return { status: 'error', testPath, message: err?.message || String(err) };
  }));

  return {
    /** A test's scores were recorded: its run waits a little (more batches may follow), then runs once. */
    onScoresRecorded({ testPath } = {}) {
      if (!testPath || !enabled()) return;
      if (waiting.has(testPath)) timers.clear(waiting.get(testPath));
      waiting.set(testPath, timers.set(() => {
        waiting.delete(testPath);
        runSafe(testPath);
      }, debounceMs));
    },
    /** One test now (tests; "run it again"). */
    runTest: (testPath) => runSafe(testPath),
    /** The plans whose AI part waits: tried again. */
    retryPending: () => serial(async () => {
      if (!enabled()) return [];
      const out = [];
      for (const p of (await allPaths()).filter((x) => x.startsWith(`${INTERVENTION_DIR}/`) && x.endsWith(`/${STATE_FILE}`))) {
        const state = parseState(await readIf(p));
        if (state?.aiPending && state.testPath) out.push(await runTest(state.testPath).catch((err) => ({ status: 'error', testPath: state.testPath, message: err?.message })));
      }
      return out;
    }),
    /** Every run that waits, now (KaTuroDesk closing; tests). */
    flush: () => {
      const tests = [...waiting.keys()];
      for (const t of tests) timers.clear(waiting.get(t));
      waiting.clear();
      return Promise.all(tests.map(runSafe));
    },
    stop: () => {
      for (const t of waiting.values()) timers.clear(t);
      waiting.clear();
    },
  };
}
