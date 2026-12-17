/**
 * chain.js — a chat request's robot chain as a routine (KaturoBot Automation).
 *
 * When the teacher asks in the chat ("make a lesson plan, then slides and a test from it"), the
 * assistant's plan is a list of tasks: { id, tool, args, dependsOn }. chainToRoutine() draws it as
 * Wiring Board cards: "When I press Play" → the robots' cards, wired the way the tasks depend on
 * each other, with a "get" card in front of a robot that needs a sheet, record or folder.
 * Tasks no card can do are left out and named. Pure: the Builder shows what is still missing.
 */
import { CARDS, cardDef, say } from './catalog.js';
import { cleanRoutine, fits } from './routine.js';

/** The first task a card makes, with its usual settings (to know which tool the card runs). */
function sampleTask(def) {
  try {
    const settings = Object.fromEntries((def.fields || []).map((f) => [f.key, f.default]));
    return def.toTasks?.(settings, {})?.[0] || null;
  } catch {
    return null;
  }
}

const DO_CARDS = CARDS.filter((d) => d.kind === 'do').map((def) => ({ def, sample: sampleTask(def) })).filter((x) => x.sample?.tool);

// The lesson plan card writes either kind (its "Kind" setting).
const LESSON_KINDS = new Set(['dll', 'dlp']);
const sameKind = (a, b) => a === b || (LESSON_KINDS.has(a) && LESSON_KINDS.has(b));

/** The card that does this task, or null. write_document is the lesson plan card only for a DLL or DLP. */
export function cardForTask(task) {
  const hit = DO_CARDS.find(({ sample }) => sample.tool === task?.tool && (!sample.args?.docType || sameKind(sample.args.docType, task.args?.docType)));
  return hit ? hit.def : null;
}

/** The card's settings from the task's arguments (same names); the card cleans them. */
function settingsFrom(def, args = {}) {
  const out = {};
  for (const f of def.fields || []) {
    const v = f.key === 'topic' ? args.topic ?? args.title : args[f.key];
    if (v !== undefined && v !== null && v !== '') out[f.key] = v;
  }
  return out;
}

// A robot that needs something to work from gets a "get" card in front of it (what its task names).
const FEEDS = [
  { plug: 'record', type: 'get.record', key: 'path', from: (a) => a.recordPath || a.path },
  { plug: 'sheet', type: 'get.sheet', key: 'path', from: (a) => a.path || a.sourcePath },
  { plug: 'folder', type: 'get.folder', key: 'folder', from: (a) => a.folder || a.folderPath },
];

/**
 * tasks → { routine, leftOut: [task labels] } or null when no task is a robot's card.
 * The routine is switched off and new (a fresh id each call); the teacher saves it from the Builder,
 * which shows what is still missing.
 */
export function chainToRoutine(tasks, { name = 'My chain' } = {}) {
  const list = (Array.isArray(tasks) ? tasks : []).filter((t) => t && typeof t.tool === 'string');
  const cards = [{ id: 'start', type: 'when.manual', settings: {} }];
  const wires = [];
  const cardOf = new Map(); // task id → card id
  const leftOut = [];
  let n = 0;

  for (const task of list) {
    const deps = (task.dependsOn || []).map((d) => cardOf.get(d)).filter(Boolean);
    // The item analysis makes the remedial package itself (its "remedial" setting).
    if (task.tool === 'make_remedial_package') {
      const before = cards.find((c) => deps.includes(c.id) && c.type === 'do.itemAnalysis');
      if (before) {
        before.settings.remedial = 'yes';
        cardOf.set(task.id, before.id);
        continue;
      }
    }
    const def = cardForTask(task);
    if (!def) {
      leftOut.push(task.label || task.tool);
      continue;
    }
    const id = `c${++n}`;
    cards.push({ id, type: def.type, settings: settingsFrom(def, task.args) });
    cardOf.set(task.id, id);
    const feeders = deps.filter((from) => fits(cardDef(cards.find((c) => c.id === from)?.type)?.gives, def));
    if (feeders.length) {
      for (const from of feeders) wires.push({ from, to: id });
    } else if (def.accepts.includes('start')) {
      wires.push({ from: 'start', to: id });
    } else {
      const feed = FEEDS.find((f) => def.accepts.includes(f.plug));
      if (feed) {
        const get = `g${n}`;
        const value = feed.from(task.args || {});
        cards.push({ id: get, type: feed.type, settings: value ? { [feed.key]: value } : {} });
        wires.push({ from: 'start', to: get }, { from: get, to: id });
      }
    }
  }
  if (cards.length < 2) return null;
  const { routine } = cleanRoutine({ name, enabled: false, cards, wires });
  return { routine, leftOut };
}

/** "Lesson Plan Maker → PowerPoint Maker" style name for a chain, from its cards. */
export function chainName(routine, lang = 'en') {
  const names = (routine?.cards || []).filter((c) => cardDef(c.type)?.kind === 'do').map((c) => say(cardDef(c.type).label, lang));
  return names.slice(0, 3).join(' → ').slice(0, 60) || (lang === 'fil' ? 'Aking chain' : 'My chain');
}
