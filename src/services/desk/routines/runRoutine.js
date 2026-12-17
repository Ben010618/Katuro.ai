/**
 * runRoutine.js — runs a KaTuro Routine card by card (no UI; the Desk passes in `deps`).
 *
 * A run keeps a COPY of the routine it started with, so editing the routine never changes a run
 * that is waiting for the teacher. Cards run in order from the When card; what a card makes
 * (its files) flows to the cards after it. A green card runs its KaTuroDesk tool(s) exactly as a
 * chat request does (deps.runTasks → the agent's confirmed-plan path: the same path checks,
 * backups, privacy masking and records rules). "Ask me first" stops the run until the teacher
 * decides (decide()); a "no" skips everything after that card. A failed card skips only the
 * cards after it.
 *
 * deps: {
 *   runTasks(tasks, { label, outputFolder }) → Promise<{ status: 'done'|'error'|'needs_info', summary, files: [path] }>
 *   fileExists(path) → boolean
 *   folderFiles(folder) → [path] | null (null: no such folder)
 *   notify(title, body)
 *   now() → ms
 * }
 */

import { cardDef, lessonOf, say } from './catalog.js';
import { conditionDef, conditionMet, resultCardFor } from './conditions.js';
import { checkRoutine, cleanRoutine, clip, downstreamOf, newId, parentOf, runOrder } from './routine.js';
import { withTimeout } from '../../../utils/withTimeout.js';

const CARD_TIMEOUT_MS = 20 * 60 * 1000; // one card never keeps a routine busy longer
const OK = new Set(['done', 'approved']);
const STOPPED = new Set(['error', 'needs_info', 'skipped', 'rejected']);

/** A new run of a routine (not started yet). trigger: { kind, at?, files?, title? } */
export function createRun(routine, trigger = { kind: 'manual' }, now = Date.now()) {
  const { routine: copy } = cleanRoutine(routine);
  return {
    id: newId('run'),
    routineId: copy.id,
    routineName: copy.name,
    routine: copy,
    trigger: {
      kind: String(trigger.kind || 'manual'),
      ...(trigger.title ? { title: clip(trigger.title, 120) } : {}),
      ...(Array.isArray(trigger.files) ? { files: trigger.files.slice(0, 40).map(String) } : {}),
    },
    status: 'running',
    startedAt: now,
    finishedAt: null,
    steps: Object.fromEntries(copy.cards.map((c) => [c.id, { status: 'pending' }])),
    outputs: {},
    waiting: null,
  };
}

/** The folder of the "Save in a folder" card right after this green card, or ''. */
function saveFolderAfter(routine, cardId) {
  const save = routine.cards.find((c) => c.type === 'save.folder' && parentOf(routine, c.id) === cardId);
  return save?.settings?.folder || '';
}

/** What happens after "Ask me first" if the teacher approves: "Next: <card> → <record>, column <col>". */
function nextLines(routine, cardId) {
  const byId = new Map(routine.cards.map((c) => [c.id, c]));
  return routine.wires.filter((w) => w.from === cardId).map((w) => byId.get(w.to)).filter(Boolean).map((c) => {
    const s = c.settings || {};
    const where = [s.targetPath, s.targetColumn && `column ${s.targetColumn}`, s.folder].filter(Boolean).join(', ');
    return clip(`Next: ${say(cardDef(c.type)?.label)}${where ? ` → ${where}` : ''}`, 200);
  });
}

/** The counts a card's tools reported (for wire conditions): plain numbers only. */
const FACT_KEYS = ['needsHelp', 'below75', 'flagged', 'unread', 'checked'];
function pickFacts(list) {
  const out = {};
  for (const d of Array.isArray(list) ? list : []) {
    for (const k of FACT_KEYS) if (Number.isFinite(d?.[k]) && !(k in out)) out[k] = d[k];
  }
  return Object.keys(out).length ? out : null;
}

/** One card's step → the run with it updated (immutable). */
const setStep = (run, cardId, step) => ({ ...run, steps: { ...run.steps, [cardId]: step } });

