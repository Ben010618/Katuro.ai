import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  ChevronLeft,
  ChevronRight,
  BadgeCheck,
  FileText,
  Settings,
  CalendarClock,
  CalendarDays,
  GraduationCap,
  ClipboardCheck,
  RefreshCw,
  MessageSquare,
  X,
  Bot,
  LayoutDashboard,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import DeskFolderPanel from './DeskFolderPanel';
import DeskAgentChatPanel from './DeskAgentChatPanel';
import DeskCanvasPanel from './DeskCanvasPanel';
import { BOTH_SIDE_PANELS_MIN_WIDTH, CANVAS_DEFAULT_WIDTH, CHAT_MIN_WIDTH, clampCanvasWidth, loadCanvasWidth, saveCanvasWidth } from './canvasResize';
import { useBarFit, useDeskZoom, useMinWidth, useWindowControlsInset } from './useDeskWindow';
import { useDeskStore, workspaceIdOf } from '../../store/deskStore';
import DeskSettingsModal from './DeskSettingsModal';
import { KaTuroAIAvatar } from './DeskAvatar';
import { getPersona } from '../../services/desk/personas';
import { planStatusText } from '../../services/plans';
import DeskScheduleModal from './DeskScheduleModal';
import ktLogo from '../../assets/KT-Favicon.webp';
import './neumorphism.css';
import { useDeskScheduler } from './deskScheduler';
import { useDeskUpdate } from './useDeskUpdate';
import { usePhoneRequests } from './usePhoneRequests';
import MessagesPanel from '../../features/messages/MessagesPanel';
import { badgeDataUrl } from './unreadBadge';
import DeskCalendarPanel from './calendar/DeskCalendarPanel';
import CalendarAlarms from './calendar/CalendarAlarms';
import TeachingAssistant from './teaching/TeachingAssistant';
import MyClassesModal from './teaching/MyClassesModal';
import TestsModal from './bubble/TestsModal';
import { useRoutineScheduler } from './routines/routineEngine';
import { useRoutineStore, routinesFor } from '../../store/routineStore';
// KaturoBot Automation's Wiring Board (routines and their Builder) loads only when the teacher opens it.
const RoutinesModal = lazy(() => import('./routines/RoutinesModal'));
// The Dashboard (learner logs, the team's week) loads only when the teacher opens it.
const DeskDashboard = lazy(() => import('./agents/DeskDashboard'));
import { setTalkContext } from './talkController';
import { startWakeController } from './wakeController';
import { prepareVoice } from '../../services/desk/voice/piperVoice';
import { calendarPosition, manilaDate } from '../../services/desk/knowledge/schoolCalendar';
import { playMessageTone } from './messageTone';
import { useChats, useChatNotifications } from '../../features/messages/chatStore';
import { flattenFileTree, findEntryByPath, readFileBytes, writeFileToDirectory, openInDefaultApp } from '../../services/localFileSystem';
import ConnectPhoneButton from './ConnectPhoneButton';
import DeskTourHost from './tour/DeskTour';
import DeskTeamIntro from './agents/DeskTeamIntro';
import { startIntroDue, startIntroDone } from './agents/teamIntroState';

const deskApi = typeof window !== 'undefined' ? window.katuroDeskApi : undefined;
// In the desktop app the Windows title bar is hidden: the top bar is the drag area and
// leaves room on the right for the minimize / maximize / close buttons.
const IN_DESKTOP_WINDOW = Boolean(deskApi?.isElectron);
const WINDOW_CONTROLS_PX = deskApi?.platform === 'darwin' ? 0 : 146;
const TITLE_BAR_PX = 40; // the top bar (h-10) = the window's title bar overlay height (electron/main.cjs)

// Message notifications (Settings > Notifications can turn them off). `target` tells
// KaTuroDesk what to open when the notification is clicked: { cid } or { invites }.
function deskNotify(title, body, target) {
  const desk = typeof window !== 'undefined' ? window.katuroDeskApi : undefined;
  const { notifyMessages, messageSound } = useDeskStore.getState();
  if (!desk?.notify || !notifyMessages) return;
  desk.notify(title, String(body || '').slice(0, 140), target || null).catch(() => {});
  // KaTuroDesk's own tone (the Windows notification itself stays silent).
  if (messageSound) playMessageTone();
}

