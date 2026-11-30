/**
 * phoneData.js — everything the KaTuro App keeps on the phone for the teacher, and how to
 * clear it all at once: when the phone is unlinked, when KaTuroDesk removes the phone, and
 * on sign-out (so the next person on this phone sees nothing of the last teacher's classes).
 */
import { forgetLink } from './linkStore.js';
import { forgetCachedClasses, queuedRecordings } from './scoreEntry.js';
import { forgetPhoneFiles, outboxCount } from './phoneFiles.js';
import { syncReminders } from './phoneReminders.js';
import { forgetPin } from './appLock.js';
import { TESTS_CACHE_KEY } from './phoneTests.js';
import { CHECK_DATA_KEYS, unrecordedChecks } from './phoneChecks.js';
import { CALENDAR_CACHE_KEY } from './phoneCalendar.js';

// localStorage keys with the teacher's data (learner names, scores, schedule, chat).
const PHONE_DATA_KEYS = [
  'katuro-score-queue-v1',
  'katuro-phone-schedule-v1',
  'katuro-phone-chat-v1',
  TESTS_CACHE_KEY, // the tests list (titles, classes)
  CALENDAR_CACHE_KEY, // the months seen in the calendar
  ...CHECK_DATA_KEYS, // copies of tests and the sheets scanned
];

/** What would be lost (not yet sent to KaTuroDesk, or not recorded). → { recordings, files, checks } */
export async function unsentOnPhone() {
  const files = await outboxCount().catch(() => 0);
  return { recordings: queuedRecordings().length, files, checks: unrecordedChecks() };
}

/** Clears the link, class lists, waiting recordings and files, kept files, schedule, chat and reminders. */
export async function forgetPhoneData() {
  forgetLink();
  forgetCachedClasses();
  forgetPin();
  for (const key of PHONE_DATA_KEYS) {
    try { localStorage.removeItem(key); } catch { /* storage blocked */ }
  }
  await Promise.allSettled([forgetPhoneFiles(), syncReminders([])]);
}
