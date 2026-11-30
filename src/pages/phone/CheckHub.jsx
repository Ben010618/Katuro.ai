import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BarChart3, Camera, CircleHelp, CloudOff, FileText, Home, Printer, Search, Settings, Smartphone, Users, X } from 'lucide-react';
import { KT_LOGO } from './phoneLogo';
import ScoresFlow from './ScoresFlow';
import TestCheck from './TestCheck';
import { HelpPage, NewTestPage, PickTest, PrintPage, ReportPage, ResultsPage, TestPage, TestsPage } from './CheckPages';
import { cachedClasses, queuedRecordings } from '../../services/link/scoreEntry';
import { cacheTests, cachedTests, isOffline, isOldDesk, newestFirst, testFromQuiz } from '../../services/link/phoneTests';
import { checkStats, checkedTests, refreshCopies, sendChecks } from '../../services/link/phoneChecks';

const BAR = [['home', 'Home', Home], ['tests', 'Tests', FileText], ['check', 'Check', null], ['results', 'Results', BarChart3], ['settings', 'Settings', Settings]];
const TITLES = { tests: 'Tests', new: 'New test', classes: 'Classes', print: 'Print sheets', results: 'Results', reports: 'Reports', help: 'Help guide', test: 'Test', paper: 'Print sheets', report: 'Report', phone: 'This phone' };
const IN_BAR = { tests: 'tests', new: 'tests', test: 'tests', paper: 'tests', print: 'tests', results: 'results', reports: 'results', report: 'results' };

function Tile({ icon: Icon, title, hint, badge, onClick }) {
  return (
    <button type="button" onClick={onClick} className="nm nm-press relative min-w-0 rounded-3xl p-4 text-left">
      <Icon size={30} strokeWidth={1.7} className="nm-green" />
      {badge > 0 && <span className="nm-accent absolute right-3 top-3 min-w-[2rem] rounded-full px-2 py-1 text-center text-sm font-semibold">{badge}</span>}
      <span className="mt-4 block text-base font-semibold">{title}</span>
      <span className="nm-muted block text-sm">{hint}</span>
    </button>
  );
}

/**
 * Check: everything for tests in one place, with its own bottom bar (Home, Tests, the camera,
 * Results, Settings). Stays mounted (hidden) once opened, so typed scores are kept.
 *   shown: on screen now   paused: the PIN screen is up
 */
