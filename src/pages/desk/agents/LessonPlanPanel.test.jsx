import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import AgentRulesPanel from './AgentRulesPanel';
import { agentById } from '../../../services/desk/agents/roster';
import { useDeskStore, workspaceIdOf } from '../../../store/deskStore';
import { createVirtualWorkspace } from '../../../services/localFileSystem';
import { edited, newPlan } from '../../../services/desk/teaching/planList';
import { resolveRules } from '../../../services/desk/agents/agentRules';

const panel = (id) => renderToStaticMarkup(<AgentRulesPanel agent={agentById(id)} onClose={() => {}} />);
const classes = [{ id: 'a', subject: 'Science', grade: 'Grade 10', section: 'Dao', days: [1] }, { id: 'b', subject: 'Science', grade: 'Grade 10', section: 'Narra', days: [1] }];

// Rendered to text, the store gives its first state.
const start = (more = {}) => {
  const ws = createVirtualWorkspace('KaTuro');
  ws.handle.katuroHome = true;
  ws.handle.saveVirtualFile('2. Lesson Plans/Lessonplan templates/School format.docx', new Uint8Array([1]));
  ws.files = ws.handle.getFiles();
  Object.assign(useDeskStore.getInitialState(), { workspace: ws, agentRules: {}, myClasses: classes, lessonPlans: [], testList: [], ...more });
  return workspaceIdOf(ws);
};

describe('the Lesson Plan Maker\'s panel', () => {
  it('a + button, the Competency library and Run now; no rules, no folder, no sections', () => {
    start();
    const html = panel('lesson-plan');
    expect(html).toContain('Add a lesson plan');
    expect(html).toContain('Competency library');
    expect(html).toMatch(/disabled=""[^>]*>.*?Run now/);
    for (const gone of ['Gets information from', 'Follows these rules', 'Saves its work in', 'Also save a PDF', 'This week', 'Section']) expect(html).not.toContain(gone);
    expect(panel('powerpoint')).not.toContain('Competency library');
    expect(panel('powerpoint')).toContain('Follows these rules');
  });

  it('one lesson plan of the list: what to fill in, its template, and never a section', () => {
    const wsId = start();
    const plan = edited(newPlan([], classes, { id: 'p1', workspaceId: wsId }), { term: 'Quarter 2', week: '8' });
    Object.assign(useDeskStore.getInitialState(), { lessonPlans: [plan, { ...plan, id: 'elsewhere', workspaceId: 'other' }] });
    const html = panel('lesson-plan');
    for (const label of ['Subject', 'Grade level', 'Term or quarter', 'Week', 'Sessions', 'Template']) expect(html).toContain(`aria-label="${label}"`);
    expect(html).toContain('1. Grade 10, Science, Quarter 2 Week 8');
    expect(html).toContain('School format.docx');
    expect(html).not.toMatch(/Dao|Narra|elsewhere/);
    expect(html).toContain('Add another lesson plan');
  });
});

describe('the Test Maker\'s panel', () => {
  it('a + button and each test: the section first, then the lesson plan; no rules', () => {
    const wsId = start();
    const test = { id: 't1', workspaceId: wsId, recordPath: '', lesson: '', title: 'Quiz 1', column: '', columnLabel: '', parts: resolveRules('test-maker'), status: '', note: '', files: [] };
    Object.assign(useDeskStore.getInitialState(), { testList: [test] });
    const html = panel('test-maker');
    const at = ['Section', 'Subject area', 'Lesson plan', 'Title of the test', 'Its scores go to'].map((l) => html.indexOf(`aria-label="${l}"`));
    expect(at.every((x) => x > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(html).toContain('Items: 20 multiple choice');
    expect(html).toContain('Set a date and time');
    for (const gone of ['Gets information from', 'Follows these rules', 'Saves its work in']) expect(html).not.toContain(gone);
  });
});
