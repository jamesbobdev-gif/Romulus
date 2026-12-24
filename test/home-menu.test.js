// The Home tab's message menu (renderer/js/home-menu.js): reactions kept on the thread.
const test = require('node:test');
const assert = require('node:assert');
const { HOME_REACTS, homeReactOf, homeReactSet } = require('../renderer/js/home-menu.js');

test('a reaction goes on the one message, and the same one again takes it off', () => {
  const thread = [{ said: 'find flights', at: 1, id: 'a' }, { said: 'ok', at: 2, id: 'a', reply: true }];
  const one = homeReactSet(thread, 2, 'from', 'up');
  assert.deepStrictEqual(one[1].react, { from: 'up' });
  assert.strictEqual(one[0].react, undefined);
  assert.strictEqual(thread[1].react, undefined, 'the thread passed in is left alone');
  const both = homeReactSet(one, 2, 'me', 'heart');
  assert.deepStrictEqual(both[1].react, { from: 'up', me: 'heart' });
  const changed = homeReactSet(both, 2, 'from', 'down');
  assert.deepStrictEqual(changed[1].react, { from: 'down', me: 'heart' });
  const off = homeReactSet(homeReactSet(changed, 2, 'from', 'down'), 2, 'me', null);
  assert.strictEqual(off[1].react, undefined);
});

test('a reaction it does not know is not kept', () => {
  assert.strictEqual(homeReactSet([{ at: 1 }], 1, 'me', 'party')[0].react, undefined);
  assert.strictEqual(homeReactOf('party'), null);
  assert.strictEqual(homeReactOf('up')[1], 'Like');
});

test('no reaction is drawn with an emoji', () => {
  HOME_REACTS.forEach((r) => assert.ok(!/\p{Extended_Pictographic}/u.test(r[2]), r[0]));
});

test('homeWhen: the time beside a message says Today, Yesterday, or the date', () => {
  const { homeWhen } = require('../renderer/js/home-menu.js');
  const now = new Date(2026, 10, 30, 14, 0).getTime();
  assert.strictEqual(homeWhen(new Date(2026, 10, 30, 8, 25).getTime(), now), 'Today 8:25 AM');
  assert.strictEqual(homeWhen(new Date(2026, 10, 29, 23, 5).getTime(), now), 'Yesterday 11:05 PM');
  assert.strictEqual(homeWhen(new Date(2026, 10, 12, 12, 0).getTime(), now), 'Nov 12, 12:00 PM');
  assert.strictEqual(homeWhen(new Date(2025, 11, 31, 9, 0).getTime(), now), 'Dec 31, 2025, 9:00 AM');
  assert.strictEqual(homeWhen(0, now), '');
});

test('homeGap: a time line before the first message, a new day, or after an hour', () => {
  const { homeGap } = require('../renderer/js/home-menu.js');
  const t = new Date(2026, 10, 30, 8, 24).getTime();
  assert.strictEqual(homeGap(0, t), true);
  assert.strictEqual(homeGap(t, t + 5 * 60000), false);
  assert.strictEqual(homeGap(t, t + 2.5 * 3600000), true);
  assert.strictEqual(homeGap(new Date(2026, 10, 29, 23, 50).getTime(), new Date(2026, 10, 30, 0, 5).getTime()), true);
});
