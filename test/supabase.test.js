const test = require('node:test');
const assert = require('node:assert');
const supabase = require('../agent/supabase');

const a = { url: 'https://x.supabase.co/', key: 'k', syncKey: 'abc' };
const fakeFetch = (status, body, seen = {}) => async (url, opts) => {
  seen.url = url; seen.opts = opts;
  return { ok: status >= 200 && status < 300, status, json: async () => body };
};

test('channel needs url and key', () => {
  assert.strictEqual(supabase.channel({}), null);
  assert.strictEqual(supabase.channel({ sync: { agent: { url: 'u' } } }), null);
  assert.deepStrictEqual(supabase.channel({ sync: { agent: a } }), a);
});

test('with only a personal profile, the agent list lives in the same project under a key made from it', () => {
  const p = { url: 'https://x.supabase.co', key: 'anon', syncKey: 'tk_abc123def456ghi' };
  const c = supabase.channel({ sync: { personal: p } });
  assert.deepStrictEqual(c, { url: p.url, key: 'anon', syncKey: 'tk_agent_abc123def456ghi', derived: true });
  assert.strictEqual(supabase.deriveSyncKey('tk_abc', 'work'), 'tk_work_abc');
  assert.strictEqual(supabase.deriveSyncKey('plainkey', 'school'), 'tk_school_plainkey');
  assert.strictEqual(supabase.deriveSyncKey('', 'school'), '');
  // an agent profile of its own still wins
  assert.deepStrictEqual(supabase.channel({ sync: { personal: p, agent: a } }), a);
});

test('readRow calls sync_get with the key and headers; never the table', async () => {
  const seen = {};
  const row = await supabase.readRow(a, ':prefs', { fetch: fakeFetch(200, [{ doc: { text: 'hi' }, updated_at: 't1', topic: 'sync:abc' }], seen) });
  assert.strictEqual(seen.url, 'https://x.supabase.co/rest/v1/rpc/sync_get');
  assert.strictEqual(seen.opts.method, 'POST');
  assert.deepStrictEqual(JSON.parse(seen.opts.body), { p_sync_key: 'abc:prefs' });
  assert.deepStrictEqual(seen.opts.headers, { apikey: 'k', Authorization: 'Bearer k', 'Content-Type': 'application/json' });
  assert.deepStrictEqual(row, { doc: { text: 'hi' }, updated_at: 't1' });
});

test('readRow: no list yet (sync_get answers a null doc) → undefined, HTTP error → throws', async () => {
  assert.strictEqual(await supabase.readRow(a, ':x', { fetch: fakeFetch(200, [{ doc: null, updated_at: null, topic: 'sync:x' }]) }), undefined);
  assert.strictEqual(await supabase.readRow(a, ':x', { fetch: fakeFetch(200, []) }), undefined);
  await assert.rejects(supabase.readRow(a, ':x', { fetch: fakeFetch(401, { message: 'no' }) }), /HTTP 401/);
});

test('readText falls back to empty on errors', async () => {
  assert.strictEqual(await supabase.readText(a, ':prefs', { fetch: fakeFetch(200, [{ doc: { text: 'likes tea' } }]) }), 'likes tea');
  assert.strictEqual(await supabase.readText(a, ':prefs', { fetch: fakeFetch(500, {}) }), '');
  assert.strictEqual(await supabase.readText(a, ':prefs', { fetch: async () => { throw new Error('offline'); } }), '');
});

test('writeRow is a compare-and-swap through sync_put', async () => {
  const seen = {};
  assert.strictEqual(await supabase.writeRow(a, ':prefs', { v: 1, text: 'new' }, 't1', { fetch: fakeFetch(200, true, seen) }), true);
  assert.strictEqual(seen.url, 'https://x.supabase.co/rest/v1/rpc/sync_put');
  assert.deepStrictEqual(JSON.parse(seen.opts.body), { p_sync_key: 'abc:prefs', p_doc: { v: 1, text: 'new' }, p_prev: 't1' });
  assert.strictEqual(await supabase.writeRow(a, ':prefs', { v: 1, text: 'new' }, 't1', { fetch: fakeFetch(200, false) }), false); // someone wrote meanwhile
  const made = {};
  await supabase.writeRow(a, ':prefs', { v: 1, text: 'first' }, null, { fetch: fakeFetch(200, true, made) });
  assert.strictEqual(JSON.parse(made.opts.body).p_prev, null); // no row yet: make it
  await assert.rejects(supabase.writeRow(a, ':prefs', {}, null, { fetch: fakeFetch(500, {}) }), /HTTP 500/);
});

test('headers merge extras', () => {
  assert.deepStrictEqual(supabase.headers(a, { 'Content-Type': 'application/json' }),
    { apikey: 'k', Authorization: 'Bearer k', 'Content-Type': 'application/json' });
});

