const test = require('node:test');
const assert = require('node:assert');
const d = require('../renderer/js/devices');

const NOW = Date.UTC(2026, 10, 6, 12);
const pair = async () => {
  const k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const j = await crypto.subtle.exportKey('jwk', k.publicKey);
  return { priv: k.privateKey, pub: { kty: j.kty, crv: j.crv, x: j.x, y: j.y } };
};

test('a heartbeat adds or updates this device and keeps the others', () => {
  const me = { name: 'Desk', kind: 'computer', os: 'Windows', version: '1.0.28', pub: null };
  const doc = { v: 1, devices: { phone: { name: 'Pixel', seen: 5 } } };
  const out = d.devicesWithMe(doc, 'pc', me, NOW);
  assert.deepStrictEqual(Object.keys(out.devices).sort(), ['pc', 'phone']);
  assert.strictEqual(out.devices.pc.added, NOW);
  const later = d.devicesWithMe(out, 'pc', Object.assign({}, me, { name: 'Office' }), NOW + 1000);
  assert.strictEqual(later.devices.pc.added, NOW);
  assert.strictEqual(later.devices.pc.name, 'Office');
  assert.strictEqual(doc.devices.pc, undefined); // the doc read isn't changed in place
});

test('a heartbeat goes up only when something changed or an hour went by', () => {
  const me = { name: 'Desk', kind: 'computer', os: 'Windows', version: '1.0.28', pub: null };
  const doc = d.devicesWithMe(null, 'pc', me, NOW);
  assert.strictEqual(d.devicesNeedBeat(doc, 'pc', me, NOW + 60000), false);
  assert.strictEqual(d.devicesNeedBeat(doc, 'pc', me, NOW + d.DEVICES_BEAT_MS), true);
  assert.strictEqual(d.devicesNeedBeat(doc, 'pc', Object.assign({}, me, { version: '1.0.29' }), NOW + 1), true);
  assert.strictEqual(d.devicesNeedBeat(doc, 'other', me, NOW), true);
});

test('the list puts this device first, then the latest seen', () => {
  const doc = { devices: { a: { seen: 1 }, b: { seen: 3 }, me: { seen: 2 } } };
  assert.deepStrictEqual(d.devicesList(doc, 'me').map((x) => x.id), ['me', 'b', 'a']);
  assert.deepStrictEqual(d.devicesList(null, 'me'), []);
});

test('each device shows its version, marked behind when another runs a newer one', () => {
  const items = [{ version: '1.1.1' }, { version: '1.2.2' }, { version: 'v1.2.10' }, {}];
  assert.strictEqual(d.devicesNewest(items), 'v1.2.10');
  assert.strictEqual(d.devicesNewest([{}]), null);
  assert.strictEqual(d.devicesVersionLabel({ version: '1.1.1' }, '1.2.2'), 'v1.1.1 · behind');
  assert.strictEqual(d.devicesVersionLabel({ version: '1.2.2' }, '1.2.2'), 'v1.2.2');
  assert.strictEqual(d.devicesVersionLabel({ version: '1.2.2' }, null), 'v1.2.2');
  assert.strictEqual(d.devicesVersionLabel({}, '1.2.2'), null);
});

test('labels', () => {
  assert.strictEqual(d.devicesSeenLabel(NOW - 5 * 60000, NOW), 'active in the last hour');
  assert.strictEqual(d.devicesSeenLabel(NOW - 5 * 3600000, NOW), 'seen 5 hours ago');
  assert.strictEqual(d.devicesSeenLabel(NOW - 30 * 3600000, NOW), 'seen yesterday');
  assert.strictEqual(d.devicesSeenLabel(NOW - 4 * 86400000, NOW), 'seen 4 days ago');
  assert.strictEqual(d.devicesKindLabel({ kind: 'phone', os: 'Android' }), 'Android phone');
  assert.strictEqual(d.devicesKindLabel({ kind: 'computer', os: 'Windows' }), 'Windows computer');
});

