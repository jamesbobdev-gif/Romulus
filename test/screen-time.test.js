const test = require('node:test');
const assert = require('node:assert');
const st = require('../renderer/js/screen-time');

const at = (h, m, d) => new Date(2026, 11, d || 9, h, m || 0).getTime();
const pc = { id: 'pc1', k: 'pc', n: 'Desk' }, pc2 = { id: 'pc2', k: 'pc', n: 'Laptop' }, phone = { id: 'ph1', k: 'phone', n: 'Pixel' };
const empty = () => st.sctNorm(null);

test('a program is filed under a kind by its name', () => {
  assert.deepStrictEqual(st.sctClassify({ app: 'Adobe Premiere Pro', name: 'Adobe Premiere Pro 2026', title: 'jartro_ep4' }), { cat: 'make', label: 'Premiere Pro', sure: true });
  assert.strictEqual(st.sctClassify({ app: 'Discord', name: 'Discord', title: '#general' }).cat, 'talk');
  assert.strictEqual(st.sctClassify({ app: 'EXCEL', name: 'Microsoft Excel', title: 'Budget.xlsx' }).label, 'Excel');
  const odd = st.sctClassify({ app: 'weirdtool', name: '', title: 'Untitled' });
  assert.deepStrictEqual(odd, { cat: 'other', label: 'Weirdtool', sure: false }, 'no rule: Other, and his own model may be asked');
  assert.strictEqual(st.sctClassify({ app: '', name: '' }), null);
});

test('a browser is filed by the page in front, and its title is not kept', () => {
  assert.deepStrictEqual(st.sctClassify({ app: 'chrome', name: 'Google Chrome', title: 'Dashboard - Canvas - Google Chrome' }), { cat: 'school', label: 'Canvas', sure: true });
  assert.strictEqual(st.sctClassify({ app: 'msedge', name: 'Microsoft Edge', title: 'lofi beats - YouTube - Personal - Microsoft​ Edge' }).label, 'YouTube');
  const unknown = st.sctClassify({ app: 'firefox', name: 'Firefox', title: 'Some small blog about bread — Mozilla Firefox' });
  assert.strictEqual(unknown.cat, 'browse'); assert.strictEqual(unknown.label, 'Firefox'); assert.strictEqual(unknown.sure, false);
});

test('passwords, banks, sign-in pages and private windows are only ever "Private"', () => {
  for (const w of [
    { app: '1Password', name: '1Password', title: 'Vault' },
    { app: 'chrome', name: 'Google Chrome', title: 'Accounts - Example Bank - Google Chrome' },
    { app: 'chrome', name: 'Google Chrome', title: 'Sign in - Google Accounts - Google Chrome' },
    { app: 'firefox', name: 'Firefox', title: 'Anything — Mozilla Firefox Private Browsing' },
    { app: 'msedge', name: 'Microsoft Edge', title: 'New tab - [InPrivate] - Microsoft Edge' },
    { app: 'com.example.bank', name: 'Example Bank', sys: 7 },
  ]) assert.deepStrictEqual(st.sctClassify(w), { private: true }, JSON.stringify(w));
});

test('a phone app: a rule for its name first, else Android’s own kind', () => {
  assert.strictEqual(st.sctClassify({ app: 'com.instagram.android', name: 'Instagram', sys: 4 }).cat, 'social');
  assert.deepStrictEqual(st.sctClassify({ app: 'com.some.game', name: 'Block Blast', sys: 0 }), { cat: 'games', label: 'Block Blast', sure: true });
  assert.strictEqual(st.sctClassify({ app: 'com.android.chrome', name: 'Chrome', sys: -1 }).cat, 'browse');
});

test('his own model’s answer is one of the kinds and a short name, or nothing', () => {
  assert.deepStrictEqual(st.sctParseGuess('watch, YouTube'), { cat: 'watch', label: 'YouTube' });
  assert.deepStrictEqual(st.sctParseGuess('"School: Khan Academy."'), { cat: 'school', label: 'Khan Academy' });
  assert.deepStrictEqual(st.sctParseGuess('games'), { cat: 'games', label: '' });
  assert.strictEqual(st.sctParseGuess('unsure'), null);
  assert.strictEqual(st.sctParseGuess('I think they are probably studying.'), null);
  assert.strictEqual(st.sctParseGuess('browse, my bank login page').label, '', 'a private-looking name is not kept');
  assert.strictEqual(st.sctAskKey({ app: 'chrome', title: 'Inbox (12) - Site - Google Chrome' }), st.sctAskKey({ app: 'chrome', title: 'Inbox (3) - Site - Google Chrome' }), 'the same window with a different count is asked about once');
});

test('seconds add up inside their quarter hour, never past fifteen minutes', () => {
  const s = empty();
  st.sctPut(s, pc, at(14, 2), 'Canvas', 'school', 300, 1);
  st.sctPut(s, pc, at(14, 9), 'Canvas', 'school', 300, 2);
  st.sctPut(s, pc, at(14, 12), 'YouTube', 'watch', 600, 3);
  const slot = s.days['2026-12-09'].devs.pc1.s[56];
  assert.deepStrictEqual(slot, [['Canvas', 'school', 600], ['YouTube', 'watch', 300]]);
  assert.strictEqual(st.sctDayTotals(s.days['2026-12-09'], {}).total, 900);
});

