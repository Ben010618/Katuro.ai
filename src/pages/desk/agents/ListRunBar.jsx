import { useState } from 'react';
import { CalendarClock, Play, Square } from 'lucide-react';
import { useDeskStore, workspaceIdOf } from '../../../store/deskStore';
import { toMake } from '../../../services/desk/teaching/planList';
import { describeSchedule, formatWhen } from '../../../services/desk/schedule/schedule';
import ListTime from './ListTime';

/**
 * The last part of a robot's list: what comes next (children), the time, and Run now.
 * time: { action, agentId, name, prompt, what ("lesson plan"), weekly (may also run every week) }
 */
export default function ListRunBar({ list, time, onRun, onStop, children = null }) {
  const tasks = useDeskStore((s) => s.scheduledTasks);
  const wsId = useDeskStore((s) => workspaceIdOf(s.workspace));
  const generating = useDeskStore((s) => s.isGenerating);
  const [editing, setEditing] = useState(false);
  const task = tasks.find((x) => x.action === time.action && x.workspaceId === wsId);
  const next = task?.enabled ? task.nextRunAt : null;
  const busy = list.some((p) => p.status === 'queued' || p.status === 'making');
  const todo = toMake(list).length;
  return (
    <footer className="kt-rules-foot">
      {children}
      {next && !editing && <p className="kt-plan-line kt-team-accent"><CalendarClock size={13} className="flex-none" /> {describeSchedule(task.schedule)}. Next: {formatWhen(next)}</p>}
      {editing
        ? <ListTime key={task?.id || 'new'} task={task} time={time} onClose={() => setEditing(false)} />
        : <button type="button" className="kt-rules-ghost" disabled={!list.length} onClick={() => setEditing(true)}><CalendarClock size={14} /> {next ? 'Change the time' : 'Set a date and time'}</button>}
      <span className="flex-1" />
      {busy
        ? <button type="button" className="kt-rules-ghost" onClick={onStop}><Square size={13} /> Stop after this one</button>
        : (
          <button type="button" className="kt-team-go rounded-xl px-5 py-2.5 text-[13.5px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50" disabled={!todo} title={generating ? 'It starts after the request that is running' : ''} onClick={onRun}>
            <Play size={14} /> {list.length && !todo ? 'All are made' : `Run now${todo > 1 ? ` (${todo})` : ''}`}
          </button>
        )}
    </footer>
  );
}
