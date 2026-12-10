import { describe, it, expect, beforeEach } from 'vitest';
import { teamIntroOn, setTeamIntroOn, startIntroDue, startIntroDone, resetStartIntro, TEAM_INTRO_KEY } from './teamIntroState.js';

const memory = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
};

describe('team screen at start', () => {
  beforeEach(() => resetStartIntro());

  it('opens when KaTuroDesk starts, by default', () => {
    expect(teamIntroOn(memory())).toBe(true);
    expect(startIntroDue(memory())).toBe(true);
  });

  it('gives the same answer when the page is built twice, and not again once closed', () => {
    const s = memory();
    expect(startIntroDue(s)).toBe(true);
    expect(startIntroDue(s)).toBe(true);
    startIntroDone();
    expect(startIntroDue(s)).toBe(false);
  });

  it('stays closed at start once the teacher turns it off', () => {
    const s = memory();
    setTeamIntroOn(false, s);
    expect(s.getItem(TEAM_INTRO_KEY)).toBe('off');
    expect(startIntroDue(s)).toBe(false);
    setTeamIntroOn(true, s);
    expect(teamIntroOn(s)).toBe(true);
  });

  it('opens when the setting cannot be read', () => {
    expect(teamIntroOn({ getItem: () => { throw new Error('blocked'); } })).toBe(true);
  });
});
