import { useEffect, useRef, useState } from 'react';
import { Sparkles, ShieldCheck, HardDrive, TrendingUp, ArrowRight, DoorOpen, BookOpen, ClipboardCheck } from 'lucide-react';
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

function AgentCard({ agent, order }) {
  return (
    <div className="kt-agent kt-team-in rounded-2xl p-3 flex items-start gap-3" style={{ '--agent': agent.color, animationDelay: `${0.25 + order * 0.09}s` }}>
      <span className="kt-agent-face" style={{ animationDelay: `${order * 0.35}s` }}>
        <AgentAvatar agent={agent} size={52} />
      </span>
      <span className="min-w-0">
        <span className="flex items-baseline gap-2 flex-wrap">
          <span className="text-[15px] font-bold kt-team-strong">{agent.name}</span>
          <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: agent.color, filter: 'brightness(1.5)' }}>{agent.role.en}</span>
        </span>
        <span className="block text-[12px] leading-snug kt-team-body mt-0.5">{agent.job}</span>
      </span>
    </div>
  );
}

function Lane({ lane, start }) {
  const Icon = LANE_ICON[lane.id] || Sparkles;
  return (
    <section aria-label={lane.title} className="min-w-0">
      <h2 className="kt-team-in flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] kt-team-accent mb-2" style={{ animationDelay: `${0.15 + start * 0.09}s` }}>
        <Icon size={13} /> {lane.title}
      </h2>
      {lane.ids.map((id, i) => (
        <div key={id}>
          {i > 0 && <div className="kt-flow-v" aria-hidden="true" />}
          <AgentCard agent={agentById(id)} order={start + i} />
        </div>
      ))}
    </section>
  );
}

/**
 * The KaTuro team screen: the seven agents and how they work together. Opens first when
 * KaTuroDesk starts (unless turned off), and from the "My team" button.
 */
export default function DeskTeamIntro({ user, profile, onClose }) {
  const [closing, setClosing] = useState(false);
  const [atStart, setAtStart] = useState(() => teamIntroOn());
  const startRef = useRef(null);
  const dialogRef = useRef(null);
  const name = getTeacherSalutationName(profile, user);

  const close = () => {
    if (closing) return;
    setClosing(true);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    setTimeout(onClose, reduce ? 0 : 300);
  };

  // The keyboard starts on "Start working" (once), stays inside the screen, and Escape closes it.
  useEffect(() => { startRef.current?.focus(); }, []);
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; });
  useEffect(() => {
    const onKey = (e) => {
      if (trapTab(e, dialogRef.current)) return;
      if (e.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div ref={dialogRef} className={`kt-layer kt-team z-[70] overflow-hidden ${closing ? 'kt-team-closing' : ''}`} role="dialog" aria-modal="true" aria-labelledby="kt-team-title">
      <div className="kt-team-grid" aria-hidden="true" />
      {SPARKS.map(([x, y, delay]) => <span key={`${x}-${y}`} className="kt-team-spark" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${delay}s` }} aria-hidden="true" />)}

      <div className="relative h-full overflow-y-auto">
        <div className="mx-auto max-w-6xl px-5 sm:px-8 py-6 sm:py-8 min-h-full flex flex-col">
          <div className="my-auto">
          <header className="text-center">
            <span className="kt-team-in kt-team-chip inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold tracking-wide">
              <Sparkles size={12} /> KaTuro Agents
            </span>
            <h1 id="kt-team-title" className="kt-team-title kt-team-in mt-3 text-3xl sm:text-[2.6rem] leading-tight font-extrabold tracking-tight" style={{ animationDelay: '0.08s' }}>
              Your admin team is ready
            </h1>
            <p className="kt-team-in mt-2 text-[13px] sm:text-sm kt-team-body max-w-2xl mx-auto" style={{ animationDelay: '0.14s' }}>
              {greeting()}{name ? `, ${name}` : ''}! Seven teammates take on your paperwork, from lesson plans to class records.
              Just tell your assistant what you need; the right teammate does it.
            </p>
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
                <Lane key={lane.id} lane={lane} start={start} />,
              ];
            })}
          </div>

          <div className="kt-team-in mt-6 grid gap-2 sm:grid-cols-3" style={{ animationDelay: `${0.3 + AGENTS.length * 0.09}s` }}>
            {[
              [TrendingUp, 'Learner progress', `Every test adds to each learner's mastery by skill. Below ${MASTERY_THRESHOLD}% on a skill, Inday steps in.`],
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
              Show my team when KaTuroDesk opens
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
