import { useEffect, useMemo, useState } from 'react';
import { ClipboardList, Plus } from 'lucide-react';
import { useDeskStore, workspaceIdOf } from '../../../store/deskStore';
import { useAuth } from '../../../hooks/useAuth';
import { flattenFileTree } from '../../../services/localFileSystem';
import { classOf, resolveRules } from '../../../services/desk/agents/agentRules';
import { MAX_TESTS, forRecord } from '../../../services/desk/teaching/testList';
import ListRunBar from './ListRunBar';
import TestCard from './TestCard';
import { NotesBox } from './RobotExtras';
import { testRun } from './robotRuns';
import { useClassRecords } from './useClassRecords';

const TIME = { action: 'tests', agentId: 'test-maker', name: 'Make my tests', prompt: 'Make the tests in my Test Maker list.', weekly: false, what: 'test' };

/**
 * The Test Maker's panel: a list with a + button (one test for one section, on one lesson plan), the teacher's notes,
 * and Run now or a date and time. The learners' names on the bubble sheets come from the section's score sheet.
 */
export default function TestMakerPanel({ agent, onStart }) {
  const tree = useDeskStore((s) => s.workspace?.files);
  const home = useDeskStore((s) => Boolean(s.workspace?.handle?.katuroHome));
  const wsId = useDeskStore((s) => workspaceIdOf(s.workspace));
  const refreshFiles = useDeskStore((s) => s.refreshFiles);
  const all = useDeskStore((s) => s.testList);
  const add = useDeskStore((s) => s.addTest);
  const stored = useDeskStore((s) => s.agentRules);
  const classes = useDeskStore((s) => s.myClasses);
  const saveAgentRules = useDeskStore((s) => s.saveAgentRules);
  const { user, profile } = useAuth();
  // Files put in the folder while KaTuroDesk was open are seen too.
  useEffect(() => { if (home) refreshFiles?.(); }, [home, refreshFiles]);
  const files = useMemo(() => flattenFileTree(tree || []).filter((f) => f.kind !== 'directory' && !f.path.startsWith('KaTuro Backups/')), [tree]);
  const { records, usedColumns } = useClassRecords(files);
  const tests = useMemo(() => all.filter((t) => t.workspaceId === wsId), [all, wsId]);
  const [open, setOpen] = useState(() => (tests.length === 1 ? tests[0].id : ''));
  const own = stored['test-maker'];
  const [notes, setNotes] = useState(own?.notes || '');

  /** The parts of a section's test: the ones used last (a class's own, when it has them). */
  const partsFor = (cls) => resolveRules('test-maker', stored, { classId: cls ? classOf(cls, classes)?.id : null });
  const env = { tests, paths: files.map((f) => f.path), usedColumns };
  const addOne = () => {
    const id = `test-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const blank = { id, workspaceId: wsId, recordPath: '', lesson: '', title: '', column: '', columnLabel: '', sheet: '', status: '', note: '', files: [], at: 0 };
    // One class record: it is that one. More: the teacher says which.
    const only = records.length === 1 ? records[0] : null;
    add({ ...blank, ...(only ? forRecord(only, blank, records, env) : {}), parts: partsFor(only?.cls) });
    setOpen(id);
  };
  const run = (ids) => {
    testRun.run({ ids, user, profile }).catch((err) => console.warn('The tests could not be made:', err));
    onStart();
  };
  const keepNotes = () => {
    if (notes.trim() !== (own?.notes || '')) saveAgentRules('test-maker', { values: own?.values, byClass: own?.byClass, notes });
  };

  return (
    <>
      <div className="kt-rules-body">
        <section aria-label="Your tests">
          <h3 className="kt-rules-title"><ClipboardList size={13} /> Your tests</h3>
          {!home && <p className="text-[12px] kt-rules-warn">Open your KaTuro folder first.</p>}
          {home && records?.length === 0 && <p className="text-[12px] kt-rules-warn mb-2">No class record yet. Put the score sheet of each section (Excel, with the learners&apos; names) in 6. Score Sheets: the bubble sheets get their names from it.</p>}
          {home && tests.length > 0 && (
            <ul className="kt-rule-list mb-2">
              {tests.map((t, i) => <TestCard key={t.id} test={t} number={i + 1} records={records} files={files} env={env} partsFor={partsFor} open={open === t.id} onOpen={() => setOpen(open === t.id ? '' : t.id)} onRun={() => run([t.id])} running={tests.some((x) => ['queued', 'making'].includes(x.status))} />)}
            </ul>
          )}
          {home && (tests.length < MAX_TESTS
            ? <button type="button" className="kt-plan-add" disabled={!records?.length} onClick={addOne}><span aria-hidden="true"><Plus size={17} /></span> {!records ? 'Reading your score sheets…' : tests.length ? 'Add another test' : 'Add a test'}</button>
            : <p className="text-[12px] kt-rules-warn">The list is full ({MAX_TESTS}). Remove the ones you no longer need; their files stay.</p>)}
        </section>
        <p className="text-[12px] leading-snug kt-team-muted">Each test is saved in four folders in 4. Tests: Test Questions (A4), Test BubbleSheets (A4 landscape, two on a page, each with the learner&apos;s name, student number and a code that says which section and test it is), Answer Keys and TOS.</p>
        <div onBlur={keepNotes}><NotesBox agent={agent} value={notes} onChange={setNotes} /></div>
      </div>
      {home && <ListRunBar list={tests} time={TIME} onRun={() => run(null)} onStop={testRun.stop} />}
    </>
  );
}
