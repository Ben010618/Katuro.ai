import { CheckCircle2, Trash2, Undo2, UserX } from 'lucide-react';
import { itemLetters } from '../../services/desk/bubble/layout';
import { sheetName } from '../../services/desk/bubble/quiz';

/**
 * The review before sending: every sheet with what to settle (an unreadable sheet, who is this, a learner
 * scanned twice, an unclear item, a learner not in the class record), the learners already sent, then the absentees.
 *   review: scanBooks.scanReview(…)   onDecide(photo, change)   onAbsent(key, marked) / onAllAbsent()
 */
export default function ScanReview({ quiz, review, decisions, onDecide, onAbsent, onAllAbsent }) {
  const nameOf = (n) => quiz.learners.find((l) => l.n === n)?.name || '';
  const open = review.absentees.filter((a) => !a.marked);
  // The Record Book is the phone's copy: learners need not be marked (who was checked may be old).
  const optional = Boolean(review.absentOptional);
  return (
    <div className="space-y-3">
      {review.rows.map((r) => (
        <div key={r.photo} className={`${r.issues.length ? 'nm-in' : 'nm'} rounded-3xl p-4`}>
          <div className="flex items-center gap-2">
            {r.skipped ? <span className="nm-muted flex-1 text-sm">{sheetName(r.photo)}: left out</span> : (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{r.learner ? nameOf(r.learner) : sheetName(r.photo)}</span>
                {Number.isFinite(r.score) && <span className="nm-green block text-xs font-semibold">{r.score} / {quiz.items}</span>}
              </span>
            )}
            <button type="button" onClick={() => onDecide(r.photo, { skip: !r.skipped })} aria-label={r.skipped ? `Put ${sheetName(r.photo)} back` : `Leave out ${r.learner ? nameOf(r.learner) : sheetName(r.photo)}`} className="nm-muted grid h-11 w-11 place-items-center">
              {r.skipped ? <Undo2 size={18} /> : <Trash2 size={18} />}
            </button>
          </div>
          {r.issues.map((iss) => (
            <div key={`${iss.kind}-${iss.item || ''}`} className="mt-2 text-sm text-amber-900">
              {iss.kind === 'item' && (
                <div>
                  <p>Item {iss.item}: {iss.note}. Choose the answer:</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {[...itemLetters(quiz, iss.item), ''].map((letter) => (
                      <button key={letter || 'blank'} type="button" onClick={() => onDecide(r.photo, { answers: { [iss.item]: letter } })} className="nm-sm nm-press min-w-[44px] rounded-xl px-3 py-2 font-semibold">{letter || 'No answer'}</button>
                    ))}
                  </div>
                </div>
              )}
              {(iss.kind === 'learner' || iss.kind === 'duplicate') && (
                <div>
                  <p>{iss.note}</p>
                  <select aria-label={`Learner for ${sheetName(r.photo)}`} value={decisions[r.photo]?.learner ?? ''} onChange={(e) => onDecide(r.photo, { learner: Number(e.target.value) })} className="nm-sm mt-1 w-full rounded-xl p-3 text-sm">
                    <option value="" disabled>Choose the learner</option>
                    {quiz.learners.map((l) => <option key={l.n} value={l.n}>{l.name}</option>)}
                  </select>
                </div>
              )}
              {iss.kind === 'notInRecord' && (
                <div>
                  <p>{iss.note}</p>
                  <button type="button" onClick={() => onDecide(r.photo, { keep: true })} className="nm-sm nm-press mt-1 rounded-xl px-4 py-2 font-semibold">Keep it</button>
                </div>
              )}
              {iss.kind === 'unreadable' && <p>{iss.note} Leave it out, then scan the sheet again.</p>}
            </div>
          ))}
        </div>
      ))}
      {review.alreadySent?.length > 0 && (
        <div className="nm space-y-1 rounded-3xl p-4">
          <p className="flex items-center gap-2 text-sm font-semibold"><CheckCircle2 size={18} className="nm-green" /> Already sent ({review.alreadySent.length})</p>
          <p className="nm-muted text-xs">{review.alreadySent.map((l) => l.name).join(' · ')}</p>
        </div>
      )}
      {review.absentees.length > 0 && (
        <div className={`${open.length && !optional ? 'nm-in' : 'nm'} space-y-2 rounded-3xl p-4`}>
          <p className="flex items-center gap-2 text-sm font-semibold"><UserX size={18} className="nm-muted" /> {optional ? `No sheet yet (not marked) (${review.absentees.length})` : `No sheet yet (${review.absentees.length})`}</p>
          <p className="nm-muted text-xs">{optional ? 'This Record Book was not updated from KaTuroDesk this time, so some may be checked already. You can send without marking them; mark only who was absent.' : 'Scan their sheets, or mark them absent.'}</p>
          {open.length > 1 && <button type="button" onClick={onAllAbsent} className="nm-sm nm-press w-full rounded-xl py-2 text-sm font-semibold">Mark all {open.length} absent</button>}
          <ul className="space-y-1">
            {review.absentees.map((a) => (
              <li key={a.key} className="flex items-center gap-2 text-sm">
                <span className={`min-w-0 flex-1 truncate ${a.marked ? 'nm-muted' : ''}`}>{a.name}</span>
                <button type="button" aria-pressed={a.marked} onClick={() => onAbsent(a.key, !a.marked)} className={`${a.marked ? 'nm-accent' : 'nm-sm'} nm-press flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold`}>
                  {a.marked ? <><CheckCircle2 size={14} /> Absent</> : 'Mark absent'}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
