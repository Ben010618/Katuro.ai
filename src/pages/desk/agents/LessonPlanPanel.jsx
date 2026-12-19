import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpenCheck, Check, FilePlus2, NotebookPen, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { useDeskStore } from '../../../store/deskStore';
import { useAuth } from '../../../hooks/useAuth';
import { flattenFileTree, readFileBytes, writeFileToDirectory } from '../../../services/localFileSystem';
import { resolveRules } from '../../../services/desk/agents/agentRules';
import { className as classLabel } from '../../../services/desk/teaching/teachingDay';
import { GRADES, PERIODS, SHS_SUBJECTS, SUBJECTS, gradeKey, gradeLabel, gradesOf, subjectKey, weeksIn } from '../../../services/desk/teaching/learningAreas';
import { LIBRARY_FILE, competencyLine, confirmFile, editEntries, entryGaps, groupsOf, libraryFiles, pickCompetencies, removeEntry, reopenFile, reviewFile, syncLibrary, updateLibrary } from '../../../services/desk/teaching/competencyLibrary';
import { libraryIo } from '../../../services/desk/teaching/libraryIo';
import { COMPETENCY_DIR, TEMPLATES_DIR, isUnder } from '../../../services/desk/katuroFolders';
import { runChatTurn } from '../runChatTurn';
import { FilePicker } from './RobotExtras';

const WeekPlans = lazy(() => import('./WeekPlans'));

const GUIDE = /\.(docx|xlsx|xlsm|xls|csv|pdf|txt)$/i;
const OTHER = '__other';
const ILAW = 'ilaw';
const nameOf = (p) => String(p).split('/').pop();
const head = 'flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] kt-team-accent mb-1.5';

/**
 * The Competency library of the open KaTuro folder: its new and changed guides are read once when the panel opens.
 * → { lib, files, home, busy (the guide being read), error, change(path, shown, fn), save(fn), addFile(path), readAgain(path) }
 */
function useCompetencyLibrary() {
  const handle = useDeskStore((s) => s.workspace?.handle);
  const tree = useDeskStore((s) => s.workspace?.files);
  const refreshFiles = useDeskStore((s) => s.refreshFiles);
  const home = Boolean(handle?.katuroHome);
  const files = useMemo(() => flattenFileTree(tree || []), [tree]);
  const [lib, setLib] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const sync = useCallback(async (force = '') => {
    if (!home) return;
    setError('');
    const { readDocument } = await import('../../../services/desk/readers/index');
    const { callDeskLLM } = await import('../../../services/desk/agent/llm');
    const { createNameMasker } = await import('../../../services/desk/agent/privacy');
    const { hideKnownLearners } = await import('../../../services/desk/records/knownLearners');
    const masker = createNameMasker({ enabled: useDeskStore.getState().privacyMode !== false });
    const readFile = async (p, more) => readDocument({ bytes: await readFileBytes(handle, p), name: nameOf(p), ...more });
    let hidden = null; // the learners of the class records, read only when a guide goes to the AI
    const { lib: next } = await syncLibrary({
      io: libraryIo(handle),
      files,
      force,
      prune: true,
      masker,
      readParsed: (p) => readFile(p, { positions: true }),
      llm: async (opts) => {
        hidden ||= hideKnownLearners(masker, files, readFile);
        await hidden;
        return masker.guard(callDeskLLM)({ kind: 'task', ...opts });
      },
      onRead: (p) => setBusy(nameOf(p)),
    });
    setLib(next);
  }, [handle, files, home]);
  const guarded = useCallback((job) => job().catch((e) => setError(e?.message || 'The Competency library could not be read.')).finally(() => setBusy('')), []);

  // Files put in the folder while KaTuroDesk was open are seen too.
  useEffect(() => { if (home) refreshFiles?.(); }, [home, refreshFiles]);
  // Read again only when a guide is new, changed or gone.
  const stamp = libraryFiles(files).map((f) => `${f.path}|${f.lastModified}|${f.size}`).join('\n');
  useEffect(() => {
    if (home) guarded(sync);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the guides' stamp says when, not every new file list
  }, [home, handle, stamp]);

  return {
    lib, files, home, busy, error,
    // Only what was on the screen is changed or confirmed: a guide read again meanwhile is shown again first.
    change: (path, shown, fn) => guarded(async () => {
      const { lib: next, changed } = await reviewFile(libraryIo(handle), path, shown, fn);
      setLib(next);
      setError(changed ? `${nameOf(path)} changed while you were checking it, so nothing was done. Please check its new list.` : '');
    }),
    // The teacher's own weeks for a guide that names none.
    save: (fn) => guarded(async () => setLib(await updateLibrary(libraryIo(handle), fn))),
    readAgain: (path) => guarded(() => sync(path)),
    // A copy goes in the library folder; the teacher's own file stays where it is.
    addFile: (path) => guarded(async () => {
      setBusy(nameOf(path));
      await writeFileToDirectory(handle, `${COMPETENCY_DIR}/${nameOf(path)}`, await readFileBytes(handle, path), 'application/octet-stream', { overwrite: false });
      await refreshFiles?.();
    }),
  };
}

