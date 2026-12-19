/** backoff.js — when an AI job that could not be done is tried again by itself: after 10 minutes, then 20, 40… at most 12 hours apart. */
export const MAX_TRIES = 5;
/** tries: how many times it was tried (1…). → ISO time, or null after MAX_TRIES (only when the teacher asks) */
export const retryAfter = (tries, now = Date.now()) => (tries >= MAX_TRIES ? null : new Date(now + Math.min(10 * 60 * 1000 * 2 ** (tries - 1), 12 * 3600 * 1000)).toISOString());
/** True when its time came (or it has none yet). */
export const isDue = (retryAt, now = Date.now()) => !retryAt || Date.parse(retryAt) <= now;
