/** The week's lesson plans in the assistant's queue: one at a time, Stop, no internet, a restart, nothing twice, nothing overwritten. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createVirtualWorkspace, readFileBytes } from '../../../services/localFileSystem';
import { readDocument } from '../../../services/desk/readers/index';
import { LIBRARY_FILE, loadLibrary } from '../../../services/desk/teaching/competencyLibrary';
import { libraryIo } from '../../../services/desk/teaching/libraryIo';
import { planWeek, toMake, weekJob } from '../../../services/desk/teaching/weekPlans';
import { flattenFileTree } from '../../../services/localFileSystem';

const { callGeminiProxy } = vi.hoisted(() => ({ callGeminiProxy: vi.fn() }));
vi.mock('../../../services/geminiConfig', () => ({ callGeminiProxy }));
vi.mock('../runChatTurn', () => ({ runChatTurn: vi.fn() }));

const SIG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAYAAAB/qH1jAAAAEUlEQVR42mNkYPhfz4AGGIEAHnUCAcJGgKUAAAAASUVORK5CYII=';
const all = [1, 2, 3, 4, 5];
const CLASSES = [
  { id: 'a', subject: 'Science', grade: 'Grade 7', section: 'Rizal', days: all, start: '07:30', end: '08:20' },
  { id: 'b', subject: 'Science', grade: 'Grade 7', section: 'Mabini', days: all, start: '08:30', end: '09:20' },
  { id: 'c', subject: 'Science', grade: 'Grade 7', section: 'Luna', days: all, start: '09:30', end: '10:20' }, // a week behind
  { id: 'd', subject: 'Mathematics', grade: 'Grade 8', section: 'Jade', days: all, start: '10:30', end: '11:20' },
  { id: 'e', subject: 'English', grade: 'Grade 9', section: 'Narra', days: [], start: '', end: '' }, // no schedule
  { id: 'f', subject: 'AP', grade: 'Grade 9', section: 'Molave', days: [2, 4], start: '13:00', end: '13:50' }, // no guide
];
const MON = '2026-07-13';
const comp = (subject, grade, w) => ({ id: `${subject}${w}`, subject, grade, term: 'Term 1', weeks: [w], code: '', text: `Explain the ${subject} idea number ${w}` });
const session = (n) => ({ competency: `C${n}`, objective: `Explain idea ${n}`, prelesson: 'Review.', flow: '1. Ask.', resources: 'Paper', integration: 'N/A', formativeAssessment: 'Exit ticket.', extendedLearning: 'Ask at home.' });

let ws;
let disk; // the KaTuro folder on the computer, in memory
let stop;
let start;
let stopPlans;
let useDeskStore;
const st = () => useDeskStore.getState();
const paths = () => flattenFileTree(disk.getFiles()).map((f) => f.path).filter((p) => p.startsWith('2. Lesson Plans/')).sort();

/** The app starts, with what it had saved. */
async function boot(saved) {
  vi.resetModules();
  ({ useDeskStore } = await import('../../../store/deskStore'));
  useDeskStore.setState({ ...saved, weekRun: null, refreshFiles: async () => {} });
  const engine = await import('./assistantEngine');
  start = engine.startWeekPlans;
  stopPlans = engine.stopWeekPlans;
  stop = engine.startTeachingAssistant(() => ({ user: { uid: 'u1' }, profile: { fullName: 'Ana Reyes', designation: 'Teacher I', school: 'Rizal NHS' }, onOpenClasses: () => {} }));
}
async function rows() {
  const s = st();
  return planWeek(s.myClasses, MON, { lib: await loadLibrary(libraryIo(ws.handle)), files: flattenFileTree(disk.getFiles()), log: s.teachingLog, sequences: s.lessonSequences, classPace: s.classPace, prepared: s.preparedLessons, running: {} });
}
/** Up to 15 real seconds: on a busy computer the modules the queue loads take longer than a count of steps. */
const until = async (ok) => { for (const t0 = performance.now(); performance.now() - t0 < 15000 && !ok();) { await vi.advanceTimersByTimeAsync(20); await new Promise((r) => { globalThis.setImmediate(r); }); } expect(Boolean(ok())).toBe(true); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(new Date(2026, 6, 10, 18, 0));
  globalThis.document = { addEventListener: () => {}, removeEventListener: () => {} };
  disk = createVirtualWorkspace('disk').handle;
  disk.getFiles().forEach((f) => { f.children = f.children && []; });
  const rel = (p) => p.replace(/\\/g, '/').replace(/^C:\/K\//, '');
  globalThis.window = {
    location: { href: 'file:///C:/x/index.html' },
    katuroDeskApi: {
      exists: async (p) => Boolean(disk.findEntry(rel(p))),
      readBinary: async (p) => readFileBytes(disk, rel(p)),
      writeFile: async (p, bytes) => disk.saveVirtualFile(rel(p), bytes),
      readDirectory: async () => disk.getFiles(),
    },
  };
  callGeminiProxy.mockReset();
  callGeminiProxy.mockImplementation(async () => ({ text: JSON.stringify({ lessonName: 'The lesson', sessions: all.map(() => session(1)) }), finishReason: 'STOP' }));
  ws = { name: 'KaTuro', rootPath: 'C:/K', handle: { kind: 'electron', rootPath: 'C:/K', katuroHome: true } };
  const guide = '1. Learning Materials/Competency library/All.docx';
  disk.saveVirtualFile(guide, new Uint8Array([1]));
  const f = flattenFileTree(disk.getFiles()).find((x) => x.path === guide);
  const weeks = [3, 4, 5, 6];
  disk.saveVirtualFile(LIBRARY_FILE, JSON.stringify({ kind: 'katuro-competencies', version: 1, files: { [guide]: { mtime: f.lastModified || 0, size: f.size || 0, readId: 'r', status: 'confirmed', entries: weeks.flatMap((w) => [comp('Science', '7', w), comp('Mathematics', '8', w), comp('English', '9', w)]) } } }));
  ws.files = disk.getFiles();
  await boot({
    workspace: ws, myClasses: CLASSES, lessonSequences: {}, classPace: {}, preparedLessons: {}, isGenerating: false, eSignature: SIG, agentRules: {}, assistantFired: {},
    teachingLog: { noClass: [], noClassFor: {}, repeat: { c: ['2026-06-15', '2026-06-16', '2026-06-17', '2026-06-18', '2026-06-19'] } },
  });
});
afterEach(() => { stop?.(); vi.useRealTimers(); });

