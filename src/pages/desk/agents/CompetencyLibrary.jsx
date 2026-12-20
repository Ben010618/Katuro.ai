import { useMemo, useState } from 'react';
import { BookOpenCheck, Check, FilePlus2, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { useDeskStore } from '../../../store/deskStore';
import { gradeKey, subjectKey, weeksIn } from '../../../services/desk/teaching/learningAreas';
import { LIBRARY_FILE, competencyLine, confirmFile, editEntries, entryGaps, groupsOf, removeEntry, reopenFile } from '../../../services/desk/teaching/competencyLibrary';
import { COMPETENCY_DIR, isUnder } from '../../../services/desk/katuroFolders';
import { FilePicker } from './RobotExtras';
import { Field, GradeSelect, PeriodSelect, SubjectSelect } from './lessonFields';
import { subjectOptions } from './lessonOptions';

const GUIDE = /\.(docx|xlsx|xlsm|xls|csv|pdf|txt)$/i;
const nameOf = (p) => String(p).split('/').pop();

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
export default function CompetencyLibrary({ library }) {
  const { lib, files, home, busy, error, change, addFile, readAgain } = library;
  const classes = useDeskStore((s) => s.myClasses);
  const [picking, setPicking] = useState(false);
  const guides = Object.entries(lib?.files || {});
  const options = useMemo(() => subjectOptions(classes, lib, '11'), [classes, lib]);
  const choices = files.map((f) => f.path).filter((p) => GUIDE.test(p) && !isUnder(p, COMPETENCY_DIR) && !/^KaTuro (Backups|Outputs)\//i.test(p) && !nameOf(p).startsWith('~$') && p !== LIBRARY_FILE);
  if (!home) return null;
  return (
    <section aria-label="Competency library">
      <h3 className="kt-rules-title"><BookOpenCheck size={13} /> Competency library</h3>
      <p className="text-[11.5px] leading-snug kt-team-muted mb-2">Your curriculum guides and Budgets of Work in 1. Learning Materials › Competency library. Each is read once; check the list and confirm it. Your lesson plans take their competencies from here, only what you confirmed. A file you change is read again and needs a new Confirm.</p>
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
