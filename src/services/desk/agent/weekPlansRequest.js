/**
 * weekPlansRequest.js: "Make the lesson plans for all my classes next week", in English or Filipino. A closed
 * sentence: all the classes, this week or next, and nothing else. One class, a topic, another week, a PDF or
 * "shorter" is another request (the planner's), never this one. Pure; no imports.
 */
const VERB = '(?:make|create|prepare|write|generate|do)';
const PLANS = "(?:(?:this|next) week'?s )?lesson ?plans";
const CLASSES = '(?:(?:all|every|each)(?: one)?(?: of)?(?: (?:my|the))? (?:class|classes|sections?))';
const WHEN = '(?:(?:for )?(?:this|next|the next|the coming) week)';
const ALL_PLANS = new RegExp(`^${VERB} (?:me )?all(?: of)?(?: (?:my|the))? ${PLANS}(?: ${WHEN})?(?: for ${CLASSES})?(?: ${WHEN})?$`);
const ALL_CLASSES = new RegExp(`^${VERB} (?:me )?(?:(?:my|the|a) )?(?:${PLANS}|lesson ?plan)(?: ${WHEN})? (?:for|of) ${CLASSES}(?: ${WHEN})?$`);
const WEEKS_OWN = new RegExp(`^${VERB} (?:me )?(?:my )?(?:this|next) week'?s lesson ?plans$`);

const F_VERB = '(?:paki-?gawan?|paki-?handa|gawin|gawan|gumawa|igawa|gawa|ihanda|maghanda|i-?prepare|i-?generate)(?: mo| ka)?(?: na)?(?: ako)?';
const F_PLANS = '(?:lesson ?plans?|banghay[ -]?aralin)';
const F_ALL = '(?:lahat ng|bawat)(?: mga)?(?: aking)? (?:klase|section|seksyon)(?: ko)?';
const F_WHEN = '(?:(?:para )?(?:sa |ngayong |for )?(?:susunod na linggo|sunod na linggo|darating na linggo|linggong ito|linggo|this week|next week))';
const FILIPINO = [
  new RegExp(`^${F_VERB}(?: ng| ang)?(?: mga)? ${F_PLANS}(?: ko)?(?: ${F_WHEN})?(?: (?:ng|ang|para sa|sa|for))? ${F_ALL}(?: ${F_WHEN})?$`),
  new RegExp(`^${F_VERB}(?: ng| ang)? lahat ng(?: mga)?(?: aking)? ${F_PLANS}(?: ko)?(?: ${F_WHEN})?$`),
];
const POLITE = /\b(?:please|pls|po|opo|kindly|naman|nga|thanks?|thank you|salamat|can you|could you|will you|would you)\b/g;

/** → { week?: 'this' | 'next' }, or null when the words are anything else. */
export function weekPlansAsked(text) {
  const t = String(text || '').toLowerCase().replace(/[’`]/g, "'").replace(/^\s*lesson plan maker\s*:/, ' ').replace(/^\s*(?:(?:hi|hello|hey) )?katuro\b/, ' ').replace(POLITE, ' ') // a robot's own schedule names it
    .replace(/[,.!?]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 140 || ![ALL_PLANS, ALL_CLASSES, WEEKS_OWN, ...FILIPINO].some((r) => r.test(t))) return null;
  const next = /\b(?:next week|coming week|susunod na linggo|sunod na linggo|darating na linggo)\b/.test(t);
  const now = /\b(?:this week|ngayong linggo|linggong ito)\b/.test(t);
  if (/\blinggo\b/.test(t) && !next && !now) return null; // "sa linggo" is also Sunday
  if (next && now) return null;
  return next ? { week: 'next' } : now ? { week: 'this' } : {};
}
