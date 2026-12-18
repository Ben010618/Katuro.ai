/** The teacher's notes for a robot (KaturoBot Automation → a robot → Your notes) reach its jobs. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { callGeminiProxy } from '../../geminiConfig';
import { runDeskAgentTurn, clearAnswerMemory } from './deskAgent';
import { resetTaskActionSupport } from './llm';
import { useDeskStore } from '../../../store/deskStore';
import { createVirtualWorkspace } from '../../localFileSystem';

vi.mock('../../geminiConfig', () => ({ callGeminiProxy: vi.fn() }));

beforeEach(() => {
  resetTaskActionSupport();
  clearAnswerMemory();
  callGeminiProxy.mockReset();
  callGeminiProxy.mockResolvedValue({ text: '{}' });
});

const turn = (tasks) => {
  const ws = createVirtualWorkspace('KaTuro');
  ws.handle.katuroHome = true;
  ws.files = ws.handle.getFiles();
  return runDeskAgentTurn({
    prompt: 'go', workspace: ws, user: { uid: 'u1' }, profile: { fullName: 'Ana Reyes' }, autoApprove: true,
    confirmedPlan: { reply: '', tasks },
  });
};
const sent = () => JSON.stringify(callGeminiProxy.mock.calls);

describe("the teacher's notes for a robot", () => {
  it("go with the Lesson Plan Maker's job", async () => {
    useDeskStore.setState({ agentRules: { 'lesson-plan': { values: {}, saved: true, notes: 'Always add values integration.' } } });
    await turn([{ id: 't1', tool: 'write_document', label: 'DLP', args: { docType: 'dlp', title: 'Cells', subject: 'Science', gradeLevel: 'Grade 7', instructions: 'A DLP on cells' } }]);
    expect(sent()).toMatch(/The teacher's notes for this robot: Always add values integration\./);
  });

  it("stay with their own robot (the Presentation Maker's notes are not the Lesson Plan Maker's)", async () => {
    useDeskStore.setState({ agentRules: { powerpoint: { values: {}, saved: true, notes: 'Big fonts only.' } } });
    await turn([{ id: 't1', tool: 'write_document', label: 'DLP', args: { docType: 'dlp', title: 'Cells', subject: 'Science', gradeLevel: 'Grade 7', instructions: 'A DLP on cells' } }]);
    expect(callGeminiProxy).toHaveBeenCalled();
    expect(sent()).not.toMatch(/Big fonts only/);
  });
});
