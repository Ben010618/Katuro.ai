import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import { checkRoutine, cleanRoutine } from './routine.js';
import { dueNow, nextFireAt, onPlaceWifi } from './triggers.js';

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
    expect(due.trigger).toMatchObject({ kind: 'place', title: 'DepEd School WiFi' });
    expect(dueNow(r, due.meta, { now: monday(13), wifi: ['DepEd School WiFi'] })).toBeNull(); // once a day
    expect(dueNow(r, due.meta, { now: t(2026, 12, 15, 7), wifi: ['DepEd School WiFi'] })).not.toBeNull(); // the next day
    expect(dueNow(r, meta, { now: t(2026, 12, 13, 9), wifi: ['DepEd School WiFi'] })).toBeNull(); // a Sunday
    expect(onPlaceWifi({ wifi: '' }, ['x'])).toBe(false);
    expect(checkRoutine(routineWith('when.place', { wifi: '' })).map((p) => p.text).join(' ')).toMatch(/Wi-Fi name is needed/);
  });
});
