import { useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, FileText, Grid3x3, KeyRound, ListChecks, RotateCcw, Table2, Trash2, Users } from 'lucide-react';
import { useDeskStore } from '../../../store/deskStore';
import { openInDefaultApp } from '../../../services/localFileSystem';
import { AGENT_RULES, classOf } from '../../../services/desk/agents/agentRules';
import { TEST_KEYS_DIR, TEST_QUESTIONS_DIR, TEST_SHEETS_DIR, TEST_TOS_DIR, isUnder } from '../../../services/desk/katuroFolders';
import { edited } from '../../../services/desk/teaching/planList';
import { columnOf, forRecord, lessonChoices, missingInTest, sheetItems, testTitle } from '../../../services/desk/teaching/testList';
import { Field } from './lessonFields';
import { STATUS } from './lessonOptions';
import { RuleRow } from './RuleRow';

const PARTS = AGENT_RULES['test-maker'].rules.filter((r) => r.type !== 'locked');
const OPENS = [[TEST_QUESTIONS_DIR, 'the test', FileText], [TEST_SHEETS_DIR, 'the bubble sheets', Grid3x3], [TEST_KEYS_DIR, 'the answer key', KeyRound], [TEST_TOS_DIR, 'the TOS', Table2]];
const sectionOf = (r) => [r.cls.gradeLevel, r.cls.section].filter(Boolean).join(' ');
const nameOf = (p) => String(p).split('/').pop();

/** "20 multiple choice, 5 matching" */
const partsText = (p) => [[p.mcItems, 'multiple choice'], [p.tfItems, 'true or false'], [p.matchItems, 'matching'], [p.idItems, 'identification'], [p.essayItems, 'essay']]
  .filter(([n]) => n > 0).map(([n, t]) => `${n} ${t}`).join(', ') || 'none yet';

