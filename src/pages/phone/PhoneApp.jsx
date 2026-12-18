import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { signOut } from 'firebase/auth';
import { Laptop, Menu, ShieldCheck } from 'lucide-react';
import { auth } from '../../firebase';
import { useAuth } from '../../hooks/useAuth';
import { teacherInfo } from '../../services/teacherInfo';
import { parseLinkQr, pairWithDesk, createLinkClient } from '../../services/link/linkClient';
import { loadLink, saveLink } from '../../services/link/linkStore';
import { forgetPhoneData, unsentOnPhone } from '../../services/link/phoneData';
import { deskTooOld, migrateScanData, sendBatches } from '../../services/link/scanBooks';
import { clearLegacyExtras, sendLegacy } from '../../services/link/legacyPhone';
import AvatarImage from '../../components/AvatarImage';
import QrScanner from './QrScanner';
import ScanHome from './ScanHome';
import { LockScreen, PhoneMenu, UpdateSheet } from './PhoneSecurity';
import { hasPin, shouldLock } from '../../services/link/appLock';
import { canUpdate, checkForUpdate, checkQuietly, installUpdate, installedVersion } from '../../services/link/appUpdate';
import { publishedDesk, withPublishedAddresses } from '../../services/link/findDesk';
import PhoneSettings from './PhoneSettings';
import './phone.css';

