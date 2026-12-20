/**
 * robotRuns.js: makes what is in a robot's list, one after another, in the chat: the Lesson Plan Maker's lesson plans
 * (each handed to the Presentation Maker for its slides) and the Test Maker's tests.
 * "Run now", the list's own time (deskScheduler.js) and the chat ("make my lesson plans") all come here, so they do
 * the same. What was made before is never touched: a file of the same name gets "(2)".
 */
import { useDeskStore, workspaceIdOf } from '../../../store/deskStore';
import { flattenFileTree, readFileBytes } from '../../../services/localFileSystem';
import { loadLibrary } from '../../../services/desk/teaching/competencyLibrary';
import { libraryIo } from '../../../services/desk/teaching/libraryIo';
import { ILAW, nextWeek, planCompetencies, planTasks, planTitle, toMake } from '../../../services/desk/teaching/planList';
import { lessonOf, missingInTest, recordOf, testTasks, testTitle } from '../../../services/desk/teaching/testList';
import { detectClassRecord, recordClassOf } from '../../../services/desk/records/recordDetect';
import { LESSON_PLANS_DIR, TEST_SHEETS_DIR, isUnder } from '../../../services/desk/katuroFolders';
import { runChatTurn } from '../runChatTurn';

let account = () => ({});
let line = Promise.resolve(); // one list at a time: the tests wait for the lesson plans they are about
const store = () => useDeskStore.getState();

/** KaTuroDesk's page says who is signed in (for the chat's "make my lesson plans"). */
export const setListAccount = (get) => { account = get; };

/** Waits until the teacher's own request is done. */
const idle = () => new Promise((resolve) => {
  if (!store().isGenerating) { resolve(); return; }
  const off = useDeskStore.subscribe((s) => { if (!s.isGenerating) { off(); resolve(); } });
});

/**
 * spec: { robot, what (one entry, in words), list (its key in the store), update (the store's action), titleOf(entry), empty, allMade,
 *   later?(entry) → its next week, prepare(entry, { s, files, handle }) → { tasks } | { why }, result(own files, tasks) → { ok, note?, line? },
 *   onMade?(id, own files) }
 * → { run, stop, running, here }
 */