/**
 * Runs the routine from where it is until it finishes or waits for the teacher.
 * onChange(run) is called after every card (to show the lights and save progress).
 * → the run (status 'done' | 'waiting' | 'error')
 */
export async function advanceRun(input, deps, onChange = () => {}) {
  let run = { ...input, status: 'running' };
  const routine = run.routine;
  const now = () => (deps.now ? deps.now() : Date.now());

  const problems = checkRoutine(routine);
  if (problems.length) {
    run = { ...run, status: 'error', finishedAt: now(), problem: problems.map((p) => p.text).join(' ') };
    onChange(run);
    return run;
  }

  for (const card of runOrder(routine)) {
    const step = run.steps[card.id] || { status: 'pending' };
    if (step.status !== 'pending') continue;
    const def = cardDef(card.type);
    const parent = parentOf(routine, card.id);
    const parentStep = parent ? run.steps[parent] : null;

    // A branch whose wire condition did not hold is "not needed": skipped, never an error.
    if (parent && parentStep?.notNeeded) {
      run = setStep(run, card.id, { status: 'skipped', notNeeded: true, summary: 'Not needed: the card before it was not needed.' });
      onChange(run);
      continue;
    }
    if (parent && (!parentStep || STOPPED.has(parentStep.status))) {
      run = setStep(run, card.id, { status: 'skipped', summary: 'Skipped because the card before it did not finish.' });
      onChange(run);
      continue;
    }
    if (parent && !OK.has(parentStep.status)) continue; // still waiting (cannot happen: we stop at Ask)

    // The routine's own folder must still be the one open: never run a card on another folder.
    if (deps.stillHere && !deps.stillHere()) {
      run = setStep(run, card.id, { status: 'error', summary: 'Another folder was opened on KaTuroDesk, so the routine stopped here. Open its folder and run it again.' });
      for (const id of downstreamOf(routine, card.id)) if (run.steps[id]?.status === 'pending') run = setStep(run, id, { status: 'skipped', summary: 'Skipped because the card before it did not finish.' });
      onChange(run);
      continue;
    }

    const input = parent ? run.outputs[parent] || null : null;
    const cond = parent ? routine.wires.find((w) => w.from === parent && w.to === card.id)?.when : null;
    if (cond) {
      const from = resultCardFor(routine, parent);
      // "Only on Mondays" means the day the routine started (an OK given the next day does not change it).
      if (!conditionMet(cond, { step: from ? run.steps[from.id] : null, output: input, now: run.startedAt || now() })) {
        run = setStep(run, card.id, { status: 'skipped', notNeeded: true, summary: `Not needed: its wire says "${say(conditionDef(cond.kind)?.label)}", and that was not so this time.` });
        onChange(run);
        continue;
      }
    }
    run = setStep(run, card.id, { status: 'running', startedAt: now() });
    onChange(run);

    let result;
    try {
      result = await runCard(card, def, input, run, deps);
    } catch (err) {
      result = { status: 'error', summary: clip(err?.message || err) || 'This card could not finish.' };
    }

    if (result.status === 'waiting') {
      run = setStep(run, card.id, { status: 'waiting', summary: result.summary, startedAt: run.steps[card.id].startedAt });
      run = { ...run, status: 'waiting', waiting: { cardId: card.id, note: result.note || '', askedAt: now(), preview: result.preview || [] } };
      onChange(run);
      return run;
    }
    run = setStep(run, card.id, { status: result.status, summary: clip(result.summary), files: (result.files || []).slice(0, 40), ...(result.facts ? { facts: result.facts } : {}), startedAt: run.steps[card.id].startedAt, finishedAt: now() });
    if (result.output) run = { ...run, outputs: { ...run.outputs, [card.id]: result.output } };
    onChange(run);
  }

  const failed = Object.values(run.steps).some((s) => s.status === 'error' || s.status === 'needs_info');
  run = { ...run, status: failed ? 'error' : 'done', finishedAt: now(), waiting: null };
  onChange(run);
  return run;
}

