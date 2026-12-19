import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Lock, FolderInput, ListChecks, FolderOutput, Info, Minus, Plus, RotateCcw, Check } from 'lucide-react';
import { useDeskStore } from '../../../store/deskStore';
import { AGENT_RULES, ROBOTS_WITH_SCHEDULES, resolveRules, classOf, lessonPlaces, cleanValue } from '../../../services/desk/agents/agentRules';
import { className as classLabel } from '../../../services/desk/teaching/teachingDay';
import AgentAvatar from './AgentAvatar';
import LessonPlanPanel from './LessonPlanPanel';
import { FileRule, ClassFilesRule, NotesBox, RobotSchedules } from './RobotExtras';

const SECTIONS = [
  ['info', 'Gets information from', FolderInput],
  ['rules', 'Follows these rules', ListChecks],
  ['saves', 'Saves its work in', FolderOutput],
];
const ALL = '';

function Toggle({ on, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={`kt-rule-switch ${on ? 'is-on' : ''}`}>
      <span />
    </button>
  );
}

function Stepper({ rule, value, onChange }) {
  // What is typed stays as typed ("1" on the way to "15"); it is checked when the box is left.
  const [text, setText] = useState(null);
  const set = (v) => { setText(null); onChange(cleanValue(rule, v)); };
  return (
    <span className="kt-rule-stepper" role="group" aria-label={rule.label}>
      <button type="button" aria-label="Less" onClick={() => set(value - 1)} disabled={value <= rule.min}><Minus size={13} /></button>
      <input
        type="number" inputMode="numeric" min={rule.min} max={rule.max} aria-label={rule.label}
        value={text ?? value}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => { if (text !== null) set(text === '' ? value : text); }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      />
      <button type="button" aria-label="More" onClick={() => set(value + 1)} disabled={value >= rule.max}><Plus size={13} /></button>
    </span>
  );
}

function Choices({ rule, value, onChange }) {
  return (
    <span className="kt-rule-choices" role="radiogroup" aria-label={rule.label}>
      {rule.options.map(([v, label]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={value === v ? 'is-on' : ''}>
          {value === v && <Check size={12} />} {label}
        </button>
      ))}
    </span>
  );
}

function RuleRow({ rule, value, onChange, example }) {
  if (rule.type === 'file') return <FileRule rule={rule} value={value} onChange={onChange} />;
  if (rule.type === 'classFiles') return <ClassFilesRule rule={rule} value={value || {}} onChange={onChange} />;
  const stacked = rule.type === 'choice';
  return (
    <li className={`kt-rule-row ${stacked ? 'is-stacked' : ''}`}>
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-[13px] font-semibold kt-team-strong">
          {rule.type === 'locked' && <Lock size={12} className="kt-team-accent" />}
          {rule.type === 'info' && <Info size={12} className="kt-team-accent" />}
          {rule.label}
        </span>
        {rule.text && <span className="block text-[11.5px] leading-snug kt-team-muted mt-0.5">{rule.text}</span>}
        {example && <span className="block text-[11px] leading-snug kt-team-accent mt-0.5">{example}</span>}
      </span>
      {rule.type === 'switch' && <Toggle on={value} onChange={onChange} label={rule.label} />}
      {rule.type === 'number' && <Stepper rule={rule} value={value} onChange={onChange} />}
      {rule.type === 'choice' && <Choices rule={rule} value={value} onChange={onChange} />}
      {rule.type === 'locked' && <span className="kt-rule-badge">Always on</span>}
    </li>
  );
}

/**
 * One robot's rules (KaturoBot Automation → click a robot): where it gets its information, the rules it
 * follows, where it saves. The Lesson Plan Maker's form and Competency library come first. onStart: a job
 * was started here (the screen closes, so the teacher sees it work in the chat). Set once; every job after that uses them. See docs/AGENT_RULES_PLAN.md.
 */
