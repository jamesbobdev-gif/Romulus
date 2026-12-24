/* renderer/js/home-first.js: what a waiting message's card offers on a new install, and who else could take it */
const test = require('node:test');
const assert = require('node:assert');
const { otherComputer, homeWaitWords } = require('../renderer/js/home-first.js');

test('another computer on the lists is found by kind, leaving out this device and phones', () => {
  const doc = { devices: { a: { kind: 'computer' }, b: { kind: 'phone' }, c: { kind: 'browser' } } };
  assert.strictEqual(otherComputer(doc, 'a'), false);
  assert.strictEqual(otherComputer(doc, 'b'), true);
  assert.strictEqual(otherComputer({ devices: { a: { kind: 'computer' }, d: { kind: 'computer' } } }, 'a'), true);
});

test('before the list of devices has been read, nobody is said to be alone', () => {
  assert.strictEqual(otherComputer(null, 'a'), null);
  assert.strictEqual(otherComputer({}, 'a'), null);
});

test('nothing goes to Romulus cloud without a tap: the offer says who sees the task and that there is a monthly number', () => {
  const w = homeWaitWords('offer', true);
  assert.deepStrictEqual(w.acts.map((a) => a[1]), ['cloud', 'free']);
  assert.match(w.sub, /AI and the Romulus server see the task/); assert.match(w.sub, /each month/);
  assert.deepStrictEqual(homeWaitWords('offer', false).acts.map((a) => a[1]), ['cloud']); // a phone: no AI of its own to connect here
});

test('with no cloud to offer, a computer with no AI is offered a free one; one with an AI just waits its turn', () => {
  assert.deepStrictEqual(homeWaitWords('', true).acts.map((a) => a[1]), ['free', 'ais']);
  assert.deepStrictEqual(homeWaitWords('', false).acts, []);
  assert.deepStrictEqual(homeWaitWords('auto', true).acts, []);
});
