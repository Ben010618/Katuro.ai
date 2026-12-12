import { useEffect, useRef, useState } from 'react';
import { Sparkles, ShieldCheck, HardDrive, TrendingUp, ArrowRight, DoorOpen, BookOpen, ClipboardCheck, SlidersHorizontal, CheckCircle2, Workflow, Hand, Zap, Feather } from 'lucide-react';
import { useDeskStore } from '../../../store/deskStore';
import { rulesReady } from '../../../services/desk/agents/agentRules';
import AgentRulesPanel from './AgentRulesPanel';
import { AGENTS, LANES, agentById } from '../../../services/desk/agents/roster';
import { MASTERY_THRESHOLD } from '../../../services/desk/agents/learnerLog';
import { getTeacherSalutationName } from '../../../services/teacherProfileUtils';
import AgentAvatar from './AgentAvatar';
import { teamIntroOn, setTeamIntroOn } from './teamIntroState';
import { trapTab } from '../focusTrap';
import './teamIntro.css';

const LANE_ICON = { front: DoorOpen, materials: BookOpen, assessment: ClipboardCheck };
// A few drifting sparks (fixed places, so the screen looks the same each time).
const SPARKS = [[8, 78, 0], [22, 64, 1.4], [37, 88, 2.6], [55, 72, 0.8], [68, 90, 3.4], [81, 66, 1.9], [93, 84, 4.2], [47, 58, 5]];

// Where each lane's first card is in the entrance order (cards come in one after another).
const LANE_START = LANES.map((_, i) => LANES.slice(0, i).reduce((n, l) => n + l.ids.length, 0));

const greeting = (d = new Date()) => (d.getHours() < 12 ? 'Good morning' : d.getHours() < 18 ? 'Good afternoon' : 'Good evening');

function AgentCard({ agent, order, ready, onOpen }) {
  return (
    <button type="button" onClick={() => onOpen(agent)} aria-label={`${agent.name.en}: ${ready ? 'see or change its rules' : 'set up its rules'}`} className="kt-agent kt-team-in rounded-2xl p-3 flex items-start gap-3" style={{ '--agent': agent.color, animationDelay: `${0.25 + order * 0.09}s` }}>
      <span className="kt-agent-face" style={{ animationDelay: `${order * 0.35}s` }}>
        <AgentAvatar agent={agent} size={52} />
      </span>
      <span className="min-w-0">
        <span className="block text-[15px] font-bold leading-tight kt-team-strong">{agent.name.en}</span>
        <span className="block mt-0.5 text-[10px] font-semibold uppercase tracking-wider" style={{ color: agent.color, filter: 'brightness(1.5)' }}>{agent.name.fil}</span>
        <span className="block text-[12px] leading-snug kt-team-body mt-0.5">{agent.job}</span>
        <span className={`kt-agent-state ${ready ? 'is-ready' : 'is-new'}`}>
          {ready ? <CheckCircle2 size={11} /> : <SlidersHorizontal size={11} />} {ready ? 'Ready · Rules' : 'Set up rules'}
        </span>
        <span className="kt-agent-power" title={agent.power ? 'This robot gets more AI power for richer work.' : 'This robot uses a lite, fast AI to save time and your daily limit.'}>
          {agent.power ? <Zap size={10} aria-hidden="true" /> : <Feather size={10} aria-hidden="true" />} {agent.power ? 'Extra AI power' : 'Lite & fast AI'}
        </span>
      </span>
    </button>
  );
}

function Lane({ lane, start, stored, onOpen }) {
  const Icon = LANE_ICON[lane.id] || Sparkles;
  return (
    <section aria-label={lane.title} className="min-w-0">
      <h2 className="kt-team-in flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] kt-team-accent mb-2" style={{ animationDelay: `${0.15 + start * 0.09}s` }}>
        <Icon size={13} /> {lane.title}
      </h2>
      {lane.ids.map((id, i) => (
        <div key={id}>
          {i > 0 && <div className="kt-flow-v" aria-hidden="true" />}
          <AgentCard agent={agentById(id)} order={start + i} ready={rulesReady(id, stored)} onOpen={onOpen} />
        </div>
      ))}
    </section>
  );
}

/**
 * KaturoBot Automation, first screen: the seven robots and how they work together (click one for
 * its rules), and the button to the Wiring Board where robots and triggers are wired into routines.
 * Opens first when KaTuroDesk starts (unless turned off), and from the "KaturoBot Automation" button.
 */
