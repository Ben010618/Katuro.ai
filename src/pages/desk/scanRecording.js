/**
 * scanRecording.js — KaTuroDesk's Test Encoder for the KaTuro App's scanned results (phase 6): the one
 * recorder (scanRecorder.js) made with the phone link's request handler (usePhoneRequests.js), its
 * messages in the chat (with Undo / Record now buttons), the computer's notification, and the hook
 * phase 7 (Intervention Teacher) subscribes to.
 */
import { useDeskStore } from '../../store/deskStore';
import { createScanRecorder } from '../../services/desk/agents/scanRecorder';
import { resolveRules, testSheetOf } from '../../services/desk/agents/agentRules';
import { notify } from './deskScheduler';

let recorder = null;
const recordedListeners = new Set();

/** The recorder, once the phone link is on (null before). */
export const scanRecorder = () => recorder;

/**
 * Phase 7: called after scanned results were recorded, with { testPath, recordPath, sheet, column }.
 * → unsubscribe
 */
export function onScoresRecorded(fn) {
  recordedListeners.add(fn);
  return () => recordedListeners.delete(fn);
}
export function emitScoresRecorded(event) {
  for (const fn of recordedListeners) {
    try { fn(event); } catch (err) { console.warn('A listener of recorded scores failed:', err); }
  }
}

/** Makes the recorder for the phone link's handler (deskRequests.js). → the recorder */
export function startScanRecorder(handler) {
  const store = () => useDeskStore.getState();
  recorder = createScanRecorder({
    desk: handler,
    whenRecord: () => resolveRules('test-encoder', store().agentRules, { teaching: store().teachingSettings }).whenRecord,
    targetFor: (testPath, quiz) => testSheetOf({ quizPath: testPath, quiz, classes: store().myClasses, stored: store().agentRules, teaching: store().teachingSettings }),
    say: ({ content, deskActions = [] }) => store().addMessage({ role: 'assistant', agentId: 'katuro_assistant', content, ...(deskActions.length ? { deskActions } : {}) }),
    notify,
    logActivity: () => store().logAgentActivity([{ tool: 'record_quiz_scores', status: 'done' }]),
  });
  return recorder;
}
export function stopScanRecorder(r) {
  if (recorder === r) recorder = null;
}

/** A button on a Test Encoder message (Record now, Try again now, Undo): runs once, then shows it was done. */
export async function runDeskAction(messageId, action) {
  if (!recorder || !action) return;
  const mark = (patch) => {
    const msg = useDeskStore.getState().messages.find((m) => m.id === messageId);
    if (msg) useDeskStore.getState().updateMessage(messageId, { deskActions: (msg.deskActions || []).map((a) => (a === action || (a.kind === action.kind && a.label === action.label) ? { ...a, ...patch } : a)) });
  };
  mark({ busy: true });
  try {
    if (action.kind === 'recordScans') await recorder.recordNow(action.testPath);
    if (action.kind === 'undoRecording') await recorder.undo(action.historyId);
  } finally {
    mark({ busy: false, done: true });
  }
}
