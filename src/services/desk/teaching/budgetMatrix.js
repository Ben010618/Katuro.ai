/**
 * budgetMatrix.js — the Budgets of Work that are a table of check marks, by code: English ("GRADE 4 | GRADE 5 |
 * GRADE 6", each with T1 T2 T3; or G7–G10 under "TERM 1") and Filipino 3 (✓ under PK, PS, PB…, one table for each
 * term). A competency with parts ("1 identifying type of plot", "a sequential") has the marks at its parts: each
 * part is one competency here, after the words it belongs to. The table has no weeks.
 *
 * In the file's own order a row's words come before its marks, so a row ends where its marks end; which column a
 * mark is in says the grade and the term.
 */
import { PAGE_HEAD, PAGE_TEXT, TEXT_HEAD, classOf, clean } from './budgetOfWork.js';
import { gradeIn, periodsIn } from './learningAreas.js';

const TICK = /^(?:[✓✔☑√🗸]|[LSRW]\*?)$/u; // English 3 writes Listening, Speaking, Reading, Writing
const NOT = /^[▪■□•–-]$/; // "not in this grade", in the marks' columns
const MARK = /^(?:\(?[a-z][.)]?|\(?\d{1,2}[.)]?)$/;
const LEAD = /^(\([a-z]\)|\d{1,2}[.)]?)\s+(?=\S)/;
const ITEM = /^[-–●•○▪■]\s*/;
const GRADE = /^(?:g|grade|baitang)\s*(\d{1,2})$/i;
const END = /^(?:sample clustering|disclaimer|note\s*:|\*|content standard|pamantayan|performance)/i;
const LABELS = /^sub\s?do(?:main|meyn)s?$/i;

const mid = (p) => p.x + p.w / 2;
const sameLine = (a, b) => Math.abs(a.y - b.y) < 2;

/** A page's words; the ones that touch are one, but never a mark or a number with the words beside it. */
function tokens(items) {
  const out = [];
  for (const it of items) {
    const str = clean(it.str);
    if (!str) continue;
    const last = out.at(-1);
    const gap = last ? it.x - last.x - last.w : 0;
    if (last && sameLine(last, it) && gap > -2 && gap < 6 && ![last.text, str].some((t) => TICK.test(t) || MARK.test(t) || NOT.test(t) || ITEM.test(t))) {
      last.text += gap > 1 || /\s$/.test(last.raw) || /^\s/.test(it.str) ? ` ${str}` : str;
      last.w = it.x + it.w - last.x;
      last.raw = it.str;
    } else out.push({ x: it.x, y: it.y, w: it.w, text: str, raw: it.str });
  }
  return out.filter((t) => !PAGE_TEXT.test(t.text) && t.text !== '`');
}

/** The columns of marks a page's heading rows name: [{ x, grade ('' = this file's), term ('' = the term above) }] */
function columnsOf(list) {
  const head = list.find((t) => TEXT_HEAD.test(t.text));
  if (!head) return null;
  const near = list.filter((t) => Math.abs(t.y - head.y) < 50 && t.x > head.x);
  const row = (re) => near.filter((t) => re.test(t.text) && near.some((o) => o !== t && re.test(o.text) && sameLine(o, t)));
  const grades = row(GRADE).map((t) => ({ x: mid(t), grade: t.text.match(GRADE)[1] }));
  const terms = row(/^t\s?[1-3]$/i).map((t) => ({ x: mid(t), term: periodsIn(t.text)[0] }));
  let cols;
  if (grades.length) {
    const groups = terms.reduce((n, t, i) => n + (!i || t.term <= terms[i - 1].term ? 1 : 0), 0);
    if (terms.length > grades.length && groups === grades.length) { // T1 T2 T3 again for each grade
      let g = -1;
      cols = terms.map((t, i) => { if (!i || t.term <= terms[i - 1].term) g += 1; return { ...t, grade: grades[g].grade }; });
    } else {
      const line = near.filter((t) => /^term$/i.test(t.text) || periodsIn(t.text).length).map((t) => periodsIn([t, ...near.filter((o) => o.x > t.x && o !== t && sameLine(o, t))].map((o) => o.text).join(' ')));
      const one = !terms.length && line.length && line[0].length === 1 ? line[0][0] : '';
      if (!terms.length && !one) return null;
      cols = grades.map((c) => ({ ...c, term: one || terms.reduce((a, b) => (Math.abs(b.x - c.x) < Math.abs(a.x - c.x) ? b : a)).term }));
    }
  } else {
    const ways = near.filter((t) => /^P\p{L}{1,2}$/u.test(t.text) && sameLine(t, head));
    if (ways.length < 3) return null;
    cols = ways.map((t) => ({ x: mid(t), grade: '', term: '' }));
  }
  const labels = list.find((t) => LABELS.test(t.text) && sameLine(t, head));
  return { head, cols, left: Math.min(...cols.map((c) => c.x)) - 24, labels: labels ? labels.x + labels.w + 10 : 0, edge: 0, parted: grades.length > 0 };
}

