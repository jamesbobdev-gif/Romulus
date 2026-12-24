const test = require('node:test');
const assert = require('node:assert');
const pair = require('../renderer/js/pair');

test('a pairing code is 12 characters of the 32-letter alphabet, new every time', () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const c = pair.pairNewCode();
    assert.strictEqual(c.length, pair.PAIR_LEN);
    for (const ch of c) assert.ok(pair.PAIR_ALPHABET.includes(ch), ch);
    seen.add(c);
  }
  assert.strictEqual(seen.size, 200);
  assert.strictEqual(pair.pairFormat('K7QM4XR9PB2T'), 'K7QM-4XR9-PB2T');
});

test('what he types is read the forgiving way, and anything else is refused', () => {
  assert.strictEqual(pair.pairNormalize(' k7qm-4xr9 pb2t '), 'K7QM4XR9PB2T');
  assert.strictEqual(pair.pairNormalize('KOQM-4XR9-PB2T'), 'K0QM4XR9PB2T'); // O is 0
  assert.strictEqual(pair.pairNormalize('KIQM-4XL9-PB2T'), 'K1QM4X19PB2T'); // I and L are 1
  for (const bad of ['', 'K7QM-4XR9', 'K7QM-4XR9-PB2T-1', 'K7QM-4XR9-PB2U', 'tasks-sync:abc']) assert.strictEqual(pair.pairNormalize(bad), null, bad);
});

test('the code makes the same id and key on both devices; another code opens nothing', async () => {
  const code = 'K7QM4XR9PB2T', msg = 'tasks-sync:eyJ1IjoiaHR0cHM6Ly94LnN1cGFiYXNlLmNvIn0=';
  const a = await pair.pairDerive(code), b = await pair.pairDerive(code);
  assert.match(a.id, /^[0-9a-f]{64}$/); // the shape sync_pair_put accepts
  assert.strictEqual(a.id, b.id);
  const sealed = await pair.pairSeal(a.key, msg);
  assert.ok(!sealed.includes('tasks-sync') && !sealed.includes(code));
  assert.strictEqual(await pair.pairOpen(b.key, sealed), msg);
  const other = await pair.pairDerive('K7QM4XR9PB2V');
  assert.notStrictEqual(other.id, a.id);
  assert.strictEqual(await pair.pairOpen(other.key, sealed), null);
  const bytes = Buffer.from(sealed, 'base64'); bytes[bytes.length - 1] ^= 1; // a changed byte
  assert.strictEqual(await pair.pairOpen(a.key, bytes.toString('base64')), null);
});

test('codes meet in the release project when the build has one, else in this device’s own', () => {
  global.window = {};
  assert.deepStrictEqual(pair.pairServer('https://own.supabase.co', 'k'), { url: 'https://own.supabase.co', key: 'k' });
  assert.strictEqual(pair.pairServer('', ''), null);
  window.ROMULUS_PAIR = { url: 'https://rel.supabase.co', key: 'sb_publishable_x' };
  assert.deepStrictEqual(pair.pairServer('https://own.supabase.co', 'k'), { url: 'https://rel.supabase.co', key: 'sb_publishable_x' });
  delete global.window;
});

test('the phone reads a pairing code out of the computer’s QR, and nothing else', () => {
  assert.strictEqual(pair.pairFromQr(pair.PAIR_QR_PREFIX + 'K7QM4XR9PB2T'), 'K7QM4XR9PB2T');
  for (const bad of ['', 'K7QM4XR9PB2T', 'tasks-sync:abc', 'tasks-pair:K7QM', 'https://example.com']) assert.strictEqual(pair.pairFromQr(bad), null, bad);
});

test('the computer draws a QR for a pairing code or a sync code, and refuses anything else', async () => {
  const qr = require('../main/device-sync').handlers['sync:qr'];
  assert.ok((await qr(null, 'tasks-pair:K7QM4XR9PB2T')).ok);
  assert.ok((await qr(null, 'tasks-sync:eyJ1IjoieCJ9')).ok);
  for (const bad of ['tasks-pair:K7QM', 'tasks-pair:k7qm4xr9pb2t', 'https://evil.example', '']) assert.strictEqual((await qr(null, bad)).ok, false, bad);
});

test('a sync code that came through a pairing code names its project, as Copy sync code writes it', () => {
  const code = (o) => 'tasks-sync:' + Buffer.from(JSON.stringify(o)).toString('base64');
  assert.strictEqual(pair.pairCodeHost(code({ u: 'https://x.supabase.co', k: 'k', s: 'tk_abc' }), 'tasks-sync:'), 'x.supabase.co');
  for (const bad of [code({ k: 'k' }), code({ u: 'not an address' }), 'tasks-sync:###', '']) assert.strictEqual(pair.pairCodeHost(bad, 'tasks-sync:'), '', bad);
});

