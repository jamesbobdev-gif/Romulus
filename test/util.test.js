const test = require('node:test');
const assert = require('node:assert');
const node = require('../agent/util');
const page = require('../renderer/js/util');

test('day and month keys use the local clock, from a Date or ms, and both copies agree', () => {
  const d = new Date(2026, 0, 5, 23, 59);
  for (const u of [node, page]) {
    assert.strictEqual(u.dayKey(d), '2026-01-05');
    assert.strictEqual(u.dayKey(d.getTime()), '2026-01-05');
    assert.strictEqual(u.monthKey(d), '2026-01');
  }
  const t = new Date(2026, 11, 31, 0, 1);
  assert.strictEqual(node.dayKey(t), page.dayKey(t));
});

test('escapeHtml escapes the four characters and treats null as empty, in both copies', () => {
  for (const u of [node, page]) {
    assert.strictEqual(u.escapeHtml('<a href="x">Tom & Jo</a>'), '&lt;a href=&quot;x&quot;&gt;Tom &amp; Jo&lt;/a&gt;');
    assert.strictEqual(u.escapeHtml(null), '');
  }
});

test('hostOf keeps www, siteOf drops it and takes a bare domain', () => {
  assert.strictEqual(node.hostOf('https://WWW.Walmart.com/cart'), 'www.walmart.com');
  for (const u of [node, page]) assert.strictEqual(u.hostOf('http://localhost.:9334/'), 'localhost'); // a dot at the end is the same host
  assert.strictEqual(node.hostOf('not a link'), '');
  assert.strictEqual(node.siteOf('https://www.walmart.com/cart'), 'walmart.com');
  assert.strictEqual(node.siteOf('canvas.example.edu'), 'canvas.example.edu');
  assert.strictEqual(node.siteOf(''), '');
});

test('escapeRe makes a string match itself literally', () => {
  const s = 'a.b*c (d)?';
  assert.ok(new RegExp('^' + node.escapeRe(s) + '$').test(s));
  assert.ok(!new RegExp(node.escapeRe('a.b')).test('axb'));
});

test('the page has the same hostOf and escapeRe', () => {
  for (const u of ['https://WWW.Walmart.com/cart', 'http://example.com:8080/a?b#c', 'not a link', '', null]) assert.strictEqual(page.hostOf(u), node.hostOf(u));
  for (const s of ['a.b*c (d)?', '[x]{1}^$|\\', 'plain']) assert.strictEqual(page.escapeRe(s), node.escapeRe(s));
});

test('base64 round trip, including base64url without padding and a big buffer', () => {
  const bytes = new Uint8Array(200000).map((_, i) => i % 256);
  const s = page.bytesToB64(bytes);
  assert.strictEqual(s, Buffer.from(bytes).toString('base64'));
  assert.deepStrictEqual(page.b64ToBytes(s), bytes);
  assert.strictEqual(page.bytesToB64(bytes.buffer), s);
  const url = Buffer.from([251, 255, 0]).toString('base64url');
  assert.deepStrictEqual([...page.b64ToBytes(url)], [251, 255, 0]);
});

test('parseDoc: the same text is parsed once; new text is parsed again; bad text throws', () => {
  const { parseDoc } = require('../agent/util');
  const raw = JSON.stringify({ v: 1, tasks: [{ id: 'a' }] });
  const d = parseDoc(raw);
  assert.strictEqual(parseDoc(raw), d);
  assert.strictEqual(parseDoc(JSON.stringify({ v: 1, tasks: [{ id: 'a' }] })), d, 'equal text, not only the same string');
  assert.notStrictEqual(parseDoc(JSON.stringify({ v: 1, tasks: [] })), d);
  assert.throws(() => parseDoc('{"tasks":['));
  assert.deepStrictEqual(parseDoc(raw).tasks, [{ id: 'a' }], 'bad text did not spoil the next read');
  const obj = { tasks: [] };
  assert.strictEqual(parseDoc(obj), obj, 'a document passes through');
});

test('a mail link is one plain address with at most a subject, and the page builds one main will open', () => {
  const { contactHref } = require('../renderer/js/contact');
  assert.strictEqual(contactHref(''), '');
  assert.strictEqual(contactHref('a@b.com?cc=x@y.com'), '');
  const href = contactHref(' help@example.com ');
  assert.strictEqual(href, 'mailto:help@example.com?subject=Romulus');
  assert.ok(node.isMailLink(href));
  assert.ok(node.isMailLink('mailto:help@example.com'));
  for (const bad of ['mailto:a@b.com?body=hi', 'mailto:a@b.com,c@d.com', 'mailto:a@b.com?subject=x&cc=c@d.com', 'file:///c:/x', 'https://example.com']) assert.ok(!node.isMailLink(bad), bad);
});

test('pageNewDay: past midnight on this device clock gives the new day, the same day gives nothing', () => {
  assert.strictEqual(page.pageNewDay('2026-12-15', new Date(2026, 11, 15, 23, 59)), '');
  assert.strictEqual(page.pageNewDay('2026-12-15', new Date(2026, 11, 16, 0, 1)), '2026-12-16');
  assert.strictEqual(page.pageNewDay('2026-12-15', new Date(2026, 11, 17, 9, 0).getTime()), '2026-12-17'); // asleep a day and more
});
