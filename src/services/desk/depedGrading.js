/**
 * depedGrading.js — deterministic DepEd computations for KaTuroDesk.
 * Numbers in official forms must come from code, never from the AI.
 *
 * Sources:
 *  - DepEd Order No. 015, s. 2026 (Revised Guidelines on Classroom Assessment, Grading System, and Awards
 *    and Recognition for the K to 12 BEP; repeals DO 8 s.2015 from SY 2026-2027): three terms, components
 *    WW / PT / EX (EX = ST1 30% + ST2 30% + TE 40%), weights (Tables 9, 10; Annex D Tables 1, 2), the
 *    Adjusted Transmutation Table (Annex D Table 4, SY 2026-2027 only; zero-based from SY 2027-2028),
 *    Final Grade = average of the three Term Grades, whole number; descriptors (Table 11).
 *    https://www.deped.gov.ph/wp-content/uploads/DO_s2026_015r.pdf
 *  - DepEd Order No. 8, s. 2015 — component weights, transmutation table, descriptors (records before
 *    SY 2026-2027, and Grade 12 in SY 2026-2027 per DO 015 s.2026 par. 49)
 *  - DepEd Memorandum No. 160, s. 2012 — MPS mastery levels (NAT descriptors)
 *  - Standard item analysis: difficulty index (p) and discrimination index (D, upper/lower 27%)
 */
import { descriptorFor } from './knowledge/gradingRules.js';

// [lowInclusive, transmutedGrade] — DO 8 s.2015 transmutation table, highest first.
const TRANSMUTATION = [
  [100, 100], [98.4, 99], [96.8, 98], [95.2, 97], [93.6, 96], [92.0, 95], [90.4, 94],
  [88.8, 93], [87.2, 92], [85.6, 91], [84.0, 90], [82.4, 89], [80.8, 88], [79.2, 87],
  [77.6, 86], [76.0, 85], [74.4, 84], [72.8, 83], [71.2, 82], [69.6, 81], [68.0, 80],
  [66.4, 79], [64.8, 78], [63.2, 77], [61.6, 76], [60.0, 75], [56.0, 74], [52.0, 73],
  [48.0, 72], [44.0, 71], [40.0, 70], [36.0, 69], [32.0, 68], [28.0, 67], [24.0, 66],
  [20.0, 65], [16.0, 64], [12.0, 63], [8.0, 62], [4.0, 61], [0, 60],
];

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Initial Grade (0–100) → Quarterly (transmuted) Grade 60–100. */
export function transmute(initialGrade) {
  const ig = round2(Math.max(0, Math.min(100, Number(initialGrade) || 0)));
  for (const [low, grade] of TRANSMUTATION) {
    if (ig >= low) return grade;
  }
  return 60;
}

/** DO 8 s.2015 descriptor for a quarterly/final grade. */
export function gradeDescriptor(grade) {
  const g = Number(grade);
  if (g >= 90) return 'Outstanding';
  if (g >= 85) return 'Very Satisfactory';
  if (g >= 80) return 'Satisfactory';
  if (g >= 75) return 'Fairly Satisfactory';
  return 'Did Not Meet Expectations';
}

/** Component weights (fractions) per DO 8 s.2015, Tables 4 and 5. */
export const WEIGHT_PRESETS = {
  languages: { label: 'Languages, AP, EsP (Grades 1–10)', ww: 0.3, pt: 0.5, qa: 0.2 },
  scienceMath: { label: 'Science, Mathematics (Grades 1–10)', ww: 0.4, pt: 0.4, qa: 0.2 },
  mapehEpp: { label: 'MAPEH, EPP/TLE (Grades 1–10)', ww: 0.2, pt: 0.6, qa: 0.2 },
  shsCore: { label: 'SHS Core Subjects', ww: 0.25, pt: 0.5, qa: 0.25 },
  shsAcademic: { label: 'SHS Academic Track — other subjects', ww: 0.25, pt: 0.45, qa: 0.3 },
  shsImmersion: { label: 'SHS Work Immersion / Research / Business Enterprise / Exhibit', ww: 0.35, pt: 0.4, qa: 0.25 },
  shsTvl: { label: 'SHS TVL / Sports / Arts & Design', ww: 0.2, pt: 0.6, qa: 0.2 },
};

