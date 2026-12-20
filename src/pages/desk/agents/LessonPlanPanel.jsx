import { useMemo, useState } from 'react';
import { NotebookPen, Plus } from 'lucide-react';
import { useDeskStore, workspaceIdOf } from '../../../store/deskStore';
import { useAuth } from '../../../hooks/useAuth';
import { resolveRules } from '../../../services/desk/agents/agentRules';
import { ILAW, MAX_PLANS, newPlan } from '../../../services/desk/teaching/planList';
import { TEMPLATES_DIR, isUnder } from '../../../services/desk/katuroFolders';
import CompetencyLibrary from './CompetencyLibrary';
import PlanCard from './PlanCard';
import ListRunBar from './ListRunBar';
import { NotesBox } from './RobotExtras';
import { lessonPlanRun } from './robotRuns';
import { useCompetencyLibrary } from './useCompetencyLibrary';

const TIME = { action: 'lessonPlans', agentId: 'lesson-plan', name: 'Make my lesson plans', prompt: 'Make the lesson plans in my Lesson Plan Maker list.', weekly: true, what: 'lesson plan' };

/**
 * The Lesson Plan Maker's panel: a list with a + button (one lesson plan for all the sections of a grade), the
 * Competency library it takes from, the teacher's notes, and Run now or a time. The template decides the rest.
 */
export default function LessonPlanPanel({ agent, onStart }) {
  const library = useCompetencyLibrary();
  const { files, home } = library;
  const wsId = useDeskStore((s) => workspaceIdOf(s.workspace));
  const all = useDeskStore((s) => s.lessonPlans);
  const classes = useDeskStore((s) => s.myClasses);
  const add = useDeskStore((s) => s.addLessonPlan);
  const rules = useDeskStore((s) => s.agentRules['lesson-plan']);
  const slides = useDeskStore((s) => s.lessonPlanSlides);
  const setSlides = useDeskStore((s) => s.setLessonPlanSlides);
  const saveAgentRules = useDeskStore((s) => s.saveAgentRules);
  const { user, profile } = useAuth();
  const plans = useMemo(() => all.filter((p) => p.workspaceId === wsId), [all, wsId]);
  const [open, setOpen] = useState(() => (plans.length === 1 ? plans[0].id : ''));
  const [notes, setNotes] = useState(rules?.notes || '');

  const chosen = resolveRules('lesson-plan', { 'lesson-plan': rules }).template;
  const templates = files.map((f) => f.path).filter((p) => /\.docx$/i.test(p) && !p.split('/').pop().startsWith('~$') && (isUnder(p, TEMPLATES_DIR) || p === chosen));
  const addOne = () => {
    const id = `plan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    add(newPlan(plans, classes, { id, workspaceId: wsId, template: templates.includes(chosen) ? chosen : templates[0] || ILAW }));
    setOpen(id);
  };
  const run = (ids) => {
    lessonPlanRun.run({ ids, user, profile }).catch((err) => console.warn('The lesson plans could not be made:', err));
    onStart();
  };
  const keepNotes = () => {
    if (notes.trim() !== (rules?.notes || '')) saveAgentRules('lesson-plan', { values: rules?.values, byClass: rules?.byClass, notes });
  };

  return (
    <>
      <div className="kt-rules-body">
        <section aria-label="Your lesson plans">
          <h3 className="kt-rules-title"><NotebookPen size={13} /> Your lesson plans</h3>
          {!home && <p className="text-[12px] kt-rules-warn">Open your KaTuro folder first.</p>}
          {home && plans.length > 0 && (
            <ul className="kt-rule-list mb-2">
              {plans.map((p, i) => <PlanCard key={p.id} plan={p} number={i + 1} library={library} templates={templates} open={open === p.id} onOpen={() => setOpen(open === p.id ? '' : p.id)} onRun={() => run([p.id])} running={plans.some((x) => ['queued', 'making'].includes(x.status))} />)}
            </ul>
          )}
          {home && (plans.length < MAX_PLANS
            ? <button type="button" className="kt-plan-add" onClick={addOne}><span aria-hidden="true"><Plus size={17} /></span> {plans.length ? 'Add another lesson plan' : 'Add a lesson plan'}</button>
            : <p className="text-[12px] kt-rules-warn">The list is full ({MAX_PLANS}). Remove the ones you no longer need; their files stay.</p>)}
        </section>
        <CompetencyLibrary library={library} />
        <div onBlur={keepNotes}><NotesBox agent={agent} value={notes} onChange={setNotes} /></div>
      </div>
      {home && (
        <ListRunBar list={plans} time={TIME} onRun={() => run(null)} onStop={lessonPlanRun.stop}>
          <label className="kt-plan-line">
            <input type="checkbox" checked={slides} onChange={(e) => setSlides(e.target.checked)} /> Then the Presentation Maker makes the slides of each one
          </label>
        </ListRunBar>
      )}
    </>
  );
}
