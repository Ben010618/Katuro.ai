import { useEffect, useMemo, useState } from 'react';
import { FileText, FolderSearch, X, Search, CalendarClock, Plus, StickyNote, FilePlus2 } from 'lucide-react';
import { useDeskStore, workspaceIdOf } from '../../../store/deskStore';
import { useAuth } from '../../../hooks/useAuth';
import { flattenFileTree } from '../../../services/localFileSystem';
import { NOTES_MAX, isScoreSheetTemplate, resolveRules } from '../../../services/desk/agents/agentRules';
import { className as classLabel } from '../../../services/desk/teaching/teachingDay';
import { makeScoreSheetFor } from '../../../services/desk/records/scoreSheets';
import { teacherInfo } from '../../../services/teacherInfo';
import { TEMPLATES_DIR, isUnder } from '../../../services/desk/katuroFolders';
import { TaskEditor, TaskRow } from '../DeskScheduleModal';
import { emptyDraft, draftFromTask } from '../scheduleDraft';

const shown = (p) => String(p || '').replace(/\//g, ' › ');

/** Files in the KaTuro folder the rule accepts, the Lessonplan templates first, then by name. */
function useFilesFor(accept) {
  const files = useDeskStore((s) => s.workspace?.files);
  return useMemo(() => flattenFileTree(files || [])
    .map((f) => f.path)
    .filter((p) => accept.test(p) && !p.split('/').pop().startsWith('~$') && !/^KaTuro (Backups|Outputs)\//i.test(p))
    .sort((a, b) => Number(!isUnder(a, TEMPLATES_DIR)) - Number(!isUnder(b, TEMPLATES_DIR)) || a.localeCompare(b)), [files, accept]);
}

/** A list of the KaTuro folder's files to pick one from (with a search box). */
export function FilePicker({ title, files, onPick, onClose }) {
  const [q, setQ] = useState('');
  const hits = files.filter((p) => p.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 200);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div className="kt-picker" role="dialog" aria-modal="true" aria-label={title}>
      <div className="kt-picker-head">
        <span className="text-[13px] font-bold kt-team-strong flex-1">{title}</span>
        <button type="button" className="kt-rules-x" onClick={onClose} aria-label="Close"><X size={15} /></button>
      </div>
      <label className="kt-picker-search">
        <Search size={13} aria-hidden="true" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your KaTuro folder" aria-label="Search your KaTuro folder" />
      </label>
      <ul className="kt-picker-list">
        {hits.map((p) => (
          <li key={p}>
            <button type="button" onClick={() => onPick(p)} title={p}>
              <FileText size={13} aria-hidden="true" className="flex-none" />
              <span className="min-w-0">
                <span className="block truncate text-[12.5px] font-semibold kt-team-strong">{p.split('/').pop()}</span>
                <span className="block truncate text-[10.5px] kt-team-muted">{shown(p.split('/').slice(0, -1).join('/')) || 'Your KaTuro folder'}</span>
              </span>
            </button>
          </li>
        ))}
        {!hits.length && <li className="px-3 py-4 text-[12px] kt-team-muted">{files.length ? 'No file matches.' : 'No file of this kind in your KaTuro folder yet.'}</li>}
      </ul>
    </div>
  );
}

/** One chosen file: its place, "Browse…", Clear and (optional) an extra button. */
function FileChoice({ value, files, browseLabel, pickTitle, clearLabel, onChange, extra = null }) {
  const [open, setOpen] = useState(false);
  const missing = value && !files.includes(value);
  return (
    <span className="kt-file-pick">
      <span className={`min-w-0 flex-1 truncate text-[12px] ${value ? 'kt-team-strong font-semibold' : 'kt-team-muted'}`} title={value || ''}>
        {value ? shown(value) : 'None chosen'}
        {missing && <span className="block text-[11px] kt-rules-warn">Not found in your KaTuro folder now.</span>}
      </span>
      <button type="button" className="kt-rules-ghost" onClick={() => setOpen(true)}><FolderSearch size={13} /> {browseLabel}</button>
      {extra}
      {value && <button type="button" className="kt-rules-ghost" onClick={() => onChange('')} aria-label={clearLabel}><X size={13} /></button>}
      {open && <FilePicker title={pickTitle} files={files} onClose={() => setOpen(false)} onPick={(p) => { onChange(p); setOpen(false); }} />}
    </span>
  );
}

const RuleHead = ({ rule }) => (
  <span className="min-w-0">
    <span className="block text-[13px] font-semibold kt-team-strong">{rule.label}</span>
    {rule.text && <span className="block text-[11.5px] leading-snug kt-team-muted mt-0.5">{rule.text}</span>}
  </span>
);

/** A 'file' rule (the Lesson Plan Maker's template). */
export function FileRule({ rule, value, onChange }) {
  const files = useFilesFor(rule.accept);
  return (
    <li className="kt-rule-row is-stacked">
      <RuleHead rule={rule} />
      <FileChoice value={value} files={files} browseLabel="Browse for the template" pickTitle="Choose your lesson plan template" clearLabel="Clear the template" onChange={onChange} />
    </li>
  );
}

/** A 'classFiles' rule (the Test Encoder's score sheets): one file for each of My classes. */
export function ClassFilesRule({ rule, value, onChange }) {
  const all = useFilesFor(rule.accept);
  const files = useMemo(() => all.filter((p) => !isScoreSheetTemplate(p)), [all]);
  const classes = useDeskStore((s) => s.myClasses);
  const handle = useDeskStore((s) => s.workspace?.handle);
  const refreshFiles = useDeskStore((s) => s.refreshFiles);
  const agentRules = useDeskStore((s) => s.agentRules);
  const { user, profile } = useAuth();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const set = (id, p) => onChange(Object.fromEntries(Object.entries({ ...value, [id]: p }).filter(([, v]) => v)));
  const make = async (c) => {
    setBusy(c.id);
    setError('');
    try {
      const t = teacherInfo(profile, user);
      const template = resolveRules('test-encoder', agentRules).template; // the teacher's chosen template, else the ready one
      const p = await makeScoreSheetFor(handle, c, classes, { template, about: { teacher: t.name, region: t.region, division: t.division, school: t.school, schoolId: t.schoolId } });
      await refreshFiles?.();
      set(c.id, p);
    } catch (e) {
      setError(e.message || 'The score sheet could not be made.');
    } finally {
      setBusy('');
    }
  };
  return (
    <li className="kt-rule-row is-stacked">
      <RuleHead rule={rule} />
      {!classes.length && <span className="text-[11.5px] kt-team-muted mt-1">Add your classes in My classes first.</span>}
      {classes.map((c) => (
        <span key={c.id} className="block mt-2">
          <span className="block text-[12px] font-bold kt-team-body">{classLabel(c)}</span>
          <FileChoice
            value={value[c.id] || ''} files={files} browseLabel="Browse" pickTitle={`Where the scores of ${classLabel(c)} go`} clearLabel={`Clear the score sheet of ${classLabel(c)}`}
            onChange={(p) => set(c.id, p)}
            extra={!value[c.id] && handle?.katuroHome ? <button type="button" className="kt-rules-ghost" disabled={busy === c.id} onClick={() => make(c)}><FilePlus2 size={13} /> {busy === c.id ? 'Making…' : 'Make one'}</button> : null}
          />
        </span>
      ))}
      {error && <span className="text-[11.5px] kt-rules-warn mt-1" role="alert">{error}</span>}
    </li>
  );
}

const NOTES_EXAMPLE = {
  'lesson-plan': "e.g. Use simple English. Always add values integration. Our school's Elaborate part is called 'Abstraction'.",
  powerpoint: 'e.g. Big fonts for Grade 7. One picture idea per slide. End with a 3-question review.',
  'test-maker': 'e.g. No "all of the above". Use names and places from Laguna in the word problems.',
  'test-checker': 'e.g. Remind me when more than 5 papers could not be read.',
  'test-encoder': 'e.g. Quizzes go to Written Works; unit tests to Performance Tasks.',
};

/** The teacher's notes for one robot: reminders, a guide, what to keep in mind (saved with its rules). */
export function NotesBox({ agent, value, onChange }) {
  return (
    <section aria-label="Your notes">
      <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] kt-team-accent mb-1.5"><StickyNote size={13} /> Your notes</h3>
      <label className="kt-rule-row is-stacked">
        <span className="block text-[11.5px] leading-snug kt-team-muted">Reminders, a guide or anything the {agent.name.en} must keep in mind. It reads them in every job.</span>
        <textarea className="kt-rule-notes" rows={3} maxLength={NOTES_MAX} value={value} onChange={(e) => onChange(e.target.value)} placeholder={NOTES_EXAMPLE[agent.id] || ''} aria-label={`Your notes for the ${agent.name.en}`} />
        <span className="text-[10.5px] kt-team-muted text-right">{value.length}/{NOTES_MAX}</span>
      </label>
    </section>
  );
}