test('the hand-off opens only with the kept device\'s own key', async () => {
  const phone = await pair(), lupa = await pair(), removed = await pair();
  const doc = { devices: { phone: { name: 'Pixel', pub: phone.pub }, lupa: { name: 'Lupa', pub: lupa.pub }, old: { name: 'Old laptop' }, gone: { name: 'Lost', pub: removed.pub } } };
  const secret = JSON.stringify({ personal: { url: 'https://x.supabase.co', key: 'k', syncKey: 'tk_new' } });
  const h = await d.devicesHandoff(doc, ['phone', 'lupa', 'old'], secret);
  assert.deepStrictEqual(Object.keys(h.handoff).sort(), ['lupa', 'phone']);
  assert.deepStrictEqual(h.left, ['Old laptop']);
  assert.strictEqual(await d.devicesOpen(phone.priv, h.handoff.phone), secret);
  assert.strictEqual(await d.devicesOpen(lupa.priv, h.handoff.lupa), secret);
  assert.ok(!JSON.stringify(h).includes('tk_new')); // nothing readable in what's stored
  await assert.rejects(d.devicesOpen(removed.priv, h.handoff.phone)); // the removed device can't open anyone's
});

test('several devices leave in one key change: the ids as a list, each once', () => {
  assert.deepStrictEqual(d.devicesRemoveIds('a'), ['a']);
  assert.deepStrictEqual(d.devicesRemoveIds(['a', 'b', 'a']), ['a', 'b']);
  assert.deepStrictEqual(d.devicesRemoveIds(null), []);
  assert.deepStrictEqual(d.devicesRemoveIds(undefined), []);
  assert.deepStrictEqual(d.devicesRemoveIds(['', null, 7, 'c']), ['c']);
});

test('the removed devices are named in a sentence', () => {
  assert.strictEqual(d.devicesNames(['Phone']), 'Phone');
  assert.strictEqual(d.devicesNames(['Phone', 'Laptop']), 'Phone and Laptop');
  assert.strictEqual(d.devicesNames(['Phone', '', 'Tablet']), 'Phone, a device and Tablet');
  assert.strictEqual(d.devicesNames([]), '');
  // removing takes the whole word typed, in any case; nothing short of it, and not an empty box
  assert.strictEqual(d.devicesTypedRemove('REMOVE'), true);
  assert.strictEqual(d.devicesTypedRemove(' remove '), true);
  assert.strictEqual(d.devicesTypedRemove('remov'), false);
  assert.strictEqual(d.devicesTypedRemove('remove it'), false);
  assert.strictEqual(d.devicesTypedRemove(''), false);
  assert.strictEqual(d.devicesTypedRemove(null), false);
});

test('removing two devices hands the new key to the kept ones only', async () => {
  const kept = await pair(), out1 = await pair(), out2 = await pair();
  const doc = { v: 1, devices: { me: { name: 'PC' }, k: { name: 'Lupa', pub: kept.pub }, x: { name: 'Old phone', pub: out1.pub }, y: { name: 'Old laptop', pub: out2.pub } } };
  const gone = d.devicesRemoveIds(['x', 'y']);
  const keep = Object.keys(doc.devices).filter((id) => id !== 'me' && gone.indexOf(id) < 0);
  const h = await d.devicesHandoff(doc, keep, 'the new settings');
  assert.deepStrictEqual(Object.keys(h.handoff), ['k']);
  assert.strictEqual(await d.devicesOpen(kept.priv, h.handoff.k), 'the new settings');
});

