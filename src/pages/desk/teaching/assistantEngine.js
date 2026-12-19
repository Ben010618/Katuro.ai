/**
 * assistantEngine.js — the teaching assistant's background loop (KaTuroDesk only).
 * Runs in the KaTuroDesk page, which keeps running in the tray. Every 20 seconds it:
 *   - prepares coming lessons (one at a time, never while the teacher's own request runs), and the week's
 *     lesson plans the teacher asked for (startWeekPlans: in the same line, never by themselves),
 *   - turns due reminders, the morning brief and the after-class question into messages,
 *   - shows them in the floating bubble (or as Windows notifications when the bubble is off),
 *     staying quiet during class and while a full-screen slideshow is on screen,
 *   - answers the bubble's buttons and questions.
 * Plain module (no React): start() returns stop().
 */
import { useDeskStore, workspaceIdOf, folderIndex } from '../../../store/deskStore';
import { findEntryByPath, flattenFileTree, openInDefaultApp } from '../../../services/localFileSystem';
import { dueEvents, lessonsToPrepare, inClassNow, periodsOn, isoDay, toMin, DEFAULT_SETTINGS } from '../../../services/desk/teaching/teachingDay';
import { prepareLesson, mondayOf, weekPlan } from '../../../services/desk/teaching/prepareLesson';
import { loadLibrary } from '../../../services/desk/teaching/competencyLibrary';
import { libraryIo } from '../../../services/desk/teaching/libraryIo';
import { jobNow, weekRows } from '../../../services/desk/teaching/weekPlans';
import { messageFor, bubbleMood, bubbleReply } from '../../../services/desk/teaching/assistantMessages';
import { getTeacherSalutationName } from '../../../services/teacherProfileUtils';
import { getPersona } from '../../../services/desk/personas';
import { runChatTurn } from '../runChatTurn';
import { deskSpeaker } from '../../../services/desk/voice/speech';
import { deskTalk, subscribeTalk } from '../talkController';
import mattAvatar from '../../../assets/avatars/matt.webp';
import lunaAvatar from '../../../assets/avatars/luna.webp';
import greyAvatar from '../../../assets/avatars/grey.webp';
import carmenAvatar from '../../../assets/avatars/carmen.webp';

const AVATARS = { matt: mattAvatar, luna: lunaAvatar, grey: greyAvatar, carmen: carmenAvatar };
const TICK_MS = 20000;
const SNOOZE_MS = 5 * 60000;
const api = () => (typeof window !== 'undefined' ? window.katuroDeskApi : undefined);

const manualJobs = []; // "Prepare now" from My classes
let prepRunning = false;
let poke = () => {};

/** Asks the assistant to prepare these lessons next (My classes: "Prepare now"). */
export function requestPrepare(jobs) {
  for (const j of jobs) if (!manualJobs.some((m) => m.key === j.key)) manualJobs.push(j);
  poke();
}

// ── The week's lesson plans (the Lesson Plan Maker's panel, the chat) ───

const weekQueue = []; // weekPlans.weekJob, each with its workspaceId
let stopAsked = false; // Stop was tapped while one was being made
const runOf = () => useDeskStore.getState().weekRun;
const setRun = (patch) => useDeskStore.getState().setWeekRun(patch);
const queued = () => weekQueue.map((j) => j.key);

/** Puts lesson plans in the queue (the ones already in it are left out), and goes on when it was paused. → how many were added */
export function startWeekPlans(jobs = []) {
  const run = runOf();
  const busy = run && !run.finished;
  stopAsked = false;
  if (!busy) weekQueue.length = 0;
  const workspaceId = workspaceIdOf(useDeskStore.getState().workspace);
  const fresh = jobs.filter((j) => j.key !== run?.now && !weekQueue.some((q) => q.key === j.key));
  weekQueue.push(...fresh.map((j) => ({ ...j, workspaceId })));
  if (!weekQueue.length && !run?.now) return 0;
  setRun({ ...(busy ? { total: run.total + fresh.length } : { total: fresh.length, done: 0, failed: 0, now: '', dropped: [] }), queued: queued(), paused: '', finished: false });
  poke();
  return fresh.length;
}
/** Stop: the one being made is finished, the rest are dropped. */
export function stopWeekPlans() {
  const run = runOf();
  weekQueue.length = 0;
  stopAsked = Boolean(run?.now);
  if (run) setRun(run.now ? { queued: [], total: run.done + run.failed + 1, paused: '' } : null);
}

