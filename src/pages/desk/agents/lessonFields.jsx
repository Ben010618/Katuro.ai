/** The small inputs of the Lesson Plan Maker's panel: its list and the review of a guide. */
import { useState } from 'react';
import { GRADES, PERIODS, gradeLabel } from '../../../services/desk/teaching/learningAreas';

const OTHER = '__other';

export const Field = ({ label, children, wide = false }) => (
  <label className={`block min-w-0 ${wide ? 'col-span-2' : ''}`}>
    <span className="block text-[11.5px] font-semibold kt-team-body mb-0.5">{label}</span>
    {children}
  </label>
);

/** A subject from the list, or typed ("Other…"). */
export function SubjectSelect({ value, onChange, options, label }) {
  const [typing, setTyping] = useState(false);
  const other = typing || (value && !options.includes(value));
  return (
    <>
      <select className="kt-field" aria-label={label} value={other ? OTHER : value} onChange={(e) => { setTyping(e.target.value === OTHER); onChange(e.target.value === OTHER ? '' : e.target.value); }}>
        <option value="">Choose</option>
        {options.map((s) => <option key={s} value={s}>{s}</option>)}
        <option value={OTHER}>Other…</option>
      </select>
      {other && <input className="kt-field mt-1" aria-label={`${label}: other`} placeholder="Type the subject" value={value} onChange={(e) => onChange(e.target.value)} />}
    </>
  );
}

export const PeriodSelect = ({ value, onChange, label, blank = 'Choose' }) => (
  <select className="kt-field" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
    <option value="">{blank}</option>
    {PERIODS.map((p) => <option key={p} value={p}>{p}</option>)}
  </select>
);
export const GradeSelect = ({ value, onChange, label, more = [] }) => (
  <select className="kt-field" aria-label={label} value={gradeLabel(value)} onChange={(e) => onChange(e.target.value)}>
    <option value="">Choose</option>
    {[...GRADES, ...more].map((g) => <option key={g} value={g}>{g}</option>)}
  </select>
);