const Field = ({ label, children, wide = false }) => (
  <label className={`block min-w-0 ${wide ? 'col-span-2' : ''}`}>
    <span className="block text-[11.5px] font-semibold kt-team-body mb-0.5">{label}</span>
    {children}
  </label>
);

/** A subject from the list, or typed ("Other…"). */
function SubjectSelect({ value, onChange, options, label }) {
  const [typing, setTyping] = useState(false);
  const other = typing || (value && !options.includes(value));
  return (
    <>
      <select className="kt-field" aria-label={label} value={other ? OTHER : value} onChange={(e) => { setTyping(e.target.value === OTHER); onChange(e.target.value === OTHER ? '' : e.target.value); }}>
        <option value="">Choose</option>
        {options.map((s) => <option key={s} value={s}>{s}</option>)}
        <option value={OTHER}>Other…</option>
      </select>
      {other && <input className="kt-field mt-1" aria-label={`${label}: other`} placeholder="Type the subject" value={value} onChange={(e) => onChange(e.target.value)} />}
    </>
  );
}

const PeriodSelect = ({ value, onChange, label, blank = 'Choose' }) => (
  <select className="kt-field" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
    <option value="">{blank}</option>
    {PERIODS.map((p) => <option key={p} value={p}>{p}</option>)}
  </select>
);
const GradeSelect = ({ value, onChange, label }) => (
  <select className="kt-field" aria-label={label} value={gradeLabel(value)} onChange={(e) => onChange(e.target.value)}>
    <option value="">Choose</option>
    {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
  </select>
);

/** The subjects to choose from: the teacher's own first, then DepEd's (Senior High School's for Grades 11 and 12). */
function subjectOptions(classes, lib, grade) {
  const own = [...classes.map((c) => c.subject), ...Object.values(lib?.files || {}).flatMap((f) => f.entries.map((e) => e.subject))];
  const all = [...own, ...(Number(gradeKey(grade)) >= 11 ? [...SHS_SUBJECTS, ...SUBJECTS] : SUBJECTS)].map((s) => String(s || '').trim()).filter(Boolean);
  return [...new Map(all.map((s) => [s.toLowerCase(), s])).values()];
}

/** The form: one class, one week → the chat makes the lesson plan. */
function LessonPlanForm({ library, onStart }) {
  const { lib, files, home } = library;
  const classes = useDeskStore((s) => s.myClasses);
  const stored = useDeskStore((s) => s.agentRules);
  const working = useDeskStore((s) => s.isGenerating);
  const { user, profile } = useAuth();
  const [f, setF] = useState(() => ({ classId: '', subject: '', grade: '', section: '', term: '', week: '', sessions: '5', template: resolveRules('lesson-plan', stored).template || ILAW }));
  const [chosen, setChosen] = useState([]);
  const set = (patch) => { setF((x) => ({ ...x, ...patch })); setChosen([]); };
  const pickClass = (id) => {
    const c = classes.find((x) => x.id === id);
    set(c ? { classId: id, subject: c.subject, grade: gradeLabel(c.grade), section: c.section || '', sessions: String(Math.min(5, c.days?.length || 5)) } : { classId: '' });
  };
  const templates = files.map((x) => x.path).filter((p) => isUnder(p, TEMPLATES_DIR) && /\.docx$/i.test(p) && !nameOf(p).startsWith('~$'));
  if (f.template !== ILAW && !templates.includes(f.template) && files.some((x) => x.path === f.template)) templates.unshift(f.template);
  const template = f.template === ILAW || templates.includes(f.template) ? f.template : ILAW; // a template that is gone: ILAW

  const week = Number(f.week);
  const ready = Boolean(f.subject.trim() && f.grade && f.term && Number.isInteger(week) && week >= 1 && week <= 45);
  const found = useMemo(
    () => (ready && lib ? pickCompetencies(lib, { subject: f.subject, grade: f.grade, term: f.term, week }, files) : null),
    [ready, lib, files, f.subject, f.grade, f.term, week],
  );
  const cls = `${f.subject} ${f.grade.replace('Grade ', '')}`;
  const toggle = (line) => setChosen((c) => (c.includes(line) ? c.filter((x) => x !== line) : [...c, line]));
  const can = home && !working && found && (found.status === 'ok' || (found.status === 'ask' && chosen.length > 0));

  const make = () => {
    const args = {
      subject: f.subject.trim(), gradeLevel: f.grade, term: f.term, week, sessions: Number(f.sessions),
      ...(f.section.trim() ? { section: f.section.trim() } : {}),
      ...(found.status === 'ask' ? { competencies: chosen } : {}),
      ...(template === ILAW ? { format: ILAW } : { templatePath: template }),
    };
    const label = `Lesson plan for ${f.grade}${args.section ? ` ${args.section}` : ''}, ${args.subject}, ${f.term}, Week ${week}`;
    onStart();
    return runChatTurn({ text: `${label}.`, attachments: [], user, profile, confirmedPlan: { reply: '', tasks: [{ id: 't1', tool: 'make_lesson_plan', label, args }] } });
  };

  return (
    <section aria-label="Make a lesson plan">
      <h3 className={head}><NotebookPen size={13} /> Make one lesson plan</h3>
      <div className="kt-rule-row is-stacked">
        <div className="grid grid-cols-2 gap-2">
          {classes.length > 0 && (
            <Field label="Class (fills in the next three)" wide>
              <select className="kt-field" aria-label="Class" value={f.classId} onChange={(e) => pickClass(e.target.value)}>
                <option value="">Choose a class, or fill in below</option>
                {classes.map((c) => <option key={c.id} value={c.id} disabled={gradesOf(c.grade).length > 1}>{classLabel(c)}{gradesOf(c.grade).length > 1 ? ' (in the week\'s list above)' : ''}</option>)}
              </select>
            </Field>
          )}
          <Field label="Subject area"><SubjectSelect label="Subject area" value={f.subject} onChange={(v) => set({ subject: v, classId: '' })} options={subjectOptions(classes, lib, f.grade)} /></Field>
          <Field label="Grade level"><GradeSelect label="Grade level" value={f.grade} onChange={(v) => set({ grade: v, classId: '' })} /></Field>
          <Field label="Term (or quarter, if your guide uses it)"><PeriodSelect label="Term" value={f.term} onChange={(v) => set({ term: v })} /></Field>
          <Field label="Week"><input className="kt-field" inputMode="numeric" maxLength={2} aria-label="Week" placeholder="e.g. 3" value={f.week} onChange={(e) => set({ week: e.target.value })} /></Field>
          <Field label="Section (optional)"><input className="kt-field" aria-label="Section" value={f.section} onChange={(e) => setF({ ...f, section: e.target.value })} /></Field>
          <Field label="Sessions this week">
            <select className="kt-field" aria-label="Sessions this week" value={f.sessions} onChange={(e) => setF({ ...f, sessions: e.target.value })}>{['1', '2', '3', '4', '5'].map((n) => <option key={n} value={n}>{n}</option>)}</select>
          </Field>
          <Field label="Template (a copy is filled; yours never changes)" wide>
            <select className="kt-field" aria-label="Template" value={template} onChange={(e) => setF({ ...f, template: e.target.value })}>
              <option value={ILAW}>ILAW (KaTuro&apos;s)</option>
              {templates.map((p) => <option key={p} value={p}>{nameOf(p)}</option>)}
            </select>
          </Field>
        </div>

        <div className="mt-2 text-[12px] leading-snug" aria-live="polite">
          {!home && <p className="kt-rules-warn">Open your KaTuro folder first.</p>}
          {home && !ready && <p className="kt-team-muted">Choose the subject, grade, term and week: the competencies come from your Competency library below.</p>}
          {found?.status === 'none' && (
            <p className="kt-rules-warn">{found.waiting.length ? `No confirmed competencies for ${cls} yet. Check and confirm your guide below.` : `Add the curriculum guide or Budget of Work for ${cls} to 1. Learning Materials › Competency library (or tap "Read a file" below). Nothing is made up.`}</p>
          )}
          {found?.status === 'no_term' && <p className="kt-rules-warn">Your library has {cls} for {found.terms.filter(Boolean).join(', ')}, not {f.term}.</p>}
          {found?.status === 'ok' && <ul className="space-y-0.5 kt-team-body">{found.items.map((c) => <li key={competencyLine(c)} className="flex gap-1.5"><Check size={13} className="kt-team-accent flex-none mt-0.5" /> {competencyLine(c)}</li>)}</ul>}
          {found?.status === 'ask' && (
            <fieldset>
              <legend className="kt-rules-warn mb-1">{found.why === 'strands' ? `Week ${week} has more than one strand.` : found.why === 'no_week' ? `Your guide has no competency for Week ${week}.` : 'Your guide does not say the week of these.'} Choose the ones to teach:</legend>
              <div className="max-h-48 overflow-y-auto space-y-1">
                {found.options.map((c) => {
                  const line = competencyLine(c);
                  return <label key={line} className="flex gap-1.5 kt-team-body"><input type="checkbox" checked={chosen.includes(line)} onChange={() => toggle(line)} /> <span>{line}{c.topic ? ` · ${c.topic}` : ''}{c.weeks.length ? ` · week ${c.weeks.join(', ')}` : ''}</span></label>;
                })}
              </div>
            </fieldset>
          )}
        </div>
        <div className="flex items-center gap-2 mt-2">
          <span className="flex-1 text-[11px] kt-team-muted">Your name, school, signatories and e-signature are filled in from Settings.</span>
          <button type="button" className="kt-team-go rounded-xl px-4 py-2 text-[13px] font-bold disabled:opacity-50" disabled={!can} onClick={make}>Make the lesson plan</button>
        </div>
      </div>
    </section>
  );
}

/** One competency of the review: read, or being corrected. */
function Entry({ entry, options, onSave, onRemove }) {
  const [draft, setDraft] = useState(null);
  const gaps = entryGaps(entry);
  if (draft) {
    const set = (patch) => setDraft({ ...draft, ...patch });
    return (
      <li className="kt-comp is-open">
        <textarea className="kt-field" rows={3} aria-label="Competency" value={draft.text} onChange={(e) => set({ text: e.target.value })} />
        <div className="grid grid-cols-2 gap-1.5 mt-1">
          <Field label="Code"><input className="kt-field" aria-label="Code" value={draft.code} onChange={(e) => set({ code: e.target.value })} /></Field>
          <Field label="Weeks (e.g. 3 or 1-2)"><input className="kt-field" aria-label="Weeks" value={draft.weeks} onChange={(e) => set({ weeks: e.target.value })} /></Field>
          <Field label="Subject"><SubjectSelect label="Subject" value={draft.subject} onChange={(v) => set({ subject: v })} options={options} /></Field>
          <Field label="Grade"><GradeSelect label="Grade" value={draft.grade} onChange={(v) => set({ grade: v })} /></Field>
          <Field label="Term or quarter"><PeriodSelect label="Term or quarter" blank="Not given" value={draft.term} onChange={(v) => set({ term: v })} /></Field>
        </div>
        <div className="flex justify-end gap-1 mt-1">
          <button type="button" className="kt-rules-ghost" onClick={() => setDraft(null)}>Cancel</button>
          <button type="button" className="kt-rules-ghost" onClick={() => { onSave({ ...draft, weeks: weeksIn(draft.weeks, true) }); setDraft(null); }}><Check size={13} /> Keep</button>
        </div>
      </li>
    );
  }
  return (
    <li className="kt-comp">
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] leading-snug kt-team-strong">{entry.text}</span>
        <span className="block text-[11px] kt-team-muted">{[entry.topic, entry.term || 'no term', entry.weeks.length ? `week ${entry.weeks.join(', ')}` : 'no week', entry.code || 'no code'].filter(Boolean).join(' · ')}</span>
        {gaps.length > 0 && <span className="block text-[11px] kt-rules-warn">Needs its {gaps.join(' and ')}.</span>}
      </span>
      <button type="button" className="kt-rules-ghost" aria-label={`Edit: ${entry.text}`} onClick={() => setDraft({ ...entry, weeks: entry.weeks.join(', ') })}><Pencil size={13} /></button>
      <button type="button" className="kt-rules-ghost" aria-label={`Remove: ${entry.text}`} onClick={onRemove}><Trash2 size={13} /></button>
    </li>
  );
}