test('readRow sends p_since once it has seen a row, and keeps the copy when the database says unchanged', async () => {
  const b = { url: 'https://y.supabase.co/', key: 'k', syncKey: 'since' };
  const seen = {};
  const first = await supabase.readRow(b, ':prefs', { fetch: fakeFetch(200, [{ doc: { text: 'one' }, updated_at: 't1', topic: 'sync:s', unchanged: false }], seen) });
  assert.deepStrictEqual(first, { doc: { text: 'one' }, updated_at: 't1' });
  assert.strictEqual(JSON.parse(seen.opts.body).p_since, undefined);
  const again = await supabase.readRow(b, ':prefs', { fetch: fakeFetch(200, [{ doc: null, updated_at: 't1', topic: 'sync:s', unchanged: true }], seen) });
  assert.strictEqual(JSON.parse(seen.opts.body).p_since, 't1');
  assert.deepStrictEqual(again, { doc: { text: 'one' }, updated_at: 't1' }); // the kept copy, nothing downloaded
  const changed = await supabase.readRow(b, ':prefs', { fetch: fakeFetch(200, [{ doc: { text: 'two' }, updated_at: 't2', topic: 'sync:s', unchanged: false }], seen) });
  assert.deepStrictEqual(changed, { doc: { text: 'two' }, updated_at: 't2' });
  const gone = await supabase.readRow(b, ':prefs', { fetch: fakeFetch(200, [{ doc: null, updated_at: null, topic: 'sync:s', unchanged: false }], seen) });
  assert.strictEqual(gone, undefined);
  assert.strictEqual(JSON.parse(seen.opts.body).p_since, 't2'); // it asked with the last time it knew; the row was gone
});

test('a download limit on the server says so; other errors stay HTTP codes', async () => {
  await assert.rejects(supabase.rpc(a, 'sync_get', {}, { fetch: fakeFetch(400, { code: 'P0001', message: 'read_limit' }) }), /read_limit/);
  await assert.rejects(supabase.rpc(a, 'sync_get', {}, { fetch: fakeFetch(500, { message: 'boom' }) }), /^Error: HTTP 500$/);
});

test('a key the keyring could not open (still enc:v1:...) is never sent; the error says why', async () => {
  let called = false;
  const f = async () => { called = true; return { ok: true, json: async () => [] }; };
  await assert.rejects(supabase.rpc(Object.assign({}, a, { key: 'enc:v1:djE0abc' }), 'sync_get', {}, { fetch: f }), /keyring/);
  await assert.rejects(supabase.rpc(Object.assign({}, a, { syncKey: 'enc:v1:djE0abc' }), 'sync_get', {}, { fetch: f }), /keyring/);
  assert.strictEqual(called, false);
});

test('this computer’s pass goes with every request, and with the agent list made from the personal key', () => {
  const sb = require('../agent/supabase');
  const a = { url: 'https://example.supabase.co', key: 'anon', syncKey: 'tk_agent_' + 'a'.repeat(36), pass: 'a'.repeat(16) + '.' + 'b'.repeat(43) };
  assert.strictEqual(sb.headers(a)['x-romulus-pass'], a.pass);
  assert.strictEqual(sb.headers(a, { 'Content-Type': 'application/json' })['Content-Type'], 'application/json');
  assert.ok(!('x-romulus-pass' in sb.headers({ url: a.url, key: 'anon', syncKey: a.syncKey })));
  const ch = sb.channel({ sync: { personal: { url: a.url, key: 'anon', syncKey: 'tk_' + 'a'.repeat(36), pass: a.pass } } });
  assert.strictEqual(ch.pass, a.pass);
  assert.strictEqual(sb.headers(ch)['x-romulus-pass'], a.pass);
});

test('setup.sql holds the device-pass functions the migration adds, word for word', () => {
  const fs = require('fs'), path = require('path');
  const mig = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261210_sync_device_passes.sql'), 'utf8').replace(/\r\n/g, '\n');
  const setup = fs.readFileSync(path.join(__dirname, '../supabase/setup.sql'), 'utf8').replace(/\r\n/g, '\n');
  const fns = mig.split(/(?=^create or replace function )/m).filter((x) => x.startsWith('create or replace function')).map((x) => x.slice(0, x.indexOf('end $$;') + 7));
  assert.ok(fns.length >= 12, 'found ' + fns.length);
  for (const f of fns) assert.ok(setup.includes(f), f.split('\n')[0]);
  assert.ok(/where public\.sync_pass_need\(p_sync_key\)/.test(setup), 'sync_get refuses a removed device');
  assert.ok(/if not public\.sync_pass_ok\(p_sync_key\) then return 'removed'; end if;/.test(setup), 'sync_guard refuses its writes');
});