/** Best-guess weight preset from a subject name and grade level. */
export function weightPresetFor(subject = '', gradeLevel = '') {
  const s = String(subject).toLowerCase();
  const g = String(gradeLevel).toLowerCase();
  const isShs = /\b(11|12)\b|senior high|shs/.test(g);
  if (isShs) {
    if (/immersion|research|enterprise|exhibit/.test(s)) return 'shsImmersion';
    if (/tvl|sports|arts and design|ict|cookery|smaw|eim/.test(s)) return 'shsTvl';
    if (/oral communication|reading and writing|komunikasyon|pagbasa|21st century|contemporary|media and information|general math|statistics|earth and life|physical science|personal development|understanding culture|philosophy|pe and health/.test(s)) return 'shsCore';
    return 'shsAcademic';
  }
  if (/math|science|sci\b|matematika|agham/.test(s)) return 'scienceMath';
  if (/mapeh|music|arts|physical|health|epp|tle|technology and livelihood|edukasyong pantahanan/.test(s)) return 'mapehEpp';
  return 'languages';
}

const sum = (arr) => arr.reduce((a, b) => a + (Number(b) || 0), 0);

/**
 * Computes one learner's quarterly grade.
 * components: { ww: { scores:number[], hps:number[] }, pt: {...}, qa: {...} }
 * weights:    { ww, pt, qa } fractions (default Science/Math)
 * Missing scores (null/undefined/'') count as 0, as in the official ECR template.
 */
export function computeQuarterlyGrade(components = {}, weights = WEIGHT_PRESETS.scienceMath) {
  const result = { components: {}, initialGrade: 0, quarterlyGrade: 60, descriptor: '' };
  let initial = 0;
  for (const key of ['ww', 'pt', 'qa']) {
    const c = components[key] || { scores: [], hps: [] };
    const total = sum(c.scores || []);
    const hps = sum(c.hps || []);
    const ps = hps > 0 ? round2((total / hps) * 100) : 0;
    const ws = round2(ps * (weights[key] ?? 0));
    initial += ws;
    result.components[key] = { total, hps, ps, ws };
  }
  result.initialGrade = round2(initial);
  result.quarterlyGrade = transmute(result.initialGrade);
  result.descriptor = gradeDescriptor(result.quarterlyGrade);
  return result;
}

/** DM 160 s.2012 mastery level for a Mean Percentage Score / item percent correct. */
export function masteryLevel(percent) {
  const p = Number(percent) || 0;
  if (p >= 96) return 'Mastered';
  if (p >= 86) return 'Closely Approximating Mastery';
  if (p >= 66) return 'Moving Towards Mastery';
  if (p >= 35) return 'Average Mastery';
  if (p >= 15) return 'Low Mastery';
  if (p >= 5) return 'Very Low Mastery';
  return 'Absolutely No Mastery';
}

export function difficultyLabel(p) {
  if (p > 0.8) return 'Very Easy';
  if (p > 0.6) return 'Easy';
  if (p > 0.4) return 'Average';
  if (p > 0.2) return 'Difficult';
  return 'Very Difficult';
}

export function discriminationLabel(d) {
  if (d === null || d === undefined || Number.isNaN(d)) return '—';
  if (d >= 0.4) return 'Very Good (Retain)';
  if (d >= 0.3) return 'Good (Retain)';
  if (d >= 0.2) return 'Fair (Revise)';
  return 'Poor (Revise/Reject)';
}

/**
 * Item analysis from a learner × item response matrix.
 *
 * learners: [{ name, responses: (0|1|null)[] }]   1 = correct, 0 = wrong, null = blank (wrong)
 * items:    [{ number, competency?, code? }]      optional per-item labels (length = item count)
 * options:  { lmcThreshold = 75 }                 % correct below which an item is Least Mastered
 */
