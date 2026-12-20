import { useEffect, useMemo, useRef, useState } from 'react';
import { X, FolderInput, ListChecks, FolderOutput, RotateCcw, Check } from 'lucide-react';
import { useDeskStore } from '../../../store/deskStore';
import { AGENT_RULES, ROBOTS_WITH_SCHEDULES, resolveRules, classOf, lessonPlaces } from '../../../services/desk/agents/agentRules';
import AgentAvatar from './AgentAvatar';
import LessonPlanPanel from './LessonPlanPanel';
import TestMakerPanel from './TestMakerPanel';
import { RuleRow } from './RuleRow';
import { NotesBox, RobotSchedules } from './RobotExtras';

const SECTIONS = [
  ['info', 'Gets information from', FolderInput],
  ['rules', 'Follows these rules', ListChecks],
  ['saves', 'Saves its work in', FolderOutput],
];

/** The panel of a robot: its head and the frame that slides in from the right. */
function PanelFrame({ agent, title, text, onClose, children }) {
  const panelRef = useRef(null);
  useEffect(() => { panelRef.current?.querySelector('button, input')?.focus({ preventScroll: true }); }, []);
  return (
    <div className="kt-rules-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside ref={panelRef} className="kt-rules" role="dialog" aria-modal="true" aria-labelledby="kt-rules-title" style={{ '--agent': agent.color }}>
        <header className="kt-rules-head">
          <AgentAvatar agent={agent} size={44} />
          <span className="min-w-0 flex-1">
            <span id="kt-rules-title" className="block text-[16px] font-bold leading-tight kt-team-strong">{title}</span>
            <span className="block text-[11.5px] leading-snug kt-team-muted mt-0.5">{text}</span>
          </span>
          <button type="button" className="kt-rules-x" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </header>
        {children}
      </aside>
    </div>
  );
}

// The robots with a list instead of rules, and what their + adds.
const LISTS = {
  'lesson-plan': [LessonPlanPanel, 'Tap + for each lesson plan. One lesson plan is for all your sections of that grade.'],
  'test-maker': [TestMakerPanel, 'Tap + for each test: the section it is for, then the lesson plan it is about.'],
};

/**
 * A robot's panel (KaturoBot Automation → click a robot). The Lesson Plan Maker and the Test Maker have their list;
 * every other robot has its rules: where it gets its information, what it follows, where it saves.
 * onStart: a job was started here (the screen closes, so the teacher sees it work in the chat).
 */
export default function AgentRulesPanel({ agent, onClose, onStart = onClose }) {
  const [List, text] = LISTS[agent.id] || [];
  if (!List) return <RulesPanel agent={agent} onClose={onClose} />;
  return <PanelFrame agent={agent} onClose={onClose} title={agent.name.en} text={text}><List agent={agent} onStart={onStart} /></PanelFrame>;
}

/** One robot's rules. Set once; every job after that uses them. See docs/AGENT_RULES_PLAN.md. */
function RulesPanel({ agent, onClose }) {
  const stored = useDeskStore((s) => s.agentRules);
  const teaching = useDeskStore((s) => s.teachingSettings);
  const classes = useDeskStore((s) => s.myClasses);
  const saveAgentRules = useDeskStore((s) => s.saveAgentRules);
  const spec = AGENT_RULES[agent.id];
  const all = useMemo(() => [...spec.info, ...spec.rules, ...spec.saves], [spec]);

  const [values, setValues] = useState(() => resolveRules(agent.id, stored, { teaching }));
  // The teacher's notes (a robot with schedules): saved with its rules, read in every job.
  const extras = ROBOTS_WITH_SCHEDULES.includes(agent.id);
  const [notes, setNotes] = useState(() => stored?.[agent.id]?.notes || '');
  const [saved, setSaved] = useState(false);

  const change = (rule, v) => { setSaved(false); setValues((x) => ({ ...x, [rule.key]: v })); };
  const defaults = () => {
    setSaved(false);
    setValues(Object.fromEntries(all.filter((r) => 'default' in r).map((r) => [r.key, r.default])));
  };
  const save = () => {
    const teachingPatch = {};
    const own = {};
    for (const rule of all) {
      if (!(rule.key in values)) continue;
      if (rule.teaching) teachingPatch[rule.teaching] = values[rule.key];
      else own[rule.key] = values[rule.key];
    }
    saveAgentRules(agent.id, { values: own, notes: extras ? notes : '' }, teachingPatch);
    setSaved(true);
  };

  // Where the work comes from, as a real path: 2. Lesson Plans › Math 7.
  const sample = classes[0] ? classOf({ subject: classes[0].subject, gradeLevel: classes[0].grade }, classes) : { subject: 'Math', grade: '7' };
  const places = lessonPlaces(sample);
  const exampleFor = (rule) => {
    if (rule.key === 'weekLesson' && values[rule.key]) return `e.g. ${places.lessons.replace(/\//g, ' › ')}`;
    if (rule.key === 'materials' && values[rule.key]) return `e.g. ${places.materials.replace(/\//g, ' › ')}`;
    return '';
  };
  return (
    <PanelFrame agent={agent} onClose={onClose} title={`${agent.name.en} · Rules`} text="Set them once. Every job uses them; what you say in the chat still wins.">
        <div className="kt-rules-body">
          {SECTIONS.map(([part, title, Icon]) => {
            const rows = spec[part];
            if (!rows.length) return null;
            return (
              <section key={part} aria-label={title}>
                <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] kt-team-accent mb-1.5"><Icon size={13} /> {title}</h3>
                <ul className="kt-rule-list">
                  {rows.map((rule) => <RuleRow key={rule.key} rule={rule} value={values[rule.key]} onChange={(v) => change(rule, v)} example={exampleFor(rule)} />)}
                </ul>
              </section>
            );
          })}
          {extras && <NotesBox agent={agent} value={notes} onChange={(v) => { setSaved(false); setNotes(v); }} />}
          {extras && <RobotSchedules agent={agent} />}
        </div>

        <footer className="kt-rules-foot">
          <button type="button" className="kt-rules-ghost" onClick={defaults}><RotateCcw size={13} /> Back to defaults</button>
          <span className="flex-1" />
          {saved && <span className="text-[12px] kt-team-accent flex items-center gap-1" role="status"><Check size={13} /> Saved</span>}
          <button type="button" className="kt-rules-ghost" onClick={onClose}>Close</button>
          <button type="button" className="kt-team-go rounded-xl px-4 py-2 text-[13px] font-bold" onClick={save}>Save rules</button>
        </footer>
    </PanelFrame>
  );
}