test('two devices in the same quarter hour share it instead of doubling it', () => {
  const s = empty();
  st.sctPut(s, pc, at(20, 0), 'Netflix', 'watch', 900, 1);     // a film on the computer for the whole quarter hour
  st.sctPut(s, phone, at(20, 5), 'Instagram', 'social', 400, 1); // and the phone in his hand
  st.sctPut(s, pc2, at(21, 0), 'Excel', 'work', 300, 1);       // the laptop, later
  st.sctPut(s, phone, at(21, 5), 'Messages', 'talk', 200, 1);
  const t = st.sctDayTotals(s.days['2026-12-09'], {});
  assert.strictEqual(t.total, 900 + 500, 'never more than the clock allows');
  assert.strictEqual(t.byCat.watch, 900); assert.strictEqual(t.byCat.social, undefined);
  assert.strictEqual(t.pc, 1200); assert.strictEqual(t.phone, 200);
  assert.deepStrictEqual(t.devices.sort(), ['Desk', 'Laptop', 'Pixel']);
  assert.strictEqual(t.slots[80], 'watch'); assert.strictEqual(t.slots[84], 'work'); assert.strictEqual(t.slots[0], null);
  assert.strictEqual(t.hours[20], 900);
});

test('his pick for a name changes its kind everywhere, but never Private', () => {
  const s = empty();
  st.sctPut(s, pc, at(10, 0), 'Word', 'work', 600, 1);
  st.sctPut(s, pc, at(10, 20), 'Private', 'other', 300, 1);
  const t = st.sctDayTotals(s.days['2026-12-09'], { Word: ['school', 5], Private: ['games', 5] });
  assert.strictEqual(t.byCat.school, 600); assert.strictEqual(t.byCat.other, 300);
  assert.strictEqual(t.rows[0].cat, 'school');
});

test('a phone’s day from the system’s list: cut at midnight and into quarter hours', () => {
  const spans = [
    { label: 'TikTok', cat: 'social', start: at(23, 50, 8), end: at(0, 10, 9) },
    { label: 'Maps', cat: 'browse', start: at(9, 10), end: at(9, 20) },
  ];
  const today = st.sctSlotsFrom(spans, '2026-12-09'), yest = st.sctSlotsFrom(spans, '2026-12-08');
  assert.deepStrictEqual(today[0], [['TikTok', 'social', 600]]);
  assert.deepStrictEqual(today[36], [['Maps', 'browse', 300]]); assert.deepStrictEqual(today[37], [['Maps', 'browse', 300]]);
  assert.deepStrictEqual(yest[95], [['TikTok', 'social', 600]]);
  const s = empty();
  assert.strictEqual(st.sctSetDay(s, phone, '2026-12-09', today, 5), true);
  assert.strictEqual(st.sctSetDay(s, phone, '2026-12-09', st.sctSlotsFrom(spans, '2026-12-09'), 6), false, 'read again, nothing new: nothing to save');
});

test('sync: each device’s own part of a day, the newer copy; picks and Delete everything travel', () => {
  const now = at(12, 0, 10);
  const a = empty(), b = empty();
  st.sctPut(a, pc, at(9, 0), 'Canvas', 'school', 600, 100);
  st.sctPut(b, phone, at(9, 30), 'Instagram', 'social', 300, 200);
  st.sctPut(b, pc, at(9, 0), 'Canvas', 'school', 200, 50); // an older copy of the computer's day
  b.kinds.Canvas = ['work', 300];
  const r = st.sctMerge(a, b, now);
  assert.strictEqual(r.changedLocal, true); assert.strictEqual(r.changedRemote, true);
  assert.strictEqual(r.merged.days['2026-12-09'].devs.pc1.s[36][0][2], 600);
  assert.ok(r.merged.days['2026-12-09'].devs.ph1);
  assert.deepStrictEqual(r.merged.kinds.Canvas, ['work', 300]);
  const again = st.sctMerge(r.merged, JSON.parse(JSON.stringify(r.merged)), now);
  assert.strictEqual(again.changedLocal, false); assert.strictEqual(again.changedRemote, false, 'settled: nothing more to send');
  const wiped = st.sctMerge(r.merged, { days: {}, kinds: {}, cleared: 1000 }, now);
  assert.deepStrictEqual(wiped.merged.days, {}, 'deleted on one device: gone on all');
  assert.deepStrictEqual(wiped.merged.kinds.Canvas, ['work', 300]);
});