/** Runs one card. → { status, summary, files?, output?, note?, preview? } */
async function runCard(card, def, input, run, deps) {
  const s = card.settings || {};
  switch (def.kind) {
    case 'when':
      return run.trigger.files?.length
        ? { status: 'done', summary: `${run.trigger.files.length} new file(s)`, output: { plug: 'folder', paths: run.trigger.files } }
        : { status: 'done', summary: run.trigger.title ? `Started for ${run.trigger.title}` : 'Started', output: { plug: def.gives } };

    case 'get': {
      if (card.type === 'get.folder') {
        const files = deps.folderFiles(s.folder);
        if (!files) return { status: 'error', summary: `The folder "${s.folder}" is not in your KaTuro folder any more.` };
        return { status: 'done', summary: `${files.length} file(s) in ${s.folder}`, output: { plug: 'folder', folder: s.folder, paths: files.slice(0, 200) } };
      }
      if (!deps.fileExists(s.path)) return { status: 'error', summary: `"${s.path}" is not in your KaTuro folder any more.` };
      return { status: 'done', summary: s.path.split('/').pop(), output: { plug: def.gives, paths: [s.path] } };
    }

    case 'do': {
      if (def.needsFiles && !(input?.paths || []).length) return { status: 'error', summary: 'There were no files to work on.' };
      // Every green card except one that starts from nothing (a DLL) needs a file or folder.
      if (!def.accepts.includes('start') && !input?.paths?.length && !input?.folder) return { status: 'error', summary: 'The card before it gave no file to work on.' };
      // Every file the card names must still be exactly there (never a different file with the same name).
      for (const f of def.fields || []) {
        if (f.kind === 'file' && s[f.key] && !deps.fileExists(s[f.key])) return { status: 'error', summary: `"${s[f.key]}" is not in your KaTuro folder any more. Choose it again on "${say(def.label)}".` };
      }
      // A robot that needs a lesson plan, a topic or a class record from somewhere says so instead of guessing.
      const missing = def.ready ? def.ready(s, input) : '';
      if (missing) return { status: 'needs_info', summary: missing };
      const tasks = def.toTasks(s, input).map((t, i) => ({ id: t.id || `t${i + 1}`, tool: t.tool, args: t.args, dependsOn: t.dependsOn || [], label: say(def.label) }));
      const outputFolder = saveFolderAfter(run.routine, card.id);
      const res = await withTimeout(deps.runTasks(tasks, { label: say(def.label), outputFolder }), CARD_TIMEOUT_MS, 'This card took too long and was stopped.');
      const files = res.files || [];
      const facts = pickFacts(res.facts);
      if (res.status !== 'done') return { status: res.status === 'needs_info' ? 'needs_info' : 'error', summary: res.summary, files };
      // A card can look at what its tool said (e.g. "0 score(s) typed") and refuse to call it done.
      const checked = def.check ? def.check(String(res.summary || '')) : null;
      if (checked) return { status: checked.status, summary: checked.summary, files };
      let output;
      if (def.passThrough) output = input;
      else if (def.outputPaths) output = { plug: def.gives, paths: def.outputPaths(s).filter(Boolean) };
      else output = { plug: def.gives, paths: files.filter((p) => (def.keep ? def.keep.test(p) : true)) };
      // The Lesson Plan Maker's lesson plan goes on with the documents, so every robot after it can follow it.
      const lesson = output?.plug === 'docs' ? (def.makesLesson ? files.find((p) => /\.docx$/i.test(p)) || '' : lessonOf(input)) : '';
      if (lesson && !output.lesson) output = { ...output, lesson };
      return { status: 'done', summary: res.summary, files, output, ...(facts ? { facts } : {}) };
    }

    case 'ask': {
      const before = parentOf(run.routine, card.id);
      const step = before ? run.steps[before] : null;
      const preview = [
        ...(step?.summary ? [clip(step.summary, 400)] : []),
        ...((input?.paths || []).slice(0, 6)),
        ...nextLines(run.routine, card.id),
      ];
      return { status: 'waiting', summary: 'Waiting for your OK', note: clip(s.note, 300), preview };
    }

    case 'save': {
      if (card.type === 'save.folder') {
        const from = parentOf(run.routine, card.id);
        const made = (from && run.steps[from]?.files) || [];
        // Some robots always save in their own folder (the Test Maker's test folder): say where they are.
        const dir = `${String(s.folder || '').toLowerCase()}/`;
        const inIt = made.filter((p) => String(p).toLowerCase().startsWith(dir)).length;
        const elsewhere = made.length - inIt;
        const where = elsewhere ? `${elsewhere} file(s) stay in the robot's own folder (${String(made.find((p) => !String(p).toLowerCase().startsWith(dir))).split('/').slice(0, -1).join('/')})` : '';
        return { status: 'done', summary: !made.length ? 'Nothing new to save' : [inIt ? `Saved in ${s.folder}` : '', where].filter(Boolean).join('; ') };
      }
      if (card.type === 'save.notify') {
        const done = Object.values(run.steps).filter((x) => x.status === 'done' && x.summary).map((x) => x.summary);
        const body = clip(s.message || done.slice(-2).join(' · ') || 'Done', 280);
        try { deps.notify?.(`Routine: ${run.routineName}`, body); } catch { /* a notice is a convenience */ }
        return { status: 'done', summary: 'You were told on this computer' };
      }
      return { status: 'error', summary: 'Unknown card.' };
    }
    default:
      return { status: 'error', summary: 'Unknown card.' };
  }
}

