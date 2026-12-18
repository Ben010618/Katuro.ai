/**
 * scanRecorder.js — the Test Encoder records the KaTuro App's scanned results by itself (numbered-workflow
 * phase 6). No UI: KaTuroDesk gives it what it needs.
 *
 * When (Test Encoder → "When scores are recorded", agentRules.js whenRecord):
 *   now   right away: as soon as a phone's batch arrives (onResults)
 *   time  at the Test Encoder's own recording times (Runs by itself → "Add a recording time": a scheduled
 *         task with action 'recordScans', run by deskScheduler.js): runAll(). With no recording time the
 *         teacher is told once.
 *   ask   the teacher is asked first: one message per test with "Record now" (recordNow)
 * A batch that waits after a try (the record open in Excel, not ready) is tried again by retryPending()
 * (KaTuroDesk calls it every 5 minutes): every waiting test when 'now'; else the tests the teacher
 * already said yes to or whose time came (approvedAt on the batches, so a restart keeps it).
 * start() (10 s after KaTuroDesk starts): the questions of 'ask' are posted again (chat messages are not
 * kept), and the waiting tests are tried as retryPending() does.
 * Only the phone's scanned results follow this choice; scores typed or said, and the Test Checker's photo
 * checks (record_quiz_scores, with Review changes → Apply), are asked about as before.
 *
 * desk: the KaTuroDesk request handler's own methods (deskRequests.js): recordScans, pendingScans, approveScans, undoRecording.
 * say(message): one chat message { content, deskActions, key } (a message with the key of one still
 * waiting is replaced) · notify(title, body): the computer's notification · logActivity(): the Dashboard's
 * activity log · targetFor(testPath, quiz, { record, targets }): testSheetOf · hasRecordingTime(): a
 * recordScans task is on.
 */

const list = (xs, max = 5) => (xs.length > max ? `${xs.slice(0, max).join(', ')} and ${xs.length - max} more` : xs.join(', '));

/** The teacher's one short summary of a recording (or why it waits). → { title, content, deskActions } | null */
export function scanNotice(r) {
  if (!r || r.status === 'nothing') return null;
  const name = r.testName || r.title || 'the test';
  if (r.status !== 'recorded') {
    return { title: `Test Encoder: ${name} is not recorded yet`, content: `**Test Encoder:** the scanned results of **${name}** are not recorded yet. ${r.message || ''}`.trim(), deskActions: [{ kind: 'recordScans', testPath: r.testPath, label: 'Try again now' }] };
  }
  const parts = [`**Test Encoder:** recorded ${r.written} score${r.written === 1 ? '' : 's'} of **${name}** in **${r.recordName}** (${r.column}${r.sheet ? `, ${r.sheet}` : ''}).`];
  if (r.unchanged) parts.push(`${r.unchanged} were already there.`);
  if (r.absent?.length) parts.push(`Absent (left blank): ${list(r.absent.map((a) => a.name))}.`);
  if (r.conflicts?.length) parts.push(`Not changed, they already had another score: ${list(r.conflicts.map((c) => `${c.name} (${c.before}, scanned ${c.after})`))}. Change them yourself if the scan is right.`);
  if (r.notInRecord?.length) parts.push(`Not in the class record, not written: ${list(r.notInRecord.map((x) => x.name))}.`);
  if (r.keyChanged) parts.push('The answer key on KaTuroDesk differs from the one the phone used: the scores were checked again with KaTuroDesk\'s key.');
  return {
    title: `Test Encoder recorded ${name}`,
    content: parts.join(' '),
    deskActions: r.historyId ? [{ kind: 'undoRecording', historyId: r.historyId, label: 'Undo' }] : [],
  };
}

const testNameOf = (testPath) => String(testPath || '').split('/').slice(-2, -1)[0] || 'a test';

