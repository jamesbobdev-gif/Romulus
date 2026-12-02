/* agent/ask-relay.js: a question left for the local model's own computer, and its answer, through one sync row */
const test = require('node:test');
const assert = require('node:assert');
const relay = require('../agent/ask-relay');
const syncCrypto = require('../agent/sync-crypto');

// a sync server with one row, compare-and-swap, as sync_get / sync_put behave
function server() {
  const db = { doc: null, at: 0, puts: [] };
  const fetch = async (url, o) => {
    const b = JSON.parse(o.body);
    if (/sync_get$/.test(url)) return { ok: true, json: async () => (db.doc ? [{ doc: db.doc, updated_at: String(db.at) }] : []) };
    if ((b.p_prev || null) !== (db.doc ? String(db.at) : null)) return { ok: true, json: async () => false };
    db.doc = b.p_doc; db.at++; db.puts.push(JSON.stringify(b.p_doc));
    return { ok: true, json: async () => true };
  };
  return { db, fetch };
}
const withFetch = async (f, fn) => { const was = global.fetch; global.fetch = f; try { return await fn(); } finally { global.fetch = was; } };
const chan = (n) => ({ url: 'https://relay' + n + '.example', key: 'k', syncKey: 'tk_agent_abcdefghijklmnop' });

test('a question is answered by the worker, and its entry is gone afterwards', async () => {
  const s = server(), a = chan(1);
  await withFetch(s.fetch, async () => {
    const asked = [];
    const serveSoon = async () => { await relay.serve(a, async (q) => { asked.push(q); return '{"events":[]}'; }); };
    const out = await relay.ask(a, { text: 'Email 1: exam Friday', format: { type: 'object' } }, { pollMs: 1, sleep: serveSoon });
    assert.strictEqual(out, '{"events":[]}');
    assert.deepStrictEqual(asked, [{ text: 'Email 1: exam Friday', format: { type: 'object' } }]);
    assert.deepStrictEqual(s.db.doc.asks, []);
  });
});

test('the email text and the answer are never in the row unsealed', async () => {
  const s = server(), a = chan(2);
  await withFetch(s.fetch, async () => {
    await relay.ask(a, { text: 'SECRET-EMAIL-TEXT' }, { pollMs: 1, sleep: () => relay.serve(a, async () => 'SECRET-ANSWER') });
    assert.ok(s.db.puts.length >= 3);
    for (const p of s.db.puts) assert.doesNotMatch(p, /SECRET/);
    const first = JSON.parse(s.db.puts[0]).asks[0];
    assert.ok(syncCrypto.isSealed(first.q));
  });
});

test('the worker failing comes back as its error; no worker at all times out; both clear the entry', async () => {
  const s = server(), a = chan(3);
  await withFetch(s.fetch, async () => {
    await assert.rejects(relay.ask(a, { text: 'x' }, { pollMs: 1, sleep: () => relay.serve(a, async () => { throw new Error('model not loaded'); }) }), /model not loaded/);
    assert.deepStrictEqual(s.db.doc.asks, []);
    let t = 0;
    await assert.rejects(relay.ask(a, { text: 'x' }, { pollMs: 1, waitMs: 3000, now: () => (t += 1000), sleep: async () => {} }), /no answer/);
    assert.deepStrictEqual(s.db.doc.asks, []);
  });
});

test('an answered question is not answered twice, and old entries are dropped', async () => {
  const s = server(), a = chan(4);
  await withFetch(s.fetch, async () => {
    let n = 0;
    const answer = async () => { n++; return 'ok'; };
    await relay.ask(a, { text: 'x' }, { pollMs: 1, sleep: async () => { await relay.serve(a, answer); await relay.serve(a, answer); } });
    assert.strictEqual(n, 1);
  });
  assert.deepStrictEqual(relay.asksOf({ asks: [{ id: 'a', at: 0 }, { id: 'b', at: 1000 }] }, relay.KEEP_MS + 500).map((x) => x.id), ['b']);
});
