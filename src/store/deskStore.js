import { create } from 'zustand';
import { remapPaths, isUnderPath, movedPaths } from '../services/desk/remapPaths';
import { movedPathOf } from '../services/desk/folderMoves';
import { persist } from 'zustand/middleware';
import { useShallow } from 'zustand/react/shallow';
import { quietStorage } from './quietStorage';
import {
  createVirtualWorkspace,
  readDirectoryRecursively,
  reopenLastDirectory,
  writeFileToDirectory,
  backupFile,
  fileExists,
  readFileBytes,
  findEntryByPath,
  saveWorkingCopy,
  sha256Hex,
} from '../services/localFileSystem';

import { createFileIndex } from '../services/desk/index/fileIndex';
import { activityFromSteps, withActivity } from '../services/desk/agents/dashboard';
import { NOTES_MAX } from '../services/desk/agents/agentRules';
import { setDefaultPaper as applyDefaultPaper, PAPER_SIZES } from '../services/desk/docSpec';

/** The saved default paper, applied to the document engine as the store loads. */
function applyPersistedPaper(paper) {
  const p = PAPER_SIZES[paper] ? paper : 'long';
  applyDefaultPaper(p);
  return p;
}
import { createTask, updateTask, recoverInterrupted } from '../services/desk/schedule/schedule';
import { DEFAULT_SETTINGS as DEFAULT_TEACHING_SETTINGS, MAX_CLASSES, pruneFired } from '../services/desk/teaching/teachingDay';

export const IMPORTS_ROOT = 'KaTuro Imports';
/** The KaTuro folder's layout the saved settings follow: 2 = the numbered folders 1 to 7 (1.35). */
export const FOLDERS_LAYOUT = 2;

// One background index per app window: reads every file once and caches it on this PC,
// so the agent never re-parses unchanged files and the planner sees what each file is.
export const folderIndex = createFileIndex();

export function workspaceIdOf(ws) {
  if (!ws) return '';
  return ws.rootPath || (ws.isVirtual ? `virtual:${ws.name}` : `fsa:${ws.name}`);
}

const INITIAL_WELCOME_MESSAGE = {
  id: 'msg-welcome',
  role: 'assistant',
  agentId: 'katuro_assistant',
  content:
    'Kumusta Teacher! I am your KaTuro Teaching Assistant.\n\nOpen your classroom folder on the left, then ask me to read, analyze, or create documents. I work with Word, Excel, PowerPoint, PDF, and photos of your papers. I can run an item analysis, make remedial slips, encode scores into your e-Class Record, check attendance, write DLLs and lesson plans, make slides, merge PDFs, and more. Tip: tick files in the explorer or drop files here to attach them.',
  timestamp: Date.now(),
  steps: [],
};

