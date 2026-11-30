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
