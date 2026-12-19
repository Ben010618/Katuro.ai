import { useEffect, useRef, useState } from 'react';
import { Sparkles, ShieldCheck, HardDrive, TrendingUp, ArrowRight, DoorOpen, BookOpen, ClipboardCheck, SlidersHorizontal, CheckCircle2, Zap, Feather, FolderOpen, MessageSquarePlus, Bot } from 'lucide-react';
import { useDeskStore } from '../../../store/deskStore';
import { rulesReady } from '../../../services/desk/agents/agentRules';
import AgentRulesPanel from './AgentRulesPanel';
import { AGENTS, LANES, agentById, robotFolder } from '../../../services/desk/agents/roster';
import { MASTERY_THRESHOLD } from '../../../services/desk/agents/learnerLog';
import { getTeacherSalutationName } from '../../../services/teacherProfileUtils';
import { createDirectoryInWorkspace, openInDefaultApp } from '../../../services/localFileSystem';
import AgentAvatar from './AgentAvatar';
import { teamIntroOn, setTeamIntroOn } from './teamIntroState';
import { trapTab } from '../focusTrap';
import './teamIntro.css';

const LANE_ICON = { front: DoorOpen, materials: BookOpen, assessment: ClipboardCheck };

// Where each lane's first robot is in the entrance order (robots come in one after another).
const LANE_START = LANES.map((_, i) => LANES.slice(0, i).reduce((n, l) => n + l.ids.length, 0));

const greeting = (d = new Date()) => (d.getHours() < 12 ? 'Good morning' : d.getHours() < 18 ? 'Good afternoon' : 'Good evening');

/** The AI each robot uses (roster.aiTierOf), in words. */
const POWER = {
  power: { label: 'Extra AI power', tip: 'This robot gets the strongest AI for richer work.' },
  standard: { label: 'Standard AI', tip: 'The robots after it follow its work, so it uses the standard AI.' },
  fast: { label: 'Lite & fast AI', tip: 'This robot uses a lite, fast AI to save time and your daily limit.' },
};

/**
 * One robot as a bubble: its face and name. Hovering it (or the keyboard reaching it) unfolds what
 * it does: its job, its rules, its AI power and its own folder. Clicking the bubble opens its rules.
 */
