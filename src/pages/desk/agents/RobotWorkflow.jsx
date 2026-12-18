import { ArrowRight, FolderOpen, Workflow } from 'lucide-react';
import AgentAvatar from './AgentAvatar';
import { agentOfTool, agentName, robotFolder } from '../../../services/desk/agents/roster';
import { useDeskStore } from '../../../store/deskStore';

// Each robot's light while it works on the request (a status color, the same in every theme).
const LIGHT = {
  pending: { color: '#d1d5db', en: 'Not yet' },
  running: { color: '#10b981', en: 'Working…', pulse: true },
  done: { color: '#059669', en: 'Done' },
  error: { color: '#ef4444', en: 'Not finished' },
  skipped: { color: '#9ca3af', en: 'Skipped' },
};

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
 * KaturoBot Automation in the chat: when a request needs two or more robots, the workflow is drawn
 * as it runs: the robots one after another (left to right), each with its light, and once a robot
 * is done, the folder its work landed in (Lesson Plans, Slides, Tests…; in the KaTuro folder only:
 * elsewhere the work goes to KaTuro Outputs).
 */
export default function RobotWorkflow({ steps }) {
  const home = useDeskStore((s) => Boolean(s.workspace?.handle?.katuroHome));
  const robots = (steps || []).filter((s) => agentOfTool(s.tool));
  if (robots.length < 2) return null;
  const cols = columnsOf(robots);

  return (
    <div className="mb-2 rounded-xl border border-indigo-100 bg-gray-50 p-2" aria-label="The robots working on this, one after another">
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
                const light = LIGHT[s.status] || LIGHT.pending;
                return (
                  <div key={s.id} title={s.detail || s.label} className="flex items-center gap-1.5 rounded-lg border-2 bg-white px-1.5 py-1 max-w-[200px]" style={{ borderColor: s.status === 'error' ? '#dc2626' : agent.color }}>
                    <span className={s.status === 'running' ? 'animate-pulse flex-none' : 'flex-none'}><AgentAvatar agent={agent} size={24} /></span>
                    <span className="min-w-0">
                      <span className="block truncate text-[10.5px] font-bold" style={{ color: agent.color }}>{agentName(agent)}</span>
                      <span className="flex items-center gap-1 text-[10px] text-gray-600">
                        <span className={`inline-block h-1.5 w-1.5 rounded-full flex-none${light.pulse ? ' animate-pulse' : ''}`} style={{ backgroundColor: light.color }} aria-hidden="true" />
                        <span className="truncate">{light.en}</span>
                      </span>
                      {home && s.status === 'done' && (
                        <span className="flex items-center gap-1 text-[10px] text-gray-500">
                          <FolderOpen size={10} aria-hidden="true" className="flex-none" />
                          <span className="truncate">{robotFolder(agent)}</span>
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
