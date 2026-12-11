/**
 * pool.js — runs async jobs a few at a time (AI requests: DLL days, TOS rows, photos, essays).
 * The first job that throws stops the pool: no new job starts, and the error is thrown once the
 * running ones end. A job that should not stop the others catches its own errors.
 */
export async function runPool(items, limit, job) {
  const out = new Array(items.length);
  let next = 0;
  let failed = null;
  const worker = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try {
        out[i] = await job(items[i], i);
      } catch (err) {
        failed = failed || { err };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failed) throw failed.err;
  return out;
}
