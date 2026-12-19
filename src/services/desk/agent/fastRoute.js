/**
 * fastRoute.js — answers or routes obvious requests WITHOUT the planner AI call.
 *
 * The planner costs one full AI round trip (seconds) before any work starts.
 * When a request is unambiguous — a greeting, a quick-prompt button, or a short
 * request whose intent and files are clear — we build the task list in code.
 * Anything uncertain returns null and goes to the planner as before.
 */

import { getPersona } from '../personas.js';
import { scheduleQuestion } from './scheduleQuestion.js';
import { gradeIn, subjectIn } from '../teaching/learningAreas.js';

const SHEET = /\.(xlsx|xlsm|xls|csv|tsv)$/i;
const PDF = /\.pdf$/i;
const IMAGE = /\.(png|jpe?g|webp|gif|bmp)$/i;
const DOC = /\.(docx|dotx|pdf|txt|md|pptx)$/i;
const EDITABLE = /\.(xlsx|xlsm|docx)$/i;
const SCORE_SOURCE = (p) => SHEET.test(p) || IMAGE.test(p) || PDF.test(p);
const base = (p) => p.split('/').pop();
const stem = (p) => base(p).replace(/\.[^.]+$/, '');

/** Quick-prompt buttons in the chat. `route` lets fastRoute skip the planner when the text is sent unchanged. */
export const QUICK_PROMPTS = [
  { route: 'item_analysis', label: 'Item Analysis & LMC', prompt: 'Run an item analysis on the attached score sheet. Show the MPS, mastery level, and least mastered competencies.' },
  { route: 'remedial', label: 'Remedial Slips & Re-test', prompt: 'Do an item analysis of the attached score sheet, then make a 1-page remedial practice slip and a 5-item quick re-test for 2-up printing based on the least mastered items.' },
  { route: 'bubble_sheets', label: 'Bubble sheets', prompt: 'Make bubble sheets for the attached class list.' },
  { route: 'voice_scores', label: 'Encode scores by voice', prompt: 'Encode scores by voice into the attached class record.' },
  { route: 'class_record', label: 'e-Class Record', prompt: 'Encode the attached scores into an official DepEd e-Class Record with transmutation.' },
  { route: 'attendance', label: 'Attendance & SARDO', prompt: 'Check the attached attendance sheet for learners with 3 or more consecutive absences and prepare home visitation notices.' },
  { route: 'dll', label: 'DLL from my lesson', prompt: 'Turn the attached lesson file into a complete Daily Lesson Log (Monday to Friday).' },
  { route: 'slides', label: 'Slides from file', prompt: 'Make a PowerPoint presentation from the attached lesson.' },
  { route: 'photo_table', label: 'Photo to Excel', prompt: 'Read the table in the attached photo and turn it into an Excel file I can check.' },
  { route: 'merge_pdfs', label: 'Merge PDFs', prompt: 'Merge the attached PDFs into one file in the order I attached them.' },
];