export function analyzeItems(learners = [], items = [], { lmcThreshold = 75 } = {}) {
  const n = learners.length;
  const itemCount = Math.max(items.length, ...learners.map((l) => l.responses?.length || 0), 0);
  const totals = learners.map((l) => ({ name: l.name, score: sum((l.responses || []).map((r) => (r ? 1 : 0))) }));

  // Upper and lower 27% groups by total score (D index). Needs at least 4 learners.
  const groupSize = n >= 4 ? Math.max(1, Math.round(n * 0.27)) : 0;
  const ranked = learners.map((l, i) => ({ l, score: totals[i].score })).sort((a, b) => b.score - a.score);
  const upper = ranked.slice(0, groupSize).map((x) => x.l);
  const lower = groupSize ? ranked.slice(-groupSize).map((x) => x.l) : [];

  const perItem = [];
  for (let i = 0; i < itemCount; i++) {
    const correct = learners.filter((l) => l.responses?.[i]).length;
    const p = n ? correct / n : 0;
    const percent = round2(p * 100);
    let d = null;
    if (groupSize) {
      const pu = upper.filter((l) => l.responses?.[i]).length / groupSize;
      const pl = lower.filter((l) => l.responses?.[i]).length / groupSize;
      d = round2(pu - pl);
    }
    perItem.push({
      number: items[i]?.number ?? i + 1,
      competency: items[i]?.competency || '',
      code: items[i]?.code || '',
      correct,
      examinees: n,
      percentCorrect: percent,
      difficulty: round2(p),
      difficultyLabel: difficultyLabel(p),
      discrimination: d,
      discriminationLabel: discriminationLabel(d),
      mastery: masteryLevel(percent),
      isLeastMastered: percent < lmcThreshold,
    });
  }

  const scores = totals.map((t) => t.score);
  const mean = n ? sum(scores) / n : 0;
  const sd = n > 1 ? Math.sqrt(sum(scores.map((s) => (s - mean) ** 2)) / (n - 1)) : 0;
  const mps = itemCount ? round2((mean / itemCount) * 100) : 0;

  return {
    examinees: n,
    itemCount,
    mean: round2(mean),
    standardDeviation: round2(sd),
    mps,
    masteryLevel: masteryLevel(mps),
    highest: n ? Math.max(...scores) : 0,
    lowest: n ? Math.min(...scores) : 0,
    lmcThreshold,
    items: perItem,
    leastMastered: perItem.filter((it) => it.isLeastMastered).sort((a, b) => a.percentCorrect - b.percentCorrect),
    learners: totals.map((t) => ({ ...t, percent: itemCount ? round2((t.score / itemCount) * 100) : 0 })),
  };
}

/**
 * Score-only analysis (when only total scores are available, no per-item responses):
 * MPS, mastery, and the learners below a cut-off for remediation.
 */
export function analyzeTotals(learners = [], totalItems, { passPercent = 75 } = {}) {
  const n = learners.length;
  const scores = learners.map((l) => Number(l.score) || 0);
  const mean = n ? sum(scores) / n : 0;
  const mps = totalItems ? round2((mean / totalItems) * 100) : 0;
  const withPct = learners.map((l) => ({ ...l, percent: totalItems ? round2(((Number(l.score) || 0) / totalItems) * 100) : 0 }));
  return {
    examinees: n,
    totalItems,
    mean: round2(mean),
    mps,
    masteryLevel: masteryLevel(mps),
    passPercent,
    belowPass: withPct.filter((l) => l.percent < passPercent).sort((a, b) => a.percent - b.percent),
    learners: withPct,
  };
}

/** Learners with `minConsecutive`+ consecutive absences (SARDO early warning). */
export function findConsecutiveAbsences(learners = [], minConsecutive = 3) {
  // learners: [{ name, days: ('P'|'A'|'L'|'E'|''|null)[] }] — 'A' (or 'x') marks an absence.
  return learners
    .map((l) => {
      let run = 0;
      let longest = 0;
      let total = 0;
      for (const d of l.days || []) {
        const absent = /^(a|x|absent)$/i.test(String(d ?? '').trim());
        if (absent) {
          run += 1;
          total += 1;
          longest = Math.max(longest, run);
        } else if (String(d ?? '').trim() !== '') {
          run = 0;
        }
      }
      return { name: l.name, longestConsecutive: longest, totalAbsences: total };
    })
    .filter((x) => x.longestConsecutive >= minConsecutive)
    .sort((a, b) => b.longestConsecutive - a.longestConsecutive);
}

