import { useEffect, useRef, useState } from 'react';
import { X, Check, ShieldCheck, Settings } from 'lucide-react';
import { useDeskPick } from '../../store/deskStore';
import { PERSONAS } from '../../services/desk/personas';
import { KaTuroAIAvatar } from './DeskAvatar';
import TeacherProfileForm from '../../components/TeacherProfileForm';
import { useDeskUpdate, updateStatusText } from './useDeskUpdate';
import TeacherExamPanel from './TeacherExamPanel';
import DeskNotificationSettings from './DeskNotificationSettings';
import DeskSignatureSettings from './DeskSignatureSettings';
import { PAPER_SIZES } from '../../services/desk/docSpec';
import DeskVoiceSettings from './DeskVoiceSettings';
import DeskOwnKeySettings from './DeskOwnKeySettings';
import DeskPhoneSettings from './DeskPhoneSettings';
import DeskHomeFolderSettings from './DeskHomeFolderSettings';
import DeskBackupSettings from './DeskBackupSettings';
import DeskScreenSettings from './DeskScreenSettings';
import { startDeskTour } from './tour/tourSteps';

const canLinkPhones = typeof window !== 'undefined' && Boolean(window.katuroDeskApi?.linkStatus);
const canBackUp = typeof window !== 'undefined' && Boolean(window.katuroDeskApi?.runBackup);

