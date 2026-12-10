/** The pages inside Check (CheckHub.jsx): tests, one test, a new test, printing, results, help. */
import { useEffect, useRef, useState } from 'react';
import { BarChart3, CheckCircle2, ChevronRight, ClipboardCheck, FileText, KeyRound, Loader2, Plus, Printer, ScanLine, Trash2 } from 'lucide-react';
import PartsEditor from '../../components/bubble/PartsEditor';
import SheetPreview from '../../components/bubble/SheetPreview';
import { BUBBLE_PAPERS, PER_PAGE, START_PARTS, cleanParts, paperCount, partRanges, sheetLayout } from '../../services/desk/bubble/layout';
import { testReport } from '../../services/desk/bubble/tests';
import { cachedClasses, loadClass } from '../../services/link/scoreEntry';
import { checkOf, copyOf, dropCheck, keepCopy, keyInUse, stateBadge } from '../../services/link/phoneChecks';
import { isOffline, isOldDesk, testLine } from '../../services/link/phoneTests';
import { printSheets, sheetsToPrint } from '../../services/link/phonePrint';

const Row = ({ icon: Icon, title, hint, badge, onClick }) => (
  <button type="button" onClick={onClick} className="nm nm-press flex w-full items-center gap-4 rounded-3xl px-5 py-4 text-left">
    {Icon && <Icon size={24} className="nm-green flex-shrink-0" />}
    <span className="min-w-0 flex-1">
      <span className="block text-base font-semibold">{title}</span>
      {hint && <span className="nm-muted block text-xs">{hint}</span>}
    </span>
    {badge && <span className={`flex-shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${badge.warn ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'}`}>{badge.text}</span>}
    <ChevronRight size={18} className="nm-muted flex-shrink-0" />
  </button>
);
const Note = ({ children, warn = false }) => <p role={warn ? 'alert' : undefined} className={`nm-in rounded-2xl p-4 text-sm ${warn ? 'text-amber-900' : 'nm-muted'}`}>{children}</p>;
const Empty = ({ title, hint, action }) => <div className="space-y-3 py-10 text-center"><p className="text-base font-semibold">{title}</p><p className="nm-muted text-sm">{hint}</p>{action}</div>;
const field = 'w-full rounded-2xl border border-gray-300 px-4 py-3 text-base';

/** Every test, newest first (with the search box of the header). */
export function TestsPage({ tests, checked, query, loading, onOpen, onNew }) {
  const q = query.trim().toLowerCase();
  const shown = tests.filter((t) => !q || `${t.title} ${t.className}`.toLowerCase().includes(q));
  return (
    <div className="space-y-4">
      {!q && <button type="button" onClick={onNew} className="nm-accent nm-press flex w-full items-center justify-center gap-2 rounded-3xl py-4 text-base font-semibold"><Plus size={20} /> New test</button>}
      {loading && !tests.length && <p className="flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" /> Looking for your tests…</p>}
      {shown.map((t) => <Row key={t.path} icon={FileText} title={t.title} hint={[t.className, testLine(t)].filter(Boolean).join(' · ')} badge={stateBadge(checked.find((c) => c.path === t.path))} onClick={() => onOpen(t)} />)}
      {!loading && !shown.length && <Empty title={q ? 'Nothing found' : 'No tests yet'} hint={q ? 'Try another word.' : 'Make your first test: the bubble sheets come with each learner’s name.'} />}
    </div>
  );
}

