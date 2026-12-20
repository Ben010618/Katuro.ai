import { SHS_SUBJECTS, SUBJECTS, gradeKey } from '../../../services/desk/teaching/learningAreas';

/** An entry's state in a robot's list, and its tone. */
export const STATUS = { made: ['Made', 'kt-team-accent'], queued: ['Waiting its turn', 'kt-team-muted'], making: ['Being made now…', 'kt-team-accent'], needs: ['Needs you', 'kt-rules-warn'], failed: ['Could not be made', 'kt-rules-warn'] };

/** The subjects to choose from: the teacher's own first, then DepEd's (Senior High School's for Grades 11 and 12). */
export function subjectOptions(classes, lib, grade) {
  const own = [...classes.map((c) => c.subject), ...Object.values(lib?.files || {}).flatMap((f) => f.entries.map((e) => e.subject))];
  const all = [...own, ...(Number(gradeKey(grade)) >= 11 ? [...SHS_SUBJECTS, ...SUBJECTS] : SUBJECTS)].map((s) => String(s || '').trim()).filter(Boolean);
  return [...new Map(all.map((s) => [s.toLowerCase(), s])).values()];
}
