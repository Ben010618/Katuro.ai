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
 *   privacy()         Names protected (the chat's privacyMode): the AI request goes through the name masker
 *   llm(request)      the AI (callDeskLLM: the teacher's own key first) → the JSON reply
 *   doc()             → Promise of { header, meta, signatures, fullName, eSignature } from the teacher's profile
 *                     (About you) and the saved e-signature (PNG bytes, or null): the plan's header and sign-off
 *   onDone(result)    one note per test (interventionAuto.js): new results, the AI part just written, or
 *                     status 'gave_up' (the AI could not write it after MAX_TRIES, or its files could not be
 *                     saved: `unsaved`; the teacher can try again)
 */
import { flattenFileTree, readDirectoryRecursively, readFileBytes, writeFileToDirectory, fileExists, getAvailablePath, sha256Hex } from '../../localFileSystem.js';
import { loadTest, liveSheets, listTests } from '../bubble/tests.js';
import { folderClass, gradeIn, gradeKey, subjectKey } from '../teaching/learningAreas.js';
import { checkedNameOf } from '../bubble/scanResults.js';
import { INTERVENTION_DIR, LESSON_PLANS_DIR, TEMPLATES_DIR } from '../katuroFolders.js';
import { MASTERY_THRESHOLD } from './learnerLog.js';
import { MAX_TRIES, isDue, retryAfter } from '../backoff.js';
import { analyzeTest, resultsFingerprintText, lessonsFor, aiRequest, cleanAiPlan, planSpec, materialsSpec, MAX_WEAK } from './testIntervention.js';

export { MAX_TRIES };
export const STATE_FILE = 'KaTuro intervention.json';
const STATE_KIND = 'katuro-intervention';
const MAX_LESSON_FILES = 80;
/**
 * When the Intervention Teacher first ran by itself (the KaTuro folder's root, hidden from the Explorer like the
 * move log; electron/readTree.cjs). At start, tests recorded after it with no plan for their results are done
 * (a run lost on closing); tests from before it are never sent.
 */
export const START_FILE = '.katuro-intervention-start.json';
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
  privacy = () => true,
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
  const modified = new Map(); // path → when it was saved last
  let listed = []; // the folder's files, as last listed
  const allPaths = async () => (listed = flattenFileTree(await readDirectoryRecursively(handle)).filter((f) => f.kind !== 'directory'))
    .map((f) => { modified.set(f.path, Number(f.lastModified) || 0); return f.path; });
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
   * Where a file of the run goes (not written yet): where it was saved before, overwritten only when it is still
   * what KaTuroDesk wrote (its hash, or the one before it: a run that stopped after its state file was written);
   * a file the teacher changed, or someone else's of that name, stays, and the new one goes beside it.
   * → { path, sha, was?, bytes, mime }
   */
  async function placeOwn(path, before, bytes, mime) {
    let target = before?.path || path;
    let was = null;
    if (await fileExists(handle, target)) {
      const onDisk = await sha256Hex(await readFileBytes(handle, target));
      if (onDisk === before?.sha || (before?.was && onDisk === before.was)) was = onDisk;
      else target = await getAvailablePath(handle, path);
    }
    return { path: target, sha: await sha256Hex(bytes), ...(was ? { was } : {}), bytes, mime };
  }

  /** The lesson plans of 2. Lesson Plans (not its templates), read: the test's own class first (by its folder), then the newest. */
  async function lessonPlans(paths, quiz) {
    const { readDocument } = await import('../readers/index.js');
    const under = `${LESSON_PLANS_DIR.toLowerCase()}/`;
    const out = [];
    const parts = String(quiz.className || '').split(/\s+-\s+/);
    const grade = gradeKey(parts[0]);
    const subject = subjectKey(parts.length > 2 ? parts.slice(2).join(' - ') : '');
    const own = (p) => {
      const name = p.slice(under.length).split('/')[0];
      const c = folderClass(name); // "Science 7"; a folder the teacher named another way: by its grade
      return Number(Boolean(grade && (c ? c.grade.split('+').includes(grade) && (!subject || c.subject === subject) : gradeIn(name) === grade)));
    };
    const plans = paths.filter((p) => p.toLowerCase().startsWith(under) && !p.toLowerCase().startsWith(`${TEMPLATES_DIR.toLowerCase()}/`) && /\.docx$/i.test(p))
      .sort((a, b) => own(b) - own(a) || (modified.get(b) || 0) - (modified.get(a) || 0));
    for (const path of plans.slice(0, MAX_LESSON_FILES)) {
      try {
        out.push({ path, parsed: await readDocument({ bytes: await readFileBytes(handle, path), name: path.split('/').pop() }) });
      } catch { /* a file that cannot be read teaches nothing here */ }
    }
    return out;
  }

  let unread = []; // the class records the last AI part could not read (the note says it)
  let lost = 0; // learners it wrote that nobody is
  /** The AI part, masked like the chat's tools. → the cleaned Map, or null (no answer, or no competency answered) */
  async function askAi({ quiz, result, lessons, weak }) {
    const [{ createNameMasker }, { hideKnownLearners }, { readDocument }] = await Promise.all([import('../agent/privacy.js'), import('../records/knownLearners.js'), import('../readers/index.js')]);
    lost = 0;
    const masker = createNameMasker({ enabled: privacy() });
    // The learners of the test and of every class record (the test's own names are enough when a record cannot be read).
    masker.addNames((quiz.learners || []).map((l) => l.name));
    ({ unread } = await hideKnownLearners(masker, listed, async (p) => readDocument({ bytes: await readFileBytes(handle, p), name: p.split('/').pop() })));
    try {
      const reply = masker.respell(await masker.guard(llm)(aiRequest({ quiz, result, lessons, threshold, mask: masker.mask })), weak.map((g) => g.skill));
      lost = masker.lost;
      const ai = cleanAiPlan(reply, weak.map((g) => g.skill));
      return ai.size ? ai : null;
    } catch (err) {
      console.warn('The Intervention Teacher\'s AI part waits:', err?.message || err);
      return null;
    }
  }

  /**
   * One test, now. Silent when nothing new came of it (onDone: new results, the AI part just written, or
   * the AI given up on). force: the teacher asked (tried even after MAX_TRIES).
   * → { status: 'done' | 'unchanged' | 'waiting' | 'nothing' | 'off', testPath, testName, folder, files, needHelp, reteach, aiPending, gaveUp }
   */
  async function runTest(testPath, { force = false } = {}) {
    if (!enabled() && !force) return { status: 'off', testPath };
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
    const same = state?.fingerprint === fingerprint;
    const redo = same && Boolean(state.writing); // its files were never all saved
    const sameResults = same && !redo;
    if (sameResults && !state.aiPending) return { status: 'unchanged', testPath, testName, folder };
    // It waits (given up, or not its time yet): only the teacher's Try again, or its time (retryPending).
    if (same && !force && (state.gaveUp || !isDue(state.retryAt, now()))) return { status: 'waiting', testPath, testName, folder };

    // The AI part: never waited for (no answer → the code part is saved, tried again later, backing off).
    const weak = result.groups.slice(0, MAX_WEAK);
    const lessons = weak.length ? lessonsFor(weak, await lessonPlans(paths, quiz)) : new Map();
    // Written before the files stopped: used again, the AI is not asked twice.
    const ai = redo && state.ai ? new Map(state.ai) : weak.length ? await askAi({ quiz, result, lessons, weak }) : null;
    const notHidden = !redo && weak.length ? { unread, lost } : {};
    const aiPending = Boolean(weak.length && !ai);
    const before = same && !force ? state.tries || 0 : 0;
    const tries = aiPending ? before + 1 : 0;
    const retryAt = aiPending ? retryAfter(tries, now()) : null;
    const gaveUp = aiPending && !retryAt;
    const base = { testPath, testName, className: quiz.className || '', folder, needHelp: result.help.length, checked: result.checked, reteach: weak.map((g) => g.skill), aiPending, gaveUp, ...notHidden };
    if (sameResults && aiPending) {
      // A retry that changed nothing: only when to try next (no files, no note, unless it is given up now).
      await writeFileToDirectory(handle, `${folder}/${STATE_FILE}`, JSON.stringify({ ...state, tries, retryAt, gaveUp }, null, 2), 'application/json');
      const out = { ...base, status: 'waiting', files: Object.values(state.files || {}).map((f) => f.path) };
      // Told once when given up; and each time the teacher asked (Try again) and it still could not.
      if ((gaveUp && !state.gaveUp) || force) tell({ ...out, status: 'gave_up' });
      return out;
    }

    const [{ buildDocx }, { buildItemAnalysisWorkbook }] = await Promise.all([import('../generators/docxFromSpec.js'), import('../generators/xlsxWriters.js')]);
    const d = await doc();
    const meta = { title: `Item Analysis - ${testName}`, testTitle: quiz.title, gradeSection: quiz.className || quiz.section || '', subject: '' };
    const docInfo = { header: d.header, signatures: d.signatures || [], meta: [...(d.meta || []), { label: 'Test', value: testName }] };
    const made = {};
    made.analysis = await placeOwn(`${folder}/${testName} - Item Analysis.xlsx`, state?.files?.analysis, await buildItemAnalysisWorkbook(result.analysis, meta), XLSX);
    let planBytes = await buildDocx(planSpec({ testName, result, lessons, ai, doc: docInfo, threshold }));
    if (d.eSignature && d.fullName) {
      try {
        const { signDocx } = await import('../generators/placeSignature.js');
        planBytes = (await signDocx(planBytes, d.eSignature, { fullName: d.fullName })).bytes;
      } catch { /* the plan without the e-signature */ }
    }
    made.plan = await placeOwn(`${folder}/${testName} - Intervention Plan.docx`, state?.files?.plan, planBytes, DOCX);
    const mSpec = materialsSpec({ testName, result, ai, doc: docInfo });
    if (mSpec) made.materials = await placeOwn(`${folder}/${testName} - Learning Materials.docx`, state?.files?.materials, await buildDocx(mSpec), DOCX);
    const files = Object.fromEntries(Object.entries(made).map(([k, f]) => [k, { path: f.path, sha: f.sha, ...(f.was ? { was: f.was } : {}) }]));
    if (!mSpec && state?.files?.materials) files.materials = state.files.materials;

    // The state first, with the hashes the files will have: a quit between the two leaves files the next
    // run still knows as its own (their old hash is kept as `was`), never a "(2)" beside them. `writing` until
    // they are all saved: that next run does the test again, backing off like the AI part, with the AI part kept.
    const next = { kind: STATE_KIND, version: 1, testPath, fingerprint, aiPending, tries, retryAt, gaveUp, madeAt: new Date(now()).toISOString(), needHelp: result.help.length, reteach: base.reteach, files };
    const saveState = (st) => writeFileToDirectory(handle, `${folder}/${STATE_FILE}`, JSON.stringify(st, null, 2), 'application/json');
    const writes = (redo ? before : 0) + 1;
    const again = retryAfter(writes, now());
    await saveState({ ...next, writing: true, ai: ai && [...ai], tries: writes, retryAt: again, gaveUp: !again });
    try {
      for (const f of Object.values(made)) await writeFileToDirectory(handle, f.path, f.bytes, f.mime);
    } catch (err) {
      if (!again || force) tell({ ...base, status: 'gave_up', unsaved: true, files: [] });
      throw err;
    }
    // The plan's skills and learners, as plan_intervention keeps them: "a re-test from the intervention plan" uses the newest.
    if (quiz.className) {
      const { planFileName } = await import('../agent/interventionTools.js');
      const planData = { className: quiz.className, madeAt: new Date(now()).toISOString(), threshold, testPath, skills: weak.filter((g) => g.learners.length).map((g) => ({ skill: g.skill, learners: g.learners.map((l) => l.name) })) };
      await writeFileToDirectory(handle, `${folder}/${planFileName(quiz.className)}`, JSON.stringify(planData, null, 2), 'application/json');
    }
    await saveState(next);
    const out = { ...base, status: 'done', files: Object.values(files).map((f) => f.path) };
    tell(gaveUp ? { ...out, status: 'gave_up' } : out);
    return out;
  }
  let cancelled = false; // signed out / another account: no note from a run still going
  const tell = (r) => {
    if (cancelled) return;
    try { onDone(r); } catch { /* the files are saved */ }
  };

  const runSafe = (testPath, opts) => serial(() => runTest(testPath, opts).catch((err) => {
    console.warn('The Intervention Teacher could not run:', err);
    return { status: 'error', testPath, message: err?.message || String(err) };
  }));

  let started = null;
  let wasOn = null; // the switch as last seen (null: not looked at yet)
  const writeStart = async (at) => {
    started = at;
    await writeFileToDirectory(handle, START_FILE, JSON.stringify({ kind: 'katuro-intervention-start', startedAt: new Date(at).toISOString() }, null, 2), 'application/json');
    return at;
  };
  /**
   * The start-from time, written (once) or moved only while "Runs by itself" is on: switched from off to on, it
   * becomes now, so the tests recorded while it was off are not sent in a burst.
   */
  async function startFrom() {
    const on = Boolean(enabled());
    const switchedOn = on && wasOn === false;
    wasOn = on;
    if (switchedOn) return writeStart(now());
    if (started !== null) return started;
    const text = await readIf(START_FILE);
    if (started !== null) return started; // switched on while it was read
    const at = (() => {
      try { return Date.parse(JSON.parse(text).startedAt); } catch { return NaN; }
    })();
    if (Number.isFinite(at)) {
      started = at;
      return at;
    }
    return on ? writeStart(now()) : now();
  }

  /** Every run that waits, now. */
  const flush = () => {
    const tests = [...waiting.keys()];
    for (const t of tests) timers.clear(waiting.get(t));
    waiting.clear();
    return Promise.all(tests.map((t) => runSafe(t)));
  };

  return {
    /** A test's scores were recorded: its run waits a little (more batches may follow), then runs once. */
    onScoresRecorded({ testPath } = {}) {
      startFrom().catch(() => {}); // the switch as it is now (off → on moves the start-from time)
      if (!testPath || !enabled()) return;
      if (waiting.has(testPath)) timers.clear(waiting.get(testPath));
      waiting.set(testPath, timers.set(() => {
        waiting.delete(testPath);
        runSafe(testPath);
      }, debounceMs));
    },
    /** One test now. force: the teacher asked ("Try again"), even after the AI was given up on. */
    runTest: (testPath, opts) => runSafe(testPath, opts),
    /** The plans whose AI part (or files) wait and whose time to try again came. */
    retryPending: () => serial(async () => {
      await startFrom();
      if (!enabled()) return [];
      const out = [];
      for (const p of (await allPaths()).filter((x) => x.startsWith(`${INTERVENTION_DIR}/`) && x.endsWith(`/${STATE_FILE}`))) {
        const state = parseState(await readIf(p));
        if (!state?.testPath || !(state.writing || state.aiPending) || state.gaveUp || !isDue(state.retryAt, now())) continue;
        out.push(await runTest(state.testPath).catch((err) => ({ status: 'error', testPath: state.testPath, message: err?.message })));
      }
      return out;
    }),
    /**
     * When it first ran by itself (saved the first time; moved to now when "Runs by itself" is switched from off
     * to on). Call it when the switch may have changed. → Promise of the time (ms)
     */
    startFrom,
    /**
     * At start: the runs lost when KaTuroDesk closed or the teacher signed out: every test recorded since the
     * start-from time whose results have no plan yet (the fingerprint makes a test already done cheap; one
     * whose AI part waits keeps its own time).
     */
    catchUp: () => serial(async () => {
      const since = await startFrom();
      if (!enabled()) return [];
      const out = [];
      for (const { test, quiz } of await listTests({ paths: await allPaths(), readText })) {
        if (!quiz.recordedAt || Date.parse(quiz.recordedAt) < since) continue;
        const r = await runTest(test.path).catch((err) => ({ status: 'error', testPath: test.path, message: err?.message }));
        if (r.status !== 'unchanged' && r.status !== 'waiting') out.push(r);
      }
      return out;
    }),
    /** KaTuroDesk quitting: the runs that wait are run now (best effort; catchUp is the safety net). → Promise */
    flush,
    /** Signed out, or another account: the waiting runs are dropped (the next start's catchUp does them), no more notes. */
    cancel: () => {
      cancelled = true;
      for (const t of waiting.values()) timers.clear(t);
      waiting.clear();
    },
  };
}