export default function DeskTeamIntro({ user, profile, onClose, onOpenBoard, waiting = 0 }) {
  const [closing, setClosing] = useState(false);
  const [atStart, setAtStart] = useState(() => teamIntroOn());
  const startRef = useRef(null);
  const dialogRef = useRef(null);
  const name = getTeacherSalutationName(profile, user);
  const stored = useDeskStore((s) => s.agentRules);
  // The robot whose rules are open (click a card); Escape closes the rules first, then the screen.
  const [rulesFor, setRulesFor] = useState(null);
  const rulesRef = useRef(null);
  useEffect(() => { rulesRef.current = rulesFor; }, [rulesFor]);
  const lastCard = useRef(null);
  const openRules = (agent) => { lastCard.current = document.activeElement; setRulesFor(agent); };
  const closeRules = () => { setRulesFor(null); setTimeout(() => lastCard.current?.focus?.({ preventScroll: true }), 0); };
  const closeRulesRef = useRef(closeRules);
  useEffect(() => { closeRulesRef.current = closeRules; });

  const close = () => {
    if (closing) return;
    setClosing(true);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    setTimeout(onClose, reduce ? 0 : 300);
  };

  // The keyboard starts on "Start working" (once), stays inside the screen, and Escape closes it.
  useEffect(() => { startRef.current?.focus({ preventScroll: true }); }, []);
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; });
  useEffect(() => {
    const onKey = (e) => {
      if (trapTab(e, dialogRef.current)) return;
      if (e.key === 'Escape') (rulesRef.current ? closeRulesRef.current : closeRef.current)();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div ref={dialogRef} className={`kt-layer kt-team z-[70] overflow-hidden ${closing ? 'kt-team-closing' : ''}`} role="dialog" aria-modal="true" aria-labelledby="kt-team-title">
      <div className="kt-team-grid" aria-hidden="true" />
      {SPARKS.map(([x, y, delay]) => <span key={`${x}-${y}`} className="kt-team-spark" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${delay}s` }} aria-hidden="true" />)}

      {rulesFor && <AgentRulesPanel key={rulesFor.id} agent={rulesFor} onClose={closeRules} />}
      <div className="relative h-full overflow-y-auto" inert={Boolean(rulesFor)}>
        <div className="mx-auto max-w-6xl px-5 sm:px-8 py-6 sm:py-8 min-h-full flex flex-col">
          <div className="my-auto">
          <header className="text-center">
            <span className="kt-team-in kt-team-chip inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold tracking-wide">
              <Sparkles size={12} /> KaturoBot Automation
            </span>
            <h1 id="kt-team-title" className="kt-team-title kt-team-in mt-3 text-3xl sm:text-[2.6rem] leading-tight font-extrabold tracking-tight" style={{ animationDelay: '0.08s' }}>
              Your robot team is ready
            </h1>
            <p className="kt-team-in mt-2 text-[13px] sm:text-sm kt-team-body max-w-2xl mx-auto" style={{ animationDelay: '0.14s' }}>
              {greeting()}{name ? `, ${name}` : ''}! Seven teammates take on your paperwork, from lesson plans to class records.
              Just tell your assistant what you need; the right robot does it. Click a robot to set its rules,
              or open the Wiring Board to wire robots and triggers into routines that run by themselves.
            </p>

            {onOpenBoard ? (
              <div className="kt-team-in mt-4 flex flex-wrap items-center justify-center gap-2" style={{ animationDelay: '0.2s' }}>
                <button type="button" onClick={() => { if (!closing) onOpenBoard('mine'); }} className="kt-team-go group inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold">
                  <Workflow size={16} /> Open Wiring Board
                </button>
                {waiting > 0 ? (
                  <button type="button" onClick={() => { if (!closing) onOpenBoard('inbox'); }} className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-bold bg-amber-400 text-amber-950 hover:bg-amber-300">
                    <Hand size={15} /> {waiting} waiting for your OK
                  </button>
                ) : null}
              </div>
            ) : null}
          </header>

          <div className="mt-6 grid gap-5 lg:gap-0 lg:grid-cols-[minmax(0,1fr)_48px_minmax(0,1.15fr)_48px_minmax(0,1.15fr)] items-start">
            {LANES.map((lane, i) => {
              const start = LANE_START[i];
              return [
                i > 0 && (
                  <div key={`${lane.id}-flow`} className="hidden lg:flex items-center pt-[64px] px-2" aria-hidden="true">
                    <div className="kt-flow-h" />
                    <ArrowRight size={14} className="kt-team-accent -ml-1 flex-shrink-0" />
                  </div>
                ),
                <Lane key={lane.id} lane={lane} start={start} stored={stored} onOpen={openRules} />,
              ];
            })}
          </div>

          <div className="kt-team-in mt-6 grid gap-2 sm:grid-cols-3" style={{ animationDelay: `${0.3 + AGENTS.length * 0.09}s` }}>
            {[
              [TrendingUp, 'Learner progress', `Every test adds to each learner's mastery by skill. Below ${MASTERY_THRESHOLD}% on a skill, the Intervention Teacher steps in.`],
              [ShieldCheck, 'You stay in charge', 'No class record changes until you say yes, here or on your phone.'],
              [HardDrive, 'Your files stay here', 'Your team works in your KaTuro folder on this computer.'],
            ].map(([Icon, title, text]) => (
              <div key={title} className="kt-team-tile rounded-xl px-3 py-2.5 flex gap-2.5">
                <Icon size={16} className="kt-team-accent flex-shrink-0 mt-0.5" />
                <span>
                  <span className="block text-[12px] font-bold kt-team-strong">{title}</span>
                  <span className="block text-[11.5px] leading-snug kt-team-muted">{text}</span>
                </span>
              </div>
            ))}
          </div>

          </div>

          <footer className="kt-team-in pt-6 flex flex-col-reverse sm:flex-row items-center justify-between gap-3" style={{ animationDelay: `${0.4 + AGENTS.length * 0.09}s` }}>
            <label className="flex items-center gap-2 text-[12px] kt-team-muted cursor-pointer select-none">
              <input
                type="checkbox"
                className="w-3.5 h-3.5"
                style={{ accentColor: '#10b981' }}
                checked={atStart}
                onChange={(e) => { setAtStart(e.target.checked); setTeamIntroOn(e.target.checked); }}
              />
              Show my robots when KaTuroDesk opens
            </label>
            <button
              ref={startRef}
              onClick={close}
              className="kt-team-go group inline-flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold"
            >
              Start working
              <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />
            </button>
          </footer>
        </div>
      </div>
    </div>
  );
}
