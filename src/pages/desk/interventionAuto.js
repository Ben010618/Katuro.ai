/**
 * interventionAuto.js — KaTuroDesk's Intervention Teacher running by itself (numbered-workflow phase 7):
 * the runner (interventionRunner.js) on the KaTuro folder, started with the phone link (usePhoneRequests.js),
 * listening for recorded scores (scoresRecorded.js), its one note per test in the chat, the computer's
 * notification and the Dashboard's activity.
 */
import { useDeskStore } from '../../store/deskStore';
import { createInterventionRunner } from '../../services/desk/agents/interventionRunner';
import { onScoresRecorded } from '../../services/desk/agents/scoresRecorded';
import { resolveRules } from '../../services/desk/agents/agentRules';
import { dataUrlBytes } from '../../services/desk/signature';
import { notify } from './deskScheduler';

// Plans whose AI part waits are looked at this often (each has its own time to try again, backing off);
// soon after start, the runs lost when KaTuroDesk closed are done too.
const RETRY_MS = 10 * 60 * 1000;
const FIRST_RETRY_MS = 60 * 1000;
let current = null;

/** The running Intervention Teacher (null before the phone link starts it). */
export const interventionRunner = () => current;

const list = (xs, max = 3) => (xs.length > max ? `${xs.slice(0, max).join('; ')} and ${xs.length - max} more` : xs.join('; '));

/** The teacher's note about one run. → { title, content, deskActions? } | null */
export function interventionNote(r) {
  if (r?.status === 'gave_up') {
    return {
      title: `Intervention Teacher: ${r.testName}`,
      content: r.unsaved ? `**Intervention Teacher:** I could not save the plan for **${r.testName}** in **${r.folder}**. Close its files in Word or Excel, then tap Try again.` : `**Intervention Teacher:** the AI couldn't write the plan for **${r.testName}**. The item analysis and the learners who need help are saved in **${r.folder}**. Tap Try again, or ask me "write the intervention plan for ${r.className || r.testName}" to try again.`,
      deskActions: [{ kind: 'interventionRetry', testPath: r.testPath, label: 'Try again' }],
    };
  }
  if (r?.status !== 'done') return null;
  const help = r.needHelp ? `**${r.needHelp} learner${r.needHelp === 1 ? '' : 's'}** need${r.needHelp === 1 ? 's' : ''} help` : 'no learner is below the line';
  const parts = [`**Intervention Teacher:** ${r.testName}: ${r.checked} checked, ${help}.`];
  if (r.reteach.length) parts.push(`Re-teach: ${list(r.reteach)}.`);
  if (r.aiPending) parts.push('The strategies and learning materials will be written when the AI is available.');
  parts.push(`Saved in **${r.folder}**: ${r.files.map((p) => p.split('/').pop()).join(', ')}.`);
  if (r.unread?.length) parts.push(`**Please check:** I could not read ${list(r.unread.map((p) => p.split('/').pop()))}, so the name of a learner who is only there was not hidden from the AI. Close or fix it, or move it out of 6. Score Sheets.`);
  if (r.lost) parts.push('**Please check:** the AI wrote a learner I could not match to a name, so the plan says "a learner" there.');
  return { title: `Intervention Teacher: ${r.testName}`, content: parts.join(' ') };
}

/** The teacher's profile and e-signature for the plan's header and sign-off. */
async function docOf(getAccount) {
  const [{ teacherFromProfile }, { headerFor, baseMeta, teacherSignatures }] = await Promise.all([
    import('../../services/desk/agent/deskAgent'),
    import('../../services/desk/agent/tools'),
  ]);
  const { user, profile } = getAccount() || {};
  const ctx = { teacher: teacherFromProfile(profile || {}, user || {}) };
  const sig = useDeskStore.getState().eSignature;
  const eSignature = (() => {
    try { return sig ? dataUrlBytes(sig) : null; } catch { return null; }
  })();
  return { header: headerFor(ctx), meta: baseMeta(ctx, []), signatures: teacherSignatures(ctx), fullName: ctx.teacher.fullName, eSignature };
}

/** The AI: the teacher's own key first (callGeminiProxy), the standard thinking tier. */
const deskLLM = async (request) => (await import('../../services/desk/agent/llm')).callDeskLLM({ kind: 'task', tier: 'standard', ...request });

/**
 * Starts the Intervention Teacher on the KaTuro folder. → stop()
 *   options: runner options to replace (tests: llm, debounceMs, timers)
 */
export function startInterventionAuto({ handle, getAccount = () => ({}), ...options }) {
  const store = () => useDeskStore.getState();
  const runner = createInterventionRunner({
    handle,
    enabled: () => resolveRules('intervention', store().agentRules).autoRun !== false,
    // Names protected (Settings), as the chat's tools: learners' names in a title or skill are masked.
    privacy: () => store().privacyMode !== false,
    llm: deskLLM,
    doc: () => docOf(getAccount),
    onDone: (r) => {
      if (current !== runner) return; // stopped: never into another account's chat
      const n = interventionNote(r);
      if (!n) return;
      store().addMessage({ role: 'assistant', agentId: 'katuro_assistant', content: n.content, ...(n.deskActions ? { deskActions: n.deskActions } : {}), artifacts: [{ type: 'files', title: `Intervention: ${r.testName}`, subtitle: `${r.needHelp} learner(s) · ${r.reteach.length} competenc${r.reteach.length === 1 ? 'y' : 'ies'}`, files: r.files.map((p) => ({ path: p, name: p.split('/').pop(), format: p.split('.').pop() })) }] });
      notify(n.title, n.content.replace(/\*\*/g, ''));
      store().logAgentActivity([{ tool: 'plan_intervention', status: 'done' }]);
    },
    ...options,
  });
  const off = onScoresRecorded((event) => runner.onScoresRecorded(event));
  // The start-from time is saved now (a recording in the first minute counts for catchUp), and moved to now
  // when the teacher switches "Runs by itself" back on (the tests recorded while it was off are not sent).
  runner.startFrom().catch(() => {});
  const offRules = useDeskStore.subscribe((s, prev) => {
    if (s.agentRules !== prev.agentRules) runner.startFrom().catch(() => {});
  });
  const retry = () => runner.retryPending().catch(() => {});
  const first = setTimeout(() => runner.catchUp().catch(() => {}).then(retry), FIRST_RETRY_MS);
  const timer = setInterval(retry, RETRY_MS);
  // Quitting KaTuroDesk (the window closes): the waiting runs start now, best effort; catchUp is the safety net.
  const onQuit = () => { runner.flush().catch(() => {}); };
  if (typeof window !== 'undefined') window.addEventListener('beforeunload', onQuit);
  current = runner;
  // Signed out or another account (KaTuroDesk stays open): the waiting runs are dropped, not run, and a run
  // still going posts no note (it would land in the next account's chat); the next start's catchUp does them.
  const stop = () => {
    off();
    offRules();
    clearTimeout(first);
    clearInterval(timer);
    if (typeof window !== 'undefined') window.removeEventListener('beforeunload', onQuit);
    if (current === runner) current = null;
    runner.cancel();
  };
  stop.runner = runner;
  return stop;
}
