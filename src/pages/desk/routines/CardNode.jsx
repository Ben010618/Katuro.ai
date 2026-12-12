import { memo } from 'react';
import { Handle, Position } from '@xyflow/react';
import { AlertTriangle, SlidersHorizontal } from 'lucide-react';
import { KIND_STYLE, say } from '../../../services/desk/routines/catalog';
import { agentName } from '../../../services/desk/agents/roster';
import { CARD_TEXT_2, STATUS_LIGHT, cardColors, chipColors, iconColors, robotColors, textColor } from './cardStyle';
import CardIcon from './CardIcon';
import AgentAvatar from '../agents/AgentAvatar';
import './robots.css';

// The plugs (fixed colors: the card is a picture, the same in every theme).
const PLUG_IN = { width: 16, height: 16, border: '2px solid #6b7280', background: '#ffffff' };
const PLUG_OUT = { width: 16, height: 16, border: '2px solid #6b7280', background: '#a7f3d0' };

/**
 * One picture card on the Wiring Board (React Flow node). A robot's job shows the robot itself
 * (its face, name and color) with a Rules button; wires between robots hand the work down the line.
 */
function CardNode({ data, selected }) {
  const { def, line, lang, problem, status, robot, onRules } = data;
  const light = status ? STATUS_LIGHT[status] : null;
  const look = robot ? robotColors(robot.color) : null;
  return (
    <div
      className={`relative w-[240px] h-[108px] rounded-2xl border-2 shadow-sm ${selected ? 'ring-4 ring-emerald-400/60' : ''}`}
      style={{ ...(look ? look.card : cardColors(def.kind)), ...(problem ? { borderColor: '#dc2626' } : {}) }}
      title={say(def.help, lang)}
    >
      {def.kind !== 'when' && (
        <Handle type="target" position={Position.Left} style={PLUG_IN} aria-label={lang === 'fil' ? 'Saksakan ng papasok' : 'Plug in'} />
      )}
      <div className="flex h-full items-start gap-2.5 p-3">
        {robot ? (
          <span className="kt-bot-live flex-none"><AgentAvatar agent={robot} size={46} /></span>
        ) : (
          <div className="flex h-11 w-11 flex-none items-center justify-center rounded-xl" style={iconColors(def.kind)}>
            <CardIcon name={def.icon} size={24} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <span className="inline-block max-w-full truncate rounded-full px-1.5 py-px text-[10px] font-bold uppercase tracking-wide" style={look ? look.chip : chipColors(def.kind)}>
            {robot ? agentName(robot, lang) : say(KIND_STYLE[def.kind].label, lang)}
          </span>
          <p className="mt-0.5 line-clamp-2 text-[13px] font-semibold leading-tight" style={look ? look.text : textColor(def.kind)}>{say(def.label, lang)}</p>
          {line ? <p className="mt-0.5 truncate text-[11px]" style={{ color: CARD_TEXT_2 }}>{line}</p> : null}
        </div>
      </div>
      {robot && onRules ? (
        <button
          type="button"
          className="nodrag absolute bottom-1.5 right-2 inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold hover:brightness-95"
          style={{ ...look.chip, borderColor: robot.color }}
          onClick={(e) => { e.stopPropagation(); onRules(robot); }}
          title={lang === 'fil' ? `Rules ng ${agentName(robot, lang)} (pareho sa lahat ng routine)` : `${agentName(robot, lang)}'s rules (the same in every routine)`}
        >
          <SlidersHorizontal size={10} aria-hidden="true" /> {lang === 'fil' ? 'Rules' : 'Rules'}
        </button>
      ) : null}
      {light ? (
        <span className="absolute right-2 top-2 flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold shadow-sm" style={{ background: '#ffffff', color: '#374151' }}>
          <span className={`h-2.5 w-2.5 rounded-full ${light.dot}`} aria-hidden="true" />
          {light[lang] || light.en}
        </span>
      ) : null}
      {problem ? (
        <span className="absolute -bottom-2.5 left-3 flex items-center gap-1 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow" title={problem}>
          <AlertTriangle size={11} aria-hidden="true" /> {lang === 'fil' ? 'Ayusin' : 'Fix me'}
        </span>
      ) : null}
      {def.gives ? (
        <Handle type="source" position={Position.Right} style={PLUG_OUT} aria-label={lang === 'fil' ? 'Saksakan ng palabas' : 'Plug out'} />
      ) : null}
    </div>
  );
}

export default memo(CardNode);
