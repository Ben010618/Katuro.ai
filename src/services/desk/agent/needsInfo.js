/** A question for the teacher instead of a guess: the turn stops and asks it (code NEEDS_INFO). */
export function needsInfo(question) {
  const e = new Error(question);
  e.code = 'NEEDS_INFO';
  return e;
}
