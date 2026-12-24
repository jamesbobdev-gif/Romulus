// The tab bar's More button on a narrow computer window (renderer/js/tab-more.js): which tabs stay in the bar.
const test = require('node:test');
const assert = require('node:assert');
const { tabMoreFit } = require('../renderer/js/tab-more.js');

test('every tab stays when they all fit, and More is not counted', () => {
  assert.deepStrictEqual(tabMoreFit([80, 80, 80], 244, 70, 0, 2), [true, true, true]);
});

test('too many: the first ones stay, in order, with room kept for More', () => {
  // 5 tabs of 100 with 2 between them need 508; the bar has 400 and More takes 70
  assert.deepStrictEqual(tabMoreFit([100, 100, 100, 100, 100], 400, 70, 0, 2), [true, true, true, false, false]);
});

test('the open tab stays in the bar even when it is the last one', () => {
  assert.deepStrictEqual(tabMoreFit([100, 100, 100, 100, 100], 400, 70, 4, 2), [true, true, false, false, true]);
});

test('once one tab does not fit, the ones after it go under More too, so the order never jumps', () => {
  assert.deepStrictEqual(tabMoreFit([100, 200, 40, 40], 250, 70, 0, 2), [true, false, false, false]);
});

test('no open tab in the bar (Settings is showing): the first that fit stay', () => {
  assert.deepStrictEqual(tabMoreFit([100, 100, 100], 250, 70, -1, 2), [true, false, false]);
});