export function createScanRecorder({ desk, whenRecord = () => 'now', targetFor = null, hasRecordingTime = () => true, say = () => {}, notify = () => {}, logActivity = () => {} }) {
  // The last notice per test: a batch that keeps waiting (not ready, open in Excel) is told once, not every retry.
  const told = new Map();
  let toldNoTime = false;
  let busy = Promise.resolve();
  const one = (fn) => {
    const run = busy.then(fn);
    busy = run.catch(() => {});
    return run;
  };

  const tell = (testPath, r, { always = false } = {}) => {
    const n = scanNotice(r);
    if (!n) return;
    if (!always && told.get(testPath) === n.content) return;
    told.set(testPath, n.content);
    say({ content: n.content, deskActions: n.deskActions });
    notify(n.title, n.content.replace(/\*\*/g, ''));
    if (r.status === 'recorded') logActivity(true);
  };

  async function recordOne(testPath, opts, run = null) {
    let r;
    try {
      r = await desk.recordScans({ testPath, targetFor, run });
    } catch (err) {
      r = { status: 'error', testPath, message: err.message };
    }
    tell(testPath, r, opts);
    return r;
  }
  // The teacher said yes, or the recording time came: kept on the batches, then recorded.
  async function approve(testPath, run = null) {
    try { await desk.approveScans(testPath); } catch { /* recorded now anyway; only a later retry needs it */ }
    return recordOne(testPath, { always: true }, run);
  }
  const ask = (testPath) => say({ key: `ask:${testPath}`, content: `**Test Encoder:** scanned results of **${testNameOf(testPath)}** arrived from the KaTuro App. Shall I record them into the class record?`, deskActions: [{ kind: 'recordScans', testPath, label: 'Record now' }] });
  const noTime = () => {
    if (hasRecordingTime() || toldNoTime) return;
    toldNoTime = true;
    say({ content: '**Test Encoder:** scanned results are waiting, but there is no recording time. Add a recording time in the Test Encoder\'s panel, or switch to Right away.' });
  };
  // Waiting tests tried again: all of them when 'now', else the ones said yes to.
  async function retry() {
    const all = whenRecord() === 'now';
    const out = [];
    const run = {};
    for (const t of await desk.pendingScans()) {
      if (all || t.approved) out.push(await recordOne(t.testPath, undefined, run));
    }
    return out;
  }

  return {
    /** A phone's batch was kept (deskRequests onResults). */
    onResults: ({ testPath }) => one(async () => {
      const when = whenRecord();
      if (when === 'now') return recordOne(testPath);
      if (when === 'ask') {
        ask(testPath); // one question per test: a later batch replaces the one still waiting
        return { status: 'asked', testPath };
      }
      noTime(); // 'time': the recording time does it
      return { status: 'waiting', testPath };
    }),
    /** KaTuroDesk started: the questions again (chat messages are not kept), and the waiting tests tried. */
    start: () => one(async () => {
      const when = whenRecord();
      const waiting = (await desk.pendingScans()).filter((t) => !t.approved);
      if (when === 'ask') waiting.forEach((t) => ask(t.testPath));
      if (when === 'time' && waiting.length) noTime();
      return retry();
    }),
    /** Every test with batches waiting (a recording time came, or the teacher asked). */
    runAll: () => one(async () => {
      const out = [];
      const run = {};
      for (const t of await desk.pendingScans()) out.push(await approve(t.testPath, run));
      return out;
    }),
    /** The batches that wait after a try (open in Excel, not ready) are tried again, each told once. */
    retryPending: () => one(retry),
    /** The teacher tapped "Record now" / "Try again now". */
    recordNow: (testPath) => one(() => approve(testPath)),
    /** The teacher tapped Undo on a recording's message. */
    undo: (historyId) => one(async () => {
      try {
        const r = await desk.undoRecording(historyId);
        say({ content: `**Test Encoder:** took back the recording (${r.restored} cell${r.restored === 1 ? '' : 's'} in ${r.column}). The results stay in 5. Checked Papers.` });
        return r;
      } catch (err) {
        say({ content: `**Test Encoder:** ${err.message}` });
        return null;
      }
    }),
  };
}