export default function KaTuroDeskPage() {
  const { user, profile, photoURL, plan } = useAuth();
  const { workspace, activeArtifact, persona, startFolderIndex, restoreLastWorkspace, scheduledTasks, isGenerating, deskTheme, notifyMessages, taskbarBadge } = useDeskStore();
  const { status: update, install: installUpdate } = useDeskUpdate();
  usePhoneRequests({ user, profile });

  useEffect(() => {
    // Desktop: reopen the folder from last session so teachers don't re-pick it every day
    // (and so scheduled tasks find their folder after a background start).
    if (IN_DESKTOP_WINDOW && useDeskStore.getState().workspace?.isVirtual) restoreLastWorkspace();
    // Index the folder that is open when the desk mounts (later folders index on open/refresh).
    else startFolderIndex();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    // Full-screen layers (.kt-layer) start below the title bar strip of the desktop window.
    if (!IN_DESKTOP_WINDOW) return undefined;
    const root = document.documentElement;
    root.style.setProperty('--kt-titlebar', `${TITLE_BAR_PX}px`);
    return () => root.style.removeProperty('--kt-titlebar');
  }, []);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState('assistant');
  const [showMessages, setShowMessages] = useState(false);
  const [openChatId, setOpenChatId] = useState(null);
  const [messagesRequest, setMessagesRequest] = useState(null); // what a clicked notification asks to open
  // null = closed; {} = open on the list; { prompt, attachedPaths } = open on a new task
  const [schedule, setSchedule] = useState(null);
  const [showCalendar, setShowCalendar] = useState(false);
  const [showClasses, setShowClasses] = useState(false);
  const [showTests, setShowTests] = useState(false);
  // KaturoBot Automation's Wiring Board: null = closed, else the list tab it opens on.
  const [board, setBoard] = useState(null);
  // A chat chain to save as a routine: the Wiring Board opens with it drawn in the Builder.
  const [boardDraft, setBoardDraft] = useState(null);
  const [showDashboard, setShowDashboard] = useState(false);
  // KaturoBot Automation: the robot team screen comes first (also as KaTuroDesk starts, unless
  // turned off; the tour waits for it), and its button opens the Wiring Board.
  const [showTeam, setShowTeam] = useState(startIntroDue);
  const [teamSeen, setTeamSeen] = useState(() => !startIntroDue());
  const closeTeam = () => {
    startIntroDone();
    setShowTeam(false);
    setTeamSeen(true);
  };
  // The first-run tour waits until the Wiring Board opened from the team screen closes too.
  const openBoard = (tab = 'mine') => { startIntroDone(); setShowTeam(false); setBoardDraft(null); setBoard(tab); };
  const openChain = (routine) => { startIntroDone(); setShowTeam(false); setBoardDraft(routine); setBoard(`chain-${routine.id}`); };
  const closeBoard = () => { setBoard(null); setBoardDraft(null); setTeamSeen(true); };
  const backToTeam = () => { setBoard(null); setBoardDraft(null); setShowTeam(true); };
  const schoolPos = calendarPosition(manilaDate());
  const calendarLabel = schoolPos
    ? (schoolPos.term ? `Term ${schoolPos.term} · ${{ opening: 'Opening Block', instructional: 'Instructional', endOfTerm: 'End-of-Term' }[schoolPos.block]}` : { betweenTerms: 'Between terms', eosyBreak: 'EOSY break' }[schoolPos.block])
    : 'Calendar';

  // What the teacher chose; a narrow window shows the chat with one side panel at a time
  // (the one opened last), so nothing gets squeezed or cut off.
  const [leftWanted, setLeftWanted] = useState(true);
  const [rightWanted, setRightWanted] = useState(true);
  const [lastSide, setLastSide] = useState('right');
  const roomForBoth = useMinWidth(BOTH_SIDE_PANELS_MIN_WIDTH);
  const showLeftPanel = leftWanted && (roomForBoth || !rightWanted || lastSide === 'left');
  const showRightPanel = rightWanted && (roomForBoth || !showLeftPanel);
  // Closing the one side panel a narrow window shows gives the chat the room (the other stays closed).
  const setShowLeftPanel = useCallback((open) => {
    setLeftWanted(open);
    if (open) setLastSide('left');
    else if (!roomForBoth) setRightWanted(false);
  }, [roomForBoth]);
  const setShowRightPanel = useCallback((open) => {
    setRightWanted(open);
    if (open) setLastSide('right');
    else if (!roomForBoth) setLeftWanted(false);
  }, [roomForBoth]);
  // Narrow-window tab (below 768 px): 'folder' | 'chat' | 'canvas'
  const [activeMobileTab, setActiveMobileTab] = useState('chat');
  // Something opened a document: show the canvas (in a very narrow window, its tab).
  const openCanvas = useCallback(() => { setShowRightPanel(true); setActiveMobileTab('canvas'); }, [setShowRightPanel]);
  const zoom = useDeskZoom();
  const windowControlsPx = useWindowControlsInset(WINDOW_CONTROLS_PX, zoom);
  // A short top bar first drops the plan badge and the phone button's words, then all labels.
  const topBarRef = useRef(null);
  const barFit = useBarFit(topBarRef);
  const snugBar = barFit >= 1;
  const compactBar = barFit >= 2;
  const navLabel = `text-[11px] font-semibold ${compactBar ? 'hidden' : 'hidden sm:inline'}`;

  // Document Canvas width: drag the divider (like a VS Code split); remembered on this PC.
  const workspaceRef = useRef(null);
  const chatPanelRef = useRef(null);
  const [canvasWidth, setCanvasWidth] = useState(loadCanvasWidth);
  const [canvasMax, setCanvasMax] = useState(Infinity);
  const [resizing, setResizing] = useState(false);
  const measureCanvasMax = useCallback(() => {
    const ws = workspaceRef.current;
    const chat = chatPanelRef.current;
    if (!ws || !chat || !chat.offsetWidth) return Infinity;
    // Room right of the chat's left edge, minus the chat's minimum and the 16px divider strip.
    const max = ws.clientWidth - chat.offsetLeft - CHAT_MIN_WIDTH - 16;
    setCanvasMax(max);
    return max;
  }, []);
  useEffect(() => {
    const ws = workspaceRef.current;
    if (!ws || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => measureCanvasMax());
    ro.observe(ws);
    return () => ro.disconnect();
  }, [measureCanvasMax, showLeftPanel, showRightPanel]);
  const shownCanvasWidth = clampCanvasWidth(canvasWidth, canvasMax);

  const startCanvasResize = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const ws = workspaceRef.current;
    if (!ws) return;
    const max = measureCanvasMax();
    const right = ws.getBoundingClientRect().right;
    let last = shownCanvasWidth;
    setResizing(true);
    const move = (ev) => {
      last = clampCanvasWidth(right - ev.clientX - 8, max);
      setCanvasWidth(last);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setResizing(false);
      saveCanvasWidth(last);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const nudgeCanvas = (e) => {
    const step = e.shiftKey ? 64 : 16;
    let next = null;
    if (e.key === 'ArrowLeft') next = shownCanvasWidth + step;
    else if (e.key === 'ArrowRight') next = shownCanvasWidth - step;
    else if (e.key === 'Home') next = CANVAS_DEFAULT_WIDTH;
    if (next === null) return;
    e.preventDefault();
    next = clampCanvasWidth(next, measureCanvasMax());
    setCanvasWidth(next);
    saveCanvasWidth(next);
  };
  const resetCanvasWidth = () => {
    const next = clampCanvasWidth(CANVAS_DEFAULT_WIDTH, measureCanvasMax());
    setCanvasWidth(next);
    saveCanvasWidth(next);
  };

  useDeskScheduler({ user, profile, onOpenCanvas: openCanvas });
  // Routines (Routine Builder): start when their When card fires, while KaTuroDesk is open.
  useRoutineScheduler({ user, profile });
  // Talking with the persona (chat, bubble, Ctrl+Space) answers as the signed-in teacher.
  useEffect(() => { setTalkContext({ user, profile, onOpenCanvas: openCanvas }); }, [user, profile, openCanvas]);
  // "Hello Matt": listens for the wake phrase when the teacher turned it on (desktop app only).
  useEffect(() => startWakeController(), []);
  // The persona's voice on this computer (Piper) is downloaded once and loaded ahead, only for
  // teachers who turned on the wake phrase (the only time the persona speaks by itself).
  const usesVoice = useDeskStore((s) => Boolean(s.speechSettings?.wake));
  useEffect(() => { if (usesVoice) prepareVoice(persona); }, [persona, usesVoice]);

  // Messages ↔ classroom folder (desktop app with a real folder open): send files from
  // the folder; "Open" / "Save to my folder" put received files in "KaTuro Messages/".
  const folderHandle = workspace?.handle?.kind === 'electron' ? workspace.handle : null;
  const deskFiles = useMemo(() => (folderHandle ? {
    list: () => flattenFileTree(useDeskStore.getState().workspace?.files || []),
    read: async (path) => {
      const ws = useDeskStore.getState().workspace;
      const bytes = await readFileBytes(ws.handle, findEntryByPath(ws.files || [], path) || path);
      return { name: path.split('/').pop(), bytes };
    },
    save: async (name, bytes) => {
      const res = await writeFileToDirectory(folderHandle, `KaTuro Messages/${name}`, bytes, 'application/octet-stream', { overwrite: false });
      useDeskStore.getState().refreshFiles();
      return res.path;
    },
    open: (path) => openInDefaultApp(folderHandle, path),
  } : null), [folderHandle]);

  // Messages: unread badge + Windows notification for new messages.
  const chatState = useChats(user?.uid);
  useChatNotifications({
    uid: user?.uid,
    chats: chatState.chats,
    invites: chatState.invites,
    invitesReady: chatState.invitesReady,
    teamInvites: chatState.teamInvites,
    teamInvitesReady: chatState.teamInvitesReady,
    ready: chatState.ready,
    openCid: openChatId,
    panelOpen: showMessages,
    notify: deskNotify,
  });

  // A click on a message notification opens Messages at that chat (or the invites).
  useEffect(() => window.katuroDeskApi?.onNotificationClick?.((target) => {
    setShowMessages(true);
    setMessagesRequest({ ...(target || {}), at: Date.now() });
  }), []);

  // Unread chats + invites as a number on the taskbar button (and the tray tooltip).
  const badgeCount = taskbarBadge && notifyMessages ? chatState.badgeCount : 0;
  useEffect(() => {
    window.katuroDeskApi?.setUnreadBadge?.(badgeCount, badgeDataUrl(badgeCount))?.catch?.(() => {});
  }, [badgeCount]);
  const activeTasks = scheduledTasks.filter((t) => t.enabled).length;
  // Only the count is read, so a routine's progress does not re-draw the whole Desk.
  const wsKey = workspaceIdOf(workspace);
  const routinesWaiting = useRoutineStore((s) => {
    const ids = new Set(routinesFor(s.routines, wsKey).map((r) => r.id));
    return s.runs.filter((r) => r.status === 'waiting' && ids.has(r.routineId)).length;
  });

  // The desktop window's own title-bar buttons match the theme.
  useEffect(() => {
    window.katuroDeskApi?.setTitleBarColors?.(deskTheme === 'dark'
      ? { color: '#1f2824', symbolColor: '#c0cec6' }
      : { color: '#e4ebe6', symbolColor: '#3f5046' })?.catch?.(() => {});
  }, [deskTheme]);

  return (
    <div className="kt-neu flex flex-col h-screen w-full overflow-hidden bg-gray-100 font-sans" data-neu={deskTheme}>
      <DeskSettingsModal key={settingsTab} initialTab={settingsTab} open={showSettings} onClose={() => setShowSettings(false)} user={user} profile={profile} />
      {showMessages && (
        <div className="kt-layer z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setShowMessages(false)}>
          <div className="w-full max-w-5xl relative h-full max-h-[900px]" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Messages">
            <button
              onClick={() => setShowMessages(false)}
              title="Close Messages"
              className="absolute -top-3 -right-3 z-10 w-7 h-7 rounded-full bg-white border border-gray-300 shadow flex items-center justify-center text-gray-600 hover:text-gray-900"
            >
              <X size={14} />
            </button>
            <MessagesPanel
              user={user}
              deskFiles={deskFiles}
              onOpenChatChange={setOpenChatId}
              openRequest={messagesRequest}
            />
          </div>
        </div>
      )}
      {showCalendar && <DeskCalendarPanel onClose={() => setShowCalendar(false)} />}
      <CalendarAlarms />
      {showTeam && <DeskTeamIntro user={user} profile={profile} onClose={closeTeam} onOpenBoard={openBoard} waiting={routinesWaiting} />}
      {teamSeen && <DeskTourHost />}
      <TeachingAssistant user={user} profile={profile} onOpenClasses={() => setShowClasses(true)} />
      <MyClassesModal open={showClasses} onClose={() => setShowClasses(false)} />
      <TestsModal open={showTests} onClose={() => setShowTests(false)} onOpenCanvas={openCanvas} />
      {showDashboard && (
        <Suspense fallback={null}>
          <DeskDashboard
            onClose={() => setShowDashboard(false)}
            onOpenRoutines={() => openBoard('inbox')}
            onOpenCalendar={() => setShowCalendar(true)}
            onOpenCanvas={openCanvas}
            routinesWaiting={routinesWaiting}
          />
        </Suspense>
      )}
      {board && (
        <Suspense fallback={null}>
          <RoutinesModal key={board} open initialTab={boardDraft ? 'mine' : board} initialDraft={boardDraft} onClose={closeBoard} onBack={backToTeam} user={user} profile={profile} />
        </Suspense>
      )}
      {schedule && (
        <DeskScheduleModal
          prefill={schedule.prompt !== undefined ? schedule : null}
          onClose={() => setSchedule(null)}
          user={user}
          profile={profile}
          onOpenCanvas={openCanvas}
        />
      )}
      {/* Top Studio Bar (also the window's title bar in the desktop app) */}
      <div
        ref={topBarRef}
        className={`neu-topbar neu-zone h-10 bg-[#16211a] text-white px-3 flex items-center justify-between border-b border-[#2d3e33] flex-shrink-0 select-none ${IN_DESKTOP_WINDOW ? 'desk-titlebar' : ''}`}
        style={IN_DESKTOP_WINDOW ? { paddingRight: windowControlsPx } : undefined}
      >
        <div className={`flex items-center gap-2 ${compactBar ? 'min-w-0 overflow-hidden' : 'flex-shrink-0'}`}>
          {/* Toggle Left Panel */}
          <button
            onClick={() => setShowLeftPanel(!showLeftPanel)}
            title={showLeftPanel ? 'Collapse Folder Tree (give room to chat)' : 'Expand Folder Tree'}
            className="hidden md:flex p-1.5 hover:bg-[#25352a] text-[#a4baa9] hover:text-white rounded transition"
          >
            {showLeftPanel ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
          </button>

          <div className="flex min-w-0 items-center gap-2 text-xs font-semibold">
            <span className="text-emerald-400 font-bold flex flex-shrink-0 items-center gap-1.5">
              <img src={ktLogo} alt={compactBar ? 'KaTuroDesk' : ''} className="w-4 h-4 object-contain" draggable={false} />{compactBar ? null : ' KaTuroDesk'}
            </span>
            {compactBar ? null : <span className="text-gray-500">/</span>}
            <span className={`text-gray-300 truncate min-w-0 ${snugBar ? 'max-w-[140px]' : 'max-w-[200px]'}`} title={workspace?.name}>
              {workspace?.name || 'Classroom Folder'}
            </span>
          </div>
        </div>

        {/* Right side controls */}
        <div className={`flex flex-shrink-0 items-center ${snugBar ? 'gap-1' : 'gap-2'}`}>
          <ConnectPhoneButton compact={snugBar} onOpen={() => { setSettingsTab('phones'); setShowSettings(true); }} />
          {update.state === 'ready' && (
            <button
              onClick={installUpdate}
              disabled={isGenerating}
              title={isGenerating ? 'Wait for the current request to finish, then restart.' : `Install KaTuroDesk ${update.version} now. Your files and settings stay.`}
              className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold transition disabled:opacity-50"
            >
              <RefreshCw size={12} />{compactBar ? null : ' Restart to update'}
            </button>
          )}
          {update.state === 'downloading' && (
            <span className="text-[11px] text-[#a4baa9] hidden lg:inline" title={`Downloading KaTuroDesk ${update.version || ''}`}>
              Updating… {update.percent || 0}%
            </span>
          )}
          <span
            className={`${snugBar ? 'hidden' : 'flex'} items-center gap-1 px-2 py-0.5 rounded-md text-xs border ${plan.plan === 'subscription' ? 'bg-[#243429] text-amber-300 border-amber-500/30' : 'bg-[#1f2b23] text-emerald-200 border-[#2d3e33]'}`}
            title={planStatusText(plan)}
          >
            {plan.plan === 'subscription' && <BadgeCheck size={12} />}
            <span className="font-semibold">{plan.label}</span>
          </span>

          <button
            onClick={() => setShowCalendar((v) => !v)}
            title="School calendar: DepEd activities, where we are in the school year, and your schedules and alarms"
            aria-expanded={showCalendar}
            className="flex items-center gap-1.5 px-2 py-0.5 rounded-md hover:bg-[#25352a] text-[#a4baa9] hover:text-white border border-transparent hover:border-[#2d3e33] transition"
          >
            <CalendarDays size={14} />
            <span className={navLabel}>{calendarLabel}</span>
          </button>

          <button
            data-tour="dashboard"
            onClick={() => setShowDashboard(true)}
            title="Dashboard: each class's skills and who needs help, what is waiting for you, and what your team did this week"
            className="flex items-center gap-1.5 px-2 py-0.5 rounded-md hover:bg-[#25352a] text-[#a4baa9] hover:text-white border border-transparent hover:border-[#2d3e33] transition"
          >
            <LayoutDashboard size={14} />
            <span className={navLabel}>Dashboard</span>
          </button>

          <button
            data-tour="team"
            onClick={() => setShowTeam(true)}
            title="KaturoBot Automation: your seven robots and their rules, and the Wiring Board where you wire robots and triggers into routines (asking you first before a record changes)"
            className="flex items-center gap-1.5 px-2 py-0.5 rounded-md hover:bg-[#25352a] text-[#a4baa9] hover:text-white border border-transparent hover:border-[#2d3e33] transition"
          >
            <Bot size={14} />
            <span className={navLabel}>KaturoBot Automation</span>
            {routinesWaiting > 0 && <span className="min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center" title="Waiting for your OK">{routinesWaiting}</span>}
          </button>

          <button
            data-tour="classes"
            onClick={() => setShowClasses(true)}
            title="My classes: your class schedule, lessons prepared ahead, and reminders before each class"
            className="flex items-center gap-1.5 px-2 py-0.5 rounded-md hover:bg-[#25352a] text-[#a4baa9] hover:text-white border border-transparent hover:border-[#2d3e33] transition"
          >
            <GraduationCap size={14} />
            <span className={navLabel}>My classes</span>
          </button>

          <button
            data-tour="tests"
            onClick={() => setShowTests(true)}
            title="Tests: make a test with bubble sheets for a class, print, then check and record the scores"
            className="flex items-center gap-1.5 px-2 py-0.5 rounded-md hover:bg-[#25352a] text-[#a4baa9] hover:text-white border border-transparent hover:border-[#2d3e33] transition"
          >
            <ClipboardCheck size={14} />
            <span className={navLabel}>Tests</span>
          </button>


          <button
            onClick={() => setSchedule({})}
            title="Scheduled tasks"
            className="flex items-center gap-1.5 px-2 py-0.5 rounded-md hover:bg-[#25352a] text-[#a4baa9] hover:text-white border border-transparent hover:border-[#2d3e33] transition"
          >
            <CalendarClock size={14} />
            <span className={navLabel}>Scheduled</span>
            {activeTasks > 0 && <span className="min-w-[16px] h-4 px-1 rounded-full bg-emerald-700 text-white text-[10px] font-bold flex items-center justify-center">{activeTasks}</span>}
          </button>

          <button
            data-tour="messages"
            onClick={() => setShowMessages(true)}
            title="Messages: find teachers by @username and chat with your contacts"
            className="flex items-center gap-1.5 px-2 py-0.5 rounded-md hover:bg-[#25352a] text-[#a4baa9] hover:text-white border border-transparent hover:border-[#2d3e33] transition"
          >
            <MessageSquare size={14} />
            <span className={navLabel}>Messages</span>
            {chatState.badgeCount > 0 && <span title={chatState.inviteCount ? `${chatState.inviteCount} invite(s) to answer` : undefined} className="min-w-[16px] h-4 px-1 rounded-full bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center">{chatState.badgeCount > 99 ? '99+' : chatState.badgeCount}</span>}
          </button>

          <button
            data-tour="settings"
            onClick={() => { setSettingsTab('assistant'); setShowSettings(true); }}
            title="Settings: choose your assistant (Matt, Luna, Grey or Lola Carmen)"
            className="flex items-center gap-1.5 pl-0.5 pr-2 py-0.5 rounded-md hover:bg-[#25352a] text-[#a4baa9] hover:text-white border border-transparent hover:border-[#2d3e33] transition"
          >
            <KaTuroAIAvatar persona={persona} size={22} />
            <span className={navLabel}>{getPersona(persona).name}</span>
            <Settings size={14} />
          </button>

          {/* Toggle Right Panel */}
          <button
            onClick={() => setShowRightPanel(!showRightPanel)}
            title={showRightPanel ? 'Collapse Document Canvas' : 'Expand Document Canvas'}
            className="hidden md:flex p-1.5 hover:bg-[#25352a] text-[#a4baa9] hover:text-white rounded transition"
          >
            {showRightPanel ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
          </button>
        </div>
      </div>

        {/* Narrow window: one panel at a time, chosen here (own row, so it never sits under the window buttons) */}
        <div className="flex md:hidden justify-center border-b border-[#2d3e33] bg-[#16211a] px-2 py-1 flex-shrink-0">
          <div className="flex items-center bg-[#213026] p-0.5 rounded-lg border border-[#2b3d31]">
            <button
              onClick={() => setActiveMobileTab('folder')}
              className={`px-2.5 py-0.5 text-[11px] rounded font-medium ${
                activeMobileTab === 'folder' ? 'bg-emerald-700 text-white' : 'text-gray-400'
              }`}
            >
              Folder
            </button>
            <button
              onClick={() => setActiveMobileTab('chat')}
              className={`px-2.5 py-0.5 text-[11px] rounded font-medium ${
                activeMobileTab === 'chat' ? 'bg-emerald-700 text-white' : 'text-gray-400'
              }`}
            >
              Assistant
            </button>
            <button
              onClick={() => setActiveMobileTab('canvas')}
              className={`px-2.5 py-0.5 text-[11px] rounded font-medium ${
                activeMobileTab === 'canvas' ? 'bg-emerald-700 text-white' : 'text-gray-400'
              }`}
            >
              Canvas
            </button>
          </div>
      </div>

      {/* 3-Panel Main Workspace */}
      <div ref={workspaceRef} className={`flex-1 flex overflow-hidden relative${resizing ? ' select-none cursor-col-resize' : ''}`}>
        {/* While dragging the divider, this layer keeps the mouse away from the preview iframe. */}
        {resizing && <div className="absolute inset-0 z-30 cursor-col-resize" />}
        {/* Desktop Left Panel (Folder / File Tree) */}
        {showLeftPanel && (
          <div data-tour="folder" className="hidden md:flex h-full flex-shrink-0 relative transition-all duration-200">
            <DeskFolderPanel
              user={user}
              profile={profile}
              plan={plan}
              onCollapse={() => setShowLeftPanel(false)}
              onOpenBackup={() => { setSettingsTab('backup'); setShowSettings(true); }}
            />
          </div>
        )}

        {/* Divider Toggle Button: Left to Center */}
        <div className="hidden md:flex items-center relative z-20">
          <button
            onClick={() => setShowLeftPanel(!showLeftPanel)}
            title={showLeftPanel ? 'Collapse Folder Tree (◄)' : 'Expand Folder Tree (►)'}
            className="w-4 h-10 -ml-2 rounded-r-md bg-[#223328] hover:bg-[#2d4436] text-[#b3c9bc] hover:text-white border border-[#2d4234] border-l-0 shadow-sm flex items-center justify-center transition"
          >
            {showLeftPanel ? <ChevronLeft size={12} /> : <ChevronRight size={12} />}
          </button>
        </div>

        {/* Desktop Center Panel (Agent Conversation Stream - Wide & Expansive Hero) */}
        <div ref={chatPanelRef} data-tour="chat" className="hidden md:flex flex-1 h-full min-w-0">
          <DeskAgentChatPanel
            user={user}
            profile={profile}
            photoURL={photoURL}
            plan={plan}
            onOpenCanvas={openCanvas}
            onSchedule={(draft) => setSchedule(draft)}
            onSaveChain={openChain}
            onToggleLeftPanel={() => setShowLeftPanel(!showLeftPanel)}
            showLeftPanel={showLeftPanel}
          />
        </div>

        {/* Divider: drag to resize the canvas (double-click resets); the button collapses it. */}
        <div className="hidden md:flex items-center relative z-20">
          {showRightPanel && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize Document Canvas"
              aria-valuenow={shownCanvasWidth}
              tabIndex={0}
              title="Drag to resize. Double-click to reset."
              onPointerDown={startCanvasResize}
              onDoubleClick={resetCanvasWidth}
              onKeyDown={nudgeCanvas}
              className={`group absolute inset-y-0 -left-1 w-3 cursor-col-resize flex justify-center outline-none`}
            >
              <span className={`h-full w-[3px] rounded transition-colors ${resizing ? 'bg-emerald-500' : 'bg-transparent group-hover:bg-emerald-400/70 group-focus-visible:bg-emerald-400/70'}`} />
            </div>
          )}
          <button
            onClick={() => setShowRightPanel(!showRightPanel)}
            title={showRightPanel ? 'Collapse Document Canvas (►)' : 'Expand Document Canvas (◄)'}
            className="w-4 h-10 -mr-2 rounded-l-md bg-white hover:bg-gray-100 text-gray-500 hover:text-gray-900 border border-gray-300 border-r-0 shadow-sm flex items-center justify-center transition"
          >
            {showRightPanel ? <ChevronRight size={12} /> : <ChevronLeft size={12} />}
          </button>
        </div>

        {/* Desktop Right Panel (Live DepEd Canvas) */}
        {showRightPanel ? (
          <div data-tour="canvas" className="hidden md:flex h-full flex-shrink-0">
            <DeskCanvasPanel width={shownCanvasWidth} onCollapse={() => setShowRightPanel(false)} />
          </div>
        ) : (
          /* Slim Minimized Ribbon when Canvas is Collapsed */
          <div
            data-tour="canvas"
            onClick={() => setShowRightPanel(true)}
            title="Click to expand Document Canvas"
            className="hidden md:flex w-9 h-full bg-[#f1f5f3] hover:bg-[#e4ede7] border-l border-gray-300 flex-col items-center py-4 cursor-pointer select-none transition group"
          >
            <div className="p-1 rounded bg-white shadow-2xs text-emerald-700 group-hover:scale-110 transition mb-3">
              <FileText size={15} />
            </div>
            <span
              className="text-[10px] font-bold tracking-wider uppercase text-gray-500 group-hover:text-emerald-800 transition"
              style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
            >
              {activeArtifact?.title ? activeArtifact.title.slice(0, 24) : 'Live Canvas'}
            </span>
          </div>
        )}

        {/* Mobile Viewport: Single active panel tab */}
        <div className="flex md:hidden w-full h-full">
          {activeMobileTab === 'folder' && (
            <div className="w-full h-full">
              <DeskFolderPanel
                user={user}
                profile={profile}
                plan={plan}
                onOpenBackup={() => { setSettingsTab('backup'); setShowSettings(true); }}
              />
            </div>
          )}
          {activeMobileTab === 'chat' && (
            <div className="w-full h-full">
              <DeskAgentChatPanel
                user={user}
                profile={profile}
                photoURL={photoURL}
                plan={plan}
                onOpenCanvas={openCanvas}
                onSchedule={(draft) => setSchedule(draft)}
                onSaveChain={openChain}
              />
            </div>
          )}
          {activeMobileTab === 'canvas' && (
            <div className="w-full h-full">
              <DeskCanvasPanel />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
