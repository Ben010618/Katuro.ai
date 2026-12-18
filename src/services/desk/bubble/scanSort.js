/**
 * scanSort.js — bubble sheets scanned on a copier or scanner, sorted into their tests.
 *
 * The teacher feeds a stack through the copier (one sheet per page) and saves the PDF (or the
 * pictures) in 5. Checked Papers › Scans, or 5. Checked Papers › a class › Scans. Each page's QR code
 * names its test (KT2:<set>:<nnn>), so the page goes into that test's Photos folder, where the
 * Test Checker reads it like a phone photo. Read on this computer: no AI, no internet.
 * Nothing is lost: a page without a readable code goes to Scans › Not read, and the scanned
 * file itself to Scans › Sorted first (so asking again never copies its pages twice).
 */
import jsQR from 'jsqr';
import { parseSheetCode } from './layout.js';
import { QUIZ_FILE, PHOTOS_DIR, parseQuiz } from './quiz.js';
import { CHECKED_DIR, SCANS_DIR } from '../katuroFolders.js';

export const SCANS_FOLDER = SCANS_DIR;
const WAITING = new RegExp(`^${CHECKED_DIR.replace(/[.]/g, '[.]')}/(?:[^/]+/)?scans/[^/]+$`, 'i');
const SCAN_FILE = /\.(pdf|jpe?g|png|heic|heif)$/i;

/** The scanned files waiting: directly in 5. Checked Papers/Scans or 5. Checked Papers/<class>/Scans. */
export function waitingScans(paths = []) {
  return paths.filter((p) => WAITING.test(p) && SCAN_FILE.test(p) && !p.split('/').pop().startsWith('~$'));
}

/** The QR code on a page (a PDF page's RGBA, or a photo's gray pixels) → its text, or null. */
export function codeOnPage({ rgba, gray, width, height }) {
  if (!rgba) {
    rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0, j = 0; i < gray.length; i += 1, j += 4) {
      rgba[j] = gray[i];
      rgba[j + 1] = gray[i];
      rgba[j + 2] = gray[i];
      rgba[j + 3] = 255;
    }
  }
  try {
    return jsQR(rgba, width, height, { inversionAttempts: 'attemptBoth' })?.data ?? null;
  } catch {
    return null;
  }
}

/**
 * Sorts the waiting scans. io (the app's, or a test's):
 *   paths: every file path; readBytes(path); pagesOf(bytes, name, onPage({ bytes, ext, image }));
 *   codeOf(image) → QR text; writeData(path, bytes); moveFile(path, folder) → new path.
 * → { files, pages, sorted: { [testFolder]: n }, unread, report: [lines] }
 */
export async function sortScans(io, report = () => {}) {
  // The tests of this folder, by the set code printed on their sheets.
  // A set code in two folders (a copied test) is not guessed: its sheets go to Not read.
  const tests = new Map();
  const twice = new Set();
  for (const p of io.paths.filter((x) => x.split('/').pop() === QUIZ_FILE)) {
    try {
      const quiz = parseQuiz(new TextDecoder().decode(await io.readBytes(p)));
      if (!quiz?.setId) continue;
      if (tests.has(quiz.setId)) twice.add(quiz.setId);
      tests.set(quiz.setId, { folder: p.split('/').slice(0, -1).join('/'), title: quiz.title });
    } catch { /* not readable: its sheets go to Not read */ }
  }
  for (const id of twice) tests.delete(id);
  const out = { files: 0, pages: 0, sorted: {}, unread: 0, report: [] };
  const shown = (d) => d.replace(/\//g, ' › ');
  if (twice.size) out.report.push(`${twice.size} test(s) are in two folders (a copied test), so their sheets were not sorted: keep one copy and ask again.`);
  for (const path of waitingScans(io.paths)) {
    const dir = path.split('/').slice(0, -1).join('/');
    const name = path.split('/').pop();
    const stem = name.replace(/\.[^.]+$/, '');
    report(`Reading ${name}…`);
    // Into Sorted first: if anything stops part-way, asking again does not copy its pages twice.
    let moved;
    try {
      moved = await io.moveFile(path, `${dir}/Sorted`);
    } catch (e) {
      out.report.push(`${name} could not be moved to Sorted (${e.message || 'is it open?'}): close it and ask again.`);
      continue;
    }
    let page = 0;
    let unread = 0;
    try {
      await io.pagesOf(await io.readBytes(moved), name, async ({ bytes, ext = 'jpg', image }) => {
        page += 1;
        const code = parseSheetCode(io.codeOf(image));
        const test = code && tests.get(code.setId);
        const target = test ? `${test.folder}/${PHOTOS_DIR}` : `${dir}/Not read`;
        await io.writeData(`${target}/Scan ${stem} p${page}.${ext}`, bytes);
        if (test) out.sorted[test.folder] = (out.sorted[test.folder] || 0) + 1;
        else unread += 1;
      });
    } catch (e) {
      const why = e.message || 'unknown problem';
      if (!page) {
        // Nothing was sorted from it: back to Scans, to fix and ask again.
        const back = await io.moveFile(moved, dir).then(() => true, () => false);
        out.report.push(`${name}: could not be read (${why}). It is ${back ? `back in ${shown(dir)}` : `in ${shown(`${dir}/Sorted`)}`}.`);
        continue;
      }
      out.report.push(`${name}: stopped at page ${page + 1} (${why}). Pages 1 to ${page} were sorted; the scan is in ${shown(`${dir}/Sorted`)}.`);
    }
    out.files += 1;
    out.pages += page;
    out.unread += unread;
    if (unread) out.report.push(`${name}: ${unread} of ${page} page(s) had no readable KaTuro code (saved in ${shown(`${dir}/Not read`)}).`);
  }
  return out;
}

/** The app's pages of a scan: each PDF page drawn at up to 2000 px, or the picture itself. */
export const MAX_SCAN_PAGES = 400;
export async function scanPages(bytes, name, onPage) {
  if (/\.pdf$/i.test(name)) {
    const { renderPdfPages } = await import('../agent/visionPrep.js');
    const done = await renderPdfPages(bytes, {
      maxPages: MAX_SCAN_PAGES, maxDim: 2000, maxScale: 3, allOrNothing: true,
      onPage: async (canvas) => {
        const { width, height } = canvas;
        const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
        const blob = typeof canvas.convertToBlob === 'function'
          ? await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
          : await new Promise((ok) => { canvas.toBlob(ok, 'image/jpeg', 0.9); });
        await onPage({ bytes: new Uint8Array(await blob.arrayBuffer()), ext: 'jpg', image: { rgba: data, width, height } });
      },
    });
    if (!done) throw new Error('scanned PDFs are read in the KaTuroDesk app');
    if (done.total > done.rendered) throw new Error(`it has ${done.total} pages; up to ${MAX_SCAN_PAGES} are read at a time, so split it`);
    return;
  }
  const { photoToGray } = await import('./photoDecode.js');
  const heic = /\.(heic|heif)$/i.test(name);
  let pic = bytes;
  if (heic) {
    const { convertHeicToJpeg } = await import('../../localFileSystem.js');
    pic = await convertHeicToJpeg(bytes, 0.92);
    if (!pic) throw new Error('iPhone photos (HEIC) are read in the KaTuroDesk app');
  }
  await onPage({ bytes: pic, ext: heic ? 'jpg' : name.split('.').pop().toLowerCase(), image: await photoToGray(pic, heic ? 'page.jpg' : name) });
}