/** One test: check it, its results, print, the answer key. */
export function TestPage({ client, test, entry, onCheck, onPrint, onReport }) {
  const [opened, setOpened] = useState(() => copyOf(test.path));
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    client.request('test', { path: test.path }).then((r) => {
      const o = { test: { ...test, ...(r.test || {}) }, quiz: r.quiz, answerKey: r.answerKey || null };
      keepCopy(o);
      if (alive) setOpened(o);
    }).catch((err) => { if (alive && !copyOf(test.path)) setError(isOffline(err) ? 'This test is not on this phone yet. Open it once on the same Wi-Fi as KaTuroDesk.' : err.message); });
    return () => { alive = false; };
  }, [client, test]);
  const quiz = opened?.quiz;
  const key = keyInUse(checkOf(test.path), opened?.answerKey);
  const badge = stateBadge(entry);
  return (
    <div className="space-y-4">
      <div className="nm space-y-1 rounded-3xl p-5">
        <p className="text-lg font-semibold">{test.title}</p>
        <p className="nm-muted text-sm">{[test.className, testLine(test)].filter(Boolean).join(' · ')}</p>
        {test.columnLabel && <p className="nm-muted text-sm">Counts as {test.columnLabel}</p>}
        {badge && <p className={`text-sm font-semibold ${badge.warn ? 'text-amber-800' : 'nm-green'}`}>{badge.text}</p>}
      </div>
      {error && <Note warn>{error}</Note>}
      <button type="button" disabled={!quiz} onClick={() => onCheck({ test: opened.test })} className="nm-accent nm-press flex w-full items-center justify-center gap-3 rounded-3xl py-5 text-base font-semibold disabled:opacity-50"><ScanLine size={22} /> Check papers</button>
      {entry && <Row icon={CheckCircle2} title={entry.state === 'ready' ? 'Save the scores' : 'See what was checked'} hint={`${entry.review.rows.length} sheet${entry.review.rows.length === 1 ? '' : 's'} on this phone`} badge={badge} onClick={() => onCheck({ test: entry.test, step: 'review' })} />}
      <Row icon={BarChart3} title="Report" hint="Scores, average, hardest items" onClick={onReport} />
      <Row icon={Printer} title="Print sheets" hint="Named or blank" onClick={onPrint} />
      {quiz && (
        <div className="nm space-y-2 rounded-3xl p-5 text-sm">
          <p className="flex items-center gap-2 font-semibold"><KeyRound size={18} className="nm-green" /> Answer key</p>
          {key ? <p className="break-all font-mono">{quiz.parts ? partRanges(quiz).map((p) => <span key={p.from} className="block">{p.title}: {key.slice(p.from - 1, p.to).join('')}</span>) : key.join('')}</p> : <p className="nm-muted">None yet. Tap Check papers to scan or type it.</p>}
        </div>
      )}
    </div>
  );
}

