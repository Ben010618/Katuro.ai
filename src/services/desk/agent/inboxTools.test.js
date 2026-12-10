/**
 * Phase 3 of the KaTuro team: the Doc Processing Head sorts the Inbox (moves only after the teacher
 * says so) and reads a memo's deadlines (added to the calendar only after the teacher says yes).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useDeskStore } from '../../../store/deskStore';
import { INBOX_TOOLS, routeFor, inboxFiles, sortPlan, cleanMemoEvents, dateInText, PAPERS_DIR } from './inboxTools';
import { classify } from './organizeFolder';
import { TOOLS } from './registry';
import { decideAction } from './deskAgent';
import { agentOfTool, agentOfCard } from '../agents/roster';
import { cardDef } from '../routines/catalog';

const NOW = new Date(2026, 11, 11, 9, 0).getTime(); // Friday, December 11, 2026

function fakeCtx(paths, { texts = {}, llm } = {}) {
  const files = [...paths];
  const moved = [];
  return {
    moved,
    allFiles: () => files.map((path) => ({ path })),
    readParsed: async (p) => ({ text: texts[p] || '', kind: 'docx' }),
    readBytes: async () => new Uint8Array(),
    masker: { mask: (s) => s, unmask: (s) => s },
    llm: llm || (async () => ({ events: [] })),
    async moveFile(p, folder) {
      if (/locked/i.test(p)) throw new Error('It is open in another program (Word, Excel...). Close it and try again.');
      moved.push([p, folder]);
      return `${folder}/${p.split('/').pop()}`;
    },
  };
}

describe('the Doc Processing Head sorts the Inbox', () => {
  it('each kind of paper has a place and a teammate; unknown files stay', () => {
    expect(routeFor(classify('Inbox/Division Memo No. 123 s. 2026.pdf'), 'Inbox/Division Memo No. 123 s. 2026.pdf')).toMatchObject({ kind: 'Memo', folder: PAPERS_DIR, agent: 'doc-processing' });
    expect(routeFor(classify('Inbox/Grade 7 Rizal masterlist.xlsx'), 'x')).toMatchObject({ folder: 'Records', agent: 'test-maker' });
    expect(routeFor(classify('Inbox/SF2 October.xlsx'), 'x')).toMatchObject({ kind: 'Attendance', folder: 'Records', agent: 'intervention' });
    expect(routeFor(classify('Inbox/DLL Week 3 Science.docx'), 'x')).toMatchObject({ folder: 'Lessons', agent: 'powerpoint' });
    expect(routeFor(classify('Inbox/IMG_2034.jpg'), 'x')).toBeNull();
  });

  it('only the teacher\'s own files directly in the Inbox count', () => {
    expect(inboxFiles(['Inbox/a.docx', 'Inbox/Sub/b.docx', 'inbox/c.pdf', 'Inbox/~$a.docx', 'Inbox/a.docx.katuro-tmp', 'Inbox/KaTuro check.json', 'Records/d.xlsx']))
      .toEqual(['Inbox/a.docx', 'inbox/c.pdf']);
  });

  it('a file whose name says nothing is placed by the start of its text', async () => {
    const ctx = fakeCtx(['Inbox/scan 0012.docx'], { texts: { 'Inbox/scan 0012.docx': 'DIVISION MEMORANDUM No. 45, s. 2026 — Submission of School Forms' } });
    const { moves, unknown } = await sortPlan(ctx);
    expect(moves).toMatchObject([{ path: 'Inbox/scan 0012.docx', kind: 'Memo' }]);
    expect(unknown).toEqual([]);
  });

  it('sort_inbox lists and moves nothing; moving always asks first, then moves and reports what failed', async () => {
    const ctx = fakeCtx(['Inbox/Division Memo 12.pdf', 'Inbox/Class Record Grade 7 locked.xlsx', 'Inbox/IMG_1.jpg']);
    const r = await INBOX_TOOLS.sort_inbox.run({}, ctx, () => {});
    expect(ctx.moved).toEqual([]);
    expect(r.reply).toContain('Division Memo 12.pdf** (Memo) → Records/School Papers');
    expect(r.reply).toContain('Doc Processing Head');
    expect(r.reply).toContain('stays in the Inbox: IMG_1.jpg');
    expect(r.reply).toContain('Say "move them"');

    expect(decideAction({ tasks: [{ tool: 'move_inbox_files', args: {} }] }).action).toBe('confirm');
    expect(decideAction({ tasks: [{ tool: 'move_inbox_files', args: {} }], confirmed: true }).action).toBe('run');

    const m = await INBOX_TOOLS.move_inbox_files.run({}, ctx, () => {});
    expect(ctx.moved).toEqual([['Inbox/Division Memo 12.pdf', PAPERS_DIR]]);
    expect(m.data.failed[0]).toMatch(/locked.*open in another program/);
    expect(m.reply).toContain('Not moved');
  });

  it('the teacher can pick which files move', async () => {
    const ctx = fakeCtx(['Inbox/Division Memo 12.pdf', 'Inbox/DLL Week 2.docx']);
    await INBOX_TOOLS.move_inbox_files.run({ paths: ['DLL Week 2.docx'] }, ctx, () => {});
    expect(ctx.moved).toEqual([['Inbox/DLL Week 2.docx', 'Lessons']]);
  });

  it('an empty Inbox asks instead of guessing', async () => {
    await expect(INBOX_TOOLS.sort_inbox.run({}, fakeCtx(['Records/a.xlsx']), () => {})).rejects.toMatchObject({ code: 'NEEDS_INFO' });
  });

  it('the tools and the routine card belong to the Doc Processing Head; the card needs "Ask me first"', () => {
    for (const t of ['sort_inbox', 'move_inbox_files', 'read_memo', 'add_memo_dates']) {
      expect(TOOLS[t]).toBeTruthy();
      expect(agentOfTool(t)?.id).toBe('doc-processing');
    }
    expect(agentOfCard('do.fileInbox')?.id).toBe('doc-processing');
    expect(cardDef('do.fileInbox')).toMatchObject({ changesRecords: true });
    expect(cardDef('do.fileInbox').toTasks({}, {})).toEqual([{ tool: 'move_inbox_files', args: {} }]);
  });
});

describe('the Doc Processing Head reads a memo\'s deadlines', () => {
  const MEMO = 'Inbox/Division Memo 88 s. 2026.docx';
  const TEXT = 'DIVISION MEMORANDUM No. 88, s. 2026. Dated December 1, 2026. All teachers shall submit the SF2 on or before December 18, 2026. A LAC session is set on January 8, 2027 at 1:00 PM. The INSET runs from 4-6 January 2027.';

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    useDeskStore.setState({ calendarEvents: [] });
  });
  afterEach(() => vi.useRealTimers());

  it('a date counts only when the memo has it', () => {
    expect(dateInText('2026-12-18', TEXT)).toBe(true);
    expect(dateInText('2027-01-08', TEXT)).toBe(true);
    expect(dateInText('2027-01-04', TEXT)).toBe(true);
    expect(dateInText('2026-12-08', TEXT)).toBe(false);
    expect(dateInText('2027-01-18', TEXT)).toBe(false);
    expect(dateInText('2026-12-15', 'Deadline: 12/15/2026')).toBe(true);
    expect(dateInText('2027-09-15', 'Submit on or before Sept. 15, 2027')).toBe(true);
    expect(dateInText('2027-09-15', 'Submit on Sept 15, 2027')).toBe(true);
    expect(dateInText('2027-01-05', 'the 5th of January')).toBe(true);
    expect(dateInText('2027-09-15', 'sa ika-15 ng Setyembre 2027')).toBe(true);
    expect(dateInText('2027-02-03', 'Peb. 3, 2027')).toBe(true);
    expect(dateInText('2027-09-05', 'Sept. 15, 2027')).toBe(false);
    expect(dateInText('2027-09-15', 'Answer Set 15 items')).toBe(false);
    expect(dateInText('2027-09-15', 'Set. 15, 2027')).toBe(true);
  });

  it('the AI\'s dates are checked: past, made-up, impossible and repeated dates are dropped', () => {
    const raw = { events: [
      { title: 'Submit SF2', date: '2026-12-18' },
      { title: 'Submit SF2', date: '2026-12-18' },
      { title: 'Memo issued', date: '2026-12-01' },
      { title: 'Made-up meeting', date: '2026-12-22' },
      { title: 'Impossible', date: '2027-02-30' },
      { title: 'LAC session', date: '2027-01-08', time: '13:00' },
      { title: 'Bad time', date: '2027-01-04', time: '1 PM' },
    ] };
    expect(cleanMemoEvents(raw, { text: TEXT, today: '2026-12-11' })).toEqual([
      { title: 'Submit SF2', date: '2026-12-18', time: '' },
      { title: 'Bad time', date: '2027-01-04', time: '' },
      { title: 'LAC session', date: '2027-01-08', time: '13:00' },
    ]);
  });

  it('read_memo lists the dates and adds nothing; add_memo_dates adds the picked ones once', async () => {
    const llm = vi.fn(async () => ({ events: [{ title: 'Submit SF2', date: '2026-12-18' }, { title: 'LAC session', date: '2027-01-08', time: '13:00' }] }));
    const ctx = fakeCtx([MEMO], { texts: { [MEMO]: TEXT }, llm });
    const r = await INBOX_TOOLS.read_memo.run({}, ctx, () => {});
    expect(r.data.path).toBe(MEMO);
    expect(r.reply).toContain('1. Submit SF2');
    expect(r.reply).toContain('Shall I add them to your calendar?');
    expect(useDeskStore.getState().calendarEvents).toEqual([]);

    const a = await INBOX_TOOLS.add_memo_dates.run({ path: MEMO, numbers: [2] }, ctx, () => {});
    expect(llm).toHaveBeenCalledTimes(1); // the list the teacher saw, not a new reading
    expect(a.reply).toContain('Added to your calendar: LAC session');
    expect(useDeskStore.getState().calendarEvents).toMatchObject([{ title: 'LAC session', date: '2027-01-08', time: '13:00', note: `From ${MEMO.split('/').pop()}` }]);

    await INBOX_TOOLS.add_memo_dates.run({ path: MEMO }, ctx, () => {});
    expect(useDeskStore.getState().calendarEvents.map((e) => e.title).sort()).toEqual(['LAC session', 'Submit SF2']);
  });

  it('a list the teacher did not see is never added: it reads the memo again and asks again', async () => {
    const llm = vi.fn(async () => ({ events: [{ title: 'Submit SF2', date: '2026-12-18' }] }));
    const ctx = fakeCtx(['Inbox/Division Memo 90.docx'], { texts: { 'Inbox/Division Memo 90.docx': TEXT }, llm });
    const r = await INBOX_TOOLS.add_memo_dates.run({ path: 'Inbox/Division Memo 90.docx', numbers: [1] }, ctx, () => {});
    expect(r.reply).toMatch(/^I read the memo again/);
    expect(r.reply).toContain('Shall I add it');
    expect(useDeskStore.getState().calendarEvents).toEqual([]);
    // Now the teacher has seen it (any spelling of the same path).
    await INBOX_TOOLS.add_memo_dates.run({ path: 'inbox/division memo 90.docx ', numbers: [1] }, { ...ctx, allFiles: () => [{ path: 'inbox/division memo 90.docx' }] }, () => {});
    expect(useDeskStore.getState().calendarEvents).toMatchObject([{ title: 'Submit SF2' }]);
  });

  it('reading and adding in the same turn adds nothing: the teacher has not seen the list yet', async () => {
    const llm = vi.fn(async () => ({ events: [{ title: 'Submit SF2', date: '2026-12-18' }] }));
    const ctx = { ...fakeCtx([MEMO], { texts: { [MEMO]: TEXT }, llm }), memory: new Map() };
    await INBOX_TOOLS.read_memo.run({ path: MEMO }, ctx, () => {});
    const r = await INBOX_TOOLS.add_memo_dates.run({ path: MEMO }, ctx, () => {});
    expect(r.reply).toContain('Shall I add it');
    expect(useDeskStore.getState().calendarEvents).toEqual([]);
  });

  it('with several memos and none named, it asks which', async () => {
    const ctx = fakeCtx(['Inbox/Memo 1.pdf', `${PAPERS_DIR}/Memo 2.pdf`]);
    await expect(INBOX_TOOLS.read_memo.run({}, ctx, () => {})).rejects.toMatchObject({ code: 'NEEDS_INFO' });
  });
});