// ---------------------------------------------------------------- DO 015, s. 2026

/**
 * DO 015 s.2026 Annex D Table 4, the Adjusted Transmutation Table (SY 2026-2027): [lowest Initial
 * Grade, Term Grade], highest first. An IG of 70.00 is the passing 75.
 */
export const ADJUSTED_TRANSMUTATION = Object.freeze([
  [99.5, 100], [98.32, 99], [97.14, 98], [95.96, 97], [94.78, 96], [93.6, 95], [92.42, 94], [91.24, 93],
  [90.06, 92], [88.88, 91], [87.7, 90], [86.52, 89], [85.34, 88], [84.16, 87], [82.98, 86], [81.8, 85],
  [80.62, 84], [79.44, 83], [78.26, 82], [77.08, 81], [75.9, 80], [74.72, 79], [73.54, 78], [72.36, 77],
  [71.18, 76], [70, 75], [65.34, 74], [60.67, 73], [56.01, 72], [51.34, 71], [46.67, 70], [42.01, 69],
  [37.34, 68], [32.68, 67], [28.01, 66], [23.35, 65], [18.68, 64], [14.01, 63], [9.35, 62], [4.68, 61], [0, 60],
].map((x) => Object.freeze(x)));

/** Initial Grade → Term Grade by the Adjusted Transmutation Table (SY 2026-2027). */
export function transmuteAdjusted(initialGrade) {
  const ig = round2(Math.max(0, Math.min(100, Number(initialGrade) || 0)));
  for (const [low, grade] of ADJUSTED_TRANSMUTATION) if (ig >= low) return grade;
  return 60;
}

/** How a Term Grade is had from the Initial Grade: the adjusted table (SY 2026-2027) or none (zero-based, SY 2027-2028 on). */
export const GRADING_MODES = Object.freeze({ adjusted: 'Adjusted transmutation (SY 2026-2027)', zeroBased: 'Zero-based, no transmutation (SY 2027-2028 on)' });

/**
 * The component weights (fractions) by learning area, DO 015 s.2026 Tables 9 and 10 (Annex D Tables 1
 * and 2; Grades 2 and 3 in SY 2026-2027 by par. 56), and DO 8 s.2015 for Grade 12 in SY 2026-2027
 * (par. 49; its Quarterly Assessment goes in the Term Exam column). ex 0: no Examinations component.
 */
export const WEIGHT_GROUPS = Object.freeze({
  core: { label: 'Grades 2-10: English, Filipino, Mathematics, Science, AP, GMRC/VE, Makabansa', ww: 0.2, pt: 0.5, ex: 0.3 },
  eppMapeh: { label: 'Grades 4-10: EPP/TLE, MAPEH', ww: 0.2, pt: 0.6, ex: 0.2 },
  shsCore: { label: 'SHS: Core subjects, other Academic electives', ww: 0.2, pt: 0.5, ex: 0.3 },
  shsArts: { label: 'SHS: Arts, Sports, Health and Wellness electives', ww: 0.2, pt: 0.6, ex: 0.2 },
  shsField: { label: 'SHS: Field Exposure, Arts Apprenticeship, Creative Production and Innovation', ww: 0.15, pt: 0.7, ex: 0.15 },
  shsResearch: { label: 'SHS: Research electives, Design and Innovation', ww: 0.4, pt: 0.6, ex: 0 },
  shsTechPro: { label: 'SHS: TechPro electives', ww: 0.15, pt: 0.65, ex: 0.2 },
  shsImmersion: { label: 'SHS: Work Immersion', ww: 0.2, pt: 0.8, ex: 0 },
  g12Core: { label: 'Grade 12 (DO 8 s.2015): Core subjects', ww: 0.25, pt: 0.5, ex: 0.25 },
  g12Academic: { label: 'Grade 12 (DO 8 s.2015): Academic track, other subjects', ww: 0.25, pt: 0.45, ex: 0.3 },
  g12Immersion: { label: 'Grade 12 (DO 8 s.2015): Work Immersion, Research, Business Enterprise, Exhibit/Performance', ww: 0.35, pt: 0.4, ex: 0.25 },
  g12Tvl: { label: 'Grade 12 (DO 8 s.2015): TVL, Sports, Arts and Design', ww: 0.2, pt: 0.6, ex: 0.2 },
});

