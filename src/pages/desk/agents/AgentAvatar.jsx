import { AGENT_FACES } from './agentFaces';

/** One agent's robot face, on a soft ring of the agent's color. */
export default function AgentAvatar({ agent, size = 40, ring = true, className = '' }) {
  if (!agent) return null;
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full flex-shrink-0 ${className}`}
      style={{ width: size, height: size, background: ring ? `${agent.color}1f` : 'transparent', boxShadow: ring ? `inset 0 0 0 1.5px ${agent.color}55` : 'none' }}
    >
      <img src={AGENT_FACES[agent.id]} alt="" draggable={false} style={{ width: size * 0.82, height: size * 0.82 }} />
    </span>
  );
}
