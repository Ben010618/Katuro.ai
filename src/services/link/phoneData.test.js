import { describe, it, expect, beforeEach } from 'vitest';
import { forgetPhoneData, unsentOnPhone } from './phoneData.js';
import { keepBook, keptBooks, saveScan, queuedBatches } from './scanBooks.js';
import { clearLegacyExtras, sendLegacy } from './legacyPhone.js';
import { saveLink, loadLink } from './linkStore.js';

beforeEach(() => localStorage.clear());

describe("clearing a teacher's data from the phone", () => {
  it('removes the link, the Record Books, scans, batches and what the App 2 left', async () => {
    saveLink({ deviceId: 'd', key: 'k', hosts: ['1.2.3.4'], port: 1 });
    keepBook('6. Score Sheets/A.xlsx', { book: { name: 'A' }, learners: [{ lrn: '136512340001', name: 'Dela Cruz, Juan P.' }], tests: [] });
    saveScan('q', { sheets: { 'Scan 001-a': { ok: true, number: 1, answers: {} } } });
    localStorage.setItem('katuro-phone-scan-outbox-v1', JSON.stringify([{ uploadId: 'abcdefgh12' }]));
    localStorage.setItem('katuro-score-queue-v1', JSON.stringify([{ id: 'q1', path: 'Records/A.xlsx', column: 'ww1', hps: 10, scores: [] }]));
    localStorage.setItem('katuro-phone-chat-v1', '[{"role":"assistant","content":"Juan failed"}]');
    expect(await unsentOnPhone()).toEqual({ batches: 1, scans: 1, older: 1 });

    await forgetPhoneData();

    expect(loadLink()).toBeNull();
    expect(keptBooks()).toEqual([]);
    expect(queuedBatches()).toEqual([]);
    expect(await unsentOnPhone()).toEqual({ batches: 0, scans: 0, older: 0 });
    expect(localStorage.getItem('katuro-phone-chat-v1')).toBeNull();
  });
});

describe('what the App 2 left', () => {
  it('its chat and schedule go once; its unsent recordings are sent, not lost', async () => {
    localStorage.setItem('katuro-phone-schedule-v1', '{"days":[]}');
    localStorage.setItem('katuro-score-queue-v1', JSON.stringify([{ id: 'q1', path: 'Records/A.xlsx', column: 'ww1', hps: 10, scores: [] }]));
    await clearLegacyExtras();
    expect(localStorage.getItem('katuro-phone-schedule-v1')).toBeNull();
    expect((await unsentOnPhone()).older).toBe(1);

    const calls = [];
    const client = { request: async (op, args) => { calls.push([op, args.id]); await new Promise((r) => setTimeout(r, 10)); return { ok: true }; } };
    const [a, b] = await Promise.all([sendLegacy(client), sendLegacy(client)]);
    expect(a).toBe(b);
    expect(calls).toEqual([['record', 'q1']]);
    expect((await unsentOnPhone()).older).toBe(0);
  });
});