/**
 * The teacher's answer to "Ask me first". approve=true lets the run go on (advanceRun again);
 * false ends that branch: every card after the Ask card is skipped.
 * → the run (status 'running', ready for advanceRun), or the same run when nothing waits.
 */
export function decideRun(run, approve, { now = Date.now(), by = 'desk' } = {}) {
  const cardId = run?.waiting?.cardId;
  if (!cardId || run.status !== 'waiting') return run;
  const parent = parentOf(run.routine, cardId);
  let next = setStep(run, cardId, { ...run.steps[cardId], status: approve ? 'approved' : 'rejected', summary: approve ? `Approved (${by})` : `Not approved (${by})`, finishedAt: now });
  if (approve) next = { ...next, outputs: { ...next.outputs, [cardId]: parent ? next.outputs[parent] : null } };
  else {
    for (const id of downstreamOf(run.routine, cardId)) {
      if (next.steps[id]?.status === 'pending') next = setStep(next, id, { status: 'skipped', summary: 'Skipped: you did not approve.' });
    }
  }
  return { ...next, status: 'running', waiting: null };
}

/** A run that was running when KaTuroDesk closed is shown as stopped (never stuck "running"). */
export function recoverRun(run) {
  if (run?.status !== 'running') return run;
  const steps = Object.fromEntries(Object.entries(run.steps || {}).map(([id, s]) => [id, s.status === 'running' ? { ...s, status: 'error', summary: 'KaTuroDesk was closed while this card ran. Run the routine again.' } : s]));
  return { ...run, steps, status: 'error', finishedAt: run.finishedAt || Date.now() };
}

/** One plain line about a finished or waiting run (chat message, notification). */
export function runSummary(run, lang = 'en') {
  const steps = run.routine.cards.map((c) => ({ c, s: run.steps[c.id] })).filter((x) => x.s);
  const count = (st) => steps.filter((x) => x.s.status === st).length;
  if (run.status === 'waiting') {
    const c = run.routine.cards.find((x) => x.id === run.waiting?.cardId);
    return `"${run.routineName}" is waiting for your OK${c?.settings?.note ? `: ${c.settings.note}` : ''}.`;
  }
  const bad = steps.find((x) => x.s.status === 'error' || x.s.status === 'needs_info');
  if (bad) return `"${run.routineName}" stopped at "${say(cardDef(bad.c.type)?.label, lang)}": ${String(bad.s.summary || 'it could not finish').replace(/[.\s]+$/, '')}.`;
  const rejected = count('rejected');
  const notNeeded = steps.filter((x) => x.s.notNeeded).length;
  const files = steps.flatMap((x) => x.s.files || []);
  return `"${run.routineName}" finished${rejected ? ' (you did not approve one step, so the steps after it were skipped)' : ''}${notNeeded ? ` (${notNeeded} step(s) not needed: a wire's condition was not met)` : ''}${files.length ? `: ${files.length} file(s) made or updated` : ''}.`;
}