test('days older than three weeks keep their totals only, and still count', () => {
  const s = empty();
  st.sctPut(s, pc, at(9, 0, 1), 'Canvas', 'school', 900, 10);
  st.sctPut(s, phone, at(9, 0, 1), 'Instagram', 'social', 300, 10);
  st.sctPut(s, pc, at(9, 0, 9), 'Excel', 'work', 600, 10);
  assert.strictEqual(st.sctFold(s, new Date(2026, 11, 28, 12).getTime()), true);
  const old = s.days['2026-12-01'];
  assert.ok(old.sum && !old.devs);
  assert.deepStrictEqual(old.sum.rows, [['Canvas', 'school', 900]]);
  assert.strictEqual(st.sctDayTotals(old, {}).total, 900);
  assert.ok(s.days['2026-12-09'].devs, 'a recent day keeps its quarter hours');
  assert.strictEqual(st.sctPut(s, pc, at(10, 0, 1), 'Canvas', 'school', 60, 11), false, 'a folded day takes nothing more');
  const m = st.sctMerge(s, { days: { '2026-12-01': { devs: { pc1: { k: 'pc', at: 99, s: { 40: [['Late', 'other', 60]] } } } } } }, new Date(2026, 11, 28, 12).getTime());
  assert.ok(m.merged.days['2026-12-01'].sum, 'the folded day wins over a late copy with its detail');
});

test('the year: hours, kinds, the most-used names without Private, month and phone share', () => {
  const s = empty();
  st.sctPut(s, pc, at(9, 0), 'Canvas', 'school', 900, 1);
  st.sctPut(s, pc, at(9, 15), 'Canvas', 'school', 900, 1);
  st.sctPut(s, phone, at(13, 0), 'Instagram', 'social', 900, 1);
  st.sctPut(s, pc, at(15, 0), 'Private', 'other', 900, 1);
  st.sctPut(s, pc, new Date(2025, 5, 1, 9).getTime(), 'Old', 'other', 900, 1);
  const y = st.screenYear(s, 2026);
  assert.strictEqual(y.total, 1); assert.strictEqual(y.days, 1); assert.strictEqual(y.perDay, 1);
  assert.deepStrictEqual(y.byCat.map((r) => [r.key, r.value]), [['school', 0.5], ['other', 0.3], ['social', 0.3]]);
  assert.deepStrictEqual(y.top.map((r) => r.name), ['Canvas', 'Instagram']);
  assert.strictEqual(y.busiestMonth, 11); assert.strictEqual(y.phoneShare, 0.25); assert.strictEqual(y.peakHour, 9);
  assert.strictEqual(st.screenYear(null, 2026).total, 0);
});

test('time in plain words, and a made-up year for the review’s sample', () => {
  assert.strictEqual(st.sctTime(5400), '1 h 30 min'); assert.strictEqual(st.sctTime(3600), '1 h');
  assert.strictEqual(st.sctTime(240), '4 min'); assert.strictEqual(st.sctTime(20), 'under a minute'); assert.strictEqual(st.sctTime(0), '0 min');
  const a = st.screenYear(st.sctSample(2026), 2026), b = st.screenYear(st.sctSample(2026), 2026);
  assert.ok(a.total > 500 && a.top.length === 5 && a.days > 300);
  assert.deepStrictEqual(a, b, 'the same year: the same numbers');
});

test('a phone’s day on the night the clocks go back: time in the hour that comes twice is counted once', () => {
  const tz = process.env.TZ; process.env.TZ = 'America/New_York';
  try {
    const second = Date.UTC(2026, 10, 1, 6, 10); // 1:10 AM EST, the second 1 o'clock of Nov 1 2026
    const s = st.sctSlotsFrom([{ label: 'Maps', cat: 'browse', start: second, end: second + 600000 }], '2026-11-01');
    assert.deepStrictEqual(s, { 4: [['Maps', 'browse', 300]], 5: [['Maps', 'browse', 300]] });
  } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
});

test('a phone’s day read again after Delete everything: nothing from before the delete comes back', () => {
  const spans = [{ label: 'Maps', cat: 'browse', start: at(9, 10), end: at(9, 20) }, { label: 'TikTok', cat: 'social', start: at(9, 40), end: at(9, 50) }];
  assert.deepStrictEqual(st.sctSlotsFrom(spans, '2026-12-09', at(9, 30)), { 38: [['TikTok', 'social', 300]], 39: [['TikTok', 'social', 300]] });
  assert.deepStrictEqual(st.sctSlotsFrom(spans, '2026-12-09', at(9, 45)), { 39: [['TikTok', 'social', 300]] });
  assert.deepStrictEqual(st.sctSlotsFrom(spans, '2026-12-09', at(10, 0)), {});
});

test('a bank, sign-in or checkout window in an app the rules don’t know is never asked about', () => {
  [{ app: 'thorium', title: 'Sign in - Google Accounts - Thorium' }, { app: 'floorp', title: 'Chase Bank - Account Summary' },
    { app: 'msedgewebview2', title: 'PayPal: Checkout' }, { app: 'SumatraPDF', title: 'Wells Fargo statement Nov.pdf' }].forEach((w) => {
    const c = st.sctClassify(w);
    assert.ok(c.private || c.sure, w.title);
  });
  assert.strictEqual(st.sctClassify({ app: 'thorium', title: 'Sourdough starter guide - Thorium' }).sure, false, 'an ordinary window is still asked about');
});
