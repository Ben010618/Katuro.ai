import { useMemo } from 'react';
import { ArrowRight, Workflow } from 'lucide-react';
import AgentAvatar from './AgentAvatar';
import { agentOfTool, agentName } from '../../../services/desk/agents/roster';
import { chainToRoutine, chainName } from '../../../services/desk/routines/chain';
import { STATUS_LIGHT } from '../routines/cardStyle';
import '../routines/robots.css';

const FINISHED = new Set(['done', 'error', 'skipped']);

/** Each step's column: one after the steps it waits for (step.after = the plan's dependsOn). */
function columnsOf(steps) {
  const depth = new Map();
  for (const s of steps) {
    const before = (s.after || []).filter((id) => depth.has(id));
    depth.set(s.id, before.length ? Math.max(...before.map((id) => depth.get(id))) + 1 : 0);
  }
  const cols = [];
  for (const s of steps) (cols[depth.get(s.id)] ||= []).push(s);
  return cols.filter(Boolean);
}

/**
 * KaturoBot Automation in the chat: when a request needs two or more robots, the chain is drawn as
 * it runs (robots wired left to right, each with its light), and once it has finished it can be
 * saved as a routine (the Wiring Board opens with it drawn). onSave(routine).
 */
export default function ChainBoard({ steps, chain, onSave }) {
  const robots = useMemo(() => (steps || []).filter((s) => agentOfTool(s.tool)), [steps]);
  const finished = robots.length > 0 && robots.every((s) => FINISHED.has(s.status));
  // What can be saved (the left-out steps); the routine itself is drawn fresh on each click, so two
  // saves from one message never share an id (the second would replace the first).
  const drawn = useMemo(() => (finished && onSave ? chainToRoutine(chain) : null), [finished, chain, onSave]);
  const save = () => {
    const out = chainToRoutine(chain);
    if (out) onSave({ ...out.routine, name: chainName(out.routine) });
  };
  if (robots.length < 2) return null;
  const cols = columnsOf(robots);

  return (
    <div className="mb-2 rounded-xl border border-indigo-100 p-2" style={{ backgroundColor: '#f8fafc', backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)', backgroundSize: '14px 14px' }} aria-label="The robots working on this, wired together">
      <div className="flex items-center gap-1 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-indigo-700">
        <Workflow size={11} aria-hidden="true" /> KaturoBot Automation
      </div>
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {cols.map((col, i) => (
          <div key={col[0].id} className="flex items-center gap-1.5 flex-none">
            {i > 0 && <ArrowRight size={14} className="text-indigo-300 flex-none" aria-hidden="true" />}
            <div className="flex flex-col gap-1.5">
              {col.map((s) => {
                const agent = agentOfTool(s.tool);
                const light = STATUS_LIGHT[s.status] || STATUS_LIGHT.pending;
                return (
                  <div key={s.id} title={s.detail || s.label} className="flex items-center gap-1.5 rounded-lg border-2 bg-white px-1.5 py-1 max-w-[190px]" style={{ borderColor: s.status === 'error' ? '#dc2626' : agent.color }}>
                    <span className={s.status === 'running' ? 'kt-bot-live flex-none' : 'flex-none'}><AgentAvatar agent={agent} size={24} /></span>
                    <span className="min-w-0">
                      <span className="block truncate text-[10.5px] font-bold" style={{ color: agent.color }}>{agentName(agent)}</span>
                      <span className="flex items-center gap-1 text-[10px] text-gray-600">
                        <span className={`inline-block h-1.5 w-1.5 rounded-full flex-none ${light.dot}`} aria-hidden="true" />
                        <span className="truncate">{light.en}</span>
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {drawn && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <button type="button" onClick={save} className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700">
            <Workflow size={12} aria-hidden="true" /> Save as routine
          </button>
          <span className="text-[10px] text-gray-500">
            {drawn.leftOut.length ? `Opens on the Wiring Board. Stays in the chat only: ${drawn.leftOut.slice(0, 2).join(', ')}.` : 'Opens on the Wiring Board, drawn and switched off, so you can check it first.'}
          </span>
        </div>
      )}
    </div>
  );
}
