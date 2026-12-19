import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import AgentRulesPanel from './AgentRulesPanel';
import { agentById } from '../../../services/desk/agents/roster';
import { useDeskStore } from '../../../store/deskStore';
import { createVirtualWorkspace } from '../../../services/localFileSystem';

const panel = (id) => renderToStaticMarkup(<AgentRulesPanel agent={agentById(id)} onClose={() => {}} />);

describe('the Lesson Plan Maker\'s panel', () => {
  it('its form (class, subject, grade, term, week, ILAW or a template) and the Competency library; only in this robot', () => {
    const ws = createVirtualWorkspace('KaTuro');
    ws.handle.katuroHome = true;
    ws.handle.saveVirtualFile('2. Lesson Plans/Lessonplan templates/School format.docx', new Uint8Array([1]));
    ws.files = ws.handle.getFiles();
    // Rendered to text, the store gives its first state.
    Object.assign(useDeskStore.getInitialState(), { workspace: ws, agentRules: {}, myClasses: [{ id: 'a', subject: 'Science', grade: 'Grade 7', section: 'Rizal', days: [1] }] });
    const html = panel('lesson-plan');
    for (const label of ['Class', 'Subject area', 'Grade level', 'Term', 'Week', 'Section', 'Template']) expect(html).toContain(`aria-label="${label}"`);
    for (const option of ['Kindergarten', 'Grade 12', 'Term 3', 'Quarter 4', 'Araling Panlipunan', 'Reading and Literacy', 'School format.docx', 'Science 7']) expect(html).toContain(option);
    expect(html).toMatch(/<option value="ilaw" selected="">/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Make the lesson plan/);
    expect(html).toContain('Read a file');
    expect(panel('powerpoint')).not.toContain('Competency library');
  });
});
