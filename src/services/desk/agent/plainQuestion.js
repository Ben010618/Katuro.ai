/**
 * plainQuestion.js — a question KaTuro can answer by itself ("What is formative assessment?", "Tips for a noisy
 * class?"): asked with a short request and shown word by word, not through the planner, which reads every tool's
 * instructions first (about 12,000 tokens). Only what is clearly no job: anything else goes to the planner, and so
 * does a question the AI says needs the teacher's files (NEEDS_PLAN).
 */
import { extractPartialReply } from './planner.js';

/** The AI's whole answer when the question needs the teacher's files, data or a tool after all. */
export const NEEDS_PLAN = 'NEEDS_TOOLS';

const ASKS = /^(?:(?:hi|hello|hey|good (?:morning|afternoon|evening))[\s,!.]+)?(?:(?:matt|luna|grey|lola carmen|katuro|po|sir|ma'?am)[\s,!.]+)*(?:what|why|how|who|when|where|which|is|are|do|does|did|can|could|should|would|explain|define|describe|give (?:me )?(?:some |a few |\w+ )?(?:tips?|ideas?|examples?|advice|ways|strategies|reasons)|tell me|suggest|any (?:\w+ )?(?:tips?|ideas?|advice)|tips?|ideas?|ano|bakit|paano|papaano|sino|kailan|saan|alin|ipaliwanag|magbigay)\b/i;
// Something to make or to do…
const JOB = /\b(?:make|create|write|prepare|generate|draft|build|compose|design|fill|encode|record|check|score|convert|merge|combine|compress|translate|summari[sz]e|analy[sz]e|sort|organi[sz]e|arrange|find|search|look|schedule|remind|add|delete|remove|move|rename|open|edit|fix|revise|change|update|format|sign|print|compare|scan|read|send|save|compute|calculate|gawa\w*|gumawa|igawa|isulat|hanap\w*|ayusin|punan|isalin|ibuod|suriin|itala)\b/i;
// … unless it is how the teacher does it ("How do I write a good objective?").
const HOW_TO = /\b(?:how (?:do|can|should|could|would|to)|paano)\b/i;
// The teacher's own papers, records, calendar and KaTuroDesk's work.
const OWN = /\b(?:files?|folders?|documents?|attach\w*|pdf|docx?|xlsx?|excel|spreadsheets?|powerpoint|pptx?|slides?|presentation|canvas|template|worksheets?|bubble|answer keys?|answer sheets?|item analysis|mps|lmc|class records?|e-?class|score ?sheets?|scores?|grades? of|final grades?|attendance|sf ?\d{1,2}|lesson plans?|dll|dlp|tos|quiz(?:zes)?|exams?|tests?|essays?|memos?|deadlines?|calendar|schedule|inbox|certificates?|report cards?|signature|intervention plan|competenc(?:y|ies)|curriculum guide|budget of work|the plan|today|tomorrow|this week|next week|bukas|ngayon)\b/i;
const MINE = /\b(?:my|our|aking|aming|ating|this|these|that|those|ito|nito|iyan|iyon)\b/i;
const COUNTS = /\b(?:who|which|how many|how much|ilan|sino|alin)\b/i;

/** True when the message is a general question. asked: KaTuro's last reply asked something, so this may be its answer. */
export function isPlainQuestion(prompt, { attachedPaths = [], asked = false } = {}) {
  const text = String(prompt || '').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 400 || attachedPaths.length || asked) return false;
  if (!ASKS.test(text) || OWN.test(text)) return false;
  if (JOB.test(text) && !HOW_TO.test(text)) return false;
  if (/^(?:explain|describe|define|suggest|tell me about|ipaliwanag) (?:this|that|it|these|those|ito|iyan)\b/i.test(text)) return false; // what is open
  return !(COUNTS.test(text) && MINE.test(text)); // "Which of my learners …" is in the records
}

/** Added to the persona for such a question. */
export const PLAIN_RULE = `The teacher asks a general question. Answer it directly and completely, the answer first, in plain words. You cannot see the teacher's files here and you cannot make files in this reply. If the question can only be answered from the teacher's own files, class records, learners, calendar or a document open in KaTuroDesk, or if the teacher wants something made or changed, write only this one word and nothing else: ${NEEDS_PLAN}`;

/** The answer's words: a model that still answers as a planner ({"reply": "…"}) is read too. */
export const answerOf = (text) => (/^\s*(?:```json\s*)?\{/.test(text) ? extractPartialReply(text) || '' : String(text || ''));

/** What may be shown of an answer that is still coming in: nothing while it may be NEEDS_PLAN. */
export const shownSoFar = (text) => (NEEDS_PLAN.startsWith(String(text).trim().slice(0, NEEDS_PLAN.length)) ? '' : answerOf(text));
