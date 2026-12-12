import { useEffect, useMemo, useRef, useState } from 'react';
import { X, RefreshCw, Inbox, Hourglass, LifeBuoy, CalendarDays, ClipboardList } from 'lucide-react';
import { useDeskStore } from '../../../store/deskStore';
import { useAuth } from '../../../hooks/useAuth';
import { flattenFileTree, readFileBytes } from '../../../services/localFileSystem';
import { parseLog, MASTERY_THRESHOLD } from '../../../services/desk/agents/learnerLog';
import { classSummary, agentWeek, comingDeadlines, planWaiting, agoText } from '../../../services/desk/agents/dashboard';
import { loggedClasses } from '../../../services/desk/agent/interventionTools';
import { inboxFiles } from '../../../services/desk/agent/inboxTools';
import { TOOLS } from '../../../services/desk/agent/registry';
import { dayLabel } from '../../../services/desk/agent/calendarTools';
import { isoDay, clock } from '../../../utils/dates';
import { runChatTurn } from '../runChatTurn';
import { trapTab } from '../focusTrap';
import AgentAvatar from './AgentAvatar';

const btn = 'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-300 text-[11px] font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50';
const card = 'rounded-xl border border-gray-200 bg-white';
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** hint: shown at 0; action: when it can be clicked; note: when it cannot (yet). */
function Tile({ icon: Icon, value, label, hint, tone, onClick, action, note }) {
  const tones = { amber: 'text-amber-700 bg-amber-50', red: 'text-red-700 bg-red-50', blue: 'text-blue-700 bg-blue-50', emerald: 'text-emerald-700 bg-emerald-50' };
  const body = (
    <>
      <span className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${tones[tone]}`}><Icon size={17} /></span>
      <span className="min-w-0 text-left">
        <span className="block text-xl font-bold leading-tight text-gray-900">{value}</span>
        <span className="block truncate text-[11px] font-semibold text-gray-700">{label}</span>
        <span className="block truncate text-[10.5px] text-gray-500">{value > 0 ? (onClick ? action : note) || hint : hint}</span>
      </span>
    </>
  );
  return onClick && value > 0
    ? <button type="button" onClick={onClick} className={`${card} flex items-center gap-3 p-3 hover:border-gray-400 transition`}>{body}</button>
    : <div className={`${card} flex items-center gap-3 p-3`}>{body}</div>;
}

/** The Teacher Dashboard: what needs the teacher, each class's skills and learners, and what the team did this week. */
export default function DeskDashboard({ onClose, onOpenRoutines, onOpenCalendar, onOpenCanvas, routinesWaiting = 0 }) {
  const { workspace, isGenerating, refreshFiles, agentActivity, calendarEvents, messages } = useDeskStore();
  const { user, profile } = useAuth();
  const [logs, setLogs] = useState(null);
  const [picked, setPicked] = useState('');
  const dialogRef = useRef(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  const [now] = useState(() => Date.now()); // the screen's moment: "this week", "3 h ago"

  const paths = useMemo(() => flattenFileTree(workspace?.files || []).map((f) => f.path), [workspace?.files]);
  const logPaths = useMemo(() => loggedClasses(paths), [paths]);
  const inbox = useMemo(() => inboxFiles(paths).length, [paths]);

  // The learner logs (Records/Learner Progress), read from the folder each time it changes.
  useEffect(() => {
    const handle = workspace?.handle;
    if (!handle) return undefined;
    let alive = true;
    Promise.all(logPaths.map(async (l) => {
      try {
        return { ...l, log: parseLog(new TextDecoder().decode(await readFileBytes(handle, l.path)), l.className) };
      } catch {
        return null;
      }
    })).then((list) => { if (alive) setLogs(list.filter((x) => x?.log?.tests?.length)); });
    return () => { alive = false; };
  }, [workspace?.handle, logPaths]);

  // Keyboard: Tab stays inside, Escape closes.
  useEffect(() => {
    dialogRef.current?.focus({ preventScroll: true });
    const onKey = (e) => {
      if (trapTab(e, dialogRef.current)) return;
      if (e.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The class name of the log's file: the one plan_intervention finds it by (and unique in the folder).
  const classes = useMemo(() => (logs || []).map((l) => ({ ...classSummary(l.log), className: l.className, key: l.path })), [logs]);
  const current = classes.find((c) => c.className === picked) || classes[0] || null;
  const helpCount = classes.reduce((n, c) => n + c.help.length, 0);
  const week = useMemo(() => agentWeek(agentActivity || [], now), [agentActivity, now]);
  const deadlines = useMemo(() => comingDeadlines(calendarEvents, now), [calendarEvents, now]);
  const waiting = routinesWaiting + (planWaiting(messages) ? 1 : 0);
  const today = isoDay(now);

  const ask = (tool, args, label) => {
    onClose();
    return runChatTurn({ text: label, attachments: [], user, profile, onOpenCanvas, confirmedPlan: { reply: '', tasks: [{ id: 't1', tool, label, args }] } });
  };

  return (
    <div className="kt-layer z-[55] bg-black/40 flex items-center justify-center p-2 sm:p-4" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Dashboard"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-full flex flex-col rounded-2xl border border-gray-200 bg-gray-50 shadow-2xl outline-none"
      >
        <div className="flex items-center gap-2 px-5 pt-4 pb-3 border-b border-gray-200 bg-white rounded-t-2xl">
          <div className="flex-1 min-w-0">
            <h2 className="text-sm font-bold text-gray-900">Dashboard</h2>
            <p className="truncate text-[11px] text-gray-500">Your classes and your team this week. Worked out on this computer; nothing is sent anywhere.</p>
          </div>
          <button type="button" onClick={() => refreshFiles()} title="Refresh" aria-label="Refresh" className="p-1 rounded hover:bg-gray-200 text-gray-500"><RefreshCw size={14} /></button>
          <button type="button" onClick={onClose} title="Close" aria-label="Close" className="p-1 rounded hover:bg-gray-200 text-gray-500"><X size={16} /></button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          {!workspace?.handle && <p className="text-[11px] text-gray-600">Open your KaTuro folder first.</p>}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Tile icon={Inbox} tone="blue" value={inbox} label="In your Inbox" hint="Nothing new" action="Click to sort them" note="After the job that is running" onClick={isGenerating ? null : () => ask('sort_inbox', {}, 'Sort my Inbox')} />
            <Tile icon={Hourglass} tone="amber" value={waiting} label="Waiting for your OK" hint="Nothing waiting" action="Click: open the Wiring Board" note="In the chat: Proceed" onClick={routinesWaiting ? () => { onClose(); onOpenRoutines?.(); } : null} />
            <Tile icon={LifeBuoy} tone="red" value={helpCount} label={`Below ${MASTERY_THRESHOLD}% on a skill`} hint="No learner needs help" note={`In ${plural(classes.filter((c) => c.help.length).length, 'class', 'classes')}`} />
            <Tile icon={CalendarDays} tone="emerald" value={deadlines.length} label="Coming up this week" hint="Nothing in your calendar" action="Click: open the calendar" onClick={() => { onClose(); onOpenCalendar?.(); }} />
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <section className={`${card} p-4 min-w-0`} aria-label="Classes">
              <h3 className="text-xs font-bold text-gray-900 mb-2">Classes</h3>
              {logs === null && workspace?.handle && <p className="text-[11px] text-gray-500">Loading…</p>}
              {logs && !classes.length && (
                <p className="text-[11px] text-gray-600">No recorded tests yet. Make a test for a class (Tests), check it and record the scores: each class then shows its skills and who needs help here.</p>
              )}
              {classes.length > 1 && (
                <div className="flex flex-wrap gap-1.5 mb-3" role="tablist">
                  {classes.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      role="tab"
                      aria-selected={c === current}
                      onClick={() => setPicked(c.className)}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${c === current ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}
                    >
                      {c.className}{c.help.length ? ` · ${c.help.length}` : ''}
                    </button>
                  ))}
                </div>
              )}
              {current && (
                <div className="space-y-3">
                  <p className="text-[11px] text-gray-600">
                    <span className="font-semibold text-gray-900">{current.className}</span>
                    {` · ${plural(current.tests, 'recorded test')} · ${plural(current.learners, 'learner')}${current.lastTest ? ` · last test ${dayLabel(current.lastTest, today)}` : ''}`}
                  </p>
                  <div>
                    <p className="text-[11px] font-semibold text-gray-700 mb-1">Class mastery by skill</p>
                    <ul className="space-y-1.5">
                      {current.skills.map((s) => (
                        <li key={s.skill} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 text-[11px]">
                          <span className="truncate text-gray-800" title={s.skill}>{s.skill}</span>
                          <span className={`font-semibold ${s.percent < MASTERY_THRESHOLD ? 'text-red-700' : 'text-emerald-700'}`}>{s.percent}%</span>
                          <span className="col-span-2 relative h-1.5 rounded-full bg-gray-100 overflow-hidden">
                            <span className={`absolute inset-y-0 left-0 rounded-full ${s.percent < MASTERY_THRESHOLD ? 'bg-red-600' : 'bg-emerald-600'}`} style={{ width: `${Math.max(2, Math.min(100, s.percent))}%` }} />
                            <span className="absolute inset-y-0 border-l border-gray-300" style={{ left: `${MASTERY_THRESHOLD}%` }} title={`${MASTERY_THRESHOLD}% mastery`} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-gray-700 mb-1">Learners who need help ({current.help.length})</p>
                    {current.help.length ? (
                      <ul className="rounded-lg border border-gray-200 max-h-56 overflow-y-auto">
                        {current.help.map((h) => (
                          <li key={h.key || h.name} className="px-3 py-1.5 text-[11px] border-b border-gray-100 last:border-b-0">
                            <span className="font-semibold text-gray-900">{h.name}</span>
                            <span className="text-gray-600">{' — '}{h.skills.map((s) => `${s.skill} ${s.percent}%`).join(', ')}</span>
                          </li>
                        ))}
                      </ul>
                    ) : <p className="text-[11px] text-gray-600">Everyone is at {MASTERY_THRESHOLD}% or more on every skill.</p>}
                  </div>
                  {current.help.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" disabled={isGenerating} onClick={() => ask('plan_intervention', { className: current.className }, `Intervention plan – ${current.className}`)} className={btn}>
                        <ClipboardList size={12} /> Make the intervention plan
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>

            <div className="space-y-4 min-w-0">
              <section className={`${card} p-4`} aria-label="Your team this week">
                <h3 className="text-xs font-bold text-gray-900 mb-2">Your team this week</h3>
                <ul className="space-y-2">
                  {week.map(({ agent, jobs, failed, lastAt, lastTool }) => (
                    <li key={agent.id} className="flex items-center gap-2.5">
                      <AgentAvatar agent={agent} size={28} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11px] font-semibold" style={{ color: agent.color }}>{agent.name.en}</p>
                        <p className="truncate text-[10.5px] text-gray-500">
                          {lastAt ? `${TOOLS[lastTool]?.label || lastTool} · ${agoText(lastAt, now)}` : 'No jobs this week'}
                        </p>
                      </div>
                      <span className={`text-[11px] font-bold ${jobs ? 'text-gray-900' : 'text-gray-400'}`} title={failed ? `${failed} did not finish` : undefined}>
                        {jobs}{failed ? <span className="text-red-700"> ({failed}✕)</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className={`${card} p-4`} aria-label="Coming up">
                <h3 className="text-xs font-bold text-gray-900 mb-2">Coming up</h3>
                {deadlines.length ? (
                  <ul className="space-y-1">
                    {deadlines.slice(0, 6).map((e) => (
                      <li key={e.id || `${e.date}${e.title}`} className="flex gap-2 text-[11px]">
                        <span className="flex-shrink-0 whitespace-nowrap font-semibold text-gray-700">{dayLabel(e.date, today)}{e.time ? ` ${clock(e.time)}` : ''}</span>
                        <span className="min-w-0 truncate text-gray-800" title={e.title}>{e.title}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-[11px] text-gray-600">Nothing in your calendar this week. A memo&apos;s deadlines can be added: ask &quot;What are the deadlines in this memo?&quot;</p>}
              </section>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
