import { useMemo, useState } from 'react';
import { CalendarRange, Check, ChevronDown, ChevronRight, ClipboardList, FileText, Presentation, RefreshCw, Square } from 'lucide-react';
import { useDeskStore, useDeskPick, workspaceIdOf } from '../../../store/deskStore';
import { useAuth } from '../../../hooks/useAuth';
import { openInDefaultApp } from '../../../services/localFileSystem';
import { addDays, isoDay, mondayOf } from '../../../services/desk/teaching/teachingDay';
import { PERIODS, gradeLabel, gradesOf, weeksIn } from '../../../services/desk/teaching/learningAreas';
import { areasOf, competencyLine, saveSpread, spreadWeeks, textKey } from '../../../services/desk/teaching/competencyLibrary';
import { NEEDS, optionsIn, paceFor, paceOf, pickKey, rowTitle, toMake, weekJob, weekRows, weekToPlan } from '../../../services/desk/teaching/weekPlans';
import { startWeekPlans, stopWeekPlans } from '../teaching/assistantEngine';
import { runChatTurn } from '../runChatTurn';

const MADE = { ready: ['Ready', 'kt-team-accent'], none: ['Not made yet', 'kt-team-muted'], making: ['Being made now…', 'kt-team-accent'], queued: ['Waiting its turn', 'kt-team-muted'], failed: ['Could not be made', 'kt-rules-warn'], changed: ['Changed since it was made', 'kt-rules-warn'] };
const FROM = { list: 'From your own lesson list in My classes.', pick: 'You chose these for this week.', spread: 'By the weeks you set: your guide names none.' };
const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
const behindText = ({ weeks, meetings }) => [weeks && `${weeks} week${weeks > 1 ? 's' : ''} behind`, meetings && `${meetings} meeting${meetings > 1 ? 's' : ''} behind`].filter(Boolean).join(', ');

/** A list of competencies to tick. */
function Choices({ options, button, onUse }) {
  const [chosen, setChosen] = useState([]);
  return (
    <div>
      <div className="max-h-48 overflow-y-auto space-y-1">
        {options.map((c) => {
          const line = competencyLine(c);
          return <label key={line} className="flex gap-1.5 text-[12px] kt-team-body"><input type="checkbox" checked={chosen.includes(line)} onChange={() => setChosen(chosen.includes(line) ? chosen.filter((x) => x !== line) : [...chosen, line])} /> <span>{line}{c.topic ? ` · ${c.topic}` : ''}{c.weeks.length ? ` · week ${c.weeks.join(', ')}` : ''}</span></label>;
        })}
      </div>
      <button type="button" className="kt-rules-ghost" disabled={!chosen.length} onClick={() => onUse(chosen)}><Check size={13} /> {button}</button>
    </div>
  );
}