/* ── the 6-digit code (supabase/migrations/20261210_sync_device_passes.sql) ── */
test('a 6-digit code is six digits, shown as two threes, and read back however it is typed', () => {
  const seen = new Set();
  for (let i = 0; i < 300; i++) { const c = pair.pair6NewCode(); assert.match(c, /^\d{6}$/); seen.add(c); }
  assert.ok(seen.size > 290);
  assert.strictEqual(pair.pair6Format('048291'), '048 291');
  assert.strictEqual(pair.pair6Normalize(' 048 291 '), '048291');
  assert.strictEqual(pair.pair6Normalize('048-291'), '048291');
  assert.strictEqual(pair.pair6Normalize('04829'), null);
  assert.strictEqual(pair.pair6Normalize('K7QM-4XR9-PB2T'), null);
  assert.strictEqual(pair.pairNormalize('048291'), null, 'six digits are never taken for a 12-character code');
  assert.strictEqual(pair.pairFromQr(pair.PAIR_QR_PREFIX + '048291'), '048291');
  assert.strictEqual(pair.pairFromQr(pair.PAIR_QR_PREFIX + 'K7QM4XR9PB2T'), 'K7QM4XR9PB2T');
});

test('the slot a 6-digit code names is a hash, the same on both devices', async () => {
  const id = await pair.pair6Id('048291');
  assert.strictEqual(id, require('crypto').createHash('sha256').update('romulus-pair6:048291').digest('hex'));
  assert.notStrictEqual(id, await pair.pair6Id('048292'));
});

test('the check word is the same for one public key and differs for another', async () => {
  const jwk = async () => { const k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']); const j = await crypto.subtle.exportKey('jwk', k.publicKey); return { key: k, pub: { kty: j.kty, crv: j.crv, x: j.x, y: j.y } }; };
  const a = await jwk(), b = await jwk();
  const w = await pair.pairCheckWord(a.pub);
  assert.match(w, /^[0-9A-Z]{4}$/);
  assert.strictEqual(w, await pair.pairCheckWord(JSON.parse(JSON.stringify(a.pub))));
  assert.notStrictEqual(w, await pair.pairCheckWord(b.pub));
});

test('the settings a 6-digit pairing hands over open only with the asking device’s key, and carry its pass', async () => {
  const dev = require('../renderer/js/devices');
  const mk = async () => { const k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']); const j = await crypto.subtle.exportKey('jwk', k.publicKey); return { priv: k.privateKey, pub: { kty: j.kty, crv: j.crv, x: j.x, y: j.y } }; };
  const asking = await mk(), other = await mk();
  const P = 'tasks-sync:', code = P + btoa(JSON.stringify({ u: 'https://example.supabase.co', k: 'anon-key-example', s: 'tk_' + 'a'.repeat(36) }));
  const pass = (await dev.passNew()).text;
  const withPass = pair.pairCodeWithPass(code, P, pass);
  assert.strictEqual(pair.pairCodePass(withPass, P), pass);
  assert.strictEqual(pair.pairCodeHost(withPass, P), 'example.supabase.co');
  assert.strictEqual(pair.pairCodePass(code, P), '');
  assert.strictEqual(pair.pairCodeWithPass(code, P, ''), code, 'no pass to give: the code as it was');
  assert.strictEqual(pair.pairCodePass(pair.pairCodeWithPass(code, P, 'not a pass'), P), '', 'only something shaped like a pass is taken');
  const sealed = JSON.parse(JSON.stringify(await dev.devicesSeal(asking.pub, withPass)));
  assert.ok(!JSON.stringify(sealed).includes('tk_aaaa'));
  assert.strictEqual(await dev.devicesOpen(asking.priv, sealed), withPass);
  await assert.rejects(dev.devicesOpen(other.priv, sealed));
});

test('a pairing code carries the settings this device syncs with, not what is typed in the boxes', () => {
  const P = 'tasks-sync:';
  const read = (c) => JSON.parse(Buffer.from(c.slice(P.length), 'base64').toString());
  const mine = { url: 'https://example.supabase.co', key: 'pub', syncKey: 'tk_' + 'a'.repeat(36), v2: true, pass: '0123456789abcdef.' + 'x'.repeat(43) };
  // the lists made from the sync key ride along by themselves; a list with a key of its own, and the family list, are named
  const cfg = { personal: mine, work: { url: mine.url, key: mine.key, syncKey: 'tk_work_made', derived: true },
    agent: { url: mine.url, key: mine.key, syncKey: 'tk_agent_' + 'b'.repeat(30) }, family: { url: mine.url, key: mine.key, syncKey: 'tk_' + 'f'.repeat(36) } };
  const code = pair.pairCodeFromCfg(cfg, P);
  assert.deepStrictEqual(read(code), { u: mine.url, k: mine.key, s: mine.syncKey, a: cfg.agent.syncKey, f: cfg.family.syncKey });
  assert.strictEqual(pair.pairCodeHost(code, P), 'example.supabase.co');
  assert.strictEqual(pair.pairCodePass(code, P), '', 'this device’s own pass never goes in the code');
  for (const none of [null, {}, { personal: { url: mine.url, key: mine.key } }, { work: cfg.work }]) assert.strictEqual(pair.pairCodeFromCfg(none, P), null);
});
