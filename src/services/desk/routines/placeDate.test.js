import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import { checkRoutine, cleanRoutine } from './routine.js';
import { dueNow, nextFireAt, onPlaceWifi, placeWaiting } from './triggers.js';
import { talkPrompt, talkToRoutine } from './talk.js';

const require = createRequire(import.meta.url);
const { parseSsids } = require('../../../../electron/wifiName.cjs');

const routineWith = (type, settings) => cleanRoutine({ id: 'r1', name: 'x', enabled: true, cards: [{ id: 'w', type, settings }, { id: 'n', type: 'save.notify', settings: {} }], wires: [{ from: 'w', to: 'n' }] }).routine;
const t = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

describe('KaturoBot Automation: date and place triggers', () => {
  it('reads the Wi-Fi names Windows reports (SSID, not BSSID; only when connected)', () => {
    const out = `
There is 1 interface on the system:

    Name                   : Wi-Fi
    State                  : connected
    SSID                   : DepEd School WiFi
    BSSID                  : 24:d3:f2:d0:16:86
    Network type           : Infrastructure
`;
    expect(parseSsids(out)).toEqual(['DepEd School WiFi']);
    expect(parseSsids('    State : disconnected\n    SSID : Old')).toEqual([]);
    expect(parseSsids('')).toEqual([]);
  });

  it('on a date: once at that time (a missed one runs once when KaTuroDesk opens)', () => {
    const r = routineWith('when.date', { date: '2027-01-04', time: '07:00', repeat: 'once' });
    expect(checkRoutine(r)).toEqual([]);
    const meta = { enabledAt: t(2026, 12, 12) };
    expect(dueNow(r, meta, { now: t(2027, 1, 4, 6, 59) })).toBeNull();
    const due = dueNow(r, meta, { now: t(2027, 1, 5, 9) });
    expect(due.trigger).toMatchObject({ kind: 'date', key: 'date:2027-01-04' });
    expect(dueNow(r, due.meta, { now: t(2027, 1, 6) })).toBeNull();
    expect(nextFireAt(r, meta, t(2026, 12, 20))).toBe(t(2027, 1, 4, 7));
    expect(checkRoutine(routineWith('when.date', { date: '2027-13-40', time: '07:00' })).map((p) => p.text).join(' ')).toMatch(/Date is needed|not a date/);
  });

  it('on a date every year: each year on that day', () => {
    const r = routineWith('when.date', { date: '2026-06-15', time: '06:30', repeat: 'yearly' });
    const meta = { enabledAt: t(2026, 12, 1) };
    expect(dueNow(r, meta, { now: t(2027, 6, 14) })).toBeNull();
    const due = dueNow(r, meta, { now: t(2027, 6, 15, 7) });
    expect(due.trigger.key).toBe('date:2027-06-15');
    expect(dueNow(r, due.meta, { now: t(2027, 6, 16) })).toBeNull();
    expect(nextFireAt(r, due.meta, t(2027, 6, 16))).toBe(t(2028, 6, 15, 6, 30));
  });

  it('at a place: once a day on its Wi-Fi, on the chosen days, not before the time', () => {
    const r = routineWith('when.place', { wifi: 'DepEd School WiFi', days: [1, 2, 3, 4, 5], after: '06:00' });
    expect(checkRoutine(r)).toEqual([]);
    const meta = { enabledAt: t(2026, 12, 1) };
    const monday = (h, m = 0) => t(2026, 12, 14, h, m);
    expect(dueNow(r, meta, { now: monday(7), wifi: ['Home WiFi'] })).toBeNull();
    expect(dueNow(r, meta, { now: monday(5, 30), wifi: ['DepEd School WiFi'] })).toBeNull(); // too early
    expect(dueNow(r, meta, { now: monday(7), wifi: null })).toBeNull(); // Windows did not say: nothing decided
    const due = dueNow(r, meta, { now: monday(7), wifi: ['deped school wifi '] });
    expect(due.trigger).toMatchObject({ kind: 'place', title: 'the place you chose' });
    expect(dueNow(r, due.meta, { now: monday(13), wifi: ['DepEd School WiFi'] })).toBeNull(); // once a day
    expect(dueNow(r, due.meta, { now: t(2026, 12, 15, 7), wifi: ['DepEd School WiFi'] })).not.toBeNull(); // the next day
    expect(dueNow(r, meta, { now: t(2026, 12, 13, 9), wifi: ['DepEd School WiFi'] })).toBeNull(); // a Sunday
    expect(onPlaceWifi({ wifi: '' }, ['x'])).toBe(false);
    expect(checkRoutine(routineWith('when.place', { wifi: '' })).map((p) => p.text).join(' ')).toMatch(/Wi-Fi name is needed/);
  });
});

describe('review fixes: privacy, real dates, leap days, fewer Wi-Fi checks', () => {
  const place = (extra = {}) => ({ id: 'r1', enabled: true, cards: [{ id: 'w', type: 'when.place', settings: { wifi: 'DepEd-Calauan-School', days: [0, 1, 2, 3, 4, 5, 6], after: '06:00', ...extra } }, { id: 'n', type: 'save.notify', settings: {} }], wires: [{ from: 'w', to: 'n' }] });

  it('never puts the Wi-Fi name in the prompt, and puts it back from the reply', async () => {
    const current = place();
    expect(talkPrompt('also tell me', current)).not.toContain('DepEd-Calauan-School');
    const ask = async (_sys, prompt) => JSON.parse(prompt.match(/CURRENT ROUTINE[^\n]*\n(.*)\n/)[1]);
    const { routine } = await talkToRoutine('keep it', current, ask);
    expect(routine.cards.find((c) => c.type === 'when.place').settings.wifi).toBe('DepEd-Calauan-School');
  });

  it('turns away dates that are not on the calendar', () => {
    const { routine } = cleanRoutine({ cards: [{ id: 'd', type: 'when.date', settings: { date: '2026-02-31', time: '07:00' } }], wires: [] });
    expect(routine.cards[0].settings.date).not.toBe('2026-02-31');
  });

  it('runs a yearly 29 February only in leap years', () => {
    const r = { id: 'y', enabled: true, cards: [{ id: 'd', type: 'when.date', settings: { date: '2028-02-29', time: '07:00', repeat: 'yearly' } }], wires: [] };
    const next = nextFireAt(r, { enabledAt: new Date(2027, 5, 1).getTime() }, new Date(2027, 5, 1).getTime());
    expect(new Date(next).getFullYear()).toBe(2028);
    expect(nextFireAt(r, { enabledAt: 1 }, new Date(2028, 2, 1).getTime())).toBeNull(); // not 1 March 2029
  });

  it('asks for the Wi-Fi only when the place routine could run, and names no network in the run', () => {
    const r = place();
    const morning = new Date(2026, 5, 1, 5, 0).getTime();
    const later = new Date(2026, 5, 1, 9, 0).getTime();
    expect(placeWaiting(r, { enabledAt: 1 }, morning)).toBe(false);
    expect(placeWaiting(r, { enabledAt: 1 }, later)).toBe(true);
    const due = dueNow(r, { enabledAt: 1 }, { now: later, wifi: ['DepEd-Calauan-School'] });
    expect(due.trigger.title).not.toContain('DepEd');
    expect(placeWaiting(r, due.meta, later + 60000)).toBe(false);
  });
});