/** A new test for a class: bubble sheets made on KaTuroDesk (it keeps the files). */
export function NewTestPage({ client, onMade }) {
  const [classes, setClasses] = useState(() => cachedClasses().list || []);
  const [cls, setCls] = useState(null);
  const [f, setF] = useState({ recordPath: '', title: '', column: '', mode: 'mc', items: 20, choices: 4, parts: START_PARTS, paper: 'a4', perPage: 1 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const wanted = useRef('');
  useEffect(() => {
    let alive = true;
    client.request('classes').then((r) => alive && setClasses(r.classes)).catch((err) => alive && isOffline(err) && setError('A new test is made on KaTuroDesk: connect to the same Wi-Fi first.'));
    return () => { alive = false; };
  }, [client]);
  const pick = (recordPath) => {
    set({ recordPath, column: '' });
    setCls(null);
    wanted.current = recordPath; // a late answer for a class chosen before is not used
    if (recordPath) loadClass(client, recordPath).then((r) => { if (wanted.current === recordPath) setCls(r.cls); }).catch((err) => { if (wanted.current === recordPath) setError(err.message); });
  };
  const shape = f.mode === 'parts' ? { parts: f.parts } : { items: Number(f.items), choices: Number(f.choices) };
  const layout = sheetLayout({ paper: f.paper, perPage: Number(f.perPage), ...shape });
  const wrong = f.mode === 'parts' ? cleanParts(f.parts).error : '';
  const fits = (k) => sheetLayout({ paper: f.paper, perPage: k, ...shape }).ok;
  const make = async () => {
    setBusy(true);
    setError('');
    try {
      const o = await client.request('testCreate', { recordPath: f.recordPath, title: f.title.trim(), column: f.column || null, paper: f.paper, perPage: Number(f.perPage), ...shape });
      keepCopy(o);
      onMade(o.test);
    } catch (err) {
      setError(isOldDesk(err) ? 'Update KaTuroDesk on your computer to make tests from the phone.' : isOffline(err) ? 'KaTuroDesk can’t be reached. Connect to the same Wi-Fi and try again.' : err.message);
    } finally {
      setBusy(false);
    }
  };
  const ready = f.recordPath && f.title.trim() && layout.ok && cls;
  const seg = (on) => `${on ? 'nm-accent' : 'nm-sm nm-press'} rounded-2xl px-3 py-3 text-sm font-semibold disabled:opacity-40`;
  return (
    <div className="space-y-4">
      <label className="block space-y-1 text-sm font-semibold">Class
        <select value={f.recordPath} onChange={(e) => pick(e.target.value)} className={field}>
          <option value="">Choose the class</option>
          {classes.map((c) => <option key={c.path} value={c.path} disabled={!c.ready}>{c.name}{c.ready ? '' : ' (not ready)'}</option>)}
        </select>
      </label>
      <label className="block space-y-1 text-sm font-semibold">Title
        <input value={f.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Summative Test 2" className={field} />
      </label>
      <label className="block space-y-1 text-sm font-semibold">Where the scores go
        <select value={f.column} disabled={!cls} onChange={(e) => set({ column: e.target.value })} className={field}>
          <option value="">Choose later</option>
          {(cls?.columns || []).map((c) => <option key={c.key} value={c.key}>{c.label}{c.filled ? ` (${c.filled} scores in it)` : ''}</option>)}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" aria-pressed={f.mode === 'mc'} onClick={() => set({ mode: 'mc' })} className={seg(f.mode === 'mc')}>Multiple choice</button>
        <button type="button" aria-pressed={f.mode === 'parts'} onClick={() => set({ mode: 'parts', perPage: sheetLayout({ paper: f.paper, perPage: 2, parts: f.parts }).ok ? 2 : 1 })} className={seg(f.mode === 'parts')}>Several parts</button>
      </div>
      {f.mode === 'mc' ? (
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-sm font-semibold">Items<input type="number" inputMode="numeric" min="1" max="100" value={f.items} onChange={(e) => set({ items: e.target.value })} className={field} /></label>
          <label className="space-y-1 text-sm font-semibold">Choices<select value={f.choices} onChange={(e) => set({ choices: Number(e.target.value) })} className={field}><option value={4}>A to D</option><option value={5}>A to E</option></select></label>
        </div>
      ) : <PartsEditor value={f.parts} onChange={(parts) => set({ parts })} />}
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1 text-sm font-semibold">Paper<select value={f.paper} onChange={(e) => set({ paper: e.target.value })} className={field}>{Object.entries(BUBBLE_PAPERS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</select></label>
        <label className="space-y-1 text-sm font-semibold">Sheets on a page<select value={f.perPage} onChange={(e) => set({ perPage: Number(e.target.value) })} className={field}>{PER_PAGE.map((k) => <option key={k} value={k} disabled={!fits(k)}>{k}{fits(k) ? '' : ' (too small)'}</option>)}</select></label>
      </div>
      {wrong ? <Note warn>{wrong}</Note> : <SheetPreview quiz={{ title: f.title, paper: f.paper, perPage: f.perPage, ...shape }} learner={cls?.learners?.[0] ? { name: cls.learners[0].name, n: 1 } : null} />}
      {error && <Note warn>{error}</Note>}
      <button type="button" disabled={!ready || busy} onClick={make} className="nm-accent nm-press flex w-full items-center justify-center gap-2 rounded-3xl py-4 text-base font-semibold disabled:opacity-50">{busy ? <Loader2 size={20} className="animate-spin" /> : <Plus size={20} />} {busy ? 'Making the sheets…' : `Make the test${cls ? ` (${cls.learners.length} learners)` : ''}`}</button>
    </div>
  );
}

/** Paper: how the sheet looks, named or blank, and the print button. */
export function PrintPage({ client, test }) {
  const [quiz, setQuiz] = useState(() => copyOf(test.path)?.quiz || null);
  const [kind, setKind] = useState('named');
  const [count, setCount] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (quiz) return undefined;
    let alive = true;
    client.request('test', { path: test.path }).then((r) => { if (alive) { keepCopy({ test, quiz: r.quiz, answerKey: r.answerKey }); setQuiz(r.quiz); } }).catch((err) => alive && setError(isOffline(err) ? 'Open this test once on the same Wi-Fi as KaTuroDesk; then you can print it anywhere.' : err.message));
    return () => { alive = false; };
  }, [client, test, quiz]);
  if (!quiz) return error ? <Note warn>{error}</Note> : <p className="flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" /> Opening the test…</p>;
  const out = sheetsToPrint(quiz, { kind, count });
  const sheets = out.learners.length + (out.blanks || 0);
  const pages = paperCount(sheets, quiz.perPage);
  const print = async () => {
    setBusy(true);
    setError('');
    try { await printSheets(out); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between px-1"><p className="text-lg font-semibold">Paper</p><p className="nm-muted text-sm">{BUBBLE_PAPERS[quiz.paper].label}</p></div>
      <div className="nm rounded-3xl p-4"><SheetPreview quiz={quiz} learner={kind === 'named' ? { name: quiz.learners[0]?.name, n: quiz.learners[0]?.n } : null} /></div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" aria-pressed={kind === 'named'} disabled={!quiz.learners.length} onClick={() => setKind('named')} className={`${kind === 'named' ? 'nm-accent' : 'nm-sm nm-press'} rounded-2xl py-3 text-sm font-semibold disabled:opacity-40`}>With names</button>
        <button type="button" aria-pressed={kind === 'blank'} onClick={() => setKind('blank')} className={`${kind === 'blank' ? 'nm-accent' : 'nm-sm nm-press'} rounded-2xl py-3 text-sm font-semibold`}>Blank</button>
      </div>
      {kind === 'blank' && <label className="flex items-center justify-between gap-3 text-sm font-semibold">How many sheets<input type="number" inputMode="numeric" min="1" max="200" value={count} onChange={(e) => setCount(e.target.value)} className="w-24 rounded-2xl border border-gray-300 px-4 py-3 text-right text-base" /></label>}
      <p className="nm-muted text-sm">{sheets} sheet{sheets === 1 ? '' : 's'} on {pages} page{pages === 1 ? '' : 's'}. {kind === 'named' ? 'Each has the learner’s name and code, so papers sort themselves.' : 'You choose the learner after scanning.'}</p>
      {error && <Note warn>{error}</Note>}
      <button type="button" disabled={busy || !sheets} onClick={print} className="nm-accent nm-press flex w-full items-center justify-center gap-3 rounded-3xl py-5 text-base font-semibold disabled:opacity-50">{busy ? <Loader2 size={20} className="animate-spin" /> : <Printer size={22} />} Print sheets</button>
      <p className="nm-muted text-center text-xs">Print at 100% size (Actual size), not “fit to page”. Any dark pen or pencil works.</p>
    </div>
  );
}

/** A list of tests to choose one from (print, reports). */
export function PickTest({ tests, icon, onPick, hint }) {
  if (!tests.length) return <Empty title="No tests yet" hint={hint} />;
  return <div className="space-y-4">{tests.map((t) => <Row key={t.path} icon={icon} title={t.title} hint={[t.className, testLine(t)].filter(Boolean).join(' · ')} onClick={() => onPick(t)} />)}</div>;
}

/** Results: what was checked on this phone, what needs the teacher first. */
export function ResultsPage({ checked, onOpen, onChanged }) {
  if (!checked.length) return <Empty title="Nothing checked yet" hint="Tap the camera below and hold the phone over a KaTuro bubble sheet." />;
  const order = { needs: 0, ready: 1, waiting: 2, recorded: 3 };
  const drop = (e) => {
    if (!window.confirm(`Remove the ${e.review.rows.length} sheet(s) of "${e.test.title}" from this phone?${e.state === 'recorded' ? '' : ' Their scores are not in your class record yet.'}${e.check.unsent ? ' KaTuroDesk does not have them yet.' : ' KaTuroDesk keeps its copy.'}`)) return;
    dropCheck(e.path);
    onChanged();
  };
  return (
    <div className="space-y-4">
      {[...checked].sort((a, b) => order[a.state] - order[b.state]).map((e) => (
        <div key={e.path} className="flex items-center gap-2">
          <div className="min-w-0 flex-1"><Row icon={ClipboardCheck} title={e.test.title} hint={`${e.test.className || ''} · ${e.review.rows.length} checked${e.report.average !== null ? ` · average ${e.report.average}/${e.report.items}` : ''}`} badge={stateBadge(e)} onClick={() => onOpen(e)} /></div>
          <button type="button" aria-label={`Remove the sheets of ${e.test.title} from this phone`} onClick={() => drop(e)} className="nm-muted grid h-11 w-11 flex-shrink-0 place-items-center"><Trash2 size={18} /></button>
        </div>
      ))}
    </div>
  );
}

/** The report of one test: from KaTuroDesk (every phone and photo), or from this phone's own sheets. */
export function ReportPage({ client, test }) {
  const [state, setState] = useState(() => {
    const copy = copyOf(test.path);
    const c = checkOf(test.path);
    return { report: copy && c ? testReport(copy.quiz, keyInUse(c, copy.answerKey), c.sheets, c.decisions) : null, from: 'phone', busy: true, note: '' };
  });
  useEffect(() => {
    let alive = true;
    client.request('testResults', { path: test.path }).then((r) => {
      if (!alive) return;
      // Not sent yet (or nothing checked there): what is on this phone says more.
      const waiting = checkOf(test.path);
      setState((s) => (s.report && (waiting?.unsent || waiting?.keyWaiting || s.report.checked > r.report.checked) ? { ...s, busy: false } : { report: r.report, from: 'desk', busy: false, note: '' }));
    }).catch((err) => alive && setState((s) => ({ ...s, busy: false, note: isOldDesk(err) ? 'Update KaTuroDesk to see what was checked there too.' : isOffline(err) ? 'From this phone (KaTuroDesk can’t be reached).' : err.message })));
    return () => { alive = false; };
  }, [client, test.path]);
  const r = state.report;
  if (!r && state.busy) return <p className="flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" /> Making the report…</p>;
  if (!r?.checked) return <div className="space-y-3">{state.note && <Note>{state.note}</Note>}<Empty title="No scores yet" hint={r?.open ? `${r.open} thing(s) still need your decision first.` : 'Check some papers of this test first.'} /></div>;
  const weak = r.hard.filter((h) => h.percent < 75).slice(0, 10);
  return (
    <div className="space-y-4">
      {state.note && <Note>{state.note}</Note>}
      <div className="nm grid grid-cols-3 gap-2 rounded-3xl p-5 text-center">
        {[[`${r.average}`, `average of ${r.items}`], [`${r.percent}%`, 'class average'], [`${r.lowest}–${r.highest}`, 'lowest–highest']].map(([n, t]) => <div key={t}><p className="text-xl font-semibold">{n}</p><p className="nm-muted text-xs">{t}</p></div>)}
      </div>
      {r.open > 0 && <Note warn>{r.open} thing(s) still need your decision, so some papers are not counted yet.</Note>}
      {r.skills?.length > 0 && (
        <section className="nm space-y-2 rounded-3xl p-5">
          <p className="text-base font-semibold">Skills</p>
          {r.skills.map((k) => (
            <div key={k.skill} className="flex items-center gap-3 text-sm">
              <span className="w-28 flex-shrink-0 truncate" title={k.skill}>{k.skill}</span>
              <span className="nm-in h-2.5 flex-1 overflow-hidden rounded-full"><span className={`block h-full rounded-full ${k.percent < 75 ? 'bg-amber-500' : 'bg-emerald-600'}`} style={{ width: `${k.percent}%` }} /></span>
              <span className="w-12 text-right font-semibold">{k.percent}%</span>
            </div>
          ))}
          {r.skills.some((k) => k.percent < 75) && <p className="nm-muted text-xs">Below 75%: the Intervention Teacher can plan help for those learners on KaTuroDesk.</p>}
        </section>
      )}
      {weak.length > 0 && (
        <section className="nm space-y-2 rounded-3xl p-5">
          <p className="text-base font-semibold">Least learned items</p>
          {weak.map((h) => (
            <div key={h.item} className="flex items-center gap-3 text-sm">
              <span className="w-20 flex-shrink-0">Item {h.item} ({h.answer})</span>
              <span className="nm-in h-2.5 flex-1 overflow-hidden rounded-full"><span className="block h-full rounded-full bg-emerald-600" style={{ width: `${h.percent}%` }} /></span>
              <span className="w-12 text-right font-semibold">{h.percent}%</span>
            </div>
          ))}
        </section>
      )}
      <section className="nm rounded-3xl p-5">
        <p className="pb-2 text-base font-semibold">Learners ({r.checked} of {r.learners.length})</p>
        <ul className="space-y-2 text-sm">{r.learners.map((l) => <li key={l.n} className="flex gap-3"><span className="min-w-0 flex-1 truncate">{l.name}</span><span className={l.score === null ? 'nm-muted' : 'font-semibold'}>{l.score === null ? 'no paper' : `${l.score}/${r.items}`}</span></li>)}</ul>
      </section>
    </div>
  );
}

const HELP = [
  ['Make a test', 'Tests → New test. Choose the class and the kinds of items (multiple choice, true or false, matching). Each learner gets a sheet with their name.'],
  ['Print', 'Print sheets → Print. Use 100% size (Actual size). Cut and stack when there is more than one sheet on a page.'],
  ['Answer key', 'Shade one sheet with the right answers and scan it, or type the letters.'],
  ['Check', 'Tap the camera. Hold the phone straight above a sheet on a flat table, all four black corners in view. It beeps and goes on by itself.'],
  ['Bent paper', 'KaTuro does not guess on a bent or curled sheet: press it flat and scan again, or decide the item it shows you.'],
  ['Needs you', 'Two marks, a light mark, or no name: you decide. KaTuro never guesses an answer.'],
  ['Save the scores', 'Results → the test → Next. The scores go to your class record, after a backup.'],
  ['No Wi-Fi', 'Tests opened before can be checked anywhere. The scores go to KaTuroDesk when you are back on the same Wi-Fi.'],
];
export const HelpPage = () => <ol className="space-y-4">{HELP.map(([t, b], i) => <li key={t} className="nm flex gap-4 rounded-3xl p-5"><span className="nm-accent grid h-8 w-8 flex-shrink-0 place-items-center rounded-full text-sm font-semibold">{i + 1}</span><span><span className="block text-base font-semibold">{t}</span><span className="nm-muted block text-sm">{b}</span></span></li>)}</ol>;
