import { useMemo, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, ChevronRight, FileText, ListChecks, Presentation, RotateCcw, Trash2 } from 'lucide-react';
import { useDeskStore } from '../../../store/deskStore';
import { openInDefaultApp } from '../../../services/localFileSystem';
import { GRADES, gradeLabel } from '../../../services/desk/teaching/learningAreas';
import { competencyLine } from '../../../services/desk/teaching/competencyLibrary';
import { ILAW, edited, forClass, missingIn, planCompetencies, planTitle } from '../../../services/desk/teaching/planList';
import { Field, GradeSelect, PeriodSelect, SubjectSelect } from './lessonFields';
import { STATUS, subjectOptions } from './lessonOptions';

const nameOf = (p) => String(p).split('/').pop();

/** The competencies of a lesson plan: the guide's for that week, or the ones the teacher ticks from the library. */
function Competencies({ plan, found, onChange }) {
  const [open, setOpen] = useState(false);
  const own = plan.competencies.length > 0;
  const choosing = open || found.status === 'ask';
  const ticked = own ? plan.competencies : found.items.map(competencyLine);
  const toggle = (line) => onChange({ competencies: ticked.includes(line) ? ticked.filter((x) => x !== line) : [...ticked, line] });
  const guides = [...new Set(found.items.map((c) => nameOf(c.source || '')).filter(Boolean))].join(', ');
  return (
    <div className="mt-2 text-[12px] leading-snug" aria-live="polite">
      <span className="flex items-center gap-1 text-[11.5px] font-semibold kt-team-body mb-0.5"><ListChecks size={12} /> Learning competencies</span>
      {found.why && <p className={found.status === 'fill' ? 'kt-team-muted' : 'kt-rules-warn'}>{found.why}</p>}
      {found.status === 'ok' && (
        <>
          <ul className="space-y-0.5 kt-team-body">
            {found.items.map((c) => <li key={competencyLine(c)} className="flex gap-1.5"><Check size={13} className="kt-team-accent flex-none mt-0.5" /> <span className="min-w-0">{competencyLine(c)}</span></li>)}
          </ul>
          <p className="kt-team-muted text-[11px] mt-0.5">{own ? 'You chose these' : `Your guide's for Week ${plan.week}`}{guides ? `, from ${guides}` : ''}.</p>
        </>
      )}
      {found.options.length > 0 && found.status !== 'ask' && (
        <span className="flex flex-wrap">
          <button type="button" className="kt-rules-ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {open ? 'Done choosing' : 'Choose from the library'}</button>
          {own && <button type="button" className="kt-rules-ghost" onClick={() => onChange({ competencies: [] })}><RotateCcw size={13} /> Use the guide&apos;s for this week</button>}
        </span>
      )}
      {choosing && found.options.length > 0 && (
        <div className="max-h-56 overflow-y-auto space-y-1 mt-1" role="group" aria-label="Competencies to choose from">
          {found.options.map((c) => {
            const line = competencyLine(c);
            return (
              <label key={line} className="flex gap-1.5 kt-team-body">
                <input type="checkbox" className="flex-none self-start mt-0.5" checked={ticked.includes(line)} onChange={() => toggle(line)} />
                <span className="min-w-0">{line}<span className="kt-team-muted">{c.topic ? ` · ${c.topic}` : ''}{c.weeks.length ? ` · week ${c.weeks.join(', ')}` : ''}</span></span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** One lesson plan of the Lesson Plan Maker's list (a tap of +). */
export default function PlanCard({ plan, number, library, templates, open, onOpen, onRun, running }) {
  const { lib, files } = library;
  const classes = useDeskStore((s) => s.myClasses);
  const handle = useDeskStore((s) => s.workspace?.handle);
  const update = useDeskStore((s) => s.updateLessonPlan);
  const remove = useDeskStore((s) => s.removeLessonPlan);
  const saveAgentRules = useDeskStore((s) => s.saveAgentRules);
  const [openError, setOpenError] = useState('');
  const busy = plan.status === 'queued' || plan.status === 'making';
  const found = useMemo(() => (lib ? planCompetencies(lib, files, plan) : null), [lib, files, plan]);
  const change = (patch) => update(plan.id, edited(plan, patch));
  const multigrade = [...new Set(classes.map((c) => gradeLabel(c.grade)))].filter((g) => g && !GRADES.includes(g));
  const gone = plan.template !== ILAW && !templates.includes(plan.template);
  const setTemplate = (template) => {
    change({ template });
    // The chat's lesson plans and the next + use the template chosen last.
    const rules = useDeskStore.getState().agentRules['lesson-plan'] || {};
    saveAgentRules('lesson-plan', { values: { ...rules.values, template: template === ILAW ? '' : template }, byClass: rules.byClass, notes: rules.notes });
  };
  const show = (path) => {
    setOpenError('');
    openInDefaultApp(handle, path).catch(() => setOpenError(`${nameOf(path)} could not be opened. It may have been moved or renamed.`));
  };
  const before = found?.status === 'ok' && !gone ? ['Ready to make', 'kt-team-accent'] : [missingIn(plan) ? 'Fill it in' : 'Needs you', 'kt-rules-warn'];
  const [state, tone] = STATUS[plan.status] || (found ? before : ['', '']);
  const title = planTitle(plan);

  return (
    <li className="kt-rule-row is-stacked">
      <span className="flex items-start gap-2">
        <button type="button" className="min-w-0 flex-1 flex items-start gap-1.5 text-left" aria-expanded={open} onClick={onOpen}>
          {open ? <ChevronDown size={15} className="flex-none mt-0.5" /> : <ChevronRight size={15} className="flex-none mt-0.5" />}
          <span className="min-w-0">
            <span className="block text-[13px] font-bold kt-team-strong">{number}. {title}</span>
            <span className={`block text-[11.5px] font-semibold ${tone}`}>{state}</span>
          </span>
        </button>
        {!busy && <button type="button" className="kt-rules-ghost" aria-label={`Remove ${title} from the list`} title="Remove from the list (its files stay)" onClick={() => remove(plan.id)}><Trash2 size={14} /></button>}
      </span>
      {plan.note && <span className="flex gap-1.5 text-[11.5px] kt-rules-warn"><AlertTriangle size={13} className="flex-none mt-0.5" /> <span className="min-w-0">{plan.note}</span></span>}
      {plan.status === 'made' && (
        <span className="flex flex-wrap gap-1">
          {plan.files.filter((p) => /\.(docx|pptx)$/i.test(p)).map((p) => {
            const slides = /\.pptx$/i.test(p);
            return <button key={p} type="button" className="kt-rules-ghost" title={p} onClick={() => show(p)}>{slides ? <Presentation size={13} /> : <FileText size={13} />} Open the {slides ? 'slides' : 'lesson plan'}</button>;
          })}
          <button type="button" className="kt-rules-ghost" disabled={running} title={running ? 'Wait until the list is done' : 'The files made before stay'} onClick={onRun}><RotateCcw size={13} /> Make again</button>
        </span>
      )}
      {openError && <span className="text-[11.5px] kt-rules-warn" role="alert">{openError}</span>}

      {open && (
        <fieldset disabled={busy} className="min-w-0">
          <legend className="sr-only">{title}</legend>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Subject"><SubjectSelect label="Subject" value={plan.subject} onChange={(v) => change(forClass(v, plan.grade, classes))} options={subjectOptions(classes, lib, plan.grade)} /></Field>
            <Field label="Grade level"><GradeSelect label="Grade level" value={plan.grade} onChange={(v) => change(forClass(plan.subject, v, classes))} more={multigrade} /></Field>
            <Field label="Term or quarter"><PeriodSelect label="Term or quarter" value={plan.term} onChange={(v) => change({ term: v, competencies: [] })} /></Field>
            <span className="grid grid-cols-2 gap-2">
              <Field label="Week"><input className="kt-field" inputMode="numeric" maxLength={2} aria-label="Week" placeholder="e.g. 3" value={plan.week} onChange={(e) => change({ week: e.target.value.replace(/\D/g, ''), competencies: [] })} /></Field>
              <Field label="Sessions">
                <select className="kt-field" aria-label="Sessions" value={plan.sessions} onChange={(e) => change({ sessions: e.target.value })}>{['1', '2', '3', '4', '5'].map((n) => <option key={n} value={n}>{n}</option>)}</select>
              </Field>
            </span>
          </div>
          {found && <Competencies key={`${plan.subject}|${plan.grade}|${plan.term}`} plan={plan} found={found} onChange={change} />}
          <div className="mt-2">
            <Field label="Template (followed exactly; a copy is filled, yours never changes)">
              <select className="kt-field" aria-label="Template" value={plan.template} onChange={(e) => setTemplate(e.target.value)}>
                {gone && <option value={plan.template}>{nameOf(plan.template)} (not in your folder now)</option>}
                {templates.map((p) => <option key={p} value={p}>{nameOf(p)}</option>)}
                <option value={ILAW}>ILAW (KaTuro&apos;s own)</option>
              </select>
            </Field>
            {gone && <p className="text-[11.5px] kt-rules-warn mt-0.5">Choose another template, or put it back in 2. Lesson Plans › Lessonplan templates.</p>}
          </div>
        </fieldset>
      )}
    </li>
  );
}
