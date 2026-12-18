/**
 * currentTerm.js — the term a class record with a sheet per term records into (the Class Record Template's
 * Summary › CURRENT TERM), for every reader and writer that picks a sheet itself. No imports: the
 * workbook writers (fillTemplates.js) and the readers (recordSheet.js) both use it.
 */

const TERM_LABEL = /^current\s+term:?$/i;

/**
 * The CURRENT TERM (1, 2 or 3) in the first 8 rows of any sheet, or 0 when the workbook has none.
 * parsed = { sheets: [{ name, rows: [[value…]] }] } (readDocument(...) of an .xlsx, or rows made from cells).
 */
export function currentTermOf(parsed) {
  for (const sheet of parsed?.sheets || []) {
    for (const row of (sheet.rows || []).slice(0, 8)) {
      const i = (row || []).findIndex((v) => TERM_LABEL.test(String(v ?? '').trim()));
      if (i < 0) continue;
      const v = row.slice(i + 1).find((x) => x !== null && x !== undefined && String(x).trim() !== '' && !TERM_LABEL.test(String(x).trim()));
      const n = Number(v);
      if ([1, 2, 3].includes(n)) return n;
    }
  }
  return 0;
}

/** The name of term `term`'s sheet among `names` ("Term 2"), or ''. */
export const termSheetName = (names, term) => (term ? (names || []).find((n) => new RegExp(`^term\\s*${term}$`, 'i').test(String(n || '').trim())) || '' : '');

/** The current term's sheet name in a parsed workbook ("Term 2"), or '' when it has no CURRENT TERM. */
export const currentTermSheet = (parsed) => termSheetName((parsed?.sheets || []).map((s) => s.name), currentTermOf(parsed));

/** "C3" → { col: 3, row: 3 } (1-based). */
const addrOf = (addr) => {
  const m = /^([A-Z]+)(\d+)$/.exec(String(addr || ''));
  return m ? { col: [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0), row: Number(m[2]) } : null;
};

/**
 * The first rows of sheets given as cells ({ "C3": value }) → { sheets: [{ name, rows }] } for currentTermOf.
 * sheets = [{ name, cells }], text(cell) → its shown value.
 */
export function rowsFromCells(sheets, text, maxRow = 8) {
  return {
    sheets: (sheets || []).map((s) => {
      const rows = [];
      for (const [addr, cell] of Object.entries(s.cells || {})) {
        const a = addrOf(addr);
        if (!a || a.row > maxRow) continue;
        (rows[a.row - 1] ||= [])[a.col - 1] = text(cell);
      }
      return { name: s.name, rows: Array.from(rows, (r) => r || []) };
    }),
  };
}