/** One test of the Test Maker's list (a tap of +): for which section, then on which lesson plan. */
export default function TestCard({ test, number, records, files, env, partsFor, open, onOpen, onRun, running }) {
  const handle = useDeskStore((s) => s.workspace?.handle);
  const plans = useDeskStore((s) => s.lessonPlans);
  const classes = useDeskStore((s) => s.myClasses);
  const update = useDeskStore((s) => s.updateTest);
  const remove = useDeskStore((s) => s.removeTest);
  const saveAgentRules = useDeskStore((s) => s.saveAgentRules);
  const [partsOpen, setPartsOpen] = useState(false);
  const [openError, setOpenError] = useState('');
  const list = records || [];
  const record = list.find((r) => r.path === test.recordPath) || null;
  const busy = test.status === 'queued' || test.status === 'making';
  const lessons = useMemo(() => lessonChoices(files, plans.filter((p) => p.workspaceId === test.workspaceId), record?.cls), [files, plans, test.workspaceId, record]);
  const known = [...lessons.mine, ...lessons.waiting, ...lessons.others];
  // One chosen from the Lesson Plan Maker's list stays chosen once it is made.
  const chosen = test.lesson && !known.some((l) => l.value === test.lesson) ? plans.find((p) => `plan:${p.id}` === test.lesson) : null;
  const lost = Boolean(test.lesson) && !chosen && !known.some((l) => l.value === test.lesson);

  const change = (patch) => update(test.id, edited(test, patch));
  const toRecord = (r) => change({ ...forRecord(r, test, list, env), parts: partsFor(r?.cls) });
  const ofSection = record ? list.filter((r) => sectionOf(r) === sectionOf(record)) : [];
  const setPart = (rule, v) => {
    const parts = { ...test.parts, [rule.key]: v };
    change({ parts });
    // The next + and the chat's tests use the parts chosen last (the class's own, when it has them).
    const own = useDeskStore.getState().agentRules['test-maker'] || {};
    const id = record && classOf(record.cls, classes)?.id;
    const mine = id && own.byClass?.[id];
    saveAgentRules('test-maker', { values: mine ? own.values : { ...own.values, ...parts }, byClass: mine ? { ...own.byClass, [id]: parts } : own.byClass, notes: own.notes });
  };
  const show = (path) => {
    setOpenError('');
    openInDefaultApp(handle, path).catch(() => setOpenError(`${nameOf(path)} could not be opened. It may have been moved or renamed.`));
  };
  const gap = records && test.recordPath && !record
    ? 'Its score sheet is no longer in 6. Score Sheets. Choose the section again.'
    : missingInTest(test, record) || (lost ? 'Its lesson plan is no longer in your folder. Choose the lesson plan again.' : '');
  const [state, tone] = STATUS[test.status] || (!records ? ['', ''] : gap ? [record && !record.ready ? 'Needs you' : 'Fill it in', 'kt-rules-warn'] : ['Ready to make', 'kt-team-accent']);
  const title = testTitle(test, record?.cls);
  const column = record?.columns.find((c) => c.id === test.column);
  const terms = [...new Set((record?.columns || []).map((c) => c.sheet))];
  const option = (c) => <option key={c.id} value={c.id}>{c.name}{c.sheet ? `, ${c.sheet}` : ''}{c.filled ? ' (has scores)' : ''}</option>;
  const items = sheetItems(test.parts);
  const made = test.status === 'made' ? OPENS.map(([dir, label, Icon]) => [test.files.find((p) => isUnder(p, dir) && /\.(docx|pdf)$/i.test(p)), label, Icon]).filter(([p]) => p) : [];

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
        {!busy && <button type="button" className="kt-rules-ghost" aria-label={`Remove ${title} from the list`} title="Remove from the list (its files stay)" onClick={() => remove(test.id)}><Trash2 size={14} /></button>}
      </span>
      {test.note && <span className="flex gap-1.5 text-[11.5px] kt-rules-warn"><AlertTriangle size={13} className="flex-none mt-0.5" /> <span className="min-w-0">{test.note}</span></span>}
      {test.status === 'made' && (
        <span className="flex flex-wrap gap-1">
          {made.map(([p, label, Icon]) => <button key={p} type="button" className="kt-rules-ghost" title={p} onClick={() => show(p)}><Icon size={13} /> Open {label}</button>)}
          <button type="button" className="kt-rules-ghost" disabled={running} title={running ? 'Wait until the list is done' : 'The files made before stay'} onClick={onRun}><RotateCcw size={13} /> Make again</button>
        </span>
      )}
      {openError && <span className="text-[11.5px] kt-rules-warn" role="alert">{openError}</span>}

      {open && (
        <fieldset disabled={busy} className="min-w-0 space-y-2">
          <legend className="sr-only">{title}</legend>
          <div className="grid grid-cols-2 gap-2">
            <Field label="1. Which section is it for?">
              <select className="kt-field" aria-label="Section" value={record ? sectionOf(record) : ''} onChange={(e) => toRecord(list.find((r) => sectionOf(r) === e.target.value) || null)}>
                <option value="">Choose the section</option>
                {[...new Set(list.map(sectionOf))].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
            <Field label="Subject area">
              <select className="kt-field" aria-label="Subject area" disabled={!record} value={record?.path || ''} onChange={(e) => toRecord(list.find((r) => r.path === e.target.value))}>
                {!record && <option value="">Section first</option>}
                {ofSection.map((r) => <option key={r.path} value={r.path}>{r.cls.subject || r.name}{ofSection.filter((x) => x.cls.subject === r.cls.subject).length > 1 ? ` (${r.name})` : ''}</option>)}
              </select>
            </Field>
          </div>
          {record?.ready && <p className="flex gap-1.5 text-[11.5px] kt-team-muted"><Users size={13} className="flex-none mt-0.5" /> <span className="min-w-0">A bubble sheet for each of the {record.learners} learners in {record.name}.</span></p>}
          {record?.note && <p className="flex gap-1.5 text-[11.5px] kt-rules-warn"><AlertTriangle size={13} className="flex-none mt-0.5" /> <span className="min-w-0">{record.note}</span></p>}
          {record && !record.ready && <p className="text-[11.5px] kt-rules-warn whitespace-pre-line" role="alert">{record.why}</p>}
          <Field label="2. Which lesson plan is it about? Its content is what the test asks.">
            <select className="kt-field" aria-label="Lesson plan" disabled={!record} value={test.lesson} onChange={(e) => change({ lesson: e.target.value })}>
              <option value="">{record ? 'Choose the lesson plan' : 'Section first'}</option>
              {chosen && <option value={test.lesson}>{`${chosen.grade}, ${chosen.subject}, ${chosen.term} Week ${chosen.week}`}</option>}
              {lost && <option value={test.lesson}>(not in your folder now)</option>}
              {lessons.mine.length > 0 && <optgroup label={`${record?.cls.gradeLevel} ${record?.cls.subject}`}>{lessons.mine.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</optgroup>}
              {lessons.waiting.length > 0 && <optgroup label="In the Lesson Plan Maker's list, not made yet">{lessons.waiting.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</optgroup>}
              {lessons.others.length > 0 && <optgroup label="Other lesson plans">{lessons.others.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</optgroup>}
            </select>
          </Field>
          {record && !known.length && <p className="text-[11.5px] kt-rules-warn">There is no lesson plan in 2. Lesson Plans yet. Make one with the Lesson Plan Maker first.</p>}
          <div className="grid grid-cols-2 gap-2">
            <Field label="Title of the test"><input className="kt-field" aria-label="Title of the test" maxLength={60} placeholder="e.g. Quiz 1" value={test.title} onChange={(e) => change({ title: e.target.value })} /></Field>
            <Field label="Its scores go to">
              <select className="kt-field" aria-label="Its scores go to" disabled={!record} value={test.column} onChange={(e) => change(columnOf(record, e.target.value))}>
                <option value="">Choose</option>
                {terms.map((t) => (t ? <optgroup key={t} label={t}>{record.columns.filter((c) => c.sheet === t).map(option)}</optgroup> : record.columns.map(option)))}
              </select>
            </Field>
          </div>
          {column?.filled > 0 && <p className="text-[11.5px] kt-rules-warn">{column.name} already has scores. They are never replaced without asking you.</p>}
          {column && !column.filled && column.hps !== null && items > 0 && column.hps !== items && <p className="text-[11.5px] kt-team-muted">Your score sheet says {column.name} is out of {column.hps}. It becomes {items} (this test&apos;s items) when the first scores go in.</p>}
          <button type="button" className="kt-rules-ghost" aria-expanded={partsOpen} onClick={() => setPartsOpen(!partsOpen)}>{partsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />} <ListChecks size={13} /> Items: {partsText(test.parts)}</button>
          {partsOpen && <ul className="kt-rule-list">{PARTS.map((rule) => <RuleRow key={rule.key} rule={rule} value={test.parts[rule.key]} onChange={(v) => setPart(rule, v)} />)}</ul>}
          {record?.ready && gap && <p className="text-[11.5px] kt-rules-warn" role="status">{gap}</p>}
        </fieldset>
      )}
    </li>
  );
}