/** The weight group of a learning area and grade level (a best guess the teacher can change in the record). */
export function weightGroupFor(subject = '', gradeLevel = '') {
  const s = String(subject).toLowerCase();
  const g = String(gradeLevel).toLowerCase();
  if (/\b12\b/.test(g)) {
    const old = weightPresetFor(subject, gradeLevel);
    return { shsCore: 'g12Core', shsImmersion: 'g12Immersion', shsTvl: 'g12Tvl' }[old] || 'g12Academic';
  }
  if (/\b11\b|senior high|shs/.test(g)) {
    if (/immersion/.test(s)) return 'shsImmersion';
    if (/field exposure|apprenticeship|creative production/.test(s)) return 'shsField';
    if (/research|design and innovation/.test(s)) return 'shsResearch';
    if (/techpro|tvl|ict|cookery|smaw|eim|electrical|automotive|bread|caregiving/.test(s)) return 'shsTechPro';
    if (/\barts?\b|sports|health|wellness|dance|music/.test(s)) return 'shsArts';
    return 'shsCore';
  }
  if (/mapeh|music|\barts?\b|physical education|\bpe\b|health|epp|tle|technology and livelihood|edukasyong pantahanan/.test(s)) return 'eppMapeh';
  return 'core';
}

/** DO 015 s.2026 Table 11: the descriptor of a numerical grade (knowledge/gradingRules.js has the table). */
export const termDescriptor = (grade) => descriptorFor(Number(grade))?.descriptor || '';

// A component's Percentage Score: (total score / total HPS) × 100; none without an HPS.
const pctOf = (scores = [], hps = []) => {
  const h = sum(hps);
  return h > 0 ? (sum(scores) / h) * 100 : null;
};

/**
 * One learner's Term Grade, DO 015 s.2026 Annex D (Steps 1 to 5, par. 6, Table 5).
 *   components: { ww: { scores, hps }, pt: { scores, hps }, ex: { st1, st2, te } } with st1/st2/te = { score, hps }
 *   weights: a WEIGHT_GROUPS entry; mode: 'adjusted' | 'zeroBased'
 * The EXs' PS weighs ST1 30%, ST2 30% and TE 40% of those given (TE alone: its own percentage).
 * PS, WS and the IG are kept to 2 decimals (the table's steps); the Term Grade is a whole number.
 */
export function computeTermGrade(components = {}, weights = WEIGHT_GROUPS.core, { mode = 'adjusted' } = {}) {
  const res = { components: {}, initialGrade: 0, termGrade: 60, descriptor: '' };
  const ps = {
    ww: pctOf(components.ww?.scores, components.ww?.hps),
    pt: pctOf(components.pt?.scores, components.pt?.hps),
  };
  const parts = [['st1', 30], ['st2', 30], ['te', 40]].filter(([k]) => Number(components.ex?.[k]?.hps) > 0);
  const share = parts.reduce((a, [, w]) => a + w, 0);
  ps.ex = share ? parts.reduce((a, [k, w]) => a + ((Number(components.ex[k].score) || 0) / Number(components.ex[k].hps)) * w, 0) / share * 100 : null;
  let ig = 0;
  for (const k of ['ww', 'pt', 'ex']) {
    const p = ps[k] === null ? 0 : round2(ps[k]);
    const ws = round2(p * (weights[k] ?? 0));
    ig += ws;
    res.components[k] = { ps: p, ws };
  }
  res.initialGrade = round2(ig);
  res.termGrade = mode === 'zeroBased' ? Math.round(res.initialGrade) : transmuteAdjusted(res.initialGrade);
  res.descriptor = termDescriptor(res.termGrade);
  return res;
}

