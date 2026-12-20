import { useMemo } from 'react';
import { BUBBLE_PAPERS, sheetLayout } from '../../services/desk/bubble/layout';

/**
 * How one bubble sheet will look, drawn from the same layout the printer and the reader use.
 *   quiz: { title, paper, perPage, items & choices | parts }   learner: { name, n } (optional)
 */
export default function SheetPreview({ quiz, learner = null, className = '' }) {
  const L = useMemo(() => sheetLayout({ layout: quiz.layout, paper: quiz.paper, perPage: Number(quiz.perPage), items: Number(quiz.items), choices: Number(quiz.choices), parts: quiz.parts || null }), [quiz.layout, quiz.paper, quiz.perPage, quiz.items, quiz.choices, quiz.parts]);
  if (!L.ok) return <p role="alert" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">{L.error}</p>;
  const m = L.marker;
  const pad = m / 2 + L.pad;
  const h = L.header;
  const f = L.tier.font * 0.3528;
  const label = `Preview of the bubble sheet: ${L.items} items, ${BUBBLE_PAPERS[L.paper].label}`;
  return (
    <svg role="img" aria-label={label} viewBox={`${-pad} ${-pad} ${L.frame.w + 2 * pad} ${L.frame.h + 2 * pad}`} className={`block h-auto w-full rounded-md border border-gray-200 bg-white ${className}`} fontFamily="Helvetica, Arial, sans-serif">
      <rect x={-pad} y={-pad} width={L.frame.w + 2 * pad} height={L.frame.h + 2 * pad} fill="#fff" />
      {[[0, 0], [L.frame.w, 0], [L.frame.w, L.frame.h], [0, L.frame.h]].map(([x, y]) => <rect key={`${x}-${y}`} x={x - m / 2} y={y - m / 2} width={m} height={m} fill="#000" />)}
      {(L.sides || []).map((s) => <rect key={s.x} x={s.x - s.size / 2} y={s.y - s.size / 2} width={s.size} height={s.size} fill="#000" />)}
      <rect x={L.qr.x} y={L.qr.y} width={L.qr.size} height={L.qr.size} fill="#e5e7eb" stroke="#9ca3af" strokeWidth="0.3" />
      <text x={L.qr.x + L.qr.size / 2} y={L.qr.y + L.qr.size / 2} fontSize={f * 0.8} textAnchor="middle" dominantBaseline="middle" fill="#6b7280">code</text>
      <text x={h.x} y={h.y + h.line * 0.8} fontSize={f} fontWeight="bold" fill="#000">{String(quiz.title || 'Title of the test').slice(0, 42)}</text>
      <text x={h.x} y={h.y + h.line * 1.8} fontSize={f} fontWeight="bold" fill="#000">Name: {learner?.name || '______________________'}</text>
      <text x={h.x} y={h.y + h.line * 2.8} fontSize={f} fill="#333">{learner?.n ? `No. ${learner.n}   ` : ''}{quiz.section || ''}</text>
      {(L.idGrid?.rows || []).map(({ item, box }) => <rect key={item} x={box.x} y={box.y} width={box.size} height={box.size} fill="none" stroke="#333" strokeWidth="0.21" />)}
      {(L.headings || []).map((hd) => <text key={`${hd.x}-${hd.y}`} x={hd.x} y={hd.y} fontSize={Math.min(f, (hd.w / hd.text.length) * 1.75)} fontWeight="bold" fill="#000">{hd.text}</text>)}
      {L.numbers.map((n) => <text key={n.item} x={n.x} y={n.y} fontSize={f} textAnchor="end" dominantBaseline="central" fill="#000">{n.item}.</text>)}
      {L.bubbles.map((b) => (
        <g key={`${b.item}-${b.choice}`}>
          <circle cx={b.x} cy={b.y} r={b.r} fill="none" stroke="#333" strokeWidth="0.21" />
          <text x={b.x} y={b.y} fontSize={b.r * 1.24} fontWeight="bold" textAnchor="middle" dominantBaseline="central" fill="#999">{b.letter}</text>
        </g>
      ))}
    </svg>
  );
}