function LinkScreen({ teacherName, uid, onLinked }) {
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const onCode = useCallback(async (text) => {
    setScanning(false);
    const qr = parseLinkQr(text);
    if (!qr) {
      setError('That is not a KaTuroDesk code. On your computer, open KaTuroDesk → Settings → Phones → Link a phone.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const link = await pairWithDesk(qr, { deviceName: teacherName ? `${teacherName}'s phone` : 'My phone', uid });
      saveLink(link);
      onLinked(link);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }, [teacherName, uid, onLinked]);

  return (
    <div className="flex flex-col items-center px-8 pt-[8vh] text-center">
      <div className="nm grid h-28 w-28 place-items-center rounded-full"><Laptop size={44} className="nm-green" /></div>
      <h2 className="mt-8 text-xl font-semibold">Link your computer</h2>
      <p className="nm-muted mt-2 text-sm">KaTuroDesk → Settings → Phones → Link a phone</p>
      <button type="button" onClick={() => { setError(''); setScanning(true); }} disabled={busy} className="nm-accent nm-press mt-10 w-full max-w-sm rounded-2xl py-4 font-semibold disabled:opacity-60">
        {busy ? 'Linking…' : 'Scan the code'}
      </button>
      {error && <p className="mt-4 text-sm text-red-700">{error}</p>}
      <p className="nm-muted mt-8 flex items-center gap-1.5 text-xs"><ShieldCheck size={14} className="nm-green" /> Same Wi-Fi or hotspot · never the internet</p>
      {scanning && <QrScanner onResult={onCode} onClose={() => setScanning(false)} />}
    </div>
  );
}

/**
 * The KaTuro App 3 (phone) is the bubble-sheet scanner: link to KaTuroDesk, choose a Record Book,
 * scan, review, send. Results wait on the phone and go to KaTuroDesk by themselves on the same Wi-Fi.
 */
export default function PhoneApp() {
  const { user, profile } = useAuth();
  const teacher = teacherInfo(profile, user);
  const firstName = (profile?.firstName || teacher.name || '').split(' ')[0];
  const [link, setLink] = useState(() => loadLink());
  const [online, setOnline] = useState(null); // null = checking, true, false
  const [deskOld, setDeskOld] = useState(false); // KaTuroDesk older than 1.35 (no scanner)
  const [deskNote, setDeskNote] = useState(''); // why KaTuroDesk refused (e.g. another account signed in there)
  const [outboxVersion, setOutboxVersion] = useState(0); // bumped after each try to send: the waiting lists are drawn again
  const [update, setUpdate] = useState(null); // a newer KaTuro App (appUpdate.js)
  // PIN lock: locked when the app opens and after 5 minutes away (appLock.js).
  const [locked, setLocked] = useState(() => hasPin());
  const [settingPin, setSettingPin] = useState(false);
  // hasPin() reads the phone's storage, which React does not watch: a new PIN bumps this.
  const [, setPinChanged] = useState(0);
  const hiddenAt = useRef(0);
  useEffect(() => {
    const onVisible = () => {
      if (document.hidden) { hiddenAt.current = Date.now(); return; }
      if (hasPin() && shouldLock(hiddenAt.current)) setLocked(true);
      hiddenAt.current = 0;
      checkQuietly((u) => setUpdate(u));
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  // What the KaTuro App 2 kept that the scanner no longer uses (chat, schedule, reminders…): once.
  useEffect(() => { migrateScanData(); clearLegacyExtras().catch(() => {}); }, []);
  // App menu and online updates.
  const [menuOpen, setMenuOpen] = useState(false);
  const [appVersion, setAppVersion] = useState('');
  const [updateState, setUpdateState] = useState({});
  const [menuNote, setMenuNote] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => {
    if (!canUpdate()) return undefined;
    let alive = true;
    installedVersion().then((v) => alive && setAppVersion(v.versionName || ''));
    checkQuietly((u) => alive && setUpdate(u));
    return () => { alive = false; };
  }, []);
  const checkNow = async () => {
    setMenuNote('Checking…');
    try {
      const r = await checkForUpdate();
      if (r.update) { setMenuOpen(false); setMenuNote(''); setUpdate(r.update); }
      else setMenuNote(`You have the latest version (v${r.installed.versionName}).`);
    } catch (err) {
      setMenuNote(err.message || 'Could not check for updates. Check the internet connection.');
    }
  };
  const runUpdate = async () => {
    setUpdateState({ busy: true });
    try {
      await installUpdate(update, (progress) => setUpdateState({ busy: true, progress }));
      setUpdateState({ note: 'Follow Android’s screen to finish the update.' });
    } catch (err) {
      setUpdateState({ note: err.message });
    }
  };
  // Found KaTuroDesk again at its new Wi-Fi address (published under this account) once per link.
  const searched = useRef('');

  // The link belongs to the account that made it: no client at all for another account.
  const ownLink = Boolean(link && user?.uid && link.uid === user.uid);
  const client = useMemo(() => (ownLink ? createLinkClient(link, { onLinkChange: (l) => { if (loadLink()?.deviceId === l.deviceId) saveLink(l); } }) : null), [link, ownLink]);
  // An old client is closed once it is replaced or the app closes (a moment later, so React's
  // development double-run of effects does not close the client in use).
  const clientRef = useRef(null);
  const closing = useRef(null);
  useEffect(() => {
    clientRef.current = client;
    if (closing.current?.client === client) clearTimeout(closing.current.timer);
    return () => { if (client) closing.current = { client, timer: setTimeout(() => client.close(), 0) }; };
  }, [client]);

  /**
   * The one way the teacher's data leaves the phone: close the link, let the screens close,
   * then clear (so no answer still on its way writes anything back).
   */
  const wipe = useCallback(async () => {
    clientRef.current?.close();
    setLink(null);
    await new Promise((r) => setTimeout(r, 0));
    await forgetPhoneData();
  }, []);

  // Another account signed in (also after a sign-out the app did not start): the phone starts clean.
  useEffect(() => {
    if (link && user?.uid && link.uid !== user.uid) Promise.resolve().then(wipe);
  }, [link, user?.uid, wipe]);

  // KaTuroDesk on the same Wi-Fi: checked when the app starts, comes back to the front, every 30 s
  // and right after a batch is kept. Then the waiting batches (and what the App 2 left) are sent.
  // Only the link's own addresses on the local network: no relay, no mobile data.
  const tryRef = useRef(() => {});
  useEffect(() => {
    if (!client) return undefined;
    let alive = true;
    const tryNow = async () => {
      if (!alive || document.hidden) return;
      try {
        const hello = await client.hello();
        if (!alive) return;
        const old = deskTooOld(hello);
        setOnline(true);
        setDeskNote('');
        setDeskOld(old);
        if (!old) await sendBatches(client);
        await sendLegacy(client);
        if (alive) setOutboxVersion((v) => v + 1);
      } catch (err) {
        if (!alive) return;
        if (err.code === 'UNREACHABLE' || err.code === 'OTHER_ACCOUNT' || err.code === 'DESK_STARTING') setOnline(false);
        setDeskNote(err.code === 'OTHER_ACCOUNT' ? err.message : '');
        // KaTuroDesk removed this phone: nothing of that teacher's classes stays on it.
        if (err.code === 'NOT_LINKED') wipe();
        // Not reachable at the saved addresses: KaTuroDesk may have a new Wi-Fi address.
        if (err.code === 'UNREACHABLE' && link && searched.current !== `${link.deviceId}|${link.hosts.join()}|${link.port}`) {
          searched.current = `${link.deviceId}|${link.hosts.join()}|${link.port}`;
          publishedDesk(user?.uid, link.deskId).then((published) => {
            const moved = withPublishedAddresses(link, published);
            if (moved && alive && loadLink()?.deviceId === moved.deviceId) { saveLink(moved); setLink(moved); }
          });
        }
      }
    };
    tryRef.current = tryNow;
    tryNow();
    const timer = setInterval(tryNow, 30000);
    document.addEventListener('visibilitychange', tryNow);
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', tryNow); };
  }, [client, link, user?.uid, wipe]);

  /** Unlink or sign out: everything of the teacher's on this phone is cleared (after a warning about unsent work). */
  const clearPhone = async (what) => {
    const { batches, scans, older } = await unsentOnPhone();
    const parts = [batches && `${batches} checked batch(es) not sent yet`, scans && `${scans} test(s) scanned but not sent`, older && `${older} older item(s) not sent`].filter(Boolean);
    const unsent = parts.length ? ` ${parts.join(', ')} will be deleted.` : '';
    if (!window.confirm(`${what} Your Record Books (learner names and answer keys) are removed from this phone.${unsent}`)) return false;
    await wipe();
    return true;
  };
  const unlink = () => clearPhone('Unlink this phone from KaTuroDesk? You can link it again any time.');
  const signOutHere = async () => { if (await clearPhone('Sign out of KaTuro on this phone?')) signOut(auth); };
  // Too many wrong PINs: no question (whoever is guessing must not be able to say No).
  const lockedOut = async () => { await wipe(); signOut(auth); };

  const showUnlock = Boolean(link) && hasPin() && locked;
  const showSetPin = Boolean(link) && !showUnlock && (!hasPin() || settingPin);
  const pinScreen = showUnlock || showSetPin;

  return (
    <div className="kt-phone" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      {/* A linked phone needs a PIN first (learner names live on it), then asks for it when opened.
          While a PIN screen shows, the app underneath is hidden but stays mounted, so a review in
          progress is still there after the PIN (the camera closes). */}
      {showUnlock && <LockScreen mode="unlock" onDone={() => setLocked(false)} onForgot={signOutHere} onLockedOut={lockedOut} />}
      {showSetPin && <LockScreen mode="set" onDone={() => { setSettingPin(false); setLocked(false); setPinChanged((n) => n + 1); }} onCancel={hasPin() ? () => setSettingPin(false) : undefined} />}
      {menuOpen && !pinScreen && (
        <PhoneMenu
          version={appVersion}
          linked={Boolean(link)}
          onClose={() => setMenuOpen(false)}
          onSettings={() => { setMenuOpen(false); setSettingsOpen(true); }}
          onCheckUpdate={checkNow}
          onChangePin={() => { setMenuOpen(false); setSettingPin(true); }}
          onUnlink={() => { setMenuOpen(false); unlink(); }}
          onSignOut={() => { setMenuOpen(false); signOutHere(); }}
        />
      )}
      {menuOpen && menuNote && !pinScreen && <p className="fixed inset-x-6 bottom-6 z-[55] rounded-2xl bg-gray-900/90 px-4 py-3 text-center text-sm text-white" style={{ marginBottom: 'env(safe-area-inset-bottom)' }}>{menuNote}</p>}
      {settingsOpen && !pinScreen && <PhoneSettings onClose={() => setSettingsOpen(false)} />}
      {update && !pinScreen && <UpdateSheet update={update} state={updateState} onUpdate={runUpdate} onClose={() => { setUpdate(null); setUpdateState({}); }} />}
      <div className="kt-col" hidden={pinScreen} inert={pinScreen}>
        <header className="flex items-center justify-between px-5 pb-2 pt-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <AvatarImage photoURL={profile?.photoURL || user?.photoURL} alt="" className="nm-sm h-10 w-10 flex-shrink-0 rounded-full object-cover" />
            <p className="min-w-0 truncate text-lg font-semibold min-[400px]:text-xl">{firstName ? `Hi, ${firstName}` : 'KaTuro'}</p>
            {link && (
              <span
                role="img"
                aria-label={online === false ? `${link.deskName} not reachable` : online ? `Connected to ${link.deskName}` : 'Connecting'}
                className={`h-2.5 w-2.5 flex-shrink-0 rounded-full ${online === false ? 'bg-amber-500' : online ? 'bg-emerald-500' : 'animate-pulse bg-gray-300'}`}
              />
            )}
          </div>
          <button type="button" onClick={() => { setMenuNote(''); setMenuOpen(true); }} aria-label="Menu" className="nm-sm nm-press ml-3 grid h-11 w-11 flex-shrink-0 place-items-center rounded-full"><Menu size={20} /></button>
        </header>

        {!link ? (
          <LinkScreen teacherName={firstName} uid={user?.uid} onLinked={(l) => { setOnline(null); setDeskOld(false); setLink(l); }} />
        ) : (
          <>
            {online === false && (
              <p className="nm-in mx-5 mt-2 rounded-2xl px-4 py-3 text-xs text-amber-800">
                {deskNote || <>Can&apos;t reach {link.deskName}. You can still scan: results wait on this phone and go when it is on the same Wi-Fi as KaTuroDesk.</>}
              </p>
            )}
            {client && (
              <ScanHome
                key={link.deviceId}
                client={client}
                online={online}
                deskOld={deskOld}
                paused={pinScreen}
                outboxVersion={outboxVersion}
                onQueued={() => { setOutboxVersion((v) => v + 1); tryRef.current(); }}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
