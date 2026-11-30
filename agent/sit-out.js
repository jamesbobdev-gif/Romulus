/* An AI that just failed sits out the next runs, so a reply isn't held up asking it again.
   A run asks his connected AIs in turn (agent/runner.js); one that is out of usage, has a bad key or
   timed out used to be asked again at the start of every run, minutes each time. Now it is skipped
   until `until`, on this computer only and until the app restarts. Claude has its own holds
   (agent/usage-limit.js, agent/ai-accounts.js) and never sits out here.
   No Electron in this file. */
const LIMIT_MS = 30 * 60 * 1000;  // out of usage, and it didn't say when it resets
const AUTH_MS = 30 * 60 * 1000;   // no key, a bad key, signed out: nothing changes until he fixes it (which clears it)
const ERROR_MS = 10 * 60 * 1000;  // busy, timed out, a server error
const MAX_MS = 6 * 60 * 60 * 1000;
const out = {};

/* how long a failed try keeps its AI out: r = what the try gave back ({limit, resetAt, auth, why...}).
   0 = don't hold it (it answered, he stopped it, or this computer was offline) */
function holdFor(r, { offline = false, now = Date.now() } = {}) {
  if (!r || r.text || offline || r.why === 'stopped') return 0;
  if (r.resetAt && r.resetAt > now) return Math.min(r.resetAt - now, MAX_MS);
  if (r.limit) return LIMIT_MS;
  if (r.auth) return AUTH_MS;
  return ERROR_MS;
}
function note(id, r, opts = {}) {
  const now = opts.now || Date.now(), ms = holdFor(r, Object.assign({}, opts, { now }));
  if (ms) out[id] = { until: now + ms, why: String((r && r.why) || '').slice(0, 200) };
  return ms;
}
const until = (id, now = Date.now()) => (out[id] && out[id].until > now ? out[id].until : 0);
const clear = (id) => { if (id) delete out[id]; else for (const k of Object.keys(out)) delete out[k]; };
/* the order a run asks: the ones sitting out are left out. keep = the AI he put the task on (the pill), which
   is asked anyway. When every one would sit out, they are all asked: a task never fails without a try */
function pick(order, { keep = null, now = Date.now() } = {}) {
  const left = order.filter((id) => id === keep || !until(id, now));
  return left.length ? left : order.slice();
}
const skipped = (order, opts = {}) => { const left = pick(order, opts); return order.filter((id) => !left.includes(id)); };

module.exports = { holdFor, note, until, clear, pick, skipped, LIMIT_MS, AUTH_MS, ERROR_MS, MAX_MS };