describe('make all lesson plans', () => {
  it('one at a time, in order, shared by sections, signed; nothing starts before the teacher asks; a second tap adds nothing', async () => {
    await vi.advanceTimersByTimeAsync(60000);
    expect(callGeminiProxy).not.toHaveBeenCalled();
    let running = 0;
    let most = 0;
    const write = callGeminiProxy.getMockImplementation();
    callGeminiProxy.mockImplementation(async (r) => { running += 1; most = Math.max(most, running); await Promise.resolve(); running -= 1; return write(r); });
    const jobs = toMake(await rows()).map(weekJob);
    expect(jobs).toHaveLength(4);
    expect([start(jobs), start(jobs)]).toEqual([4, 0]);
    await until(() => st().weekRun?.finished);
    expect(st().weekRun).toMatchObject({ total: 4, done: 4, failed: 0, now: '' });
    expect([most, callGeminiProxy.mock.calls.length]).toEqual([1, 4]);
    expect(paths()).toEqual([
      '2. Lesson Plans/English 9/Lesson Plan - Grade 9 Narra - English - Term 1 Week 5.docx',
      '2. Lesson Plans/Mathematics 8/Lesson Plan - Grade 8 Jade - Mathematics - Term 1 Week 5.docx',
      '2. Lesson Plans/Science 7/Lesson Plan - Grade 7 Luna - Science - Term 1 Week 4.docx',
      '2. Lesson Plans/Science 7/Lesson Plan - Grade 7 Rizal, Mabini - Science - Term 1 Week 5.docx',
    ]);
    const doc = await readDocument({ bytes: await readFileBytes(ws.handle, paths()[3]), name: 'x.docx' });
    expect(doc.text).toContain('Explain the Science idea number 5');
    expect(doc.text).toMatch(/Rizal, Mabini/);
    expect(doc.text).toMatch(/Rizal: Mon, Tue, Wed, Thu, Fri, 7:30 AM to 8:20 AM; Mabini: /);
    expect((await rows()).filter((r) => r.status === 'plan').map((r) => r.made)).toEqual(['ready', 'ready', 'ready', 'ready']);
    const { default: JSZip } = await import('jszip');
    expect(Object.keys((await JSZip.loadAsync(await readFileBytes(ws.handle, paths()[3]))).files).some((n) => /media\/.+\.png/.test(n))).toBe(true); // the e-signature
  });

  it('from the chat, with no planner: says what it makes and what needs the teacher, then makes them', async () => {
    const { runDeskAgentTurn } = await import('../../../services/desk/agent/deskAgent');
    const ask = (prompt) => runDeskAgentTurn({ prompt, workspace: { ...st().workspace, files: disk.getFiles() }, user: { uid: 'u1' }, profile: {}, ruleCards: [] });
    const r = await ask('Make the lesson plans for all my classes next week');
    expect(r.content).toMatch(/4 lesson plans to make for the week of July 13/);
    expect(r.content).toMatch(/- Science 7 · Rizal, Mabini: Term 1 Week 5, 1 competency/);
    expect(r.content).toMatch(/need you first[^]*- AP 9 · Molave: No guide yet/);
    await until(() => st().weekRun?.finished);
    expect(paths()).toHaveLength(4);
    expect(callGeminiProxy).toHaveBeenCalledTimes(4);
    const again = await ask('Make the lesson plans for all my classes next week');
    expect(again.content).toMatch(/^Already made:[^]*nothing new to make/);
    expect(callGeminiProxy).toHaveBeenCalledTimes(4);
    useDeskStore.setState({ myClasses: [] });
    expect((await ask('Make all my lesson plans')).content).toMatch(/Add them in My classes first/);
  });

  it('Stop finishes the one being made and drops the rest; after a restart only the missing ones are made', async () => {
    let free;
    const write = callGeminiProxy.getMockImplementation();
    callGeminiProxy.mockImplementationOnce(async () => { await new Promise((r) => { free = r; }); return write(); });
    start(toMake(await rows()).map(weekJob));
    await until(() => Boolean(free));
    stopPlans();
    expect(st().weekRun).toMatchObject({ queued: [], total: 1 });
    free();
    await until(() => st().weekRun?.finished);
    expect(paths()).toHaveLength(1);

    // Closed in the middle of the next one: its record says "preparing", and nothing goes on by itself.
    let gone;
    callGeminiProxy.mockImplementationOnce(() => new Promise((r) => { gone = r; }));
    start(toMake(await rows()).map(weekJob));
    await until(() => Boolean(gone));
    stop();
    const calls = callGeminiProxy.mock.calls.length;
    await boot(Object.fromEntries(Object.entries(st()).filter(([, v]) => typeof v !== 'function')));
    await vi.advanceTimersByTimeAsync(120000);
    expect(callGeminiProxy).toHaveBeenCalledTimes(calls);
    const missing = toMake(await rows());
    expect(missing).toHaveLength(3);
    start(missing.map(weekJob));
    await until(() => st().weekRun?.finished);
    expect(paths()).toHaveLength(4);
    expect(paths().some((p) => /\(2\)/.test(p))).toBe(false);
  });

  it('no internet: paused with what is left, and "Go on" makes them; one that fails by itself does not stop the others', async () => {
    callGeminiProxy.mockRejectedValue(new Error('Failed to fetch'));
    start(toMake(await rows()).map(weekJob));
    await until(() => Boolean(st().weekRun?.paused));
    expect(st().weekRun).toMatchObject({ done: 0, failed: 0, finished: false, now: '' });
    expect(st().weekRun.queued).toHaveLength(4);
    expect(st().weekRun.paused).toMatch(/internet/i);
    const calls = callGeminiProxy.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60000);
    expect(callGeminiProxy).toHaveBeenCalledTimes(calls); // it waits for the teacher
    let n = 0;
    callGeminiProxy.mockImplementation(async () => { n += 1; return { text: JSON.stringify(n === 1 ? { sessions: [] } : { sessions: [session(1)] }), finishReason: 'STOP' }; });
    start([]);
    await until(() => st().weekRun?.finished);
    expect(st().weekRun).toMatchObject({ total: 4, done: 3, failed: 1, paused: '' });
    expect((await rows()).find((r) => r.made === 'failed').note).toMatch(/empty lesson plan/);
  });

  it('Stop, then no internet for the one being made: it ends stopped, nothing is left waiting', async () => {
    let fail;
    callGeminiProxy.mockImplementation(() => new Promise((_, no) => { fail = () => no(new Error('Failed to fetch')); }));
    start(toMake(await rows()).map(weekJob));
    await until(() => Boolean(fail));
    stopPlans();
    callGeminiProxy.mockRejectedValue(new Error('Failed to fetch'));
    fail();
    await until(() => st().weekRun?.finished || st().weekRun?.paused);
    expect(st().weekRun).toMatchObject({ finished: true, paused: '', queued: [], now: '', failed: 1 });
  });

  it('changed while it waited in line: a class removed or moved to another week is left out and told; the rest are made', async () => {
    const jobs = toMake(await rows()).map(weekJob);
    useDeskStore.setState({ isGenerating: true });
    start(jobs);
    const { paceFor } = await import('../../../services/desk/teaching/weekPlans');
    const jade = CLASSES.find((c) => c.id === 'd');
    st().removeClass('e');
    st().setClassPace(['d'], paceFor(jade), { anchor: { term: 'Term 1', week: 6, monday: MON } });
    useDeskStore.setState({ isGenerating: false });
    await until(() => st().weekRun?.finished);
    expect(st().weekRun).toMatchObject({ total: 2, done: 2, failed: 0 });
    expect(st().weekRun.dropped.join()).toMatch(/Jade.*Week 5[^]*Narra/);
    expect(paths().every((p) => p.startsWith('2. Lesson Plans/Science 7/'))).toBe(true);
  });

  it('a competency of another term of the guide is found, and the file keeps this week\'s term', async () => {
    const lib = JSON.parse(new TextDecoder().decode(await readFileBytes(disk, LIBRARY_FILE)));
    Object.values(lib.files)[0].entries.push({ ...comp('Mathematics', '8', 2), term: 'Term 2', text: 'Graph a linear function' });
    disk.saveVirtualFile(LIBRARY_FILE, JSON.stringify(lib));
    useDeskStore.setState({ lessonSequences: { d: { items: [{ text: 'Graph a linear function', sessions: 20 }], startDate: MON, startIndex: 0, startSession: 0 } } });
    start([weekJob((await rows()).find((r) => r.subject === 'Mathematics'))]);
    await until(() => st().weekRun?.finished);
    expect(paths()).toEqual(['2. Lesson Plans/Mathematics 8/Lesson Plan - Grade 8 Jade - Mathematics - Term 1 Week 5.docx']);
    expect((await readDocument({ bytes: await readFileBytes(ws.handle, paths()[0]), name: 'x.docx' })).text).toContain('Graph a linear function');
  });

  it('a file the teacher edited is never touched: made again, the new one is beside it', async () => {
    const [first] = toMake(await rows());
    start([weekJob(first)]);
    await until(() => st().weekRun?.finished);
    const [path] = paths();
    const edited = new Uint8Array([9, 9, 9]);
    disk.saveVirtualFile(path, edited);
    start([weekJob(first)]);
    await until(() => st().weekRun?.finished);
    expect(await readFileBytes(ws.handle, path)).toEqual(edited);
    expect(paths()).toEqual([path.replace('.docx', ' (2).docx'), path].sort());
    expect((await rows())[0].files[0].path).toMatch(/\(2\)/);
  });

  it('another folder is open: it waits, and writes nothing there', async () => {
    const jobs = toMake(await rows()).map(weekJob);
    useDeskStore.setState({ isGenerating: true });
    start(jobs);
    const other = { name: 'Other', rootPath: 'C:/O', handle: { kind: 'electron', rootPath: 'C:/O' }, files: [] };
    useDeskStore.setState({ workspace: other, isGenerating: false });
    await until(() => Boolean(st().weekRun?.paused));
    expect(callGeminiProxy).not.toHaveBeenCalled();
  });
});