const GREETING = /^(hi+|hello+|hey+|helo|hellow|yo+|yow|kumusta|musta|kamusta|good\s*(morning|afternoon|evening|day)|magandang\s*(umaga|hapon|gabi|araw))\b[\s,!.]*(po|sir|ma'?am|matt|luna|grey|lola|carmen|lola carmen|teacher|katuro)?[\s\p{P}\p{S}]*$/iu;
const THANKS = /^(thanks?|thank\s*you|ty|salamat|maraming\s*salamat)\b[\s\S]{0,30}$/i;

/** Intent rules for short free-text requests; each needs matching files to be confident. */
const INTENTS = [
  { route: 'voice_scores', test: /\b(by voice|using (my )?voice|voice (input|encoding)|dictat\w*|speak (the )?(scores|grades)|say the (scores|grades)|read (the )?(scores|grades) (aloud|out)|read (them|it) aloud)\b/i, needs: /\b(scores?|grades?|class record|encod\w*)\b/i },
  // "Make a test on … with bubble sheets" is a whole test (make_test, via the planner), not sheets only.
  { route: 'bubble_sheets', test: /\bbubble\s*(sheets?|quiz)\b/i, unless: /\b(make|create|write|prepare|gawa\w*)\s+(?:me\s+)?(?:(?:a|an|ng)\s+)?(?:\d+[- ]?items?\s+)?(?:test|exam|quiz)\b/i },
  { route: 'remedial', test: /\b(remedia|re-?test|intervention slip)/i, needs: /\b(item analysis|least mastered|lmc|score|quiz|test)\b/i },
  { route: 'item_analysis', test: /\b(item analysis|least mastered|\blmc\b|\bmps\b|mastery level)\b/i },
  { route: 'class_record', test: /\b(e-?class record|class record|\becr\b|transmut)/i },
  { route: 'attendance', test: /\b(attendance|sardo|consecutive absen|home visitation)/i },
  { route: 'merge_pdfs', test: /\b(merge|combine|pagsamahin)\b.*\bpdfs?\b|\bpdfs?\b.*\b(merge|combine)\b/i },
  { route: 'to_pdf', test: /\b(convert|gawing|save|turn)\b.*\b(to|into|as)?\s*pdf\b/i },
  { route: 'compare', test: /\b(compare|cross-?check|ikumpara|differences? between)\b/i },
  { route: 'understand', test: /^(what('?s| is) (this|in this|inside)|ano (ito|ang laman)|read this|basahin)/i },
];

/**
 * "Make the lesson plans for all my classes next week" (English or Filipino) → { week?: 'this' | 'next' }, or null when
 * it is anything else: one class or subject, a DLL, slides or a test too, another week.
 */
export function weekPlansAsked(text) {
  const t = String(text || '').toLowerCase();
  if (t.length > 140 || !/\b(lesson\s*plans?|banghay[\s-]*aralin)\b/.test(t)) return null;
  if (!/\b(make|create|prepare|write|generate|do|gawin|gawan|gumawa|igawa|gawa|ihanda|maghanda)\b/.test(t)) return null;
  if (!/\b(all|every|each|lahat|bawat)\b/.test(t)) return null;
  if (/\b(don'?t|do not|not|huwag|wag|stop|how|paano|why|bakit|dll|dlp|daily|slides?|power\s*points?|presentations?|tests?|quiz(zes)?|exams?|pagsusulit|templates?|about|tungkol|except|maliban|month|quarter|term|buwan|today|tomorrow|ngayong araw|bukas|last week|nakaraang linggo)\b/.test(t)) return null;
  if (/\b(weeks?|linggo)\s*\d|\b\d+\s*(weeks?|na linggo)\b/.test(t) || gradeIn(t) || /\b(grades?|baitang)\s*\d/.test(t) || subjectIn(t)) return null;
  const next = /\b(next week|susunod na linggo|darating na linggo|sunod na linggo)\b/.test(t);
  const now = /\b(this week|ngayong linggo|linggong ito)\b/.test(t);
  if (next && now) return null;
  return next ? { week: 'next' } : now ? { week: 'this' } : {};
}

function ack(persona, teacher, what) {
  return getPersona(persona).ack(teacher, what);
}

/**
 * @returns {null | { reply: string, tasks: object[], local?: boolean }}
 *   local: true when no AI call is needed at all (greetings/thanks).
 */
export function fastRoute({ prompt, attachedPaths = [], activePath = null, persona, teacherName = 'Teacher', now = new Date() }) {
  const text = String(prompt || '').trim();
  if (!text) return null;

  if (GREETING.test(text)) return { reply: getPersona(persona).greeting(teacherName, now), tasks: [], local: true };
  if (THANKS.test(text) && text.length <= 40) return { reply: getPersona(persona).thanks(teacherName), tasks: [], local: true };

  // "What's my schedule tomorrow?" is answered from the teacher's own data (no folder needed).
  const sched = scheduleQuestion(text, now);
  if (sched) return { reply: '', tasks: [{ id: 't1', tool: 'my_schedule', args: sched, label: 'My schedule', dependsOn: [] }] };

  if (!attachedPaths.length) {
    const week = weekPlansAsked(text);
    if (week) return { reply: '', tasks: [{ id: 't1', tool: 'make_week_plans', args: week, label: "The week's lesson plans", dependsOn: [] }] };
  }

  const quick = QUICK_PROMPTS.find((q) => q.prompt === text);
  let route = quick?.route || null;
  if (!route) {
    // Free text: only short, single-intent requests are routed in code.
    if (text.length > 140 || /\b(and then|tapos|after that|also|pati|then)\b/i.test(text)) return null;
    const hits = INTENTS.filter((i) => i.test.test(text) && (!i.needs || i.needs.test(text)) && !i.unless?.test(text));
    if (hits.some((h) => h.route === 'voice_scores')) route = 'voice_scores'; // "...by voice into my class record"
    else if (hits.length !== 1 && !(hits.length === 2 && hits[0].route === 'remedial')) return null;
    else route = hits[0].route;
  }

  const files = [...new Set(attachedPaths.length ? attachedPaths : activePath ? [activePath] : [])];
  if (!files.length) return null; // the planner asks which file
  const mk = (i, tool, args, label, dependsOn = []) => ({ id: `t${i}`, tool, args, label, dependsOn });

  switch (route) {
    case 'item_analysis': {
      const src = files.filter(SCORE_SOURCE);
      if (src.length !== files.length) return null;
      return { reply: ack(persona, teacherName, src.length > 1 ? `the item analysis for all ${src.length} files` : 'the item analysis'), tasks: src.map((p, i) => mk(i + 1, 'analyze_scores', { path: p }, `Item analysis – ${base(p)}`)) };
    }
    case 'remedial': {
      const src = files.filter(SCORE_SOURCE);
      if (src.length !== files.length) return null;
      const tasks = [];
      src.forEach((p, i) => {
        tasks.push(mk(i * 2 + 1, 'analyze_scores', { path: p }, `Item analysis – ${base(p)}`));
        tasks.push(mk(i * 2 + 2, 'make_remedial_package', {}, `Remedial slips – ${base(p)}`, [`t${i * 2 + 1}`]));
      });
      return { reply: ack(persona, teacherName, 'the item analysis, then the remedial slips and re-test'), tasks };
    }
    case 'class_record': {
      const src = files.filter(SCORE_SOURCE);
      if (src.length !== files.length) return null;
      return { reply: ack(persona, teacherName, 'your e-Class Record'), tasks: src.map((p, i) => mk(i + 1, 'make_class_record', { path: p }, `e-Class Record – ${base(p)}`)) };
    }
    case 'attendance': {
      const src = files.filter(SCORE_SOURCE);
      if (src.length !== files.length) return null;
      return { reply: ack(persona, teacherName, 'the attendance check'), tasks: src.map((p, i) => mk(i + 1, 'check_attendance', { path: p }, `Attendance check – ${base(p)}`)) };
    }
    case 'dll': {
      if (files.length !== 1 || !DOC.test(files[0])) return null;
      return { reply: ack(persona, teacherName, 'your Daily Lesson Log'), tasks: [mk(1, 'write_document', { docType: 'dll', title: `Daily Lesson Log – ${stem(files[0])}`, instructions: text, sourcePaths: files }, 'Write the DLL')] };
    }
    case 'slides': {
      if (files.length !== 1 || !DOC.test(files[0])) return null;
      return { reply: ack(persona, teacherName, 'your slides'), tasks: [mk(1, 'make_slides', { topic: stem(files[0]).replace(/[_-]+/g, ' '), instructions: text, sourcePaths: files }, 'Make the slides')] };
    }
    case 'photo_table': {
      if (!files.every((p) => IMAGE.test(p) || PDF.test(p))) return null;
      return { reply: ack(persona, teacherName, files.length > 1 ? `the table extraction for ${files.length} files` : 'the table extraction'), tasks: files.map((p, i) => mk(i + 1, 'extract_table', { path: p }, `Read table – ${base(p)}`)) };
    }
    case 'merge_pdfs': {
      if (files.length < 2 || !files.every((p) => PDF.test(p))) return null;
      return { reply: ack(persona, teacherName, `the merge of ${files.length} PDFs`), tasks: [mk(1, 'merge_pdfs', { paths: files }, 'Merge PDFs')] };
    }
    case 'to_pdf': {
      if (!files.every((p) => /\.(docx|png|jpe?g|heic|heif)$/i.test(p))) return null;
      return { reply: ack(persona, teacherName, 'the PDF conversion'), tasks: [mk(1, 'convert_to_pdf', { paths: files }, 'Convert to PDF')] };
    }
    case 'compare': {
      if (files.length !== 2) return null;
      return { reply: ack(persona, teacherName, `the comparison of ${base(files[0])} and ${base(files[1])}`), tasks: [mk(1, 'compare_files', { pathA: files[0], pathB: files[1], instructions: text }, 'Compare files')] };
    }
    case 'voice_scores': {
      if (files.length !== 1 || !EDITABLE.test(files[0])) return null; // the planner asks which file
      const col = text.match(/\bcolumn\s+([A-Z]{1,3})\b/i)?.[1] || text.match(/\b((?:WW|PT|QA)\s?\d{1,2})\b/i)?.[1];
      return { reply: ack(persona, teacherName, 'voice encoding'), tasks: [mk(1, 'voice_encode_scores', { targetPath: files[0], ...(col ? { column: col.replace(/\s+/g, '') } : {}) }, `Voice encoding – ${base(files[0])}`)] };
    }
    case 'bubble_sheets': {
      if (files.length !== 1) return null;
      const quiz = base(files[0]) === 'KaTuro bubble quiz.json';
      if (!quiz && !/\.(xlsx|xlsm|xls|csv|docx|pdf)$/i.test(files[0])) return null;
      return { reply: ack(persona, teacherName, quiz ? 'your bubble quiz' : 'the bubble sheets'), tasks: [mk(1, 'bubble_quiz', quiz ? { quizPath: files[0] } : { listPath: files[0] }, quiz ? `Bubble quiz – ${base(files[0].split('/').slice(0, -1).join('/') || files[0])}` : `Bubble sheets – ${base(files[0])}`)] };
    }
    case 'understand': {
      if (files.length !== 1) return null;
      return { reply: ack(persona, teacherName, `a read-through of ${base(files[0])}`), tasks: [mk(1, 'understand_file', { path: files[0] }, `Understand ${base(files[0])}`)] };
    }
    default:
      return null;
  }
}
