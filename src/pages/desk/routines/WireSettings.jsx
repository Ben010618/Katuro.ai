import { Sparkles, Trash2, Check } from 'lucide-react';
import { cardDef, say } from '../../../services/desk/routines/catalog';
import { CONDITIONS, conditionDef, conditionProblem, describeCondition, resultCardFor, suggestConditions } from '../../../services/desk/routines/conditions';
import { agentName, agentOfCard } from '../../../services/desk/agents/roster';
import { DAY_NAMES } from '../../../services/desk/schedule/schedule';
import { FIL_DAYS } from './routineLayout';

const input = 'w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-xs text-gray-800 focus:border-emerald-500 focus:outline-none';
const label = 'block text-[11px] font-semibold text-gray-700 mb-0.5';
const T = (lang, en, fil) => (lang === 'fil' ? fil : en);
const same = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);

/** Who is at one end of a wire, in words: the robot's name, or the card's. */
const who = (card, lang) => {
  const robot = agentOfCard(card?.type);
  return robot ? agentName(robot, lang) : say(cardDef(card?.type)?.label, lang);
};

/**
 * The right-hand panel for a chosen wire: its condition (none = always), the suggested ones for
 * the two cards it joins (best first), and the condition's own settings.
 */
export default function WireSettings({ routine, wire, lang, onChange, onRemove }) {
  const fromCard = routine.cards.find((c) => c.id === wire.from);
  const toCard = routine.cards.find((c) => c.id === wire.to);
  const result = resultCardFor(routine, wire.from);
  const suggestions = suggestConditions(result?.type, toCard?.type);
  const cond = wire.when || null;
  const def = conditionDef(cond?.kind);
  const problem = cond ? conditionProblem(cond, result?.type, lang) : '';
  const others = CONDITIONS.filter((c) => c.fits(result?.type) && !suggestions.some((s) => s.cond.kind === c.kind));

  return (
    <div className="space-y-3 p-4">
      <div>
        <span className="inline-block rounded-full bg-gray-100 px-1.5 py-px text-[10px] font-bold uppercase text-gray-700">{T(lang, 'Wire', 'Kawad')}</span>
        <h3 className="text-sm font-bold leading-tight text-gray-900">{who(fromCard, lang)} → {who(toCard, lang)}</h3>
        <p className="mt-0.5 text-[11px] leading-snug text-gray-600">
          {cond
            ? T(lang, `"${who(toCard, lang)}" runs only ${describeCondition(cond, lang) ? `when: ${describeCondition(cond, lang)}` : 'when the condition holds'}. If not, it and the cards after it are "not needed" (not an error).`, `Tatakbo lang ang "${who(toCard, lang)}" kapag: ${describeCondition(cond, lang)}. Kung hindi, ito at ang mga kasunod ay "hindi kailangan" (hindi mali).`)
            : T(lang, `Always: "${who(toCard, lang)}" runs every time "${who(fromCard, lang)}" finishes.`, `Palagi: tatakbo ang "${who(toCard, lang)}" tuwing matatapos ang "${who(fromCard, lang)}".`)}
        </p>
      </div>

      {suggestions.length ? (
        <section>
          <h4 className="mb-1 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-emerald-800"><Sparkles size={12} aria-hidden="true" /> {T(lang, 'Suggested', 'Mungkahi')}</h4>
          <div className="space-y-1">
            {suggestions.map((s) => {
              const on = same(cond, s.cond) || (cond?.kind === s.cond.kind && s.cond.kind === 'mentions');
              return (
                <button key={s.cond.kind} type="button" onClick={() => onChange(s.cond)} aria-pressed={on}
                  className={`flex w-full items-start gap-2 rounded-lg border px-2 py-1.5 text-left ${on ? 'border-emerald-600 bg-emerald-50' : 'border-gray-200 bg-white hover:bg-gray-50'}`}>
                  {on ? <Check size={13} className="mt-0.5 flex-none text-emerald-700" aria-hidden="true" /> : <Sparkles size={13} className="mt-0.5 flex-none text-emerald-600" aria-hidden="true" />}
                  <span>
                    <span className="block text-[11px] font-semibold text-gray-900">{say(conditionDef(s.cond.kind).label, lang)}{s.cond.kind === 'minFiles' || s.cond.kind === 'days' ? `: ${describeCondition(s.cond, lang)}` : ''}</span>
                    <span className="block text-[10.5px] leading-snug text-gray-600">{say(s.why, lang)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      <label className="block">
        <span className={label}>{T(lang, 'Condition', 'Kondisyon')}</span>
        <select className={input} value={cond?.kind || ''} onChange={(e) => onChange(e.target.value ? suggestions.find((s) => s.cond.kind === e.target.value)?.cond || { kind: e.target.value } : null)}>
          <option value="">{T(lang, 'Always (no condition)', 'Palagi (walang kondisyon)')}</option>
          {[...suggestions.map((s) => conditionDef(s.cond.kind)), ...others].map((c) => <option key={c.kind} value={c.kind}>{say(c.label, lang)}</option>)}
          {cond && !def?.fits(result?.type) ? <option value={cond.kind}>{say(def?.label, lang)}</option> : null}
        </select>
      </label>

      {(def?.fields || []).map((f) => {
        const value = cond?.[f.key];
        if (f.kind === 'number') {
          return <label key={f.key} className="block"><span className={label}>{say(f.label, lang)}</span><input type="number" min={f.min} max={f.max} step={1} value={value ?? ''} onChange={(e) => onChange({ ...cond, [f.key]: e.target.value })} className={input} /></label>;
        }
        if (f.kind === 'days') {
          const on = new Set(value || []);
          return (
            <fieldset key={f.key}><legend className={label}>{say(f.label, lang)}</legend>
              <div className="flex flex-wrap gap-1">
                {f.options.map((d) => (
                  <button key={d} type="button" aria-pressed={on.has(d)} onClick={() => { const n = new Set(on); if (n.has(d)) n.delete(d); else n.add(d); onChange({ ...cond, [f.key]: [...n] }); }}
                    className={`min-w-[2.6rem] rounded-lg border px-1.5 py-1 text-[11px] font-semibold ${on.has(d) ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'}`}>
                    {lang === 'fil' ? FIL_DAYS[d] : DAY_NAMES[d].slice(0, 3)}
                  </button>
                ))}
              </div>
            </fieldset>
          );
        }
        return <label key={f.key} className="block"><span className={label}>{say(f.label, lang)}</span><input type="text" maxLength={f.max || 60} value={value ?? ''} onChange={(e) => onChange({ ...cond, [f.key]: e.target.value })} className={input} placeholder={T(lang, 'e.g. below 75%', 'hal. mababa sa 75%')} /></label>;
      })}

      {problem ? <p className="rounded-lg border border-red-200 bg-red-50 p-2 text-[11px] text-red-800">{problem}</p> : null}

      <button type="button" onClick={onRemove} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50"><Trash2 size={12} /> {T(lang, 'Remove wire', 'Alisin ang kawad')}</button>
    </div>
  );
}
