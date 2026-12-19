/**
 * requiredDetails.js — the details a job cannot be done without, checked by code
 * before anything runs (no AI tokens). When a detail is not in the teacher's words,
 * the plan, or the attached sources, KaTuro asks one question with tap answers
 * taken from the teacher's own profile ("Teaching load", "Advisory class").
 * Never filled with a typical value.
 */
import { weekPlansAsked } from './weekPlansRequest.js';
import { matchLearningArea, gradeNumber } from '../knowledge/gradingRules.js';
import { classNameOfRecord } from '../records/classRecords.js';
import { periodLabel, periodsIn, weeksIn } from '../teaching/learningAreas.js';
import { weeksAsked } from '../teaching/requestWeeks.js';

/** Documents for a class's lessons (they need its learning area and grade; they go in its folders). */
export const LESSON_DOCS = new Set(['dll', 'dlp', 'tos_test', 'quiz', 'worksheet']);
const DOC_NAMES = { dll: 'Daily Lesson Log', dlp: 'lesson plan', tos_test: 'test and TOS', quiz: 'quiz', worksheet: 'worksheet' };

/** "Grade 7", "G7", "Gr. 10", "Kinder" in free text → number (0 = Kindergarten) or null. */
export function gradeInText(text) {
  const t = String(text || '');
  const m = t.match(/\b(?:grade|gr\.?|g)\s*-?\s*(\d{1,2})\b/i);
  if (m && Number(m[1]) <= 12) return Number(m[1]);
  if (/\bkinder(garten)?\b/i.test(t)) return 0;
  const w = t.match(/\bgrade\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/i);
  return w ? gradeNumber(w[1]) : null;
}

/** A learning area named anywhere in free text, or null. */
export function subjectInText(text) {
  return matchLearningArea(String(text || ''))?.name || null;
}

/** "Science 7 – A, B; Math 8 – C" → [{ label: 'Science 7', subject, grade }]. */
export function parseTeachingLoad(load) {
  return String(load || '').split(/[;\n]+/).map((part) => {
    const head = part.split(/\s+[–-]\s+/)[0].trim();
    if (!head) return null;
    const subject = subjectInText(head);
    const grade = gradeInText(head) ?? (head.match(/\b(\d{1,2})\b/) ? Number(head.match(/\b(\d{1,2})\b/)[1]) : null);
    return subject ? { label: head, subject, grade } : null;
  }).filter(Boolean).slice(0, 4);
}

/** "Science 7", "Math 8", "Baitang 7": a grade written right after a learning area (or "baitang"). */
export function gradeNearSubject(text) {
  const b = String(text || '').match(/\bbaitang\s*(\d{1,2})\b/i);
  if (b && Number(b[1]) <= 12) return Number(b[1]);
  const words = String(text || '').split(/[\s,;()]+/).filter(Boolean);
  for (let i = 1; i < words.length; i++) {
    if (!/^\d{1,2}$/.test(words[i]) || Number(words[i]) > 12) continue;
    for (let k = 1; k <= 3 && i - k >= 0; k++) if (matchLearningArea(words.slice(i - k, i).join(' '))) return Number(words[i]);
  }
  return null;
}

/** The class the teacher named in words ("slides for Science 7") → { subject, gradeLevel: 'Grade 7' }, or null. */
export function classInText(text) {
  const subject = subjectInText(text);
  const grade = gradeInText(text) ?? gradeNearSubject(text);
  return subject && grade !== null ? { subject, gradeLevel: grade === 0 ? 'Kinder' : `Grade ${grade}` } : null;
}

/** What the teacher actually wrote: this message and their last few messages. */
function teacherWords(prompt, history) {
  const recent = (history || []).filter((m) => m?.role === 'user').slice(-4).map((m) => m.content || '');
  return [...recent, prompt].join('\n');
}

/**
 * What a task still needs. → null, or { question, missing: [string], choices: [string] }.
 * `context` = { prompt, history, teacher: { teachingLoad, advisoryClass }, records (class record paths) }.
 * The learning area and grade must be in the teacher's own words (or the source files):
 * a value the AI filled in by itself, even from the profile, is not enough.
 */
