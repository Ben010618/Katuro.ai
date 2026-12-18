import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, CheckCircle2, ChevronRight, CloudOff, Loader2, ScanLine, Send } from 'lucide-react';
import BubbleLiveScan from './BubbleLiveScan';
import ScanReview from './ScanReview';
import {
  batchOf, bookOf, chooseBook, chosenBook, isOffline, keptBooks, loadBook, matchTestByCode, newSheetId, queueBatch, queuedBatches,
  refusalText, removeBatch, retryBatch, saveScan, scanOf, scanReview, sentOf, testChip, UPDATE_DESK,
} from '../../services/link/scanBooks';
import { legacyRefused, removeLegacy, retryLegacy } from '../../services/link/legacyPhone';

const day = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const FULL = 'This phone’s storage is full, so the last sheets are not kept if you leave. Send what you have now.';

/** Choose Record Book: the class records KaTuroDesk lists (away from the Wi-Fi: the ones kept on this phone). */
function BookPicker({ client, deskOld, onPick, onCancel }) {
  const [state, setState] = useState(() => (deskOld ? { loading: false, books: keptBooks(), fromPhone: true, error: UPDATE_DESK } : { loading: true, books: [], fromPhone: false, error: '' }));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (deskOld) return undefined;
    let alive = true;
    client.request('books')
      .then((r) => alive && setState({ loading: false, books: r.books || [], fromPhone: false, error: '' }))
      .catch((err) => alive && setState({ loading: false, books: keptBooks(), fromPhone: true, error: isOffline(err) ? '' : refusalText(err) }));
    return () => { alive = false; };
  }, [client, deskOld]);
  const pick = async (b) => {
    setBusy(b.path);
    setError('');
    try {
      const got = await loadBook(client, b.path);
      chooseBook(b.path);
      onPick(b.path, got);
    } catch (err) {
      setError(refusalText(err));
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="space-y-4 px-5 py-3">
      <div className="flex items-center gap-2">
        {onCancel && <button type="button" onClick={onCancel} aria-label="Back" className="nm-sm nm-press grid h-11 w-11 place-items-center rounded-full"><ArrowLeft size={20} /></button>}
        <h2 className="text-lg font-semibold">Choose Record Book</h2>
      </div>
      <p className="nm-muted text-sm">The class you are checking. Its learners and its tests’ answer keys are kept on this phone, so you can scan with no Wi-Fi.</p>
      {state.loading && <p className="flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" /> Looking for your class records…</p>}
      {state.error && <p role="alert" className="nm-in rounded-2xl p-4 text-sm text-amber-900">{state.error}</p>}
      {!state.loading && state.fromPhone && !state.error && <p className="nm-in rounded-2xl p-4 text-xs text-amber-900"><CloudOff size={14} className="mr-1 inline" /> KaTuroDesk can’t be reached. These Record Books are kept on this phone.</p>}
      {!state.loading && !state.books.length && !state.error && <p className="nm-muted py-6 text-center text-sm">{state.fromPhone ? 'Choose a Record Book once on the same Wi-Fi as KaTuroDesk.' : 'No class records in 6. Score Sheets yet. Set up your class on KaTuroDesk first.'}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <ul className="space-y-3">
        {state.books.map((b) => {
          const notReady = b.ready === false;
          return (
            <li key={b.path}>
              <button type="button" disabled={notReady || Boolean(busy)} onClick={() => pick(b)} className="nm nm-press flex w-full items-center gap-4 rounded-3xl px-5 py-4 text-left disabled:opacity-60">
                <BookOpen size={24} className="nm-green flex-shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold">{b.name}</span>
                  <span className="nm-muted block text-xs">{notReady ? `Set up this class on KaTuroDesk first: ${b.problems?.[0] || 'it is not ready'}` : `${b.learnerCount} learners`}</span>
                </span>
                {busy === b.path ? <Loader2 size={18} className="animate-spin" /> : <ChevronRight size={18} className="nm-muted" />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * The scanner's home: the chosen Record Book, Start scanning, then the review and Send. A sent batch
 * waits on the phone until KaTuroDesk is on the same Wi-Fi (scanBooks.sendBatches, started by PhoneApp).
 *   online: KaTuroDesk answered (null = checking)   deskOld: KaTuroDesk is older than 1.35
 *   paused: the PIN screen is up (the camera closes)   onQueued(): a batch was kept (or freed) to send
 *   outboxVersion: bumped after each try to send (the waiting and refused lists are read again)
 */
export default function ScanHome({ client, online, deskOld, paused, outboxVersion = 0, onQueued }) {
  const [bookPath, setBookPath] = useState(() => chosenBook());
  const [book, setBook] = useState(() => (chosenBook() ? bookOf(chosenBook()) : null));
  const [picking, setPicking] = useState(() => !chosenBook() || !bookOf(chosenBook()));
  const [note, setNote] = useState('');
  // The book came from KaTuroDesk this time (else it is the copy on the phone, and who was checked may be old).
  const [fresh, setFresh] = useState(false);
  const [active, setActive] = useState(null); // the book's test being scanned: { test, quiz, answerKey }
  const [scanning, setScanning] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [scan, setScan] = useState({ sheets: {}, decisions: {}, absent: {} });
  const scanRef = useRef(scan);
  const [full, setFull] = useState(false);
  const [done, setDone] = useState('');
  const [, setChanged] = useState(0); // a batch removed on this screen
  const [olderRefused, setOlderRefused] = useState([]); // what the App 2 left that KaTuroDesk refused
  useEffect(() => {
    let alive = true;
    legacyRefused().then((list) => alive && setOlderRefused(list), () => {});
    return () => { alive = false; };
  }, [outboxVersion]);

  // The chosen book again from KaTuroDesk (new tests, keys, learners) whenever it answers, and again each
  // time the review opens, so who was checked already (done) is current.
  useEffect(() => {
    if (!online || !bookPath || picking || deskOld || (reviewing === false && scanning)) return undefined;
    let alive = true;
    loadBook(client, bookPath).then(
      (b) => {
        if (!alive) return;
        setBook(b);
        setFresh(!b.fromPhone);
        setNote('');
        // The test being scanned follows the refreshed book (a new answer key, learners already checked).
        setActive((a) => (a ? b.tests.find((t) => t.test.path === a.test.path) || a : a));
      },
      (err) => { if (alive && !isOffline(err)) setNote(refusalText(err)); },
    );
    return () => { alive = false; };
  }, [client, online, bookPath, picking, deskOld, reviewing, scanning]);

  const closeScanner = () => {
    setScanning(false);
    if (active && Object.keys(scanRef.current.sheets).length) setReviewing(true);
  };
  // Android back: one history entry while the scanner, the review or the picker is open; each back
  // press is one step back (scanner → review → the book's home). Under the PIN screen nothing moves.
  const inner = scanning || reviewing || (picking && Boolean(book));
  const stepBack = useRef(() => false);
  useEffect(() => {
    stepBack.current = () => {
      if (scanning) { closeScanner(); return Boolean(active && Object.keys(scanRef.current.sheets).length); }
      setReviewing(false);
      setPicking(false);
      return false;
    };
  });
  const pausedRef = useRef(paused);
  useEffect(() => { pausedRef.current = paused; }, [paused]);
  useEffect(() => {
    if (!inner) return undefined;
    const mark = () => window.history.pushState({ ...(window.history.state || {}), ktScan: true }, '');
    mark();
    const onPop = (e) => {
      if (e.state?.ktScan) return;
      if (pausedRef.current || stepBack.current()) mark();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (window.history.state?.ktScan) window.history.back();
    };
  }, [inner]);

  const open = useCallback((t) => {
    const saved = scanOf(t.test.path) || {};
    scanRef.current = { sheets: saved.sheets || {}, decisions: saved.decisions || {}, absent: saved.absent || {} };
    setScan(scanRef.current);
    setActive(t);
    setFull(false);
  }, []);
  const keep = (patch) => {
    scanRef.current = { ...scanRef.current, ...patch };
    setScan(scanRef.current);
    setFull(!saveScan(active.test.path, scanRef.current));
  };

  const identify = useCallback(async (code) => {
    const m = matchTestByCode(code, book?.tests || []);
    if (!m) return undefined;
    if (m.unknown) return 'This sheet is from a test that is not in this Record Book. Choose its class’s Record Book.';
    if (!m.test.answerKey) return `${m.test.test.title} has no answer key on KaTuroDesk yet. Add the key there (Tests), then open this Record Book again on the same Wi-Fi.`;
    open(m.test);
    return undefined;
  }, [book, open]);

  const review = useMemo(() => {
    if (!active) return null;
    const doneHere = [...sentOf(active.test.path), ...(active.done || [])];
    return scanReview(active.quiz, active.answerKey, scan.sheets, scan.decisions, book?.learners || [], scan.absent, doneHere, { absentOptional: !fresh });
  }, [active, scan, book, fresh]);

  // No book on the phone (none chosen yet, or it could not be kept): the picker, never an empty screen.
  if (picking || !book) {
    return <BookPicker client={client} deskOld={deskOld} onCancel={book ? () => setPicking(false) : null} onPick={(p, b) => { setBookPath(p); setBook(bookOf(p)); setFresh(!b?.fromPhone); setPicking(false); setActive(null); }} />;
  }

  const scanner = scanning && !paused ? (
    <BubbleLiveScan
      quiz={active?.quiz || null}
      answerKey={active?.answerKey}
      chip={active ? testChip(active) : book.book.name}
      warning={full ? FULL : ''}
      onIdentify={identify}
      taken={Object.entries(scan.sheets).filter(([photo, x]) => x.ok && x.number && !scan.decisions[photo]?.skip).map(([, x]) => x.number)}
      onSheet={(sheet) => keep({ sheets: { ...scanRef.current.sheets, [newSheetId(scanRef.current.sheets)]: sheet } })}
      onClose={closeScanner}
    />
  ) : null;

  if (reviewing && active && review) {
    const decide = (photo, change) => {
      const before = scanRef.current.decisions[photo] || {};
      keep({ decisions: { ...scanRef.current.decisions, [photo]: { ...before, ...change, at: Date.now(), answers: { ...(before.answers || {}), ...(change.answers || {}) } } } });
    };
    const send = () => {
      const batch = batchOf(active.quiz, review, scan.sheets, active.answerKey);
      if (!batch) return;
      const item = queueBatch({ path: active.test.path, title: active.test.title, sheets: scan.sheets, decisions: scan.decisions, batch });
      if (!item) { setFull(true); return; }
      setReviewing(false);
      setActive(null);
      setDone(`${active.test.title}: ${batch.results.length} result${batch.results.length === 1 ? '' : 's'} saved. ${online ? 'Sending to KaTuroDesk…' : 'They go to KaTuroDesk by themselves on the same Wi-Fi.'}`);
      onQueued?.();
    };
    return (
      <div className="space-y-3 px-5 pb-36 pt-3">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setReviewing(false)} aria-label="Back" className="nm-sm nm-press grid h-11 w-11 place-items-center rounded-full"><ArrowLeft size={20} /></button>
          <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">Check before sending</h2>
        </div>
        <p className="nm-in nm-green inline-block max-w-full truncate rounded-full px-4 py-1.5 text-xs font-semibold">{testChip(active)}</p>
        {full && <p role="alert" className="nm-in rounded-2xl p-4 text-sm text-red-700">{FULL}</p>}
        <ScanReview
          quiz={active.quiz}
          review={review}
          decisions={scan.decisions}
          onDecide={decide}
          onAbsent={(k, marked) => keep({ absent: { ...scanRef.current.absent, [k]: marked } })}
          onAllAbsent={() => keep({ absent: { ...scanRef.current.absent, ...Object.fromEntries(review.absentees.map((a) => [a.key, true])) } })}
        />
        <button type="button" onClick={() => setScanning(true)} className="nm-sm nm-press flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-medium"><ScanLine size={18} /> Scan more sheets</button>
        <div className="kt-covers-nav fixed inset-x-0 bottom-0 z-30 space-y-1 bg-[var(--nm-bg,#eef2ef)] p-4" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
          {review.open > 0 && <p className="text-xs text-amber-800">{review.open} thing{review.open > 1 ? 's' : ''} to settle above.</p>}
          <button type="button" disabled={!review.ready} onClick={send} className="nm-accent nm-press flex w-full items-center justify-center gap-2 rounded-2xl py-4 font-semibold disabled:opacity-50">
            <Send size={18} /> Send {review.rows.filter((r) => !r.skipped && Number.isFinite(r.score)).length} result(s)
          </button>
        </div>
        {scanner}
      </div>
    );
  }

  const waiting = queuedBatches();
  const refused = waiting.filter((w) => w.error);
  const inProgress = book.tests.filter((t) => Object.keys(scanOf(t.test.path)?.sheets || {}).length);
  return (
    <div className="space-y-4 px-5 py-3">
      <div className="nm space-y-1 rounded-3xl p-5">
        <p className="nm-muted text-xs font-medium">Record Book</p>
        <p className="text-lg font-semibold">{book.book.name}</p>
        <p className="nm-muted flex items-center gap-1.5 text-xs">
          {book.learners.length} learners · {book.tests.length} test{book.tests.length === 1 ? '' : 's'} · kept on this phone {day(book.at)}
        </p>
        <button type="button" onClick={() => setPicking(true)} className="nm-green mt-1 text-sm font-semibold">Change Record Book</button>
      </div>
      {deskOld && <p role="alert" className="nm-in rounded-2xl p-4 text-sm text-amber-900">{UPDATE_DESK}</p>}
      {note && <p role="alert" className="nm-in rounded-2xl p-4 text-sm text-amber-900">{note}</p>}
      {done && <p role="status" className="nm-in nm-green flex items-start gap-2 rounded-2xl p-4 text-sm font-medium"><CheckCircle2 size={18} className="flex-shrink-0" /> {done}</p>}
      <button type="button" disabled={!book.tests.some((t) => t.answerKey)} onClick={() => { setDone(''); setActive(null); setScanning(true); }} className="nm-accent nm-press flex w-full items-center justify-center gap-3 rounded-3xl py-6 text-lg font-semibold disabled:opacity-50">
        <ScanLine size={26} /> Start scanning
      </button>
      <p className="nm-muted text-center text-xs">Hold the phone over each sheet, all four black corners in view. The sheet’s code tells KaTuro the test and the learner.</p>
      {!book.tests.length && <p className="nm-in rounded-2xl p-4 text-sm">No tests for this class yet. Make one on KaTuroDesk (Tests → New test), then open this Record Book on the same Wi-Fi.</p>}
      {inProgress.map((t) => (
        <button key={t.test.path} type="button" onClick={() => { open(t); setReviewing(true); }} className="nm nm-press flex w-full items-center gap-3 rounded-3xl px-5 py-4 text-left">
          <CheckCircle2 size={22} className="nm-green flex-shrink-0" />
          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{t.test.title}</span><span className="nm-muted block text-xs">{Object.keys(scanOf(t.test.path).sheets).length} sheets scanned · check and send</span></span>
          <ChevronRight size={18} className="nm-muted" />
        </button>
      ))}
      {waiting.length > 0 && (
        <div className="nm-in space-y-1 rounded-2xl p-4 text-sm" role="status">
          <p className="font-semibold">{waiting.length} batch{waiting.length === 1 ? '' : 'es'} waiting to send</p>
          <p className="nm-muted text-xs">{online ? 'Sending to KaTuroDesk…' : 'They go to KaTuroDesk by themselves when this phone is on the same Wi-Fi.'}</p>
        </div>
      )}
      {refused.map((w) => (
        <div key={w.uploadId} role="alert" className="nm-in space-y-2 rounded-2xl p-4 text-sm">
          <p className="font-semibold">{w.title}: not taken by KaTuroDesk</p>
          <p className="text-xs text-amber-900">{w.error}</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => { retryBatch(w.uploadId); onQueued?.(); }} className="nm-sm nm-press rounded-xl px-3 py-2 text-xs font-semibold">Try again now</button>
            <button
              type="button"
              onClick={() => {
                if (!window.confirm(`Remove this batch of ${w.title}? Its ${w.results?.length || 0} result(s) are not sent and are deleted from this phone.`)) return;
                removeBatch(w.uploadId);
                setChanged((n) => n + 1);
              }}
              className="nm-sm nm-press rounded-xl px-3 py-2 text-xs font-semibold text-red-700"
            >
              Remove this batch
            </button>
          </div>
        </div>
      ))}
      {olderRefused.map((o) => (
        <div key={o.id} role="alert" className="nm-in space-y-2 rounded-2xl p-4 text-sm">
          <p className="font-semibold">From the older app: {o.label}</p>
          <p className="text-xs text-amber-900">KaTuroDesk did not take it: {o.error}</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => { retryLegacy(o.id); setOlderRefused((list) => list.filter((x) => x.id !== o.id)); onQueued?.(); }} className="nm-sm nm-press rounded-xl px-3 py-2 text-xs font-semibold">Try again now</button>
            <button
              type="button"
              onClick={async () => {
                if (!window.confirm(`Remove “${o.label}” from this phone? It is not sent to KaTuroDesk.`)) return;
                await removeLegacy(o.id);
                setOlderRefused((list) => list.filter((x) => x.id !== o.id));
              }}
              className="nm-sm nm-press rounded-xl px-3 py-2 text-xs font-semibold text-red-700"
            >
              Remove
            </button>
          </div>
        </div>
      ))}
      {book.tests.length > 0 && (
        <ul className="space-y-1">
          {book.tests.map((t) => <li key={t.test.path} className="nm-muted text-xs">{testChip(t)}</li>)}
        </ul>
      )}
      {scanner}
    </div>
  );
}
