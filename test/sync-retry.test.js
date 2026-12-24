// A sync that could not reach the server (renderer/js/sync.js): how soon it tries again, and a request
// that never gets an answer is given up instead of holding every later sync.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// a stand-in for anything on the page: every property is another stand-in, and calling one returns one
function anything() {
  const fn = function () {};
  return new Proxy(fn, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : anything()), apply: () => anything(), set: () => true });
}
function load(extra) {
  const store = {};
  const ctx = Object.assign({
    console, setTimeout, clearTimeout, setInterval, clearInterval, URL, TextEncoder, TextDecoder, AbortController,
    document: anything(),
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
  }, extra || {});
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../renderer/js/sync.js'), 'utf8'), ctx);
  return ctx;
}
const P = { url: 'https://exampleexampleexample.supabase.co', key: 'anon-key', syncKey: 'tk_example' };

test('a dropped connection is tried again within seconds, never 15 minutes later', () => {
  const ctx = load();
  const offline = [1, 2, 3, 4, 5].map((n) => ctx.syncRetryIn(n, true) / 1000);
  assert.deepStrictEqual(offline, [15, 30, 60, 120, 120]);
});

test('a server that refuses is still left alone for up to 15 minutes', () => {
  const ctx = load();
  const refused = [1, 2, 3, 4, 5].map((n) => ctx.syncRetryIn(n, false) / 60000);
  assert.deepStrictEqual(refused, [1, 2, 4, 8, 15]);
});

test('a request that cannot get out says so, in words', async () => {
  const ctx = load({ fetch: async () => { throw new TypeError('Failed to fetch'); } });
  await assert.rejects(() => ctx.syncRpc(P, 'sync_get', {}), /couldn’t reach the sync server/);
});

test('a request carries a way to give it up, and an answer cut off half-way counts as no connection', async () => {
  let signal = null;
  const ctx = load({ fetch: async (_u, o) => { signal = o.signal; return { ok: true, json: async () => { const e = new Error('aborted'); e.name = 'AbortError'; throw e; } }; } });
  await assert.rejects(() => ctx.syncRpc(P, 'sync_get', {}), /couldn’t reach the sync server/);
  assert.ok(signal && typeof signal.aborted === 'boolean');
});

test('the connection coming back starts a sync without waiting', () => {
  const heard = {};
  load({ addEventListener: (name, fn) => { heard[name] = fn; } });
  assert.strictEqual(typeof heard.online, 'function');
});
