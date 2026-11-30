/**
 * phonePrint.js — printing bubble sheets from the KaTuro App, with Android's own print screen
 * (native KaturoPrintPlugin). The sheets are made on the phone from the test, so it also works
 * away from the Wi-Fi of KaTuroDesk (the printer's own Wi-Fi is enough).
 */
import { bytesToBase64 } from '../../utils/bytes.js';
import { fileTitle } from '../desk/bubble/quiz.js';

const bridge = () => {
  const cap = typeof window !== 'undefined' ? window.Capacitor : undefined;
  return cap?.isNativePlatform?.() && typeof cap.nativePromise === 'function' ? cap : null;
};

/**
 * The sheets to print.
 *   kind 'named': one for each learner   'blank': `count` sheets with no name
 * → a quiz for buildBubbleSheetsPdf
 */
export function sheetsToPrint(quiz, { kind = 'named', count = 10 } = {}) {
  if (kind === 'blank') return { ...quiz, learners: [], blanks: Math.max(1, Math.min(200, Math.floor(Number(count) || 0))) };
  return { ...quiz, blanks: 0 };
}

/** Opens the print screen with these sheets. */
export async function printSheets(quiz) {
  const cap = bridge();
  if (!cap) throw new Error('Printing works in the KaTuro App on your phone.');
  const { buildBubbleSheetsPdf } = await import('../desk/bubble/sheetPdf.js');
  const bytes = await buildBubbleSheetsPdf(quiz);
  try {
    await cap.nativePromise('KaturoPrint', 'print', { name: `${fileTitle(quiz.title)} - Bubble Sheets`, data: bytesToBase64(bytes), paper: quiz.paper });
  } catch (err) {
    throw new Error(/not implemented|UNIMPLEMENTED/i.test(`${err?.message} ${err?.code}`) ? 'Update the KaTuro App to print from this phone.' : err?.message || 'The print screen could not open.', { cause: err });
  }
}