/** pages: readDocument's `positions` → entries as readBudgetOfWork's, or null when it is no such table. seen.unclear: parts with no mark at all (in no term: left out) */
export function readBudgetMatrix(pages = [], base = {}, seen = {}) {
  const lists = pages.map((p) => tokens(p.items || []));
  const named = lists.flat().find((t) => PAGE_HEAD.test(t.text));
  const own = { ...base, ...(named ? classOf(named.text) : {}) };
  own.grade ||= gradeIn(lists.flat().find((t) => /^(?:grade|baitang) \d{1,2}$/i.test(t.text))?.text);
  const nodes = []; // { rank, words, text (the words and the list under them), topic, terms, above: [words], marked, over: it has parts }
  let table = null;
  let term = '';
  let topic = '';
  let stack = [];
  let mark = null; // the number or letter before the words
  let last = null; // the last words, with their page
  let open = false; // no marks yet since the last words
  let label = false;

  const add = (text, more = '') => { const n = stack.at(-1); if (n) { n.text = clean(`${n.text} ${more}${text}`); if (!n.listed) n.words = n.text; } };
  const push = (rank, t, text, sign = '') => {
    const top = stack.at(-1);
    // Filipino 3: "(a) … (b) …" in one row have one set of marks.
    if (!table.parted && open && rank === 2 && top?.rank === 2 && last.page === t.page && last.y - t.y < 17) {
      if (!top.signed) top.text = `${top.sign} ${top.text}`;
      top.signed = true;
      add(text, `${sign} `);
      return;
    }
    // A heading over competencies is no competency ("Evaluating literary texts").
    if (rank === 0 && top?.rank === 0 && !top.marked && !table.labels) { topic = top.text; top.over = true; }
    stack = stack.filter((n) => n.rank < rank);
    stack.forEach((n) => { n.over = true; });
    const node = { rank, words: text, text, sign, topic, terms: new Set(), above: stack.map((n) => n.words) };
    nodes.push(node);
    stack.push(node);
  };

  lists.forEach((list, page) => {
    const heading = columnsOf(list);
    for (const token of list) {
      const t = { ...token, page };
      if (PAGE_HEAD.test(t.text)) continue;
      if (heading && token === heading.head) { table = heading; stack = []; mark = null; open = false; topic = ''; continue; }
      const named1 = t.text.length < 25 ? periodsIn(t.text) : [];
      if (named1.length === 1 && !(table && t.x >= table.left)) { [term] = named1; table = null; continue; }
      if (!table) continue;
      if (END.test(t.text)) { table = null; continue; }
      const onLine = open && !mark && last.page === page && sameLine(last, t); // "… o" is a word there, not a letter before one
      if (t.x >= table.left && !(onLine && t.x - last.x - last.w < 8 && !TICK.test(t.text) && !NOT.test(t.text))) {
        const top = stack.at(-1);
        if (!top || !(TICK.test(t.text) || NOT.test(t.text))) continue;
        top.marked = true;
        const c = table.cols.reduce((a, b) => (Math.abs(b.x - mid(t)) < Math.abs(a.x - mid(t)) ? b : a));
        if (TICK.test(t.text) && (!c.grade || c.grade === own.grade)) top.terms.add(c.term || term);
        open = false;
        continue;
      }
      if (t.x < table.labels) {
        topic = label ? `${topic} ${t.text}` : t.text;
        label = true;
        stack = [];
        open = false;
        continue;
      }
      label = false;
      const at = () => { last = t; open = true; };
      if (MARK.test(t.text) && !onLine) { if (!mark || Math.abs(mark.x - t.x) > 3) mark = t; continue; }
      table.edge ||= t.x;
      const onEdge = (x) => x < table.edge + 8;
      const lead = !mark && t.text.match(LEAD);
      if (mark || lead) {
        const sign = mark ? mark.text : lead[1];
        push(/\d/.test(sign) ? (onEdge((mark || t).x) ? 1 : 3) : 2, t, lead ? t.text.slice(lead[0].length) : t.text, sign);
        mark = null;
        at();
        continue;
      }
      const top = stack.at(-1);
      const turned = last && last.page !== page;
      const gap = last && !turned ? last.y - t.y : 0;
      if (top && onLine) { add(t.text); last = t; continue; }
      if (ITEM.test(t.text)) {
        // A list in the row, or (after the row before ended) a row of its own under the same competency.
        if (top && (open ? turned || gap < 18 : turned)) { top.listed = true; add(t.text); } else push(5, t, t.text.replace(ITEM, ''));
        at();
        continue;
      }
      const small = /^[^\p{Lu}]/u.test(t.text);
      const unclosed = top && (top.text.match(/\(/g) || []).length > (top.text.match(/\)/g) || []).length;
      const goesOn = top && (onEdge(t.x)
        ? (open || turned) && (small || (open && unclosed) || (open && table.labels && top.rank === 0))
        : open && (!table.parted || (gap > 0 && gap < 13.9)));
      if (!goesOn && /^[^a-z]{6,}$/.test(t.text)) { stack = []; open = false; continue; } // a title: "INFORMATIONAL TEXT"
      if (goesOn) add(t.text); else push(onEdge(t.x) ? 0 : 4, t, t.text);
      at();
    }
  });

  seen.unclear = nodes.filter((n) => !n.marked && !n.over).length;
  const entries = nodes.flatMap((n, i) => [...n.terms].map((at) => ({
    i, at, text: clean([...n.above.map((w) => w.replace(/[\s.:;,]+$/, '')), n.text].join(': ')), topic: n.topic,
  }))).sort((a, b) => a.at.localeCompare(b.at) || a.i - b.i);
  return entries.length && entries.every((e) => e.at)
    ? entries.map((e) => ({ subject: own.subject || '', grade: own.grade || '', term: e.at, weeks: [], code: '', text: e.text, ...(e.topic ? { topic: e.topic } : {}) })) : null;
}