function localDateStamp(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const useDeskStore = create(
  persist(
    (set, get) => ({
      // Current Directory / Workspace
      workspace: createVirtualWorkspace('Sample DepEd Classroom Folder'),
      activeFile: null,
      activeAgentId: 'dll', // legacy, unused by the planner agent

      // Files ticked in the explorer / dropped into chat — the agent treats them as "these files"
      attachedPaths: [],

      // Learner-name masking before text goes to the AI (RA 10173)
      privacyMode: true,

      // Assistant personality chosen in Settings: 'matt' | 'luna' | 'grey' | 'carmen'
      persona: 'matt',

      // KaTuroDesk look (neumorphic): 'light' | 'dark'
      deskTheme: 'light',
      // Paper for new documents when the request does not name one (Settings > Documents).
      defaultPaper: 'long',
      // The persona's voice: natural voice (5 minutes a day, then this computer's voice),
      // chat replies read aloud, volume. Bubble reminders have their own switch (My classes).
      speechSettings: { natural: true, replies: false, volume: 0.9, wake: false, wakeCustom: [], localVoices: {} },

      // Messages: Windows notifications and the unread number on the taskbar button.
      notifyMessages: true,
      taskbarBadge: true,
      messageSound: true,

      // Calendar (top bar → Calendar): the teacher's own schedules, notes and alarms.
      calendarEvents: [],
      // What the agents did (Dashboard): { at, tool, ok } only, no file or learner names.
      agentActivity: [],

      // The teacher's e-signature (PNG data URL). Saved only on this computer, never uploaded.
      eSignature: null,

      // Teaching assistant (My classes): the class schedule, each class's lesson sequence,
      // days without classes / lessons to repeat, settings, prepared lessons and shown reminders.
      myClasses: [],
      lessonSequences: {},
      // Where a class is in its guide, when the teacher set it (teaching/weekPlans.js): { [classId]: { for, anchors, strand, follow, picks } }.
      classPace: {},
      teachingLog: { noClass: [], noClassFor: {}, repeat: {} },
      teachingSettings: { ...DEFAULT_TEACHING_SETTINGS },
      preparedLessons: {},
      // The week's lesson plans being made now (assistantEngine.js; never saved: after a restart nothing starts by itself):
      // null | { total, done, failed, now: key | '', queued: [key], paused: why, finished }.
      weekRun: null,
      // Each robot's rules (KaturoBot Automation → click a robot): { [agentId]: { values, byClass, saved } }.
      agentRules: {},
      assistantFired: {},
      // The KaTuro folder's layout the saved paths follow (0: older than 1.35, see moveSavedPaths).
      foldersLayout: 0,

      // Conversation Stream
      messages: [INITIAL_WELCOME_MESSAGE],
      isGenerating: false,

      // Background folder indexing progress: { running, done, total, failed }
      indexStatus: { running: false, done: 0, total: 0, failed: 0 },

      // Scheduled tasks (saved on this PC): see services/desk/schedule/schedule.js
      scheduledTasks: [],

      // Outputs produced this session + what the Canvas shows
      artifacts: [],
      activeArtifact: null, // an output artifact, or { type: 'preview', path, title } for a workspace file

      // Actions
      setWorkspace: (ws) => {
        set({ workspace: ws, activeFile: null, attachedPaths: [] });
        get().startFolderIndex();
      },

      /** (Re)indexes the current folder in the background; cheap when nothing changed. */
      startFolderIndex: () => {
        const { workspace } = get();
        if (!workspace?.handle) return Promise.resolve();
        set({ indexStatus: { running: true, done: 0, total: 0, failed: 0 } });
        // The count moves at most 4 times a second (not once per file), and at the last file.
        let shownAt = 0;
        const run = folderIndex.start({
          workspaceId: workspaceIdOf(workspace),
          files: workspace.files || [],
          handle: workspace.handle,
          onProgress: ({ done, total }) => {
            const now = Date.now();
            if (done < total && now - shownAt < 250) return;
            shownAt = now;
            set({ indexStatus: { ...folderIndex.status(), done, total, running: true } });
          },
        });
        return run.then(() => set({ indexStatus: { ...folderIndex.status(), running: false } }));
      },

      restoreLastWorkspace: async () => {
        try {
          const ws = await reopenLastDirectory();
          if (ws) {
            set({ workspace: ws, activeFile: null, attachedPaths: [] });
            get().startFolderIndex();
          }
          return Boolean(ws);
        } catch (err) {
          console.warn('Could not reopen last folder:', err);
          return false;
        }
      },

      refreshFiles: async () => {
        const { workspace } = get();
        if (!workspace?.handle) return;
        try {
          const updatedTree = await readDirectoryRecursively(workspace.handle);
          set((state) => ({ workspace: { ...state.workspace, files: updatedTree } }));
          get().startFolderIndex();
        } catch (err) {
          console.error('Failed to refresh files:', err);
        }
      },

      setActiveFile: (file) => set({ activeFile: file }),

      openPreview: (file) => {
        if (!file || file.kind !== 'file') return;
        set({ activeFile: file, activeArtifact: { id: `preview-${file.path}`, type: 'preview', path: file.path, title: file.name } });
      },

      toggleAttachment: (path) =>
        set((state) => ({
          attachedPaths: state.attachedPaths.includes(path)
            ? state.attachedPaths.filter((p) => p !== path)
            : [...state.attachedPaths, path],
        })),

      clearAttachments: () => set({ attachedPaths: [] }),

      /**
       * A file or folder was renamed (newPath) or deleted (null) from the Explorer: attachments
       * follow it or are dropped, and its open preview closes.
       */
      pathMoved: (oldPath, newPath) =>
        set((state) => {
          const under = (p) => isUnderPath(p, oldPath);
          const attachedPaths = remapPaths(state.attachedPaths, oldPath, newPath);
          const previewHit = state.activeArtifact?.type === 'preview' && under(state.activeArtifact.path || '');
          return {
            attachedPaths,
            ...(state.activeFile && under(state.activeFile.path || '') ? { activeFile: null } : {}),
            ...(previewHit ? { activeArtifact: null } : {}),
          };
        }),

      /**
       * Copies files from anywhere (drag & drop, paste, file picker, phone photos)
       * into "KaTuro Imports/<date>/" inside the classroom folder and attaches them.
       */
      importFiles: async (fileList) => {
        const { workspace, refreshFiles } = get();
        if (!workspace?.handle) throw new Error('Open a classroom folder first.');
        const imported = [];
        for (const file of Array.from(fileList || [])) {
          const name = file.name && file.name !== 'image.png' ? file.name : `Pasted_${Date.now()}.${(file.type || 'image/png').split('/')[1] || 'png'}`;
          const bytes = new Uint8Array(await file.arrayBuffer());
          const res = await writeFileToDirectory(workspace.handle, `${IMPORTS_ROOT}/${localDateStamp()}/${name}`, bytes, file.type || 'application/octet-stream', { overwrite: false });
          imported.push(res.path);
        }
        await refreshFiles();
        set((state) => ({ attachedPaths: [...new Set([...state.attachedPaths, ...imported])] }));
        return imported;
      },

      setPrivacyMode: (privacyMode) => set({ privacyMode }),

      setPersona: (persona) => set({ persona }),

      setDeskTheme: (deskTheme) => set({ deskTheme: deskTheme === 'dark' ? 'dark' : 'light' }),
      setSpeechSettings: (patch) => set((state) => ({ speechSettings: { ...state.speechSettings, ...patch } })),
      setDefaultPaper: (paper) => {
        if (!PAPER_SIZES[paper]) return;
        applyDefaultPaper(paper);
        set({ defaultPaper: paper });
      },

      setNotifyMessages: (on) => set({ notifyMessages: on === true }),

      setTaskbarBadge: (on) => set({ taskbarBadge: on === true }),

      setMessageSound: (on) => set({ messageSound: on === true }),
      // Only a PNG data URL is kept (or null to remove it).
      saveClass: (cls) => set((s) => {
        const id = cls.id || `cls-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const clean = {
          id,
          subject: String(cls.subject || '').trim(),
          grade: String(cls.grade || ''),
          section: String(cls.section || '').trim(),
          room: String(cls.room || '').trim(),
          days: [...new Set((cls.days || []).map(Number).filter((d) => d >= 0 && d <= 6))].sort(),
          start: String(cls.start || ''),
          end: String(cls.end || ''),
          materialsFolder: String(cls.materialsFolder || '').trim(),
        };
        const exists = s.myClasses.some((c) => c.id === id);
        if (!exists && s.myClasses.length >= MAX_CLASSES) return {}; // My classes says so
        return { myClasses: exists ? s.myClasses.map((c) => (c.id === id ? clean : c)) : [...s.myClasses, clean] };
      }),
      removeClass: (id) => set((s) => {
        const sequences = { ...s.lessonSequences };
        delete sequences[id];
        const classPace = { ...s.classPace };
        delete classPace[id];
        return { myClasses: s.myClasses.filter((c) => c.id !== id), lessonSequences: sequences, classPace };
      }),
      /**
       * Once, after KaTuroDesk moved the older folders into the numbered ones (1.35): the paths
       * saved in the robots' rules (the lesson plan template, each class's score sheet), the lesson
       * sequences, My classes, and the KaTuro folder's scheduled tasks and prepared lessons follow
       * the files (folderMoves.movedPathOf: the KaTuro folder's move log, read first, then the folders'
       * general moves). Only the settings that hold paths change, never a prompt or a name. homeId: the KaTuro folder's workspace id (tasks of other
       * folders are left alone). → true when it ran; later calls change nothing.
       */
      moveSavedPaths: (homeId) => {
        const s = get();
        if (s.foldersLayout >= FOLDERS_LAYOUT) return false;
        const ofHome = (x) => Boolean(homeId) && x?.workspaceId === homeId;
        const prepared = s.preparedLessons && typeof s.preparedLessons === 'object' ? s.preparedLessons : {};
        set({
          agentRules: movedPaths(s.agentRules, movedPathOf),
          lessonSequences: movedPaths(s.lessonSequences, movedPathOf),
          myClasses: movedPaths(s.myClasses, movedPathOf),
          scheduledTasks: s.scheduledTasks.map((t) => (ofHome(t) ? movedPaths(t, movedPathOf) : t)),
          preparedLessons: Object.fromEntries(Object.entries(prepared).map(([k, v]) => [k, ofHome(v) ? movedPaths(v, movedPathOf) : v])),
          foldersLayout: FOLDERS_LAYOUT,
        });
        return true;
      },
      setLessonSequence: (id, seq) => set((s) => ({ lessonSequences: { ...s.lessonSequences, [id]: seq } })),
      clearLessonSequence: (id) => set((s) => ({ lessonSequences: Object.fromEntries(Object.entries(s.lessonSequences).filter(([k]) => k !== id)) })),
      /** patch: anchor ({ term, week, monday }: the weeks set for later Mondays go), strands (by term), follow, picks of the classes' weeks; for: their subject and grade (weekPlans.paceFor). undefined removes one. */
      setClassPace: (classIds, forKey, { anchor, ...patch }) => set((s) => ({
        classPace: { ...s.classPace, ...Object.fromEntries(classIds.map((id) => {
          const old = s.classPace?.[id]?.for === forKey ? s.classPace[id] : {};
          const anchors = anchor ? [...(old.anchors || []).filter((a) => a.monday < anchor.monday), anchor].slice(-12) : old.anchors;
          return [id, { ...old, for: forKey, ...patch, anchors, picks: { ...old.picks, ...patch.picks }, strands: { ...old.strands, ...patch.strands } }];
        })) },
      })),
      setTeachingSettings: (patch) => set((s) => ({ teachingSettings: { ...s.teachingSettings, ...patch } })),
      /** Saves one robot's rules; teachingPatch: its rules that live in My classes' settings. */
      saveAgentRules: (agentId, { values = {}, byClass = {}, notes = '' } = {}, teachingPatch = null) => set((s) => ({
        agentRules: { ...s.agentRules, [agentId]: { values, byClass, saved: true, ...(String(notes).trim() ? { notes: String(notes).trim().slice(0, NOTES_MAX) } : {}) } },
        ...(teachingPatch && Object.keys(teachingPatch).length ? { teachingSettings: { ...s.teachingSettings, ...teachingPatch } } : {}),
      })),
      /** No classes on a day: for every class (classId null) or one class. on=false undoes it. */
      setNoClass: (iso, classId = null, on = true) => set((s) => {
        const log = { noClass: [], noClassFor: {}, repeat: {}, ...s.teachingLog };
        if (!classId) {
          const list = new Set(log.noClass);
          if (on) list.add(iso); else list.delete(iso);
          return { teachingLog: { ...log, noClass: [...list].sort() } };
        }
        const list = new Set(log.noClassFor[classId] || []);
        if (on) list.add(iso); else list.delete(iso);
        return { teachingLog: { ...log, noClassFor: { ...log.noClassFor, [classId]: [...list].sort() } } };
      }),
      /** The lesson of this meeting was not finished: the same session comes again next time. */
      setRepeat: (classId, iso, on = true) => set((s) => {
        const log = { noClass: [], noClassFor: {}, repeat: {}, ...s.teachingLog };
        const list = new Set(log.repeat[classId] || []);
        if (on) list.add(iso); else list.delete(iso);
        return { teachingLog: { ...log, repeat: { ...log.repeat, [classId]: [...list].sort() } } };
      }),
      setWeekRun: (patch) => set((s) => ({ weekRun: patch ? { ...s.weekRun, ...patch } : null })),
      setPreparedLesson: (key, rec) => set((s) => ({ preparedLessons: { ...s.preparedLessons, [key]: { ...rec, at: rec.at || Date.now() } } })),
      markAssistantFired: (keys) => set((s) => ({ assistantFired: { ...s.assistantFired, ...Object.fromEntries((keys || []).map((k) => [k, Date.now()])) } })),
      /** Old shown-reminder keys and prepared lessons of past days are dropped. */
      pruneAssistant: (now = Date.now()) => set((s) => {
        const cutoff = new Date(now - 21 * 86400000).toISOString().slice(0, 10);
        return {
          assistantFired: pruneFired(s.assistantFired, now),
          // Keys start with the lesson's date ("2026-10-26|…"), "dll|<monday>|…", "week|<monday>|…" or "made|<day>|…" (what a lesson plan file was made from).
          preparedLessons: Object.fromEntries(Object.entries(s.preparedLessons).filter(([k]) => (/^(dll|week|made)\|/.test(k) ? k.split('|')[1] : k.split('|')[0]) >= cutoff)),
          classPace: Object.fromEntries(Object.entries(s.classPace || {}).map(([id, p]) => [id, p.picks ? { ...p, picks: Object.fromEntries(Object.entries(p.picks).filter(([d]) => d >= cutoff)) } : p])),
        };
      }),

      setESignature: (dataUrl) => set({ eSignature: typeof dataUrl === 'string' && dataUrl.startsWith('data:image/png;base64,') ? dataUrl : null }),

      addCalendarEvent: (ev) => set((s) => ({
        calendarEvents: [...s.calendarEvents, {
          id: `cal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          title: ev.title, date: ev.date, time: ev.time || '', note: ev.note || '',
          remindMinutes: ev.remindMinutes ?? null, doneAt: null, snoozeUntil: null, createdAt: Date.now(),
        }].slice(-500),
      })),

      updateCalendarEvent: (id, patch) => set((s) => ({
        calendarEvents: s.calendarEvents.map((ev) => (ev.id === id ? { ...ev, ...patch, id } : ev)),
      })),

      removeCalendarEvent: (id) => set((s) => ({ calendarEvents: s.calendarEvents.filter((ev) => ev.id !== id) })),

      setActiveAgent: (agentId) => set({ activeAgentId: agentId }),

      /** Creates a scheduled task for the open folder. Throws a teacher-friendly message when invalid. */
      addScheduledTask: (input) => {
        const { workspace } = get();
        const task = createTask({ ...input, workspaceId: workspaceIdOf(workspace), workspaceName: workspace?.name || '' });
        set((state) => ({ scheduledTasks: [...state.scheduledTasks, task] }));
        return task;
      },

      /** Edits a task (name, prompt, files, schedule, enabled). Throws when the new schedule is invalid. */
      updateScheduledTask: (id, patch) => {
        const task = get().scheduledTasks.find((t) => t.id === id);
        if (!task) throw new Error('That task no longer exists.');
        const next = updateTask(task, patch);
        set((state) => ({ scheduledTasks: state.scheduledTasks.map((t) => (t.id === id ? next : t)) }));
        return next;
      },

      /** Low-level replace used by the scheduler while a task runs. */
      replaceScheduledTask: (id, fn) =>
        set((state) => ({ scheduledTasks: state.scheduledTasks.map((t) => (t.id === id ? fn(t) : t)) })),

      deleteScheduledTask: (id) => set((state) => ({ scheduledTasks: state.scheduledTasks.filter((t) => t.id !== id) })),

      addMessage: (msg) => {
        set((state) => ({
          messages: [
            ...state.messages,
            {
              id: msg.id || `msg-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
              role: msg.role || 'user',
              agentId: msg.agentId || state.activeAgentId,
              content: msg.content || '',
              timestamp: Date.now(),
              steps: msg.steps || [],
              artifacts: msg.artifacts || [],
              attachments: msg.attachments || [],
              ...(msg.isThinking ? { isThinking: true } : {}),
              ...(msg.scheduled ? { scheduled: msg.scheduled } : {}),
              // A button's busy state is never kept from before (a message added again starts clean).
              ...(Array.isArray(msg.deskActions) && msg.deskActions.length ? { deskActions: msg.deskActions.map((a) => ({ ...a, busy: false })) } : {}),
              ...(msg.deskKey ? { deskKey: msg.deskKey } : {}),
            },
          ],
        }));
      },

      /** A finished turn's agent steps into the Dashboard's activity log. */
      logAgentActivity: (steps) => {
        const entries = activityFromSteps(steps);
        if (entries.length) set((state) => ({ agentActivity: withActivity(state.agentActivity, entries) }));
      },

      /** Patch one message by id (e.g. mark a plan as approved). */
      updateMessage: (id, patch) => set((state) => ({
        messages: state.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)),
      })),

      setIsGenerating: (isGenerating) => set({ isGenerating }),

      setActiveArtifact: (artifact) => set({ activeArtifact: artifact }),

      addArtifacts: (list = []) => set((state) => ({ artifacts: [...list, ...state.artifacts] })),

      updateArtifact: (id, patch) =>
        set((state) => {
          const artifacts = state.artifacts.map((a) => (a.id === id ? { ...a, ...patch } : a));
          const activeArtifact = state.activeArtifact?.id === id ? { ...state.activeArtifact, ...patch } : state.activeArtifact;
          const messages = state.messages.map((m) =>
            m.artifacts?.some((a) => a.id === id)
              ? { ...m, artifacts: m.artifacts.map((a) => (a.id === id ? { ...a, ...patch } : a)) }
              : m,
          );
          return { artifacts, activeArtifact, messages };
        }),

      clearConversation: () => set({ messages: [INITIAL_WELCOME_MESSAGE], activeArtifact: null }),

      /**
       * Applies the teacher-approved subset of a pending "changes" artifact.
       * Only those cells/paragraphs are written (docmap), into a working copy of the
       * target; the original is backed up first (safe-edit SOP).
       */
      applyPendingChanges: async (id, selected) => {
        const { workspace, artifacts, activeArtifact, updateArtifact, refreshFiles } = get();
        const art = artifacts.find((a) => a.id === id) || (activeArtifact?.id === id ? activeArtifact : null);
        if (!art || art.type !== 'changes' || !workspace?.handle) throw new Error('Nothing to apply.');
        const { targetPath, edits } = art.data;
        const chosen = edits.filter((_, i) => !selected || selected.includes(i));
        if (!chosen.length) throw new Error('Select at least one change to apply.');
        const { applyEdits } = await import('../services/desk/docmap/index.js');
        const entry = findEntryByPath(workspace.files || [], targetPath);
        const original = await readFileBytes(workspace.handle, entry || targetPath);
        const baseHash = await sha256Hex(original);
        const result = await applyEdits(original, targetPath.split('/').pop(), chosen);
        const saved = await saveWorkingCopy(workspace.handle, targetPath, result.bytes, undefined, new Date(), { baseHash });
        const ext = targetPath.split('.').pop().toLowerCase();
        updateArtifact(id, {
          files: [{ path: saved.path, name: saved.name, format: ext, size: result.bytes.byteLength }],
          data: { ...art.data, status: 'applied', appliedCount: result.applied.length, skipped: result.skipped, backups: saved.backups, savedPath: saved.path },
          subtitle: `${result.applied.length} change(s) saved to ${saved.name}${result.skipped.length ? `; ${result.skipped.length} skipped` : ''}`,
        });
        // Scores of a test (bubble quiz): the test is now recorded (shown on KaTuroDesk and the phone).
        if (art.data.quizPath && result.applied.length) {
          try {
            const { markTestRecorded } = await import('../services/desk/bubble/tests.js');
            await markTestRecorded({
              path: art.data.quizPath,
              readText: async (p) => new TextDecoder().decode(await readFileBytes(workspace.handle, p)),
              write: (p, text) => writeFileToDirectory(workspace.handle, p, text, 'application/json'),
              hasPhoto: (p) => Boolean(findEntryByPath(workspace.files || [], p)),
            });
            // Phase 7: the Intervention Teacher (it works on the KaTuro folder: only a test of the KaTuro folder).
            if (workspace.handle?.katuroHome) {
              const { emitScoresRecorded } = await import('../services/desk/agents/scoresRecorded.js');
              emitScoresRecorded({ testPath: art.data.quizPath, recordPath: saved.path, sheet: '', column: '' });
            }
          } catch (err) {
            console.warn('The test could not be marked as recorded:', err);
          }
        }
        await refreshFiles();
        return { ...saved, applied: result.applied, skipped: result.skipped };
      },

      discardPendingChanges: (id) => {
        const { artifacts, activeArtifact, updateArtifact } = get();
        const art = artifacts.find((a) => a.id === id) || (activeArtifact?.id === id ? activeArtifact : null);
        if (art?.type === 'changes') updateArtifact(id, { data: { ...art.data, status: 'discarded' }, subtitle: 'Discarded — nothing was changed' });
      },

      /**
       * Re-renders an edited document/table artifact and overwrites ITS OWN output files
       * (files KaTuro generated this session — never the teacher's originals).
       */
      saveArtifactEdits: async (id, spec) => {
        const { workspace, artifacts, activeArtifact, updateArtifact, refreshFiles } = get();
        const art = artifacts.find((a) => a.id === id) || (activeArtifact?.id === id ? activeArtifact : null);
        if (!art || !workspace?.handle) throw new Error('Nothing to save.');
        const files = [];
        for (const f of art.files || []) {
          let bytes = null;
          if (art.type === 'document' && f.format === 'docx') {
            const { buildDocx } = await import('../services/desk/generators/docxFromSpec');
            bytes = await buildDocx(spec);
          } else if (art.type === 'document' && f.format === 'pdf') {
            const [{ buildHtml }, { renderHtmlToPdf }] = await Promise.all([
              import('../services/desk/generators/htmlFromSpec'),
              import('../services/localFileSystem'),
            ]);
            bytes = await renderHtmlToPdf(buildHtml(spec, { forPrint: true }), { pageSize: spec.paper, landscape: spec.orientation === 'landscape', cssPage: true });
            if (!bytes) {
              const { buildPdf } = await import('../services/desk/generators/pdfFromSpec');
              bytes = await buildPdf(spec);
            }
          } else if ((art.type === 'table' || art.type === 'sheet') && f.format === 'xlsx') {
            const { buildSheetWorkbook } = await import('../services/desk/generators/xlsxWriters');
            bytes = await buildSheetWorkbook(spec);
          }
          if (bytes) {
            // Version history: keep the previous version before overwriting.
            if (await fileExists(workspace.handle, f.path)) await backupFile(workspace.handle, f.path);
            await writeFileToDirectory(workspace.handle, f.path, bytes);
            files.push({ ...f, size: bytes.byteLength });
          } else {
            files.push(f);
          }
        }
        updateArtifact(id, { spec, files, editedAt: Date.now() });
        await refreshFiles();
        return files;
      },
    }),
    {
      name: 'katuro-desk-store-v1',
      storage: quietStorage(),
      // A task that was running when the app closed is shown as interrupted, never stuck "running".
      merge: (persisted, current) => ({
        ...current,
        ...(persisted || {}),
        scheduledTasks: recoverInterrupted(Array.isArray(persisted?.scheduledTasks) ? persisted.scheduledTasks : []),
        // Settings added in later versions get their defaults.
        teachingSettings: { ...DEFAULT_TEACHING_SETTINGS, ...(persisted?.teachingSettings || {}) },
        teachingLog: { noClass: [], noClassFor: {}, repeat: {}, ...(persisted?.teachingLog || {}) },
        agentRules: persisted?.agentRules && typeof persisted.agentRules === 'object' && !Array.isArray(persisted.agentRules) ? persisted.agentRules : {},
        defaultPaper: applyPersistedPaper(persisted?.defaultPaper),
        speechSettings: { natural: true, replies: false, volume: 0.9, wake: false, wakeCustom: [], localVoices: {}, ...(persisted?.speechSettings || {}) },
      }),
      partialize: (state) => ({
        activeAgentId: state.activeAgentId,
        privacyMode: state.privacyMode,
        persona: state.persona,
        deskTheme: state.deskTheme,
        defaultPaper: state.defaultPaper,
        speechSettings: state.speechSettings,
        notifyMessages: state.notifyMessages,
        taskbarBadge: state.taskbarBadge,
        messageSound: state.messageSound,
        calendarEvents: state.calendarEvents,
        agentActivity: state.agentActivity,
        scheduledTasks: state.scheduledTasks,
        eSignature: state.eSignature,
        myClasses: state.myClasses,
        lessonSequences: state.lessonSequences,
        classPace: state.classPace,
        teachingLog: state.teachingLog,
        teachingSettings: state.teachingSettings,
        preparedLessons: state.preparedLessons,
        agentRules: state.agentRules,
        assistantFired: state.assistantFired,
        foldersLayout: state.foldersLayout,
        // Don't persist native handles or file bytes (not serializable / private)
      }),
    }
  )
);

/**
 * Only the parts of the desk store a screen uses: it is drawn again when one of them changes,
 * not on every change (a file indexed, a chat line, a timer).
 *   const { workspace, refreshFiles } = useDeskPick('workspace', 'refreshFiles');
 */
export function useDeskPick(...keys) {
  return useDeskStore(useShallow((s) => Object.fromEntries(keys.map((k) => [k, s[k]]))));
}