// the key change itself is page code; these hold the two rules that keep his devices on one key
test('a key change refuses to start while another runs, and the Remove buttons wait for it', () => {
  const fs = require('fs'), path = require('path');
  const settings = fs.readFileSync(path.join(__dirname, '../renderer/js/settings.js'), 'utf8');
  const fn = settings.slice(settings.indexOf('async function syncRotateKey('), settings.indexOf('/* One key for every list'));
  assert.ok(fn.indexOf('if(syncState.rotating)') > 0 && fn.indexOf('if(syncState.rotating)') < fn.indexOf('newSyncKey()'), 'checked before a new key is made');
  assert.ok(fn.indexOf('syncState.rotating=true') < fn.indexOf('syncCopyRows(moves)'), 'set before any row moves');
  assert.ok(fn.lastIndexOf('syncState.rotating=false') > fn.lastIndexOf('}catch(e){'), 'cleared after a failure too');
  const page = fs.readFileSync(path.join(__dirname, '../renderer/js/devices.js'), 'utf8');
  assert.ok(/if\(!e\.me\)b\.disabled=busy/.test(page) && /function devicesRemove\(list,sure\)\{[^\n]*\n\s*if\(syncState\.rotating/.test(page));
});

/* ── device passes (supabase/migrations/20261210_sync_device_passes.sql) ── */
test('a pass is an id and a secret; only the SHA-256 of the secret is for the server', async () => {
  const a = await d.passNew(), b = await d.passNew();
  assert.match(a.text, d.PASS_SHAPE);
  assert.notStrictEqual(a.text, b.text);
  assert.strictEqual(d.passIdOf(a.text), a.id);
  const secret = a.text.split('.')[1];
  assert.strictEqual(a.hash, require('crypto').createHash('sha256').update(secret).digest('hex'));
  assert.ok(!a.hash.includes(secret) && !a.id.includes(secret));
  assert.strictEqual(d.passIdOf('nonsense'), '');
  assert.strictEqual(d.passIdOf(''), '');
});

test('Remove keeps the pass of every device that stays, and always this one', () => {
  const devices = { d_me: { pass: 'a'.repeat(16) }, d_phone: { pass: 'b'.repeat(16) }, d_laptop: { pass: 'c'.repeat(16) }, d_old: { name: 'no pass yet' }, d_odd: { pass: 'not-a-pass' } };
  assert.deepStrictEqual(d.devicesKeepPasses(devices, ['d_laptop'], 'a'.repeat(16)), ['a'.repeat(16), 'b'.repeat(16)]);
  assert.deepStrictEqual(d.devicesKeepPasses(devices, ['d_laptop', 'd_phone'], 'a'.repeat(16)), ['a'.repeat(16)]);
  // this device's entry hasn't reached the list yet: its pass stays all the same
  assert.deepStrictEqual(d.devicesKeepPasses({ d_phone: { pass: 'b'.repeat(16) } }, ['d_phone'], 'a'.repeat(16)), ['a'.repeat(16)]);
  assert.deepStrictEqual(d.devicesKeepPasses(null, [], ''), []);
});

test('a device says which pass is its own, and says so again when it changes', () => {
  const me = { name: 'PC', kind: 'computer', os: 'Windows', version: '1.0.0', pass: 'a'.repeat(16) };
  const doc = d.devicesWithMe(null, 'd_me', me, NOW);
  assert.strictEqual(doc.devices.d_me.pass, 'a'.repeat(16));
  assert.strictEqual(d.devicesNeedBeat(doc, 'd_me', me, NOW + 1000), false);
  assert.strictEqual(d.devicesNeedBeat(doc, 'd_me', Object.assign({}, me, { pass: 'b'.repeat(16) }), NOW + 1000), true);
});

test('with passes, Remove leaves the sync key alone', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../renderer/js/devices.js'), 'utf8');
  const by = src.slice(src.indexOf('async function devicesRemoveByPass'), src.indexOf('async function devicesRemove(list,sure)'));
  assert.ok(/sync_pass_keep/.test(by) && !/syncRotateKey/.test(by));
  const rm = src.slice(src.indexOf('async function devicesRemove(list,sure)'));
  assert.ok(rm.indexOf('if(passState.live)') < rm.indexOf('syncRotateKey('), 'the key changes only where the server has no passes');
});

test('nothing is removed until he has typed REMOVE', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../renderer/js/devices.js'), 'utf8');
  const rm = src.slice(src.indexOf('async function devicesRemove(list,sure)'), src.indexOf("document.addEventListener('DOMContentLoaded',devicesDraw)"));
  // both ways of removing stop and ask first, and no pop-up with an OK button is left
  assert.ok(rm.indexOf('if(!sure){ devicesAsk(') > 0 && rm.indexOf('if(!sure){ devicesAsk(') < rm.indexOf('devicesRemoveByPass(ids)'));
  assert.ok(rm.lastIndexOf('if(!sure){ devicesAsk(') < rm.indexOf('syncRotateKey(') && rm.lastIndexOf('if(!sure){ devicesAsk(') > rm.indexOf('devicesRemoveByPass(ids)'));
  assert.ok(!/confirm\(/.test(rm));
  // the only call that says "sure" is behind the typed word, and the buttons in the list never say it
  const ask = src.slice(src.indexOf('function devicesAsk(list,msg)'), src.indexOf('async function devicesRemove(list,sure)'));
  assert.ok(/if\(!devicesTypedRemove\(inp\.value\)\)return; devicesAskClose\(\); devicesRemove\(list,true\)/.test(ask));
  assert.strictEqual(src.split('devicesRemove(list,true)').length - 1, 1);
  assert.ok(/go\.disabled=true/.test(ask));
});
