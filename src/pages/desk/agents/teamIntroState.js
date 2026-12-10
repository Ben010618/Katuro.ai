/**
 * teamIntroState.js — whether the KaTuro team screen opens with KaTuroDesk.
 * It shows once each time KaTuroDesk starts, unless the teacher turned it off.
 */

export const TEAM_INTRO_KEY = 'katuro.desk.teamIntro';
export const TEAM_INTRO_EVENT = 'katuro:team-intro';

/** True when the teacher wants the team screen when KaTuroDesk opens (the default). */
export function teamIntroOn(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(TEAM_INTRO_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setTeamIntroOn(on, storage = globalThis.localStorage) {
  try {
    storage?.setItem(TEAM_INTRO_KEY, on ? 'on' : 'off');
  } catch { /* asked again next time */ }
}

// Decided once per run (React may build the page twice; it is the same answer both times).
let atStartThisRun = null;

/** True when the team screen should open now, as KaTuroDesk starts (once per run, unless turned off). */
export function startIntroDue(storage = globalThis.localStorage) {
  if (atStartThisRun === null) atStartThisRun = teamIntroOn(storage);
  return atStartThisRun;
}

/** The team screen was closed: it does not open again by itself in this run. */
export function startIntroDone() {
  atStartThisRun = false;
}

/** Opens the team screen from anywhere (the "My team" button). */
export const openTeamIntro = () => window.dispatchEvent(new Event(TEAM_INTRO_EVENT));

/** For tests. */
export const resetStartIntro = () => { atStartThisRun = null; };