function RobotBubble({ agent, order, ready, onOpen, onOpenFolder }) {
  const tipId = `kt-bot-tip-${agent.id}`;
  return (
    <div className="kt-bot kt-team-in" style={{ '--agent': agent.color, animationDelay: `${0.25 + order * 0.07}s` }}>
      <button type="button" onClick={() => onOpen(agent)} className="kt-bot-bubble" aria-describedby={tipId} aria-label={`${agent.name.en}: ${ready ? 'see or change its rules' : 'set up its rules'}`}>
        <span className="kt-bot-face" style={{ animationDelay: `${order * 0.35}s` }}><AgentAvatar agent={agent} size={50} /></span>
        <span className={`kt-bot-dot ${ready ? 'is-ready' : 'is-new'}`} aria-hidden="true" />
      </button>
      <span className="kt-bot-name">{agent.name.en}</span>
      <span className="kt-bot-out"><FolderOpen size={10} aria-hidden="true" /> {robotFolder(agent)}</span>
      <div className="kt-bot-tip">
        <span className="kt-bot-tip-card">
          <span className="kt-bot-fil">{agent.name.fil}</span>
          <span id={tipId} className="kt-bot-job">{agent.job}</span>
          <span className="kt-bot-tags">
            <button type="button" onClick={() => onOpen(agent)} className={`kt-agent-state ${ready ? 'is-ready' : 'is-new'}`}>
              {ready ? <CheckCircle2 size={11} /> : <SlidersHorizontal size={11} />} {ready ? 'Ready · Rules' : 'Set up rules'}
            </button>
            <span className="kt-agent-power" title={POWER[agent.power || 'fast'].tip}>
              {agent.power === 'power' ? <Zap size={10} aria-hidden="true" /> : <Feather size={10} aria-hidden="true" />} {POWER[agent.power || 'fast'].label}
            </span>
          </span>
          {onOpenFolder ? (
            <button type="button" onClick={() => onOpenFolder(agent)} className="kt-bot-folder" title={robotFolder(agent).replace(/\//g, ' › ')}>
              <FolderOpen size={12} aria-hidden="true" /> Open its folder
              <span className="kt-bot-path">{robotFolder(agent).replace(/\//g, ' › ')}</span>
            </button>
          ) : null}
        </span>
      </div>
    </div>
  );
}

function Lane({ lane, start, stored, onOpen, onOpenFolder }) {
  const Icon = LANE_ICON[lane.id] || Sparkles;
  return (
    <section aria-label={lane.title} className="kt-lane min-w-0">
      <h2 className="kt-team-in kt-lane-title" style={{ animationDelay: `${0.15 + start * 0.07}s` }}>
        <Icon size={12} /> {lane.title}
      </h2>
      <div className="kt-lane-bots">
        {lane.ids.map((id, i) => (
          <RobotBubble key={id} agent={agentById(id)} order={start + i} ready={rulesReady(id, stored)} onOpen={onOpen} onOpenFolder={onOpenFolder} />
        ))}
      </div>
    </section>
  );
}

// The one straight workflow: the teacher asks, the robots work one after another, the work lands in its folder.
const FLOW = [
  [MessageSquarePlus, 'You ask', 'Tell the Doc Processing Head in the chat what you need, and attach your files.'],
  [Bot, 'The robots work', 'Each robot the request needs does its part, one after another (left to right below).'],
  [FolderOpen, 'The work is saved', 'Your KaTuro folder follows your teaching, 1 to 7: each robot saves in its own numbered folder (2. Lesson Plans, 3. Slides, 4. Tests…), one folder per class.'],
];

/**
 * KaturoBot Automation, first screen: the straight workflow (ask → robots → folders) and the seven
 * robots in their order (click one for its rules, point at it for its folder).
 * Opens first when KaTuroDesk starts (unless turned off), and from the "KaturoBot Automation" button.
 */
export default function DeskTeamIntro({ user, profile, onClose }) {
  const [closing, setClosing] = useState(false);
  const [atStart, setAtStart] = useState(() => teamIntroOn());
  const startRef = useRef(null);
  const dialogRef = useRef(null);
  const name = getTeacherSalutationName(profile, user);
  const stored = useDeskStore((s) => s.agentRules);
  const handle = useDeskStore((s) => s.workspace?.handle);
  // Each robot's own folder, in Explorer (the KaTuro folder on this computer only); made first if missing.
  const openFolder = handle?.katuroHome && handle.kind === 'electron'
    ? async (agent) => {
      const folder = robotFolder(agent);
      await createDirectoryInWorkspace(handle, folder).catch(() => {});
      await openInDefaultApp(handle, folder).catch(() => {});
    }
    : null;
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

      {rulesFor && <AgentRulesPanel key={rulesFor.id} agent={rulesFor} onClose={closeRules} onStart={close} />}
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
            <p className="kt-team-in mt-2 text-[13px] sm:text-sm kt-team-body max-w-xl mx-auto" style={{ animationDelay: '0.14s' }}>
              {greeting()}{name ? `, ${name}` : ''}! Point at a robot to see what it does.
            </p>

            <ol className="kt-team-in mt-5 flex flex-col sm:flex-row items-stretch justify-center gap-2 text-left" style={{ animationDelay: '0.2s' }} aria-label="How your robots work">
              {FLOW.map(([Icon, title, text], i) => (
                <li key={title} className="flex items-center gap-2 sm:max-w-[250px]">
                  {i > 0 && <ArrowRight size={14} className="kt-team-accent flex-shrink-0 hidden sm:block" aria-hidden="true" />}
                  <span className="kt-team-tile rounded-xl px-3 py-2 flex gap-2 flex-1">
                    <Icon size={16} className="kt-team-accent flex-shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      <span className="block text-[12px] font-bold kt-team-strong">{i + 1}. {title}</span>
                      <span className="block text-[11px] leading-snug kt-team-muted">{text}</span>
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </header>

          <div className="kt-lanes mt-8">
            {LANES.map((lane, i) => [
              i > 0 && (
                <div key={`${lane.id}-flow`} className="kt-lane-flow" aria-hidden="true">
                  <div className="kt-flow-h" />
                  <ArrowRight size={14} className="kt-team-accent -ml-1 flex-shrink-0" />
                </div>
              ),
              <Lane key={lane.id} lane={lane} start={LANE_START[i]} stored={stored} onOpen={openRules} onOpenFolder={openFolder} />,
            ])}
          </div>

          <div className="kt-team-in mt-8 grid gap-2 sm:grid-cols-3" style={{ animationDelay: `${0.3 + AGENTS.length * 0.07}s` }}>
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

          <footer className="kt-team-in pt-6 flex flex-col-reverse sm:flex-row items-center justify-between gap-3" style={{ animationDelay: `${0.4 + AGENTS.length * 0.07}s` }}>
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
