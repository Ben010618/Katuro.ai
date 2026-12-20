import { useState } from 'react';
import { Check, Info, Lock, Minus, Plus } from 'lucide-react';
import { cleanValue } from '../../../services/desk/agents/agentRules';
import { ClassFilesRule, FileRule } from './RobotExtras';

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

/** One rule of a robot, with its switch, number or choices. */
export function RuleRow({ rule, value, onChange, example = '' }) {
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