export default function CheckHub({ client, online, deskName, initials, shown, paused, onClose, onSettings, onFiles, onSent }) {
  const [stack, setStack] = useState([{ id: 'home' }]);
  const page = stack[stack.length - 1];
  const [tests, setTests] = useState(() => newestFirst(cachedTests() || []));
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState(() => checkedTests());
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [checking, setChecking] = useState(null); // { start }
  const titleRef = useRef(null);
  const stats = useMemo(() => checkStats(checked), [checked]);
  const classCount = (cachedClasses().list || []).length;

  const refresh = useCallback(async () => {
    setChecked(checkedTests());
    setLoading(true);
    try {
      let list;
      try {
        list = newestFirst((await client.request('tests')).tests || []);
        cacheTests(list);
      } catch (err) {
        if (!isOldDesk(err)) throw err;
        list = ((await client.request('quizzes')).quizzes || []).map((q) => testFromQuiz(q));
      }
      if (client.closed) return;
      setTests(list);
      setNote('');
      await sendChecks(client);
      await refreshCopies(client, list);
      if (!client.closed) setChecked(checkedTests());
    } catch (err) {
      if (!client.closed) setNote(isOffline(err) ? 'KaTuroDesk can’t be reached. You can still check the tests kept on this phone.' : err.message);
    } finally {
      if (!client.closed) setLoading(false);
    }
  }, [client]);
  useEffect(() => {
    if (!shown) return undefined;
    const t = setTimeout(refresh, 0);
    return () => clearTimeout(t);
  }, [shown, refresh, online]);
  useEffect(() => { if (shown) titleRef.current?.focus(); }, [page.id, shown]);

  const open = (id, extra = {}) => { setSearching(false); setQuery(''); setStack((s) => [...s, { id, ...extra }]); };
  const root = (id) => { setSearching(false); setQuery(''); setStack(id === 'home' ? [{ id: 'home' }] : [{ id: 'home' }, { id }]); };
  const back = useCallback(() => {
    if (searching) { setSearching(false); setQuery(''); return true; }
    if (stack.length > 1) { setStack((s) => s.slice(0, -1)); return true; }
    onClose();
    return false;
  }, [searching, stack.length, onClose]);
  const bar = (id) => {
    if (id === 'check') setChecking({});
    else if (id === 'settings') onSettings();
    else root(id);
  };
  const done = () => { setChecking(null); setChecked(checkedTests()); refresh(); };

  // Android back: one history entry while Check is on screen; each back press is one step back.
  const backRef = useRef(back);
  const pausedRef = useRef(paused);
  useEffect(() => { backRef.current = back; pausedRef.current = paused; }, [back, paused]);
  useEffect(() => {
    if (!shown) return undefined;
    const mark = () => window.history.pushState({ ...(window.history.state || {}), hub: true }, '');
    if (!window.history.state?.hub) mark(); // (a reload keeps the entry)
    const onPop = (e) => {
      if (e.state?.hub) return; // a step inside (the checking screen) went back
      if (pausedRef.current) { mark(); return; }
      if (backRef.current()) mark();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (window.history.state?.hub) window.history.back();
    };
  }, [shown]);

  // Check left while a test is being checked (a file shared from another app): the camera closes; every
  // sheet is already kept.
  useEffect(() => {
    if (shown) return undefined;
    const t = setTimeout(() => setChecking(null), 0);
    return () => clearTimeout(t);
  }, [shown]);

  const entryOf = (path) => checked.find((c) => c.path === path);
  const waiting = queuedRecordings().length;
  const active = IN_BAR[page.id] || (page.id === 'home' ? 'home' : '');
  const searchable = searching && query.trim();

  return (
    <div hidden={!shown || paused} inert={!shown || paused} role="dialog" aria-modal="true" aria-label="Check" className="fixed inset-0 z-40 overflow-y-auto bg-[#eef2ef]" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <div className="pb-32">
        <header className="sticky top-0 z-10 flex items-center gap-2 bg-[#eef2ef] px-4 py-3">
          <button type="button" onClick={back} aria-label={stack.length > 1 || searching ? 'Back' : 'Back to KaTuro'} className="nm-sm nm-press grid h-11 w-11 flex-shrink-0 place-items-center rounded-full"><ArrowLeft size={20} /></button>
          {searching ? (
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a test or class" aria-label="Find a test or class" className="min-w-0 flex-1 rounded-2xl border border-gray-300 px-4 py-2.5 text-base" />
          ) : (
            <h2 ref={titleRef} tabIndex={-1} className="flex min-w-0 flex-1 items-center gap-2 text-lg font-semibold outline-none">
              {page.id === 'home' && <img src={KT_LOGO} alt="" className="h-8 w-8" />}
              <span className="truncate">{page.id === 'home' ? 'KaTuro Check' : TITLES[page.id]}</span>
            </h2>
          )}
          <button type="button" onClick={() => { setSearching((v) => !v); setQuery(''); }} aria-label={searching ? 'Close the search' : 'Search'} className="nm-sm nm-press grid h-11 w-11 flex-shrink-0 place-items-center rounded-full">{searching ? <X size={20} /> : <Search size={20} />}</button>
          {!searching && <button type="button" onClick={() => open('help')} aria-label="Help guide" className="nm-sm nm-press grid h-11 w-11 flex-shrink-0 place-items-center rounded-full"><CircleHelp size={20} /></button>}
          {!searching && <button type="button" onClick={onSettings} aria-label="My account and settings" className="nm-accent nm-press grid h-11 w-11 flex-shrink-0 place-items-center rounded-full text-sm font-semibold">{initials || 'KT'}</button>}
        </header>

        <div className={`px-5 py-3 ${page.id === 'classes' ? 'hidden' : 'space-y-5'}`}>
          {note && page.id === 'home' && <p className="nm-in flex items-start gap-2 rounded-2xl p-4 text-sm text-amber-900"><CloudOff size={18} className="mt-0.5 flex-shrink-0" /> {note}</p>}
          {searchable ? (
            <TestsPage tests={tests} checked={checked} query={query} loading={loading} onOpen={(t) => open('test', { test: t })} />
          ) : (
            <>
              {page.id === 'home' && (
                <>
                  <div className="nm grid grid-cols-3 rounded-3xl py-4">
                    {[[stats.checked, 'papers checked', 'results'], [stats.ready, 'ready to save', 'results'], [stats.needs, 'need you', 'results']].map(([n, t, id], i) => (
                      <button key={t} type="button" onClick={() => root(id)} className="min-w-0 px-4 text-left" style={i ? { borderLeft: '1px solid rgba(120,135,126,.3)' } : undefined}>
                        <span className={`block text-2xl font-semibold ${t === 'need you' && n ? 'text-amber-700' : ''}`}>{n}</span>
                        <span className="nm-muted block text-sm leading-tight">{t}</span>
                      </button>
                    ))}
                  </div>
                  {waiting > 0 && <button type="button" onClick={() => root('classes')} className="nm-in w-full rounded-2xl p-4 text-left text-sm text-amber-900">{waiting} recording{waiting === 1 ? '' : 's'} waiting on this phone for KaTuroDesk.</button>}
                  <p className="px-1 text-lg font-semibold">Menu</p>
                  <div className="grid grid-cols-2 gap-4">
                    <Tile icon={FileText} title="Tests" hint="key, sheets, checking" badge={tests.length} onClick={() => root('tests')} />
                    <Tile icon={Users} title="Classes" hint="type scores, attendance" badge={classCount} onClick={() => root('classes')} />
                    <Tile icon={Printer} title="Print sheets" hint="named or blank" onClick={() => root('print')} />
                    <Tile icon={BarChart3} title="Reports" hint="by test and class" badge={checked.filter((c) => c.report.checked).length} onClick={() => root('reports')} />
                    <Tile icon={Smartphone} title="Phone" hint={online === false ? 'not connected' : `linked to ${deskName || 'KaTuroDesk'}`} onClick={() => root('phone')} />
                    <Tile icon={CircleHelp} title="Help guide" hint="how it works" onClick={() => root('help')} />
                  </div>
                </>
              )}
              {page.id === 'tests' && <TestsPage tests={tests} checked={checked} query="" loading={loading} onOpen={(t) => open('test', { test: t })} onNew={() => open('new')} />}
              {page.id === 'new' && <NewTestPage client={client} onMade={(t) => { setTests((l) => newestFirst([t, ...l.filter((x) => x.path !== t.path)])); setStack([{ id: 'home' }, { id: 'tests' }, { id: 'test', test: t }]); }} />}
              {page.id === 'test' && <TestPage key={page.test.path} client={client} test={page.test} entry={entryOf(page.test.path)} onCheck={(start) => setChecking({ start })} onPrint={() => open('paper', { test: page.test })} onReport={() => open('report', { test: page.test })} />}
              {page.id === 'print' && <PickTest tests={tests} icon={Printer} hint="Make a test first: Tests → New test." onPick={(t) => open('paper', { test: t })} />}
              {page.id === 'paper' && <PrintPage key={page.test.path} client={client} test={page.test} />}
              {page.id === 'results' && <ResultsPage checked={checked} onOpen={(e) => setChecking({ start: { test: e.test, step: 'review' } })} onChanged={() => setChecked(checkedTests())} />}
              {page.id === 'reports' && <PickTest tests={tests} icon={BarChart3} hint="Reports come from the tests you check." onPick={(t) => open('report', { test: t })} />}
              {page.id === 'report' && <ReportPage key={page.test.path} client={client} test={page.test} />}
              {page.id === 'help' && <HelpPage />}
              {page.id === 'phone' && (
                <div className="space-y-4">
                  <div className="nm rounded-3xl p-5 text-sm">
                    <p className="text-base font-semibold">{deskName || 'KaTuroDesk'}</p>
                    <p className="nm-muted">{online === false ? 'Not reachable now. Same Wi-Fi or hotspot, with KaTuroDesk open.' : 'Linked: same Wi-Fi or hotspot only, encrypted.'}</p>
                    <p className="nm-muted mt-2">Kept on this phone: {tests.length} tests, {stats.checked} papers checked.</p>
                  </div>
                  <button type="button" onClick={onFiles} className="nm-sm nm-press w-full rounded-2xl py-4 text-sm font-semibold">Open my files</button>
                  <button type="button" onClick={onSettings} className="nm-sm nm-press w-full rounded-2xl py-4 text-sm font-semibold">Text size and dark mode</button>
                </div>
              )}
            </>
          )}
        </div>
        {/* Classes stay mounted: scores being typed are kept while another page is open. */}
        <div hidden={page.id !== 'classes' || Boolean(searchable)}><ScoresFlow client={client} online={online} /></div>
      </div>

      <nav aria-label="Check" className="kt-nav fixed inset-x-0 bottom-0 z-20" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="relative mx-auto grid h-[4.5rem] max-w-2xl grid-cols-5 items-center">
          {BAR.map(([id, label, Icon]) => (Icon ? (
            <button key={id} type="button" onClick={() => bar(id)} aria-current={active === id ? 'page' : undefined} className={`grid min-w-0 place-items-center gap-0.5 ${active === id ? 'nm-green' : 'nm-muted'}`}>
              <Icon size={24} strokeWidth={active === id ? 2.3 : 1.8} />
              <span className="max-w-full truncate text-xs font-semibold">{label}</span>
            </button>
          ) : (
            <button key={id} type="button" onClick={() => bar(id)} aria-label="Check papers with the camera" className="relative grid min-w-0 place-items-center">
              <span className="nm-accent nm-press absolute bottom-5 grid h-[4.5rem] w-[4.5rem] place-items-center rounded-full" style={{ border: '5px solid var(--nm-bg)' }}><Camera size={30} /></span>
              <span className="mt-9 text-xs font-semibold">{label}</span>
            </button>
          )))}
        </div>
      </nav>
      {checking && shown && <TestCheck client={client} kind="bubble" start={checking.start || null} paused={paused} onClose={done} onSent={onSent} />}
    </div>
  );
}
