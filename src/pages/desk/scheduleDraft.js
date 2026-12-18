/** A scheduled task's form values (DeskScheduleModal's TaskEditor): a new task, or one being edited. */
import { toDateInput, toTimeInput } from '../../services/desk/schedule/schedule';

export function emptyDraft(prefill = {}) {
  const inAnHour = new Date(Date.now() + 60 * 60 * 1000);
  inAnHour.setMinutes(0, 0, 0);
  return {
    id: null,
    name: '',
    prompt: prefill.prompt || '',
    ...(prefill.action ? { action: prefill.action } : {}),
    attachedPaths: prefill.attachedPaths || [],
    repeat: 'once',
    date: toDateInput(inAnHour),
    time: toTimeInput(inAnHour),
    weekdays: [inAnHour.getDay()],
    dayOfMonth: inAnHour.getDate(),
  };
}

export function draftFromTask(t) {
  return {
    id: t.id,
    agentId: t.agentId || '',
    ...(t.action ? { action: t.action } : {}),
    name: t.name,
    prompt: t.prompt,
    attachedPaths: t.attachedPaths,
    repeat: t.schedule.repeat,
    date: t.schedule.date,
    time: t.schedule.time,
    weekdays: t.schedule.weekdays || [new Date().getDay()],
    dayOfMonth: t.schedule.dayOfMonth || new Date().getDate(),
  };
}
