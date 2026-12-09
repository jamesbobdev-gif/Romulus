/* One question for the local model when it lives on another computer (the worker, agent/worker.js) that no
   device can reach directly: his email, read by his own model instead of a cloud AI (agent/ai-json.js).
   The question goes in the ':asks' row next to the agent list; the worker looks at that row every half
   minute, answers with its own Ollama and writes the answer back; the computer that asked picks it up
   and takes its entry out again.

   What is in the row: {v:1, asks:[{id, at, q, a, err, done}]}. q ({text, format}) and a ({text}) are each
   sealed here with the agent sync key (agent/sync-crypto.js), whether or not the row itself is an
   encrypted one, so the database never holds email text it can read. Entries older than a quarter of an
   hour are dropped by whoever writes next. Written compare-and-swap like every row.
   No Electron here, so it can be tested on its own. */
const crypto = require('crypto');
const supabase = require('./supabase');
const syncCrypto = require('./sync-crypto');

const SUFFIX = ':asks';
const SERVE_MS = 30 * 1000; // how often the worker looks
const POLL_MS = 5 * 1000; // how often the asker looks for its answer
const WAIT_MS = 6 * 60 * 1000; // one look by the worker, then its model's four minutes, and some room
const KEEP_MS = 15 * 60 * 1000;
const MAX_ASKS = 20;

const sealKey = (a) => a.syncKey + SUFFIX;
const sealed = (a, o) => syncCrypto.seal(sealKey(a), o);
const opened = (a, s) => syncCrypto.open(sealKey(a), s);
const asksOf = (doc, now) => ((doc && Array.isArray(doc.asks)) ? doc.asks : []).filter((x) => x && x.id && now - Number(x.at) < KEEP_MS);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// read the row, change its list, write it back; a write that lost a race reads again (a few times)
async function change(a, fn, { now = Date.now, tries = 4 } = {}) {
  for (let i = 0; i < tries; i++) {
    const row = await supabase.readRow(a, SUFFIX);
    const was = asksOf(row && row.doc, now());
    const next = fn(was);
    if (!next) return was; // nothing to write
    if (await supabase.writeRow(a, SUFFIX, { v: 1, asks: next.slice(-MAX_ASKS) }, row ? row.updated_at : null)) return next;
  }
  throw new Error('the row kept changing while it was being written');
}

/* the asking side: {text, format} → the model's text. Throws when the worker gave an error or didn't answer in time.
   opts: {waitMs, pollMs, now, sleep} (for tests) */
async function ask(a, q, opts = {}) {
  const now = opts.now || Date.now, wait = opts.sleep || sleep;
  const id = crypto.randomBytes(9).toString('base64url');
  await change(a, (asks) => asks.concat({ id, at: now(), q: sealed(a, { text: String(q.text || ''), format: q.format || null }) }), { now });
  const drop = () => change(a, (asks) => (asks.some((x) => x.id === id) ? asks.filter((x) => x.id !== id) : null), { now }).catch(() => {});
  const until = now() + (opts.waitMs || WAIT_MS);
  try {
    while (now() < until) {
      await wait(opts.pollMs || POLL_MS);
      const row = await supabase.readRow(a, SUFFIX);
      const mine = asksOf(row && row.doc, now()).find((x) => x.id === id);
      if (!mine) throw new Error('the question was dropped before it was answered');
      if (mine.err) throw new Error(String(mine.err).slice(0, 160));
      if (mine.a) return String(opened(a, mine.a).text || '');
    }
    throw new Error('no answer in ' + Math.round((opts.waitMs || WAIT_MS) / 60000) + ' minutes');
  } finally { await drop(); }
}

/* the worker's side, one look: every question without an answer gets one from answer({text, format}) → text.
   → how many it answered. Never throws: a row it can't read or write is tried again at the next look */
let serving = false;
async function serve(a, answer, { now = Date.now, log = () => {} } = {}) {
  if (!a || serving) return 0;
  serving = true;
  let n = 0;
  try {
    const row = await supabase.readRow(a, SUFFIX);
    const open = asksOf(row && row.doc, now()).filter((x) => !x.done);
    for (const x of open) {
      const got = {};
      try { got.a = sealed(a, { text: String(await answer(opened(a, x.q)) || '') }); }
      catch (e) { got.err = String((e && e.message) || e).slice(0, 160); }
      await change(a, (asks) => (asks.some((y) => y.id === x.id && !y.done)
        ? asks.map((y) => (y.id === x.id ? Object.assign({ id: y.id, at: y.at, done: now() }, got) : y)) : null), { now }); // q goes: it's answered
      n++;
    }
  } catch (e) { log('asks: ' + String((e && e.message) || e).slice(0, 160)); }
  finally { serving = false; }
  return n;
}

module.exports = { ask, serve, asksOf, SUFFIX, SERVE_MS, KEEP_MS };