/** The quarter (or term) and week of a guide this week, when the calendar cannot tell. */
function WhichWeek({ row, onSet }) {
  const [term, setTerm] = useState(/^Quarter/.test(row.term) ? row.term : '');
  const [week, setWeek] = useState('');
  const n = Number(week);
  return (
    <div>
      <p className="text-[12px] kt-team-body mb-1">{row.quarters ? 'This guide goes by quarters. Which quarter and week are you in on this week? You are asked once; the next weeks follow.' : 'KaTuroDesk has no school calendar for this date yet. Which term and week is it? The next weeks follow.'}</p>
      <div className="flex items-center gap-1.5">
        <select className="kt-field" aria-label="Quarter or term" value={term} onChange={(e) => setTerm(e.target.value)}>
          <option value="">Choose</option>
          {PERIODS.filter((p) => !row.quarters || /^Quarter/.test(p)).map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <input className="kt-field" inputMode="numeric" maxLength={2} aria-label="Week of the guide" placeholder="Week" value={week} onChange={(e) => setWeek(e.target.value)} />
        <button type="button" className="kt-rules-ghost" disabled={!term || !(Number.isInteger(n) && n >= 1 && n <= 45)} onClick={() => onSet({ term, week: n })}><Check size={13} /> Save</button>
      </div>
    </div>
  );
}

/** The weeks of a guide that names none: suggested evenly in its order, changed and saved once by the teacher. */
function SetWeeks({ row, onSave }) {
  const { options } = row;
  const areas = areasOf(options);
  const [weeks, setWeeks] = useState('10');
  const [each, setEach] = useState(areas.length > 0);
  const [own, setOwn] = useState({}); // the weeks the teacher typed
  const n = Math.min(20, Math.max(1, Number(weeks) || 10));
  const by = useMemo(() => spreadWeeks(options, n, each), [options, n, each]);
  const of = (e) => own[textKey(e.text)] ?? by[textKey(e.text)].join(', ');
  const empty = options.filter((e) => !weeksIn(of(e), true).length).length;
  const first = (e) => weeksIn(of(e), true)[0] || 99;
  return (
    <div>
      <p className="text-[12px] kt-team-body mb-1">Your guide does not say which week each competency is for. This is only a suggestion, in your guide&apos;s order: change what you need, then save it once.</p>
      <div className="flex flex-wrap items-center gap-2 text-[12px] kt-team-body">
        <label className="flex items-center gap-1.5">Weeks in the term <input className="kt-field" style={{ width: 52 }} inputMode="numeric" maxLength={2} aria-label="Weeks in the term" value={weeks} onChange={(e) => { setWeeks(e.target.value); setOwn({}); }} /></label>
        {areas.length > 0 && <label className="flex items-center gap-1.5"><input type="checkbox" checked={each} onChange={(e) => { setEach(e.target.checked); setOwn({}); }} /> A part of each area every week ({areas.join(', ')})</label>}
      </div>
      <ul className="max-h-64 overflow-y-auto space-y-1 mt-1.5">
        {[...options].sort((a, b) => (Object.keys(own).length ? 0 : first(a) - first(b))).map((e) => (
          <li key={e.text} className="kt-comp">
            <input className="kt-field" style={{ width: 64, flex: 'none' }} aria-label={`Weeks of: ${e.text}`} value={of(e)} onChange={(x) => setOwn({ ...own, [textKey(e.text)]: x.target.value })} />
            <span className="min-w-0 text-[12px] leading-snug kt-team-strong">{competencyLine(e)}{e.topic ? <span className="kt-team-muted"> · {e.topic}</span> : null}</span>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2 mt-1">
        {empty > 0 && <span className="kt-rules-warn flex-1">{empty} without a week: never planned by itself.</span>}
        <button type="button" className="kt-rules-ghost" onClick={() => onSave({ weeks: n, each, by: Object.fromEntries(options.map((e) => [textKey(e.text), weeksIn(of(e), true)])) })}><Check size={13} /> Save these weeks</button>
      </div>
    </div>
  );
}

/** One lesson plan of the week, or a class that needs the teacher first. */
function Row({ row, monday, act }) {
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const plan = row.status === 'plan';
  const [status, tone] = plan ? MADE[row.made] : [`${row.forGrade ? `${row.forGrade}: ` : ''}${NEEDS[row.status]}`, 'kt-rules-warn'];
  const behind = [...new Set(row.classes.map((p) => behindText(p.behind)).filter(Boolean))];
  const title = rowTitle(row);
  const file = row.files?.[0];
  const byGuide = plan && (row.from === 'guide' || row.from === 'spread');
  const grades = gradesOf(row.grade).map((g) => gradeLabel(g));
  const fixed = row.status === 'waiting' || row.status === 'no_guide' || row.status === 'no_classes';
  return (
    <li className="kt-rule-row is-stacked">
      <button type="button" className="flex items-start gap-1.5 text-left w-full" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={14} className="kt-team-muted flex-none mt-0.5" /> : <ChevronRight size={14} className="kt-team-muted flex-none mt-0.5" />}
        <span className="min-w-0 flex-1">
          <span className="block text-[12.5px] font-semibold kt-team-strong">{title}</span>
          <span className="block text-[11.5px] kt-team-muted">{[row.week && !['which_week', 'no_classes'].includes(row.status) ? `${row.term} Week ${row.week}` : '', plan && `${row.items.length} competenc${row.items.length === 1 ? 'y' : 'ies'}`, plan && `${row.sessions} session${row.sessions === 1 ? '' : 's'}`, ...behind].filter(Boolean).join(' · ')}</span>
        </span>
        <span className={`flex-none text-[11.5px] font-semibold ${tone}`}>{status}</span>
      </button>
      {open && (
        <div className="mt-2 pl-5 space-y-1.5 text-[12px] leading-snug kt-team-body">
          {plan && <ul className="space-y-0.5">{row.items.map((c) => <li key={competencyLine(c)} className="flex gap-1.5"><Check size={13} className="kt-team-accent flex-none mt-0.5" /> {competencyLine(c)}</li>)}</ul>}
          {plan && FROM[row.from] && <p className="kt-team-muted">{FROM[row.from]}</p>}
          {row.madeFor && <p className="kt-team-muted">Made for {row.madeFor} sessions; there {row.sessions === 1 ? 'is' : 'are'} {row.sessions} this week.</p>}
          {row.note && <p className={row.made === 'failed' ? 'kt-rules-warn' : 'kt-team-muted'}>{row.note}</p>}
          {row.made === 'changed' && <p className="kt-team-muted">It was made for other competencies. Making it again gives a new file; the old one stays.</p>}
          {row.status === 'waiting' && <p>Check and confirm its guide in the Competency library below.</p>}
          {row.status === 'no_guide' && <p>{row.terms?.length ? `Your library has this class for ${row.terms.join(', ')} only. Add the guide for ${row.term}.` : 'Add its curriculum guide or Budget of Work to the Competency library below. Nothing is made up.'}</p>}
          {row.status === 'past' && <p>No new competency in your guide for this week: use it for review, or choose what to teach.</p>}
          {row.why === 'own_list' && <p>Your own lesson list has {row.missing.map((t) => `"${t}"`).join(', ')}, which is not in your confirmed competencies.</p>}
          {row.why === 'no_week' && <p>Your guide has no competency for Week {row.week}.</p>}
          {row.why === 'no_term' && <p>Your guide does not say the term of its competencies.</p>}
          {row.status === 'strand' && <p>Your guide has more than one strand in this week. Which does this class take? You are asked once.</p>}
          {row.status === 'strand' && <span className="flex flex-wrap gap-1">{row.strands.map((s) => <button key={s} type="button" className="kt-rules-ghost" onClick={() => act.pace(row, { strand: s })}>{s}</button>)}</span>}
          {row.status === 'which_week' && <WhichWeek row={row} onSet={(a) => act.pace(row, { anchor: { ...a, monday } })} />}
          {row.status === 'set_weeks' && <SetWeeks row={row} onSave={(spread) => act.spread(row, spread)} />}
          {row.forGrade && !fixed && <p className="kt-team-muted">One lesson plan for all its grades is made once {row.forGrade} is set too.</p>}
          {(row.status === 'choose' || row.status === 'past' || choosing) && (plan ? grades : [row.forGrade || row.grade]).map((g) => (
            <div key={g}>
              {grades.length > 1 && <p className="font-semibold">{g}</p>}
              <Choices options={(!plan && row.options) || act.options(row, g)} button="Use these this week" onUse={(list) => { act.pace(row, { picks: { [pickKey(monday, row.classes[0].cls, g)]: list } }); setChoosing(false); }} />
            </div>
          ))}

          {plan && (
            <span className="flex flex-wrap gap-1 -ml-2">
              {row.made !== 'making' && row.made !== 'queued' && <button type="button" className="kt-rules-ghost" onClick={() => act.make([row])}><RefreshCw size={13} /> {row.made === 'ready' || row.made === 'changed' ? 'Make again' : 'Make this one'}</button>}
              {file && <button type="button" className="kt-rules-ghost" onClick={() => act.open(file)}><FileText size={13} /> Open</button>}
              {file && row.made === 'ready' && <button type="button" className="kt-rules-ghost" onClick={() => act.slides(row, file)}><Presentation size={13} /> Make slides</button>}
              {file && row.made === 'ready' && <button type="button" className="kt-rules-ghost" onClick={() => act.test(row, file)}><ClipboardList size={13} /> Make a test</button>}
            </span>
          )}
          {!fixed && (
            <span className="flex flex-wrap gap-1 -ml-2">
              {(byGuide || row.status === 'past' || row.why === 'no_week') && row.week > 1 && <button type="button" className="kt-rules-ghost" title="These classes have not finished it: the weeks after it follow" onClick={() => act.pace(row, { anchor: { term: row.term, week: row.week - 1, monday } })}>Stay on Week {row.week - 1}</button>}
              {byGuide && <button type="button" className="kt-rules-ghost" onClick={() => act.pace(row, { anchor: { term: row.term, week: row.week + 1, monday } })}>Go to Week {row.week + 1}</button>}
              {plan && <button type="button" className="kt-rules-ghost" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>Choose other competencies</button>}
              {row.from === 'pick' && <button type="button" className="kt-rules-ghost" onClick={() => act.pace(row, { picks: Object.fromEntries(grades.map((g) => [pickKey(monday, row.classes[0].cls, g), undefined])) })}>Undo my choice</button>}
              {(row.from === 'list' || row.why === 'own_list') && <button type="button" className="kt-rules-ghost" onClick={() => act.pace(row, { follow: 'guide' })}>Follow my guide instead</button>}
              {act.follows(row) && <button type="button" className="kt-rules-ghost" onClick={() => act.pace(row, { follow: undefined })}>Use my own lesson list</button>}
            </span>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * "This week's lesson plans": one row per lesson plan for all of My classes (weekPlans.planWeek), made one after the
 * other in the background (assistantEngine.startWeekPlans). library: LessonPlanPanel's useCompetencyLibrary().
 */
export default function WeekPlans({ library, onStart }) {
  const { lib, files, save } = library;
  const s = useDeskPick('workspace', 'myClasses', 'lessonSequences', 'teachingLog', 'classPace', 'preparedLessons', 'weekRun', 'isGenerating', 'setClassPace');
  const { user, profile } = useAuth();
  const [error, setError] = useState('');
  const today = isoDay();
  const thisWeek = mondayOf(today);
  // On Saturday and Sunday a teacher prepares the week that comes.
  const [next, setNext] = useState(() => weekToPlan(today) !== thisWeek);
  const monday = next ? addDays(thisWeek, 7) : thisWeek;
  const run = s.weekRun;

  const rows = useMemo(() => weekRows({ myClasses: s.myClasses, lessonSequences: s.lessonSequences, teachingLog: s.teachingLog, classPace: s.classPace, preparedLessons: s.preparedLessons, weekRun: run }, monday, { lib, files, wsId: workspaceIdOf(s.workspace) }),
    [s.myClasses, s.workspace, s.teachingLog, s.lessonSequences, s.classPace, s.preparedLessons, run, lib, files, monday]);
  const todo = toMake(rows);
  const working = run && !run.finished;
  const left = (run?.queued?.length || 0) + (run?.now ? 1 : 0);

  const act = {
    pace: (row, patch) => s.setClassPace(row.classes.map((p) => p.cls.id), paceFor(row.classes[0].cls), patch),
    spread: (row, spread) => save((x) => saveSpread(x, { subject: row.subject, grade: row.forGrade || row.grade, term: row.term }, spread)),
    options: (row, grade) => optionsIn(lib, { subject: row.subject, grade }, row.term, files),
    follows: (row) => row.classes.every((p) => paceOf(s.classPace, p.cls).follow === 'guide' && s.lessonSequences[p.cls.id]?.items?.length),
    make: (list) => { setError(''); startWeekPlans(list.map(weekJob)); },
    open: (f) => openInDefaultApp(useDeskStore.getState().workspace?.handle, f.path).then(() => setError(''), () => setError('That file could not be opened. It may have been moved or renamed.')),
    slides: (row, f) => {
      onStart();
      runChatTurn({ text: `Make the slides from ${f.name}.`, attachments: [], user, profile, confirmedPlan: { reply: '', tasks: [{ id: 't1', tool: 'make_slides', label: `Slides for ${row.subject} ${row.grade}, ${row.term} Week ${row.week}`, args: { topic: '', subject: row.subject, gradeLevel: row.grade, lessonPath: f.path } }] } });
    },
    // The test asks its class and score column in the chat.
    test: (row, f) => { onStart(); runChatTurn({ text: `Make a test from the attached lesson plan for ${row.grade} ${row.subject}.`, attachments: [f.path], user, profile }); },
  };

  return (
    <section aria-label="Lesson plans of the week">
      <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] kt-team-accent mb-1.5"><CalendarRange size={13} /> {next ? 'Next' : 'This'} week&apos;s lesson plans</h3>
      <div className="flex items-center gap-1 mb-2" role="group" aria-label="Week">
        {[[false, 'This week', thisWeek], [true, 'Next week', addDays(thisWeek, 7)]].map(([v, name, from]) => (
          <button key={name} type="button" className={`kt-rules-ghost ${next === v ? 'kt-team-chip font-bold' : ''}`} aria-pressed={next === v} onClick={() => setNext(v)}>{name} ({day(from)} to {day(addDays(from, 4))})</button>
        ))}
      </div>
      <ul className="kt-rule-list">{rows.map((r) => <Row key={r.classes.map((p) => p.cls.id).join()} row={r} monday={monday} act={act} />)}</ul>
      <div className="mt-2" aria-live="polite">
        {working && !run.paused && <p className="text-[12px] kt-team-accent" role="status">Making your lesson plans: {run.done + run.failed} of {run.total} done. You can close this and keep working.</p>}
        {working && run.paused && <p className="text-[12px] kt-rules-warn" role="alert">Paused: {run.paused} {left} left.</p>}
        {run?.finished && run.total > 0 && <p className="text-[12px] kt-team-accent" role="status">{run.done} lesson plan{run.done === 1 ? '' : 's'} made{run.failed ? `, ${run.failed} could not be made (open it to see why)` : ''}. Please review them before class.</p>}
        {error && <p className="text-[12px] kt-rules-warn" role="alert">{error}</p>}
      </div>
      <div className="flex items-center gap-2 mt-1">
        <span className="flex-1 text-[11px] kt-team-muted">Classes with the same competencies share one lesson plan. They are made one at a time, with the template you chose in the rules below.</span>
        {working && <button type="button" className="kt-rules-ghost" onClick={stopWeekPlans}><Square size={12} /> Stop</button>}
        {working && run.paused && <button type="button" className="kt-team-go rounded-xl px-4 py-2 text-[13px] font-bold" onClick={() => startWeekPlans([])}>Go on ({left})</button>}
        {(!working || todo.length > 0) && <button type="button" className="kt-team-go rounded-xl px-4 py-2 text-[13px] font-bold disabled:opacity-50" disabled={!todo.length} onClick={() => act.make(todo)}>{todo.length ? `Make ${todo.length === 1 ? 'the lesson plan' : `all lesson plans (${todo.length})`}` : 'All are made'}</button>}
      </div>
    </section>
  );
}