export function missingDetails(task, { prompt = '', history = [], teacher = {}, records = [] } = {}) {
  const a = task?.args || {};
  if (task?.tool === 'write_document' && LESSON_DOCS.has(a.docType) && !(Array.isArray(a.sourcePaths) && a.sourcePaths.length)) {
    const text = teacherWords(prompt, history);
    const needSubject = !subjectInText(text);
    const needGrade = gradeInText(text) === null && gradeNearSubject(text) === null;
    if (!needSubject && !needGrade) return null;
    const load = parseTeachingLoad(teacher.teachingLoad);
    const what = DOC_NAMES[a.docType];
    const missing = [needSubject && 'learning area', needGrade && 'grade level'].filter(Boolean);
    const choices = load.map((l) => l.label);
    return {
      question: `Which ${missing.join(' and ')} is this ${what} for?`,
      missing,
      choices,
    };
  }
  // A week's lesson plan: its subject, grade, term and week, all in the teacher's own words.
  if (task?.tool === 'make_lesson_plan') {
    const text = teacherWords(prompt, history);
    const words = ` ${text.toLowerCase().replace(/[^a-z0-9ñ]+/g, ' ')} `;
    const subject = String(a.subject || '').toLowerCase().replace(/[^a-z0-9ñ]+/g, ' ').trim();
    // A bare answer to the question ("Term 1, 3"): its numbers count without the word before them.
    const answer = String(prompt).trim().split(/[\s,.]+/).filter(Boolean).every((w) => /^(?:term|quarter|week|and|at|po|[qtw]?\d{1,2}|[1-4](?:st|nd|rd|th))$/i.test(w));
    const term = periodLabel(a.term);
    const week = weeksIn(a.week, true)[0];
    const missing = [
      !(subject && (subjectInText(text) || words.includes(` ${subject} `))) && 'learning area',
      !(a.gradeLevel && (gradeInText(text) ?? gradeNearSubject(text)) !== null) && 'grade level',
      !(term && (periodsIn(text).includes(term) || answer)) && 'term',
      !(week && ([...weeksAsked(text), ...weeksIn(text)].includes(week) || (answer && new RegExp(`\\b${week}\\b`).test(prompt)))) && 'week',
    ].filter(Boolean);
    if (!missing.length) return null;
    const asked = missing.length > 1 ? `${missing.slice(0, -1).join(', ')} and ${missing.at(-1)}` : missing[0];
    return {
      question: `Which ${asked} is the lesson plan for?${missing.includes('term') ? ' (Term 1, 2 or 3; or the quarter, if your guide uses quarters)' : ''}`,
      missing,
      choices: missing.length === 1 && missing[0] === 'term' ? ['Term 1', 'Term 2', 'Term 3'] : /learning|grade/.test(missing[0]) ? parseTeachingLoad(teacher.teachingLoad).map((l) => l.label) : [],
    };
  }
  // Every class's lesson plan of the week: only when that is exactly what the teacher said. A class, a topic or
  // another week in the request cannot be honoured, so it is asked, never made for all of them.
  if (task?.tool === 'make_week_plans') {
    const said = weekPlansAsked(prompt);
    if (said && (!a.week || !said.week || a.week === said.week)) return null;
    return {
      question: 'I can make the lesson plans of ALL your classes in My classes at once. For which week? Tap one below. Or, for one class, tell me its subject, grade, term and week; for a topic, say which class it is for.',
      missing: ['all your classes'],
      choices: ['Make all my lesson plans this week', 'Make all my lesson plans next week'],
    };
  }
  // The test's class and score column, asked before any robot starts (not after the DLL and slides spent their AI calls).
  if (task?.tool === 'make_test') {
    const missing = [!String(a.recordPath || '').trim() && 'class', !String(a.column || '').trim() && 'score column'].filter(Boolean);
    if (!missing.length) return null;
    const names = (records || []).map(classNameOfRecord).slice(0, 6);
    const question = missing.length === 2
      ? 'Which class is the test for, and where should its scores go (e.g. Written Work 3)?'
      : missing[0] === 'class' ? 'Which class is the test for?' : 'Where should the test\'s scores go in the class record (e.g. Written Work 3)?';
    return { question, missing, choices: missing[0] === 'class' ? names : [] };
  }
  // Slides after a lesson plan (or from one) take the lesson's topic.
  if (task?.tool === 'make_slides' && !String(a.topic || '').trim() && !(task.dependsOn || []).length && !String(a.lessonPath || '').trim()) {
    return { question: 'What topic should the slides be about?', missing: ['topic'], choices: [] };
  }
  return null;
}

/** First task that cannot run yet (one question at a time), or null. */
export function firstMissingDetails(tasks, context) {
  for (const t of tasks || []) {
    const gap = missingDetails(t, context);
    if (gap) return { ...gap, task: t };
  }
  return null;
}