export default function AgentRulesPanel({ agent, onClose, onStart = onClose }) {
  const stored = useDeskStore((s) => s.agentRules);
  const teaching = useDeskStore((s) => s.teachingSettings);
  const classes = useDeskStore((s) => s.myClasses);
  const saveAgentRules = useDeskStore((s) => s.saveAgentRules);
  const spec = AGENT_RULES[agent.id];
  const all = useMemo(() => [...spec.info, ...spec.rules, ...spec.saves], [spec]);
  const perClass = all.some((r) => r.perClass) && classes.length > 0;

  // The draft: the rules for all classes, and each class's own (Test Maker).
  const [values, setValues] = useState(() => resolveRules(agent.id, stored, { teaching }));
  const [byClass, setByClass] = useState(() => ({ ...(stored?.[agent.id]?.byClass || {}) }));
  // The teacher's notes (a robot with schedules): saved with its rules, read in every job.
  const extras = ROBOTS_WITH_SCHEDULES.includes(agent.id);
  const [notes, setNotes] = useState(() => stored?.[agent.id]?.notes || '');
  const [forClass, setForClass] = useState(ALL);
  const [saved, setSaved] = useState(false);
  const panelRef = useRef(null);
  useEffect(() => { panelRef.current?.querySelector('button, input')?.focus({ preventScroll: true }); }, []);

  const valueOf = (rule) => (forClass && rule.perClass && byClass[forClass]?.[rule.key] !== undefined ? byClass[forClass][rule.key] : values[rule.key]);
  const change = (rule, v) => {
    setSaved(false);
    if (forClass && rule.perClass) setByClass((b) => ({ ...b, [forClass]: { ...(b[forClass] || {}), [rule.key]: v } }));
    else setValues((x) => ({ ...x, [rule.key]: v }));
  };
  const defaults = () => {
    setSaved(false);
    if (forClass) {
      setByClass((b) => { const next = { ...b }; delete next[forClass]; return next; });
      return;
    }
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
    saveAgentRules(agent.id, { values: own, byClass, notes: extras ? notes : '' }, teachingPatch);
    setSaved(true);
  };

  // Where the work comes from, as a real path: 2. Lesson Plans › Math 7.
  const sample = classes[0] ? classOf({ subject: classes[0].subject, gradeLevel: classes[0].grade }, classes) : { subject: 'Math', grade: '7' };
  const places = lessonPlaces(sample);
  const exampleFor = (rule) => {
    if (rule.key === 'weekLesson' && valueOf(rule)) return `e.g. ${places.lessons.replace(/\//g, ' › ')}`;
    if (rule.key === 'materials' && valueOf(rule)) return `e.g. ${places.materials.replace(/\//g, ' › ')}`;
    return '';
  };
  const shown = (rule) => !forClass || rule.perClass;
  // The bubble sheet holds up to 100 items (multiple choice, true or false, matching), for all classes and each class.
  const sheetTotal = (cid) => ['mcItems', 'tfItems', 'matchItems'].reduce((n, k) => n + Number((cid && byClass[cid]?.[k] !== undefined ? byClass[cid][k] : values[k]) || 0), 0);
  const tooMany = agent.id === 'test-maker' ? [ALL, ...Object.keys(byClass)].find((cid) => sheetTotal(cid) > 100) : undefined;

  return (
    <div className="kt-rules-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside ref={panelRef} className="kt-rules" role="dialog" aria-modal="true" aria-labelledby="kt-rules-title" style={{ '--agent': agent.color }}>
        <header className="kt-rules-head">
          <AgentAvatar agent={agent} size={44} />
          <span className="min-w-0 flex-1">
            <span id="kt-rules-title" className="block text-[16px] font-bold leading-tight kt-team-strong">{agent.name.en} · Rules</span>
            <span className="block text-[11.5px] leading-snug kt-team-muted mt-0.5">Set them once. Every job uses them; what you say in the chat still wins.</span>
          </span>
          <button type="button" className="kt-rules-x" onClick={onClose} aria-label="Close the rules"><X size={16} /></button>
        </header>

        {perClass && (
          <label className="kt-rules-class">
            <span className="text-[12px] kt-team-body">These rules are for</span>
            <select value={forClass} onChange={(e) => setForClass(e.target.value)}>
              <option value={ALL}>All my classes</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{classLabel(c)}{byClass[c.id] ? ' (its own)' : ''}</option>)}
            </select>
          </label>
        )}
        {forClass && <p className="kt-rules-note">Only the test parts can differ for one class. The rest is the same for all your classes.</p>}

        <div className="kt-rules-body">
          {agent.id === 'lesson-plan' && <LessonPlanPanel onStart={onStart} />}
          {SECTIONS.map(([part, title, Icon]) => {
            const rows = spec[part].filter(shown);
            if (!rows.length) return null;
            return (
              <section key={part} aria-label={title}>
                <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] kt-team-accent mb-1.5"><Icon size={13} /> {title}</h3>
                <ul className="kt-rule-list">
                  {rows.map((rule) => <RuleRow key={rule.key} rule={rule} value={valueOf(rule)} onChange={(v) => change(rule, v)} example={exampleFor(rule)} />)}
                </ul>
              </section>
            );
          })}
          {extras && !forClass && <NotesBox agent={agent} value={notes} onChange={(v) => { setSaved(false); setNotes(v); }} />}
          {extras && !forClass && <RobotSchedules agent={agent} />}
        </div>

        <footer className="kt-rules-foot">
          <button type="button" className="kt-rules-ghost" onClick={defaults}><RotateCcw size={13} /> {forClass ? 'Same as all classes' : 'Back to defaults'}</button>
          <span className="flex-1" />
          {tooMany !== undefined && (
            <span className="kt-rules-warn" role="alert">
              {tooMany ? `${classLabel(classes.find((x) => x.id === tooMany) || { subject: 'One class' })}: ` : ''}over 100 bubble-sheet items ({sheetTotal(tooMany)}).
            </span>
          )}
          {saved && <span className="text-[12px] kt-team-accent flex items-center gap-1" role="status"><Check size={13} /> Saved</span>}
          <button type="button" className="kt-rules-ghost" onClick={onClose}>Close</button>
          <button type="button" className="kt-team-go rounded-xl px-4 py-2 text-[13px] font-bold disabled:opacity-50" onClick={save} disabled={tooMany !== undefined}>Save rules</button>
        </footer>
      </aside>
    </div>
  );
}