function listRun({ robot, what, list, update, titleOf, empty, allMade, later, prepare, result, onMade = () => {} }) {
  let running = false;
  let stopAsked = false;
  const set = (id, patch) => store()[update](id, patch);
  /** The list's entries of the open KaTuro folder. */
  const here = (s = store()) => {
    const id = workspaceIdOf(s.workspace);
    return s[list].filter((p) => p.workspaceId === id);
  };
  const fail = (content) => ({ status: 'error', content, files: [] });
  // What could not be made is told in the chat too (the list is closed while it works).
  const tell = (out) => { store().addMessage({ role: 'assistant', agentId: 'katuro_assistant', content: `**${robot}:** ${out.content}` }); return out; };

  /**
   * ids: these entries only (made before: made again), else every one not made yet. weekly: the list's weekly time;
   * an entry made already goes on to its next week first. → { status: 'done'|'needs_info'|'error', content, files: [path] }
   */
  async function run({ ids = null, weekly = false, scheduled = null, user, profile, onOpenCanvas } = account()) {
    if (running) return fail(`The ${robot} is already working on your list.`);
    const folder = workspaceIdOf(store().workspace);
    const { handle } = store().workspace || {};
    if (!handle?.katuroHome) return fail('Open your KaTuro folder first.');
    if (!user) return fail('Sign in first.');
    running = true;
    stopAsked = false;
    const todo = [];
    const earlier = new Map(); // made before, made again: what was made stays when it does not work
    const back = (id, patch) => set(id, earlier.has(id) ? { status: 'made', ...earlier.get(id), ...(patch.note ? { note: `Not made again: ${patch.note} The files made before are still there.` } : {}) } : patch);
    const files = [];
    const lines = [];
    let made = 0;
    let needs = 0;
    // Told, and the rest wait, when the teacher opens another folder while the list works.
    const moved = () => {
      if (workspaceIdOf(store().workspace) === folder) return false;
      lines.push('Another folder was opened, so the rest wait. Open your KaTuro folder and tap Run now.');
      return true;
    };
    const before = line;
    let release;
    line = new Promise((resolve) => { release = resolve; });
    try {
      if (weekly && later) for (const p of here()) if (p.status === 'made') set(p.id, later(p));
      const all = here();
      todo.push(...(ids ? all.filter((p) => ids.includes(p.id)) : toMake(all)).map((p) => p.id));
      if (!todo.length) return tell({ status: 'needs_info', content: all.length ? allMade : empty, files: [] });
      for (const p of all) if (todo.includes(p.id) && p.status === 'made' && p.files?.length) earlier.set(p.id, { files: p.files, note: p.note || '' });
      for (const id of todo) set(id, { status: 'queued', note: '' });
      await before;
      for (const id of todo) {
        await idle();
        if (stopAsked || moved()) break;
        const s = store();
        const entry = s[list].find((p) => p.id === id);
        if (!entry) continue; // removed meanwhile
        const job = await prepare(entry, { s, files: flattenFileTree(s.workspace.files || []), handle });
        if (!job.tasks) {
          needs += 1;
          back(id, { status: 'needs', note: job.why });
          lines.push(`${titleOf(entry)}: ${job.why}`);
          continue;
        }
        await idle(); // the teacher may have asked something meanwhile
        if (stopAsked || moved()) break;
        set(id, { status: 'making' });
        const out = await runChatTurn({ text: `${job.tasks[0].label}.`, attachments: [], user, profile, onOpenCanvas, scheduled, confirmedPlan: { reply: '', tasks: job.tasks } });
        const own = out.files.filter((p) => !/KaTuro Backups\//.test(p));
        const res = result(own, job.tasks);
        files.push(...own);
        if (res.ok) {
          made += 1;
          set(id, { status: 'made', files: own, at: Date.now(), note: res.note || '' });
          earlier.delete(id);
          onMade(id, own);
          lines.push(`${titleOf(entry)}: made${res.line || ''}.`);
        } else {
          const note = out.error || 'It could not be made. The chat says why.';
          back(id, { status: 'failed', note });
          lines.push(`${titleOf(entry)}: ${note}`);
          if (out.code === 'AI_UNAVAILABLE') break; // the next ones would fail too
        }
      }
      const out = { status: made === todo.length ? 'done' : needs ? 'needs_info' : made ? 'done' : 'error', content: `${made} of ${todo.length} ${what}${todo.length === 1 ? '' : 's'} made.${lines.length ? `\n${lines.map((l) => `- ${l}`).join('\n')}` : ''}`, files };
      return made === todo.length || stopAsked ? out : tell(out);
    } finally {
      running = false;
      before.then(release); // the next list also waits for the ones before this one
      for (const id of todo) if (['queued', 'making'].includes(store()[list].find((p) => p.id === id)?.status)) back(id, { status: '' });
    }
  }
  // stop: the one being made is finished; the rest wait for the next Run now.
  return { run, stop: () => { if (running) stopAsked = true; }, running: () => running, here };
}

export const lessonPlanRun = listRun({
  robot: 'Lesson Plan Maker', what: 'lesson plan', list: 'lessonPlans', update: 'updateLessonPlan', titleOf: planTitle, later: nextWeek,
  empty: 'Your list is empty. Tap + in the Lesson Plan Maker to add a lesson plan.',
  allMade: 'Every lesson plan in your list is made. Tap + for another one, or change a week.',
  async prepare(plan, { s, files, handle }) {
    const found = planCompetencies(await loadLibrary(libraryIo(handle)), files, plan);
    if (found.status !== 'ok') return { why: found.why };
    if (plan.template !== ILAW && !files.some((f) => f.path === plan.template)) return { why: 'Its template is no longer in your folder. Choose a template.' };
    return { tasks: planTasks(plan, found.items, { classes: s.myClasses, slides: s.lessonPlanSlides }) };
  },
  result(own, tasks) {
    const noSlides = tasks.length > 1 && !own.some((p) => /\.pptx$/i.test(p));
    return {
      ok: own.some((p) => isUnder(p, LESSON_PLANS_DIR) && /\.docx$/i.test(p)),
      note: noSlides ? 'The slides could not be made. Ask in the chat: "Make the slides for this lesson plan".' : '',
      line: noSlides ? ', but not its slides' : '',
    };
  },
  // Its tests are about this file from now on, also when the list goes on to the next week.
  onMade(id, own) {
    const path = own.find((p) => isUnder(p, LESSON_PLANS_DIR) && /\.docx$/i.test(p));
    for (const t of store().testList) if (t.lesson === `plan:${id}`) store().updateTest(t.id, { lesson: path });
  },
});

export const testRun = listRun({
  robot: 'Test Maker', what: 'test', list: 'testList', update: 'updateTest', titleOf: (t) => testTitle(t, recordClassOf(t.recordPath)),
  empty: 'Your list is empty. Tap + in the Test Maker to add a test.',
  allMade: 'Every test in your list is made. Tap + for another one.',
  async prepare(test, { s, files, handle }) {
    if (!test.recordPath || !test.lesson) return { why: missingInTest(test) };
    const record = files.find((f) => f.path === test.recordPath);
    if (!record) return { why: 'Its score sheet is no longer in 6. Score Sheets. Choose the section again.' };
    const lesson = lessonOf(test, files, s.lessonPlans);
    if (lesson.why) return lesson;
    const { readDocument } = await import('../../../services/desk/readers/index');
    const parsed = await readDocument({ bytes: await readFileBytes(handle, record.path), name: record.path.split('/').pop() }).catch(() => null);
    await detectClassRecord(record, async () => parsed);
    const read = recordOf(record.path, parsed);
    const gap = missingInTest(test, read);
    return gap ? { why: gap } : { tasks: testTasks(test, lesson.path, read.cls) };
  },
  result: (own) => ({ ok: own.some((p) => isUnder(p, TEST_SHEETS_DIR) && /\.pdf$/i.test(p)) }),
});
