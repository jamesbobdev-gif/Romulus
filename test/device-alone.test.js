const test = require('node:test');
const assert = require('node:assert');
const a = require('../renderer/js/device-alone');

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 16, 12).getTime();
const doc = (devices) => ({ v: 1, devices });

test('devices that all synced lately: nothing to say', () => {
  const d = doc({ pc: { name: 'Laptop', seen: NOW }, phone: { name: 'Pixel', seen: NOW - 3600000 }, mini: { name: 'Lupa', seen: NOW - 2 * DAY } });
  const mem = a.aloneRemember(null, d, 'pc', NOW);
  assert.strictEqual(a.aloneCheck(d, 'pc', mem, NOW), null);
});

test('one device quiet for days while another is fresh is named', () => {
  const d = doc({ pc: { name: 'Laptop', seen: NOW }, mini: { name: 'Lupa', seen: NOW - 1000 }, phone: { name: 'Pixel', seen: NOW - 7 * DAY } });
  const w = a.aloneCheck(d, 'pc', a.aloneRemember(null, d, 'pc', NOW), NOW);
  assert.strictEqual(w.kind, 'them');
  assert.deepStrictEqual(w.names, ['Pixel']);
  assert.strictEqual(w.since, NOW - 7 * DAY);
  assert.match(a.aloneText(w).text, /^Pixel has not synced since 9 Dec\. If you have used it since/);
});

test('"It\'s fine" is for that silence only: the key changes when the device is seen again', () => {
  const d1 = doc({ pc: { seen: NOW }, mini: { seen: NOW }, phone: { name: 'Pixel', seen: NOW - 7 * DAY } });
  const d2 = doc({ pc: { seen: NOW + 20 * DAY }, mini: { seen: NOW + 20 * DAY }, phone: { name: 'Pixel', seen: NOW + 10 * DAY } });
  const k1 = a.aloneCheck(d1, 'pc', null, NOW).key, k2 = a.aloneCheck(d2, 'pc', null, NOW + 20 * DAY).key;
  assert.notStrictEqual(k1, k2);
  assert.strictEqual(a.aloneCheck(d1, 'pc', null, NOW + 60000).key, k1);
});

test('a row that lists this device only: it remembers the others and speaks up after three days of syncing', () => {
  // the phone on Dec 9: it knew the laptop and the mini PC, then landed on a key of its own
  let mem = a.aloneRemember(null, doc({ phone: { seen: NOW }, pc: { name: 'Laptop', seen: NOW - 60000 }, mini: { name: 'Lupa', seen: NOW - 120000 } }), 'phone', NOW);
  const alone = doc({ phone: { name: 'Pixel', seen: NOW } });
  for (let i = 0; i < 2; i++) {
    mem = a.aloneRemember(mem, alone, 'phone', NOW + i * DAY);
    assert.strictEqual(a.aloneCheck(alone, 'phone', mem, NOW + i * DAY), null, 'day ' + i);
  }
  mem = a.aloneRemember(mem, alone, 'phone', NOW + 2 * DAY);
  const w = a.aloneCheck(alone, 'phone', mem, NOW + 2 * DAY);
  assert.strictEqual(w.kind, 'me');
  assert.deepStrictEqual(w.names, ['Laptop', 'Lupa']);
  assert.match(a.aloneText(w).text, /^This device has not heard from Laptop and Lupa since 16 Dec\..*syncing on its own/);
});

test('many syncs on one day count as one day', () => {
  let mem = a.aloneRemember(null, doc({ me: { seen: NOW }, pc: { name: 'Laptop', seen: NOW } }), 'me', NOW);
  const alone = doc({ me: { seen: NOW } });
  for (let i = 1; i < 20; i++) mem = a.aloneRemember(mem, alone, 'me', NOW + i * 60000);
  assert.strictEqual(mem.days.length, 1);
  assert.strictEqual(a.aloneCheck(alone, 'me', mem, NOW + 20 * 60000), null);
});

test('back from two weeks away with every device off: no warning on the first day', () => {
  const before = doc({ me: { seen: NOW }, pc: { name: 'Laptop', seen: NOW } });
  let mem = a.aloneRemember(null, before, 'me', NOW);
  const later = NOW + 14 * DAY;
  mem = a.aloneRemember(mem, before, 'me', later);
  assert.strictEqual(a.aloneCheck(before, 'me', mem, later), null);
});

test('hearing from another device again clears the count', () => {
  let mem = { at: NOW - 9 * DAY, names: ['Laptop'], days: ['a', 'b', 'c'] };
  const d = doc({ me: { seen: NOW }, pc: { name: 'Laptop', seen: NOW - 1000 } });
  mem = a.aloneRemember(mem, d, 'me', NOW);
  assert.strictEqual(mem.days.length, 1);
  assert.strictEqual(a.aloneCheck(d, 'me', mem, NOW), null);
});

test('a device that never had another, and a sync that read nothing, say nothing', () => {
  const solo = doc({ me: { seen: NOW } });
  let mem = null;
  for (let i = 0; i < 6; i++) mem = a.aloneRemember(mem, solo, 'me', NOW + i * DAY);
  assert.strictEqual(a.aloneCheck(solo, 'me', mem, NOW + 6 * DAY), null);
  assert.strictEqual(a.aloneCheck(null, 'me', { at: 1, names: [], days: ['a', 'b', 'c'] }, NOW), null);
});

test('several quiet devices are named together', () => {
  assert.strictEqual(a.aloneNames(['Pixel', 'Tablet']), 'Pixel and Tablet');
  assert.strictEqual(a.aloneNames(['A', 'B', 'C', 'D']), 'A, B, C and others');
  const w = { kind: 'them', names: ['Pixel', 'Tablet'], since: NOW };
  assert.match(a.aloneText(w).text, /^Pixel and Tablet have not synced since 16 Dec\. If you have used them since, they are/);
});
