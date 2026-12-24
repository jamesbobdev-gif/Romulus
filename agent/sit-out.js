/* An AI that just failed sits out the next runs, so a reply isn't held up asking it again.
   A run asks his connected AIs in turn (agent/runner.js); one that is out of usage, has a bad key or
   timed out used to be asked again at the start of every run, minutes each time. Now it is skipped
   until `until`, on this computer only. The list is kept in a file (useFile), so an app restart (an update,
   a crash) doesn't send every run back to the AIs that just failed. Claude has its own holds
   (agent/usage-limit.js, agent/ai-accounts.js) and never sits out here.
   No Electron in this file. */
const LIMIT_MS = 30 * 60 * 1000;  // out of usage, and it didn't say when it resets
const AUTH_MS = 30 * 60 * 1000;   // no key, a bad key, signed out: nothing changes until he fixes it (which clears it)
const ERROR_MS = 10 * 60 * 1000;  // busy, timed out, a server error
const MAX_MS = 6 * 60 * 60 * 1000;
const out = {};
let file = null;
const fs = require('fs');
/* keep the list in this file from now on, starting with what it already holds (ones whose time is up are dropped) */
function useFile(f, now = Date.now()) {
  file = f || null;
  if (!file) return;
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) {}
  for (const [id, v] of Object.entries(saved)) if (v && Number(v.until) > now && !out[id]) out[id] = { until: Number(v.until), why: String(v.why || '').slice(0, 200) };
}
function save() {
  if (!file) return;
  try { fs.writeFileSync(file, JSON.stringify(out)); } catch (e) {}
}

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
  if (ms) { out[id] = { until: now + ms, why: String((r && r.why) || '').slice(0, 200) }; save(); }
  return ms;
}
const until = (id, now = Date.now()) => (out[id] && out[id].until > now ? out[id].until : 0);
const clear = (id) => { if (id) delete out[id]; else for (const k of Object.keys(out)) delete out[k]; save(); };
/* the order a run asks: the ones sitting out are left out. keep = the AI he put the task on (the pill), which
   is asked anyway. When every one would sit out, they are all asked: a task never fails without a try */
function pick(order, { keep = null, now = Date.now() } = {}) {
  const left = order.filter((id) => id === keep || !until(id, now));
  return left.length ? left : order.slice();
}
const skipped = (order, opts = {}) => { const left = pick(order, opts); return order.filter((id) => !left.includes(id)); };

/* a few words on why an AI passed a task on, for the task's card ("Tried first: Gemini (out of usage)") */
function shortWhy(r, { offline = false } = {}) {
  if (!r) return 'no answer';
  if (r.limit || r.resetAt) return 'out of usage';
  if (r.auth) return /no .*key|token/i.test(r.why || '') ? 'not set up' : 'needs signing in again';
  if (offline) return 'couldn’t be reached';
  if (/timed? ?out/i.test(r.why || '')) return 'took too long';
  return 'no answer';
}
module.exports = { shortWhy, useFile, holdFor, note, until, clear, pick, skipped, LIMIT_MS, AUTH_MS, ERROR_MS, MAX_MS };
