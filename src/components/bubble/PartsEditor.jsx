import { Plus, Trash2 } from 'lucide-react';
import { MAX_PARTS, PART_TYPES, partRanges } from '../../services/desk/bubble/layout';

/** The parts of a test (True or False, Matching type, Multiple choice), in order. value: [{ type, items, choices }] */
export default function PartsEditor({ value, onChange }) {
  const set = (i, patch) => onChange(value.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const ready = value.every((p) => Number.isInteger(Number(p.items)) && Number(p.items) > 0);
  const ranges = ready ? partRanges({ parts: value.map((p) => ({ ...p, items: Number(p.items) })) }) : [];
  const box = 'min-w-0 rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm';
  return (
    <div className="space-y-2">
      {value.map((p, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <select aria-label={`Part ${i + 1}: kind`} value={p.type} onChange={(e) => set(i, { type: e.target.value, choices: PART_TYPES[e.target.value].start })} className={`${box} flex-1 basis-36`}>
            {Object.entries(PART_TYPES).map(([id, t]) => <option key={id} value={id}>{t.label}</option>)}
          </select>
          <label className="flex items-center gap-1 text-xs"><input aria-label={`Part ${i + 1}: number of items`} type="number" inputMode="numeric" min="1" max="100" value={p.items} onChange={(e) => set(i, { items: e.target.value === '' ? '' : Number(e.target.value) })} className={`${box} w-16`} /> items</label>
          {p.type !== 'tf' && (
            <select aria-label={`Part ${i + 1}: choices`} value={p.choices} onChange={(e) => set(i, { choices: Number(e.target.value) })} className={box}>
              {PART_TYPES[p.type].counts.map((n) => <option key={n} value={n}>A to {'ABCDEFGHIJ'[n - 1]}</option>)}
            </select>
          )}
          <button type="button" aria-label={`Remove part ${i + 1}`} disabled={value.length === 1} onClick={() => onChange(value.filter((_, j) => j !== i))} className="grid h-10 w-10 place-items-center text-gray-500 disabled:opacity-30"><Trash2 size={16} /></button>
          {ranges[i] && <span className="w-full text-[11px] text-gray-500">{ranges[i].title}: items {ranges[i].from} to {ranges[i].to}</span>}
        </div>
      ))}
      {value.length < MAX_PARTS && <button type="button" onClick={() => onChange([...value, { type: 'mc', items: 10, choices: 4 }])} className="flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-semibold"><Plus size={14} /> Add a part</button>}
    </div>
  );
}
