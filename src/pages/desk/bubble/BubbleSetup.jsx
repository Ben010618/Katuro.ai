import { useMemo, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useDeskStore } from '../../../store/deskStore';
import { writeFileToDirectory, fileExists, trashInWorkspace } from '../../../services/localFileSystem';
import { BUBBLE_PAPERS, PER_PAGE, capacities, paperCount, sheetLayout } from '../../../services/desk/bubble/layout';
import PartsEditor from '../../../components/bubble/PartsEditor';
import SheetPreview from '../../../components/bubble/SheetPreview';
import { newQuiz, claimQuizFolder, writeQuizFolder } from '../../../services/desk/bubble/quiz';
import { testClassRecord } from '../../../services/desk/bubble/tests';
import { classNameOfRecord } from '../../../services/desk/records/classRecords';

const label = 'text-[10.5px] font-semibold uppercase tracking-wide text-gray-500';
const box = { padding: '4px 6px', fontSize: 12, borderRadius: 6 };
const seg = (on) => `rounded-md border px-2.5 py-1 text-[11px] font-medium ${on ? 'border-emerald-600 bg-emerald-50 text-emerald-900' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'} disabled:cursor-not-allowed disabled:opacity-40`;

/** Step 1: check the learners, choose the settings, make the sheets (PDF + quiz file). */
export default function BubbleSetup({ art, save }) {
  const { workspace, refreshFiles } = useDeskStore();
  const d = art.data || {};
  const s = d.setup || {};
  const learners = useMemo(() => d.learners || [], [d.learners]);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState([]);
  const caps = capacities(s.paper, Number(s.choices));
  const fits = (k) => (s.parts ? sheetLayout({ paper: s.paper, perPage: k, parts: s.parts }).ok : !(Number(s.items) > caps[k]));
  const chosen = learners.filter((l) => l.include !== false).length;
  const sheets = chosen + (Number(s.blanks) || 0);
  const set = (patch) => save((data) => ({ setup: { ...(data.setup || {}), ...patch } }));
  const setLearner = (i, patch) => save((data) => ({ learners: (data.learners || []).map((l, j) => (j === i ? { ...l, ...patch } : l)) }));

  const make = async () => {
    setProblems([]);
    if (!workspace?.handle) {
      setProblems(['Open your classroom folder first.']);
      return;
    }
    // In the KaTuro folder, sheets made from a class record are a Test of that class.
    const home = Boolean(workspace.handle.katuroHome);
    const classRecord = testClassRecord(d.listPath, { home });
    const res = newQuiz({ ...s, learners, listPath: d.listPath, ...(classRecord ? { className: classNameOfRecord(classRecord), recordPath: classRecord } : {}) });
    if (!res.ok) {
      setProblems(res.problems);
      return;
    }
    setBusy(true);
    try {
      const handle = workspace.handle;
      const folder = await claimQuizFolder(res.quiz, { home, exists: (p) => fileExists(handle, p) });
      const { quiz: saved } = await writeQuizFolder({ quiz: res.quiz, folder, write: (p, content, mime, opts) => writeFileToDirectory(handle, p, content, mime, opts), remove: (p) => trashInWorkspace(handle, p) });
      await refreshFiles();
      save(() => ({ stage: 'print', quiz: saved, folder }));
    } catch (err) {
      setProblems([err?.message || 'The sheets could not be made.']);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2 rounded-lg border border-gray-200 bg-white p-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className={label}>Quiz title</span>
          <input value={s.title || ''} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Science Quiz 3" className="w-full border border-gray-300" style={box} />
        </label>
        <label className="space-y-1">
          <span className={label}>Section (optional)</span>
          <input value={s.section || ''} onChange={(e) => set({ section: e.target.value })} placeholder="e.g. Grade 7 - Rizal" className="w-full border border-gray-300" style={box} />
        </label>
        <div className="space-y-1.5 sm:col-span-2">
          <span className={label}>Kinds of items</span>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => set({ parts: null })} className={seg(!s.parts)}>Multiple choice only</button>
            <button type="button" onClick={() => set({ parts: s.parts || [{ type: 'match', items: 5, choices: 6 }, { type: 'tf', items: 10, choices: 2 }, { type: 'mc', items: 10, choices: 4 }], ...(s.parts ? {} : { perPage: 1 }) })} className={seg(Boolean(s.parts))}>Several parts (matching, true or false…)</button>
          </div>
          {s.parts && <PartsEditor value={s.parts} onChange={(parts) => set({ parts })} />}
        </div>
        {!s.parts && <label className="space-y-1">
          <span className={label}>Number of items</span>
          <input type="number" min="1" max="100" value={s.items ?? ''} onChange={(e) => set({ items: e.target.value === '' ? '' : Number(e.target.value) })} placeholder="1 to 100" className="w-full border border-gray-300" style={box} />
        </label>}
        {!s.parts && <div className="space-y-1">
          <span className={label}>Choices</span>
          <div className="flex gap-1.5">
            {[[4, 'A to D'], [5, 'A to E']].map(([k, t]) => <button key={k} type="button" onClick={() => set({ choices: k })} className={seg(Number(s.choices) === k)}>{t}</button>)}
          </div>
        </div>}
        <label className="space-y-1">
          <span className={label}>Paper</span>
          <select value={s.paper || 'a4'} onChange={(e) => set({ paper: e.target.value })} className="w-full border border-gray-300 bg-white" style={box}>
            {Object.entries(BUBBLE_PAPERS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className={label}>Extra blank sheets</span>
          <input type="number" min="0" max="200" value={s.blanks ?? 0} onChange={(e) => set({ blanks: Math.max(0, Number(e.target.value) || 0) })} className="w-full border border-gray-300" style={box} />
        </label>
        <div className="space-y-1 sm:col-span-2">
          <span className={label}>Sheets on one page</span>
          <div className="flex flex-wrap gap-1.5">
            {PER_PAGE.map((k) => (
              <button key={k} type="button" onClick={() => set({ perPage: k })} disabled={!fits(k)} title={fits(k) ? undefined : s.parts ? 'These parts do not fit' : `Holds up to ${caps[k]} items`} className={seg(Number(s.perPage) === k)}>
                {k} per page{!s.parts && <span className="font-normal text-gray-500"> (up to {caps[k]} items)</span>}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-gray-600">
            {sheets} sheet{sheets === 1 ? '' : 's'} on <span className="font-semibold">{paperCount(sheets, Number(s.perPage) || 1)}</span> sheet{paperCount(sheets, Number(s.perPage) || 1) === 1 ? '' : 's'} of {BUBBLE_PAPERS[s.paper]?.label || 'paper'}.
            {Number(s.perPage) > 1 && ' Printed in cut-and-stack order: cut the whole stack at once, put the piles together, and the sheets follow your class list.'}
          </p>
        </div>
      </div>

      {(s.parts || Number(s.items) > 0) && (
        <details className="rounded-lg border border-gray-200 bg-white p-3" open={Boolean(s.parts)}>
          <summary className="cursor-pointer text-[11px] font-semibold text-gray-700">How the sheet looks</summary>
          <div className="mx-auto mt-2 max-w-sm"><SheetPreview quiz={{ ...s, title: s.title, perPage: Number(s.perPage) || 1 }} learner={learners[0] ? { name: learners[0].name, n: 1 } : null} /></div>
        </details>
      )}

      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <div className="flex items-center gap-2 border-b border-gray-100 px-2 py-1.5 text-[11px]">
          <span className="flex-1 font-semibold text-gray-700">{chosen} of {learners.length} learners get a named sheet</span>
          <button type="button" onClick={() => save((data) => ({ learners: (data.learners || []).map((l) => ({ ...l, include: true })) }))} className="rounded px-1.5 py-0.5 text-gray-600 hover:bg-gray-100">All</button>
          <button type="button" onClick={() => save((data) => ({ learners: (data.learners || []).map((l) => ({ ...l, include: false })) }))} className="rounded px-1.5 py-0.5 text-gray-600 hover:bg-gray-100">None</button>
        </div>
        <table className="w-full border-collapse text-left text-[11px]">
          <thead className="bg-gray-50 text-gray-600">
            <tr>
              <th className="w-8 px-2 py-1.5" />
              <th className="px-2 py-1.5 font-semibold">Learner (as printed)</th>
              <th className="w-36 px-2 py-1.5 font-semibold">LRN</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {learners.map((l, i) => {
              const badLrn = l.lrn && !/^\d{12}$/.test(String(l.lrn).replace(/\s/g, ''));
              return (
                <tr key={i} className={l.include === false ? 'opacity-50' : ''}>
                  <td className="px-2 py-1"><input type="checkbox" checked={l.include !== false} onChange={(e) => setLearner(i, { include: e.target.checked })} aria-label={`Include ${l.name}`} /></td>
                  <td className="px-2 py-1"><input value={l.name} onChange={(e) => setLearner(i, { name: e.target.value })} className="w-full border border-gray-200" style={{ ...box, padding: '2px 6px' }} /></td>
                  <td className="px-2 py-1">
                    <input value={l.lrn || ''} onChange={(e) => setLearner(i, { lrn: e.target.value })} className={`w-full border tabular-nums ${badLrn ? 'border-red-500 bg-red-50' : 'border-gray-200'}`} style={{ ...box, padding: '2px 6px' }} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="sticky bottom-0 space-y-1.5 rounded-lg border border-gray-200 bg-white/95 p-3 shadow-sm">
        <div className="flex items-center gap-2">
          <span className="flex-1 text-[11px] text-gray-600">Names and LRNs are printed exactly as shown. Fix any spelling first.</span>
          <button type="button" onClick={make} disabled={busy} className="rounded-lg bg-[#2d6a4f] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#235841] disabled:opacity-40">
            {busy ? 'Making the sheets…' : 'Make bubble sheets'}
          </button>
        </div>
        {problems.length > 0 && <p className="text-[11px] text-red-700" role="alert">{problems.join(' ')}</p>}
        <p className="flex items-center gap-1 text-[10.5px] text-gray-500"><ShieldCheck size={11} /> Saved in a new folder under {testClassRecord(d.listPath, { home: Boolean(workspace?.handle?.katuroHome) }) ? 'Lessons/Tests' : 'Bubble Quizzes'}. Your class list is not changed.</p>
      </div>
    </div>
  );
}
