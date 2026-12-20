import { useState } from 'react';
import { Check, Trash2 } from 'lucide-react';
import { useDeskStore } from '../../../store/deskStore';
import { DAY_NAMES, parseDate, toDateInput, toTimeInput, validateSchedule } from '../../../services/desk/schedule/schedule';
import { Field } from './lessonFields';

/** The date and time of a robot's list (ListRunBar's `time`): once, or (lesson plans) every week, each one made already going on to its next week. */
export default function ListTime({ task, time, onClose }) {
  const add = useDeskStore((s) => s.addScheduledTask);
  const save = useDeskStore((s) => s.updateScheduledTask);
  const removeTask = useDeskStore((s) => s.deleteScheduledTask);
  const [t, setT] = useState(() => {
    // A date that has passed starts again from the next hour.
    if (task && (task.schedule.repeat === 'weekly' || task.nextRunAt)) return { repeat: task.schedule.repeat === 'weekly' ? 'weekly' : 'once', date: task.schedule.date, time: task.schedule.time };
    const next = new Date(Date.now() + 3600000);
    next.setMinutes(0, 0, 0);
    return { repeat: 'once', date: toDateInput(next), time: toTimeInput(next) };
  });
  const [error, setError] = useState('');
  const d = parseDate(t.date);
  const day = d ? new Date(d.y, d.mo, d.d).getDay() : 0;
  const schedule = { ...t, ...(t.repeat === 'weekly' ? { weekdays: [day] } : {}) };
  const problem = validateSchedule(schedule)[0];
  const { action, agentId, name, prompt, what, weekly } = time;
  const keep = () => {
    try {
      if (task) save(task.id, { schedule, enabled: true });
      else add({ name, prompt, agentId, action, schedule });
      onClose();
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <div className="kt-plan-time" role="group" aria-label={`When to make the ${what}s`}>
      <div className={`grid gap-2 ${weekly ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {weekly && (
          <Field label="How often">
            <select className="kt-field" aria-label="How often" value={t.repeat} onChange={(e) => setT({ ...t, repeat: e.target.value })}>
              <option value="once">One time</option>
              <option value="weekly">Every week</option>
            </select>
          </Field>
        )}
        <Field label={t.repeat === 'weekly' ? 'Starting' : 'Date'}><input type="date" className="kt-field" aria-label="Date" value={t.date} onChange={(e) => setT({ ...t, date: e.target.value })} /></Field>
        <Field label="Time"><input type="time" className="kt-field" aria-label="Time" value={t.time} onChange={(e) => setT({ ...t, time: e.target.value })} /></Field>
      </div>
      <p className="text-[11.5px] leading-snug kt-team-muted">
        {t.repeat === 'weekly' ? `Every ${DAY_NAMES[day]} it makes your list; a ${what} already made goes on to its next week. ` : `It makes every ${what} in your list that is not made yet. `}
        KaTuroDesk must be open; a missed time runs once when it is back.
      </p>
      {(problem || error) && <p className="text-[11.5px] kt-rules-warn" role="alert">{problem || error}</p>}
      <span className="flex flex-wrap gap-1 justify-end">
        {task && <button type="button" className="kt-rules-ghost" onClick={() => { removeTask(task.id); onClose(); }}><Trash2 size={13} /> Remove the time</button>}
        <button type="button" className="kt-rules-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="kt-rules-ghost" disabled={Boolean(problem)} onClick={keep}><Check size={13} /> Save the time</button>
      </span>
    </div>
  );
}