/** What a whole guide does not say (its subject, grade or term), filled in once for every competency without it. */
function FillBlanks({ entries, options, onFill }) {
  const blank = { subject: entries.filter((e) => !subjectKey(e.subject)), grade: entries.filter((e) => !gradeKey(e.grade)), term: entries.filter((e) => !e.term) };
  if (!Object.values(blank).some((x) => x.length)) return null;
  const fill = (key) => (v) => v && onFill(blank[key].map((e) => e.id), { [key]: v });
  return (
    <div className="kt-comp is-open">
      <span className="block text-[11.5px] kt-rules-warn mb-1">The guide does not say these for every competency. Choose one to fill in all the blank ones:</span>
      <div className="grid grid-cols-2 gap-1.5">
        {blank.subject.length > 0 && <Field label={`Subject (${blank.subject.length})`}><select className="kt-field" aria-label="Fill in the subject" value="" onChange={(e) => fill('subject')(e.target.value)}><option value="">Choose</option>{options.map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>}
        {blank.grade.length > 0 && <Field label={`Grade (${blank.grade.length})`}><GradeSelect label="Fill in the grade" value="" onChange={fill('grade')} /></Field>}
        {blank.term.length > 0 && <Field label={`Term (${blank.term.length}), if you know it`}><PeriodSelect label="Fill in the term" value="" onChange={fill('term')} /></Field>}
      </div>
    </div>
  );
}

/** A subject and grade of a guide; both can be corrected for all of its competencies at once (onSave). */
function GroupHead({ group, options, onSave }) {
  const [draft, setDraft] = useState(null);
  if (draft) {
    return (
      <div className="kt-comp is-open">
        <div className="grid grid-cols-2 gap-1.5">
          <Field label={`Subject of all ${group.entries.length}`}><SubjectSelect label="Subject of all" value={draft.subject} onChange={(subject) => setDraft({ ...draft, subject })} options={options} /></Field>
          <Field label={`Grade of all ${group.entries.length}`}><GradeSelect label="Grade of all" value={draft.grade} onChange={(grade) => setDraft({ ...draft, grade })} /></Field>
        </div>
        <div className="flex justify-end gap-1 mt-1">
          <button type="button" className="kt-rules-ghost" onClick={() => setDraft(null)}>Cancel</button>
          <button type="button" className="kt-rules-ghost" disabled={!draft.subject.trim() || !draft.grade} onClick={() => { onSave(draft); setDraft(null); }}><Check size={13} /> Change all {group.entries.length}</button>
        </div>
      </div>
    );
  }
  return (
    <span className="flex items-center text-[11.5px] font-bold kt-team-body">
      {group.title}
      {onSave && <button type="button" className="kt-rules-ghost" aria-label={`Change the subject or grade of all ${group.entries.length} in ${group.title}`} title="Change the subject or grade of all of these" onClick={() => setDraft({ subject: group.subject, grade: group.grade })}><Pencil size={13} /></button>}
    </span>
  );
}

const STATUS = { review: ['Please check', 'kt-rules-warn'], confirmed: ['Confirmed', 'kt-team-accent'], failed: ['Could not be read', 'kt-rules-warn'] };

function Guide({ path, rec, options, onChange, onReadAgain }) {
  const [open, setOpen] = useState(false);
  const [label, tone] = STATUS[rec.status] || STATUS.failed;
  const groups = useMemo(() => groupsOf(rec.entries), [rec.entries]);
  const gaps = rec.entries.filter((e) => entryGaps(e).length).length;
  return (
    <li className="kt-rule-row is-stacked">
      <span className="flex items-start gap-2">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-semibold kt-team-strong" title={path}>{nameOf(path)}</span>
          <span className={`block text-[11.5px] ${tone}`}>{label}{rec.entries.length ? ` · ${rec.entries.length} competencies (${groups.map((g) => g.title).join('; ')})` : ''}</span>
          {rec.error && <span className="block text-[11.5px] kt-team-muted">{rec.error}</span>}
          {rec.status === 'review' && rec.how === 'ai' && <span className="block text-[11.5px] kt-team-muted">The AI copied these from the text; KaTuroDesk kept only the ones that are word for word in the file.</span>}
          {rec.status === 'review' && rec.unclear > 0 && <span className="block text-[11.5px] kt-rules-warn">{rec.unclear} could not be read clearly: left out, or listed with no week. Compare with your guide.</span>}
          {rec.status === 'review' && rec.missing && <span className="block text-[11.5px] kt-rules-warn">No competency was read for {rec.missing} of this file. Compare with your guide before you confirm.</span>}
          {rec.status === 'review' && rec.warnings?.map((w) => <span key={w} className="block text-[11.5px] kt-rules-warn">{w}</span>)}
          {rec.cut && <span className="block text-[11.5px] kt-rules-warn">The file is very long: only its first part was read. Split it by grade or quarter.</span>}
        </span>
        <button type="button" className="kt-rules-ghost" onClick={onReadAgain} aria-label={`Read ${nameOf(path)} again`} title="Read it again (your corrections start over)"><RefreshCw size={13} /></button>
      </span>
      {rec.entries.length > 0 && (
        <span className="flex items-center gap-1 mt-1">
          <button type="button" className="kt-rules-ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide the list' : rec.status === 'confirmed' ? 'See the list' : 'Check the list'}</button>
          <span className="flex-1" />
          {rec.status === 'confirmed'
            ? <button type="button" className="kt-rules-ghost" onClick={() => onChange((lib) => reopenFile(lib, path))}>Change it</button>
            : open && <button type="button" className="kt-team-go rounded-xl px-3 py-1.5 text-[12px] font-bold disabled:opacity-50" disabled={gaps > 0} title={gaps ? `${gaps} still need a subject or a grade` : ''} onClick={() => onChange((lib) => confirmFile(lib, path))}>Confirm {rec.entries.length}</button>}
        </span>
      )}
      {open && (
        <div className="mt-1 max-h-96 overflow-y-auto space-y-2">
          {rec.status !== 'confirmed' && <FillBlanks entries={rec.entries} options={options} onFill={(ids, patch) => onChange((lib) => editEntries(lib, path, ids, patch))} />}
          {groups.map((g) => (
            <div key={g.key}>
              <GroupHead group={g} options={options} onSave={rec.status === 'confirmed' ? null : (patch) => onChange((lib) => editEntries(lib, path, g.entries.map((e) => e.id), patch))} />
              <ul className="space-y-1">
                {g.entries.map((e) => (rec.status === 'confirmed'
                  ? <li key={e.id} className="kt-comp"><span className="min-w-0"><span className="block text-[12px] leading-snug kt-team-strong">{competencyLine(e)}</span><span className="block text-[11px] kt-team-muted">{[e.topic, e.term || 'no term', e.weeks.length ? `week ${e.weeks.join(', ')}` : 'no week'].filter(Boolean).join(' · ')}</span></span></li>
                  : <Entry key={e.id} entry={e} options={options} onSave={(patch) => onChange((lib) => editEntries(lib, path, [e.id], patch))} onRemove={() => onChange((lib) => removeEntry(lib, path, e.id))} />))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </li>
  );
}

/** 1. Learning Materials › Competency library: the guides read, and the teacher's review of each. */
function CompetencyLibrary({ library }) {
  const { lib, files, home, busy, error, change, addFile, readAgain } = library;
  const classes = useDeskStore((s) => s.myClasses);
  const [picking, setPicking] = useState(false);
  const guides = Object.entries(lib?.files || {});
  const options = useMemo(() => subjectOptions(classes, lib, '11'), [classes, lib]);
  const choices = files.map((f) => f.path).filter((p) => GUIDE.test(p) && !isUnder(p, COMPETENCY_DIR) && !/^KaTuro (Backups|Outputs)\//i.test(p) && !nameOf(p).startsWith('~$') && p !== LIBRARY_FILE);
  if (!home) return null;
  return (
    <section aria-label="Competency library">
      <h3 className={head}><BookOpenCheck size={13} /> Competency library</h3>
      <p className="text-[11.5px] leading-snug kt-team-muted mb-2">Your curriculum guides and Budgets of Work in 1. Learning Materials › Competency library. Each is read once; check the list and confirm it. Lesson plans use only what you confirmed. A file you change is read again and needs a new Confirm.</p>
      <ul className="kt-rule-list">
        {guides.map(([path, rec]) => <Guide key={`${path}|${rec.mtime}|${rec.size}|${rec.readId}`} path={path} rec={rec} options={options} onChange={(fn) => change(path, rec, fn)} onReadAgain={() => readAgain(path)} />)}
      </ul>
      {lib && !guides.length && !busy && <p className="text-[12px] kt-rules-warn">No guide yet. Put your curriculum guide or Budget of Work in that folder, or read one from your KaTuro folder.</p>}
      {busy && <p className="text-[12px] kt-team-accent" role="status">Reading {busy}…</p>}
      {error && <p className="text-[12px] kt-rules-warn" role="alert">{error}</p>}
      {lib?.note && <p className="text-[12px] kt-rules-warn" role="alert">{lib.note}</p>}
      <button type="button" className="kt-rules-ghost mt-1" disabled={Boolean(busy)} onClick={() => setPicking(true)}><FilePlus2 size={13} /> Read a file</button>
      {picking && <FilePicker title="Choose a curriculum guide or Budget of Work (a copy goes in the library)" files={choices} onClose={() => setPicking(false)} onPick={(p) => { setPicking(false); addFile(p); }} />}
    </section>
  );
}

/** The Lesson Plan Maker's own part of its panel: the week of all classes, the form for one, and the Competency library they take from. */
export default function LessonPlanPanel({ onStart }) {
  const library = useCompetencyLibrary();
  const classes = useDeskStore((s) => s.myClasses);
  return (
    <>
      {library.home && library.lib && classes.length > 0 && <Suspense fallback={null}><WeekPlans library={library} onStart={onStart} /></Suspense>}
      <LessonPlanForm library={library} onStart={onStart} />
      <CompetencyLibrary library={library} />
    </>
  );
}