/** KaTuroDesk Settings: assistant persona (Matt / Luna / Grey / Lola Carmen) and privacy. */
export default function DeskSettingsModal({ open, onClose, user, profile, initialTab = 'assistant' }) {
  const { persona, setPersona, privacyMode, setPrivacyMode, deskTheme, setDeskTheme, defaultPaper, setDefaultPaper } = useDeskPick('persona', 'setPersona', 'privacyMode', 'setPrivacyMode', 'deskTheme', 'setDeskTheme', 'defaultPaper', 'setDefaultPaper');
  const [tab, setTab] = useState(initialTab);
  const { status: update, appVersion, check, install } = useDeskUpdate();
  const busy = update.state === 'checking' || update.state === 'downloading';
  // Hidden tab: 4 quick clicks on the gear in the title. Nothing visible happens before that,
  // and the tab hides itself again whenever Settings closes (the saved key keeps working).
  const [ownKeyTab, setOwnKeyTab] = useState(false);
  const gearClicks = useRef({ n: 0, at: 0 });
  const onGear = () => {
    const now = Date.now();
    const g = gearClicks.current;
    g.n = now - g.at < 1500 ? g.n + 1 : 1;
    g.at = now;
    if (g.n >= 4) {
      g.n = 0;
      setOwnKeyTab(true);
      setTab('ownkey');
    }
  };

  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) {
      setOwnKeyTab(false);
      if (tab === 'ownkey') setTab(initialTab);
    }
  }

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const canZoom = Boolean(typeof window !== 'undefined' && window.katuroDeskApi?.setZoom);

  return (
    <div className="kt-layer z-50 bg-black/40 flex items-center justify-center p-2 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="desk-settings-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-full"
      >
        <div className="px-5 py-3 border-b border-gray-200 flex items-center justify-between bg-[#f6f8f7]">
          <h2 id="desk-settings-title" className="text-sm font-bold text-gray-900 flex items-center gap-2">
            <span onClick={onGear} className="inline-flex" aria-hidden="true"><Settings size={15} className="text-emerald-700" /></span> KaTuroDesk Settings
          </h2>
          <button onClick={onClose} title="Close" className="p-1 rounded hover:bg-gray-200 text-gray-500">
            <X size={16} />
          </button>
        </div>

        <div className="px-3 sm:px-5 pt-3 flex flex-wrap gap-x-1 border-b border-gray-200" role="tablist">
          {[['assistant', 'Assistant'], ['profile', 'My profile'], ['notifications', 'Notifications'], ['documents', 'Documents'], ...(canZoom ? [['screen', 'Screen size']] : []), ['signature', 'E-signature'], ...(canLinkPhones ? [['phones', 'Phones']] : []), ...(canBackUp ? [['backup', 'Backup']] : []), ...(profile?.isAdmin ? [['exam', 'Teacher exam']] : []), ...(ownKeyTab ? [['ownkey', 'AI key']] : [])].map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`px-3 py-2 text-xs font-semibold border-b-2 -mb-px transition ${tab === id ? 'border-emerald-600 text-emerald-800' : 'border-transparent text-gray-500 hover:text-gray-800'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'ownkey' && ownKeyTab ? (
          <div className="p-5 overflow-y-auto"><DeskOwnKeySettings /></div>
        ) : tab === 'exam' && profile?.isAdmin ? (
          <TeacherExamPanel />
        ) : tab === 'notifications' ? (
          <DeskNotificationSettings />
        ) : tab === 'screen' && canZoom ? (
          <DeskScreenSettings />
        ) : tab === 'documents' ? (
          <div className="p-5 space-y-5 overflow-y-auto">
            <DeskHomeFolderSettings />
            <section>
              <h3 className="text-xs font-bold text-gray-800 mb-0.5">Paper for new documents</h3>
              <p className="text-[11px] text-gray-500 mb-3">Used when you do not name a paper size in your request. You can still change the paper of any document in the Canvas (Edit, then Page setup) and when you print.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {Object.entries(PAPER_SIZES).map(([id, p]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDefaultPaper(id)}
                    aria-pressed={defaultPaper === id}
                    className={`text-left rounded-lg border-2 px-3 py-2 text-xs transition ${defaultPaper === id ? 'border-emerald-600 bg-emerald-50/60 font-semibold text-emerald-900' : 'border-gray-200 hover:border-emerald-300 text-gray-700'}`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-gray-500 mt-3">Bubble sheets have their own paper choice. School forms with an official size keep it.</p>
            </section>
          </div>
        ) : tab === 'backup' && canBackUp ? (
          <DeskBackupSettings />
        ) : tab === 'phones' && canLinkPhones ? (
          <DeskPhoneSettings />
        ) : tab === 'signature' ? (
          <DeskSignatureSettings />
        ) : tab === 'profile' ? (
          <div className="p-5 overflow-y-auto">
            <p className="text-[11px] text-gray-500 mb-3">KaTuroDesk uses this for your documents' headers and signatories. Blank fields are left out. Same profile as Settings on katuro.website.</p>
            <TeacherProfileForm uid={user?.uid} profile={profile} user={user} compact />
          </div>
        ) : (
        <div className="p-5 space-y-5 overflow-y-auto">
          <section>
            <h3 className="text-xs font-bold text-gray-800 mb-0.5">Assistant persona</h3>
            <p className="text-[11px] text-gray-500 mb-3">Choose who you want to work with. This changes how the assistant talks in chat; your documents always stay formal DepEd style.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {Object.values(PERSONAS).map((p) => {
                const selected = persona === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => setPersona(p.id)}
                    aria-pressed={selected}
                    className={`relative text-left rounded-xl border-2 p-3 transition ${
                      selected ? 'border-emerald-600 bg-emerald-50/60 shadow-sm' : 'border-gray-200 hover:border-emerald-300 bg-white'
                    }`}
                  >
                    {selected && (
                      <span className="absolute top-2 right-2 w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                        <Check size={12} />
                      </span>
                    )}
                    <div className="flex items-center gap-3 mb-2">
                      <KaTuroAIAvatar persona={p.id} size={64} />
                      <div>
                        <p className="text-sm font-bold text-gray-900">{p.name}</p>
                        <p className="text-[11px] text-emerald-800 font-medium">{p.tagline}</p>
                      </div>
                    </div>
                    <p className="text-[11px] text-gray-700 bg-white border border-gray-200 rounded-lg rounded-tl-none px-2.5 py-1.5 italic">“{p.sample}”</p>
                  </button>
                );
              })}
            </div>
          </section>

          <DeskVoiceSettings />

          <section className="border-t border-gray-100 pt-4">
            <h3 className="text-xs font-bold text-gray-800 mb-0.5">Appearance</h3>
            <p className="text-[11px] text-gray-500 mb-2">Soft, calm surfaces. Dark is easier on the eyes at night; your documents always stay on white paper.</p>
            <div className="flex gap-2" role="radiogroup" aria-label="Appearance">
              {[['light', 'Light'], ['dark', 'Dark']].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={deskTheme === id}
                  aria-pressed={deskTheme === id}
                  onClick={() => setDeskTheme(id)}
                  className={`px-4 py-1.5 rounded-lg border text-xs font-semibold transition ${deskTheme === id ? 'border-emerald-600 text-emerald-800' : 'border-gray-300 text-gray-600 hover:bg-gray-50'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>

          <section className="border-t border-gray-100 pt-4">
            <label className="flex items-start gap-3 cursor-pointer">
              <input type="checkbox" checked={privacyMode} onChange={(e) => setPrivacyMode(e.target.checked)} className="mt-0.5 w-4 h-4 accent-emerald-600" />
              <span>
                <span className="text-xs font-bold text-gray-800 flex items-center gap-1">
                  <ShieldCheck size={13} className="text-emerald-700" /> Protect learner names
                </span>
                <span className="block text-[11px] text-gray-500">
                  The names of the learners in your class records (6. Score Sheets) and in the class lists it reads, and 12-digit LRNs, are replaced with codes (LearnerQX001…) before going to the AI, and restored in your files. A first name or nickname alone, half of a double surname, a learner in none of those lists, photos, scans and voice are sent as they are.
                </span>
              </span>
            </label>
          </section>
        </div>
        )}

        <div className="px-5 py-3 border-t border-gray-200 flex items-center justify-between gap-3 bg-[#f6f8f7]">
          <div className="min-w-0 text-[11px] text-gray-500">
            <span className="font-semibold text-gray-700">KaTuroDesk{appVersion ? ` ${appVersion}` : ''}</span>
            <span className="mx-1">·</span>
            <span>{updateStatusText(update)}</span>
            {update.state === 'ready' ? (
              <button onClick={install} className="ml-2 font-semibold text-emerald-700 hover:underline">Restart now</button>
            ) : update.state !== 'unsupported' && (
              <button onClick={check} disabled={busy} className="ml-2 font-semibold text-emerald-700 hover:underline disabled:opacity-40 disabled:no-underline">Check for updates</button>
            )}
            {update.state !== 'unsupported' && (
              <>
                <span className="mx-1">·</span>
                <button onClick={() => { onClose(); startDeskTour('welcome'); }} className="font-semibold text-emerald-700 hover:underline">Take the tour</button>
                <span className="mx-1">·</span>
                <button onClick={() => { onClose(); startDeskTour('new'); }} className="font-semibold text-emerald-700 hover:underline">What&apos;s new</button>
              </>
            )}
          </div>
          <button onClick={onClose} className="px-4 py-1.5 rounded-lg bg-[#2d6a4f] hover:bg-[#235841] text-white text-xs font-semibold">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