const REQUEST_EXAMPLE = {
  'lesson-plan': "e.g. Make next week's DLL for all my classes",
  powerpoint: "e.g. Make the slides for tomorrow's lessons",
  'test-maker': "e.g. Make a 20-item quiz on this week's lesson for Science 7",
  'test-checker': 'e.g. Sort my scanned papers in 5. Checked Papers › Scans',
  'test-encoder': 'e.g. Put the checked scores into the score sheets',
};

// The Test Encoder's recording time (scanRecorder.js runAll, deskScheduler.js): no chat request, any folder open.
const RECORD_SCANS_PROMPT = 'Record the scanned scores waiting from the KaTuro App into the class records.';

/** The robot's own schedules: at a date and time (once or repeating) it does what the teacher wrote. */
export function RobotSchedules({ agent }) {
  const { user, profile } = useAuth();
  const tasks = useDeskStore((s) => s.scheduledTasks);
  const workspace = useDeskStore((s) => s.workspace);
  const attachedNow = useDeskStore((s) => s.attachedPaths) || [];
  const currentId = workspaceIdOf(workspace);
  const mine = tasks.filter((t) => t.agentId === agent.id);
  const [draft, setDraft] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  return (
    <section aria-label="Runs by itself">
      <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] kt-team-accent mb-1.5"><CalendarClock size={13} /> Runs by itself</h3>
      <p className="text-[11.5px] leading-snug kt-team-muted mb-2">Choose a date and time (once, every day, weekdays, chosen days or monthly) and what the {agent.name.en} should do then. It runs while KaTuroDesk is open; a missed time runs once when it is back.</p>
      {!currentId && <p className="text-[11.5px] kt-team-muted">Open your KaTuro folder first.</p>}
      {mine.length > 0 && (
        <ul className="space-y-2 mb-2">
          {mine.map((t) => (draft?.id === t.id
            ? <li key={t.id} className="kt-sched-edit"><TaskEditor draft={draft} setDraft={setDraft} attachedNow={attachedNow} agentId={agent.id} promptLabel={`What should the ${agent.name.en} do?`} placeholder={REQUEST_EXAMPLE[agent.id]} onCancel={() => setDraft(null)} onSaved={() => setDraft(null)} /></li>
            : <TaskRow key={t.id} task={t} folderOpen={t.workspaceId === currentId} onEdit={() => setDraft(draftFromTask(t))} user={user} profile={profile} now={now} />))}
        </ul>
      )}
      {draft && !draft.id ? (
        <div className="kt-sched-edit">
          <TaskEditor draft={draft} setDraft={setDraft} attachedNow={attachedNow} agentId={agent.id} promptLabel={`What should the ${agent.name.en} do?`} placeholder={REQUEST_EXAMPLE[agent.id]} onCancel={() => setDraft(null)} onSaved={() => setDraft(null)} />
        </div>
      ) : currentId && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="kt-rules-ghost" onClick={() => setDraft(emptyDraft())}><Plus size={13} /> Add a time</button>
          {/* "When scanned scores are recorded: At a set time": a time of day (and a date if you like). */}
          {agent.id === 'test-encoder' && (
            <button type="button" className="kt-rules-ghost" onClick={() => setDraft({ ...emptyDraft({ prompt: RECORD_SCANS_PROMPT, action: 'recordScans' }), name: 'Record the scanned scores', repeat: 'daily' })}><Plus size={13} /> Add a recording time</button>
          )}
        </div>
      )}
    </section>
  );
}