async function readParsed(path) {
  const ws = useDeskStore.getState().workspace;
  return folderIndex.ensure(path, findEntryByPath(ws?.files || [], path), ws?.handle, { full: false });
}

/** Lessons prepared in this classroom folder only (another folder does not have the files). */
function preparedHere(s) {
  const wsId = workspaceIdOf(s.workspace);
  return Object.fromEntries(Object.entries(s.preparedLessons || {}).filter(([, r]) => r.workspaceId === wsId));
}

const settingsOf = (s) => ({ ...DEFAULT_SETTINGS, ...(s.teachingSettings || {}) });
const engineState = (s) => ({ classes: s.myClasses, sequences: s.lessonSequences, log: s.teachingLog, settings: settingsOf(s), prepared: preparedHere(s), fired: s.assistantFired });

/**
 * Starts the loop. getContext() → { user, profile, onOpenClasses } (always the latest).
 * Returns stop().
 */
export function startTeachingAssistant(getContext) {
  const desk = api();
  let queue = [];
  let expanded = false;
  let reply = '';
  let presenting = false;
  let userOpened = false; // the teacher opened it: quiet times do not close it
  let talkPhase = 'idle'; // talking with the persona: idle | listening | thinking
  let lastBubble = '';
  let pushTimer = null;
  let stopped = false;
  const timers = new Set();

  const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); if (!stopped) fn(); }, ms); timers.add(id); };

  function pushBubble() {
    if (!desk?.setBubble || stopped) return;
    const s = useDeskStore.getState();
    const settings = settingsOf(s);
    const now = Date.now();
    const st = engineState(s);
    const inClass = s.myClasses.length ? inClassNow(now, st) : null;
    const current = queue[0] || null;
    const todayLessons = s.myClasses.length ? periodsOn(s.myClasses, isoDay(now), s.lessonSequences, s.teachingLog, st.prepared).filter((p) => p.lesson.kind === 'lesson') : [];
    const problems = todayLessons.filter((p) => st.prepared[p.lesson.key]?.status === 'failed').length;
    const persona = getPersona(s.persona);
    const visible = Boolean(settings.bubble && s.myClasses.length);
    // Quiet during class and slideshows: no pop-ups, but the teacher can still open it.
    const show = visible && expanded && (userOpened || (!inClass && !presenting));
    const state = {
      visible,
      expanded: show,
      mood: bubbleMood({ inClass: Boolean(inClass), preparing: prepRunning, current, todayLessons, prepared: st.prepared, problems }),
      avatarUrl: new URL(AVATARS[persona.id] || mattAvatar, window.location.href).href,
      name: persona.name,
      theme: s.deskTheme === 'dark' ? 'dark' : 'light',
      pending: queue.length > 1 || (queue.length && !show) ? queue.length : 0,
      message: current ? { title: current.title, text: current.text, actions: current.actions } : null,
      reply,
      speaking: deskSpeaker().getState().speaking,
      talk: talkPhase,
    };
    const key = JSON.stringify(state);
    if (key === lastBubble) return;
    lastBubble = key;
    desk.setBubble(state).catch?.(() => {});
  }

  /** A new first message opens the bubble, unless a class or a slideshow is on. */
  async function openForCurrent() {
    const s = useDeskStore.getState();
    const current = queue[0];
    if (!current) { expanded = false; pushBubble(); return; }
    presenting = Boolean(await desk?.isPresenting?.().catch(() => false));
    const inClass = s.myClasses.length ? inClassNow(Date.now(), engineState(s)) : null;
    if (!presenting && !inClass && !expanded) {
      expanded = true; // shown only: the persona speaks only when called by its wake phrase or Talk
    }
    pushBubble();
  }

  function addMessages(msgs) {
    const before = queue[0]?.id;
    for (const m of msgs) {
      if (queue.some((x) => x.id === m.id)) continue;
      // A newer reminder for the same class replaces the older one (its minutes are current).
      const same = m.id.startsWith('remind|') ? queue.findIndex((x) => x.id.startsWith('remind|') && x.id.split('|').slice(0, 3).join('|') === m.id.split('|').slice(0, 3).join('|')) : -1;
      if (same >= 0) queue[same] = m;
      else queue.push(m);
    }
    if (queue[0]?.id !== before || !expanded) openForCurrent();
    else pushBubble();
  }

  function next() {
    queue = queue.slice(1);
    if (!queue.length && !userOpened) expanded = false;
    openForCurrent();
  }

  /** Many store changes (e.g. a streaming chat answer) → one bubble update. */
  function schedulePush() {
    if (pushTimer) return;
    pushTimer = setTimeout(() => { pushTimer = null; pushBubble(); }, 400);
  }

  function checkEvents(now) {
    const s = useDeskStore.getState();
    if (!s.myClasses.length) return;
    const st = engineState(s);
    const { events, skip } = dueEvents(now, st);
    if (skip.length) s.markAssistantFired(skip);
    if (!events.length) return;
    s.markAssistantFired(events.map((e) => e.key));
    const { user, profile } = getContext();
    const name = getTeacherSalutationName(profile, user);
    const msgs = events.map((e) => messageFor(e, { persona: s.persona || 'matt', name, prepared: st.prepared }));
    // The bubble is off (or not available): Windows notifications carry the messages.
    if (!settingsOf(s).bubble || !desk?.setBubble) {
      msgs.forEach((m) => desk?.notify?.(m.title, m.text.slice(0, 240))?.catch?.(() => {}));
      return;
    }
    addMessages(msgs);
  }

  function prepareNext(now) {
    const s = useDeskStore.getState();
    const { user, profile } = getContext();
    if (prepRunning || !user || s.isGenerating || !s.myClasses.length || s.workspace?.handle?.kind !== 'electron') return;
    const st = engineState(s);
    if (!manualJobs.length && weekQueue.length && !s.weekRun?.paused) { makeWeekPlan(s, user, profile, st.settings); return; }
    const todo = manualJobs.shift() || lessonsToPrepare(now, st)[0];
    if (!todo) return;
    const length = toMin(todo.cls.end) - toMin(todo.cls.start);
    let job = { ...todo, minutes: Number.isFinite(length) && length > 0 ? length : 50 };
    // Weekly DLL format: the week's DLL first.
    if (st.settings.planFormat === 'dll' && job.kind !== 'dll') {
      const monday = mondayOf(job.iso);
      const dllKey = `dll|${monday}|${job.cls.subject}|${job.cls.grade}`.toLowerCase();
      const r = st.prepared[dllKey];
      if (!r || (r.status === 'failed' && now - r.at > 30 * 60000)) {
        manualJobs.unshift(todo);
        job = { kind: 'dll', key: dllKey, monday, cls: job.cls, sections: job.sections, week: weekPlan(job.cls, monday, s.lessonSequences, s.teachingLog) };
      }
    }
    const wsId = workspaceIdOf(s.workspace);
    prepRunning = true;
    s.setPreparedLesson(job.key, { status: 'preparing', workspaceId: wsId, at: Date.now() });
    pushBubble();
    (async () => {
      try {
        const res = await prepareLesson(job, {
          workspace: s.workspace, user, profile, persona: s.persona, privacyMode: s.privacyMode,
          fileIndex: folderIndex, settings: st.settings, readParsed,
        });
        useDeskStore.getState().setPreparedLesson(job.key, { ...res, workspaceId: wsId, at: Date.now() });
        if (res.files.length) await useDeskStore.getState().refreshFiles();
      } catch (err) {
        useDeskStore.getState().setPreparedLesson(job.key, { status: 'failed', files: [], note: err?.message || 'Could not prepare the lesson.', workspaceId: wsId, at: Date.now() });
      } finally {
        prepRunning = false;
        if (!stopped) tick();
      }
    })();
  }

  /** The next of the week's lesson plans. What was made before is never touched: a file of the same name gets "(2)". */
  function makeWeekPlan(s, user, profile, settings) {
    const wsId = workspaceIdOf(s.workspace);
    const { workspaceId, ...asked } = weekQueue[0];
    if (workspaceId !== wsId) { setRun({ paused: 'Another folder is open now. Open your KaTuro folder again, then tap Go on.' }); return; }
    weekQueue.shift();
    prepRunning = true;
    setRun({ now: asked.key, queued: queued() });
    (async () => {
      let job = asked;
      let before = preparedHere(s)[asked.key];
      let res;
      try {
        // The teacher may have changed the class, its week or its competencies since it was put in line.
        const lib = await loadLibrary(libraryIo(s.workspace.handle));
        const now = useDeskStore.getState();
        job = jobNow(asked, weekRows({ ...now, weekRun: null }, asked.record.monday, { lib, files: flattenFileTree(s.workspace.files || []), wsId }));
        if (job && job.key !== asked.key && weekQueue.some((q) => q.key === job.key)) job = null; // it is in line as it is now
        if (!job) {
          prepRunning = false;
          const run = runOf();
          const finished = !weekQueue.length;
          if (run) setRun({ now: '', queued: queued(), total: Math.max(0, run.total - 1), dropped: [...(run.dropped || []), asked.label], finished });
          if (!stopped) tick();
          return;
        }
        before = preparedHere(now)[job.key];
        if (job.key !== asked.key) setRun({ now: job.key });
        now.setPreparedLesson(job.key, { ...job.record, status: 'preparing', files: [], workspaceId: wsId, at: Date.now() });
        res = await prepareLesson(job, { workspace: s.workspace, user, profile, persona: s.persona, privacyMode: s.privacyMode, fileIndex: folderIndex, settings, readParsed, eSignature: s.eSignature });
        if (res.files.length) await useDeskStore.getState().refreshFiles();
      } catch (err) {
        res = { status: 'failed', files: [], note: err?.message || 'The lesson plan could not be made.', paused: err?.code === 'AI_UNAVAILABLE' };
      }
      const { paused: cut, ...rec } = res;
      const paused = cut && !stopAsked; // stopped by the teacher: it ends, nothing waits
      // Made again and it failed: the one made before is still the one.
      const keep = rec.status !== 'ready' && before?.status === 'ready' ? { ...before, note: rec.note } : { ...job.record, ...rec, workspaceId: wsId, at: Date.now() };
      useDeskStore.getState().setPreparedLesson(job.key, keep);
      prepRunning = false;
      const run = runOf();
      if (run) {
        if (paused) weekQueue.unshift({ ...job, workspaceId });
        const done = run.done + (rec.status === 'ready' ? 1 : 0);
        const failed = run.failed + (rec.status === 'ready' || paused ? 0 : 1);
        const finished = !weekQueue.length;
        setRun({ now: '', queued: queued(), done, failed, finished, paused: paused ? rec.note : run.paused });
        if (finished && document.hidden) api()?.notify?.('Your lesson plans', `${done} made${failed ? `, ${failed} could not be made` : ''}. They are in 2. Lesson Plans.`)?.catch?.(() => {});
      }
      if (!stopped) tick();
    })();
  }

  function tick() {
    if (stopped) return;
    const now = Date.now();
    checkEvents(now);
    prepareNext(now);
    // A slideshow ended or a class finished: a waiting message can open now.
    if (queue.length && !expanded) openForCurrent();
    else pushBubble();
  }
  poke = () => later(tick, 50);

  async function onAction(action) {
    const s = useDeskStore.getState();
    const msg = queue[0];
    switch (action.id) {
      case 'toggle':
        expanded = Boolean(action.expanded);
        userOpened = expanded;
        if (!expanded) reply = '';
        pushBubble();
        break;
      case 'dismiss':
      case 'finished':
        reply = '';
        next();
        break;
      case 'notFinished':
        if (msg?.data?.classId) s.setRepeat(msg.data.classId, msg.data.iso, true);
        reply = msg?.data?.week ? 'Noted. The same lesson continues at the next meeting. A full week of these holds the class back one week in its guide.' : 'Noted. The same lesson continues at the next meeting, and the next lessons move back by one.';
        next();
        break;
      case 'snooze':
        if (msg) later(() => addMessages([msg]), SNOOZE_MS);
        reply = '';
        next();
        break;
      case 'openSlides':
      case 'openPlan': {
        const f = msg?.data?.files?.[action.id === 'openSlides' ? 'slides' : 'plan'];
        if (f) {
          try {
            await openInDefaultApp(s.workspace?.handle, f.path);
          } catch {
            reply = 'I could not open the file. It may have been moved or renamed.';
            pushBubble();
          }
        }
        break;
      }
      case 'prepareNow':
        if (msg?.data?.key) {
          s.setPreparedLesson(msg.data.key, { status: 'failed', files: [], at: 1, workspaceId: workspaceIdOf(s.workspace) });
          reply = 'Preparing it again now.';
          pushBubble();
          poke();
        }
        break;
      case 'openClasses':
        await api()?.showWindow?.();
        getContext().onOpenClasses?.();
        reply = '';
        next();
        break;
      case 'ask': {
        const text = String(action.text || '').trim();
        const { user, profile } = getContext();
        if (!text) break;
        if (s.isGenerating || !user) { reply = 'I\'m busy with another request. Please ask again in a moment.'; pushBubble(); break; }
        reply = 'Thinking…';
        pushBubble();
        const out = await runChatTurn({ text, user, profile });
        reply = bubbleReply(out.content);
        pushBubble();
        break;
      }
      case 'stopVoice':
        deskSpeaker().stop();
        break;
      case 'hide': {
        // The teacher hid the bubble (the head's x): off until they turn it on again in My classes.
        const name = getPersona(s.persona).name;
        s.setTeachingSettings({ bubble: false });
        expanded = false;
        userOpened = false;
        reply = '';
        deskSpeaker().stop();
        s.addMessage({ role: 'assistant', agentId: 'katuro_assistant', content: `${name}'s bubble is hidden. To show it again: **My classes** → **Assistant** → **Show the floating bubble**.` });
        pushBubble();
        break;
      }
      case 'talkStart':
        userOpened = true;
        expanded = true;
        reply = '';
        deskTalk().begin();
        break;
      case 'talkEnd':
        deskTalk().end();
        break;
      case 'talkCancel':
        deskTalk().cancel();
        break;
      default:
        break;
    }
  }

  const offAction = desk?.onBubbleAction ? desk.onBubbleAction(onAction) : () => {};
  const offSpeech = deskSpeaker().subscribe(() => pushBubble());
  // Talking (from the bubble, the chat or Ctrl+Space): the bubble shows it too.
  const offTalk = subscribeTalk((t) => {
    talkPhase = t.phase;
    if (t.phase === 'thinking' && t.heard) reply = `You said: "${t.heard}"`;
    if (t.phase === 'idle' && (t.answer || t.error)) reply = bubbleReply(t.answer || t.error);
    pushBubble();
  });
  const unsub = useDeskStore.subscribe(schedulePush);
  const interval = setInterval(tick, TICK_MS);
  const onVisible = () => tick();
  document.addEventListener('visibilitychange', onVisible);
  useDeskStore.getState().pruneAssistant();
  later(tick, 3000); // let the last folder reopen first

  return function stop() {
    stopped = true;
    poke = () => {};
    clearInterval(interval);
    if (pushTimer) clearTimeout(pushTimer);
    timers.forEach((id) => clearTimeout(id));
    document.removeEventListener('visibilitychange', onVisible);
    unsub();
    offAction();
    offSpeech();
    offTalk();
    desk?.setBubble?.({ visible: false })?.catch?.(() => {});
  };
}
