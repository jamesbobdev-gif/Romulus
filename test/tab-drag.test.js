// The phone tab bar's bubble: which tab it is over, where it may go, and the scroll at the bar's ends.
const test = require('node:test');
const assert = require('node:assert');
const { tabDragPick, tabDragClamp, tabDragEdgeScroll } = require('../renderer/js/tab-drag.js');

const spans = [{ left: 5, width: 68 }, { left: 75, width: 68 }, { left: 145, width: 90 }];

test('the bubble is over the tab whose middle is nearest', () => {
  assert.strictEqual(tabDragPick(spans, 39), 0);
  assert.strictEqual(tabDragPick(spans, 73), 0);   // just short of half way to the next
  assert.strictEqual(tabDragPick(spans, 76), 1);
  assert.strictEqual(tabDragPick(spans, 400), 2);  // past the end: the last
  assert.strictEqual(tabDragPick([], 10), -1);
});

test('the bubble stays between the first and last tab', () => {
  assert.strictEqual(tabDragClamp(-40, spans, 68), 5);
  assert.strictEqual(tabDragClamp(100, spans, 68), 100);
  assert.strictEqual(tabDragClamp(900, spans, 68), 167); // 145 + 90 - 68
  assert.strictEqual(tabDragClamp(33, [], 68), 33);
});

test('the bar scrolls only when held near an end, faster the nearer', () => {
  assert.strictEqual(tabDragEdgeScroll(150, 300), 0);
  assert.ok(tabDragEdgeScroll(30, 300) < 0);
  assert.ok(tabDragEdgeScroll(5, 300) < tabDragEdgeScroll(30, 300));
  assert.ok(tabDragEdgeScroll(270, 300) > 0);
  assert.ok(tabDragEdgeScroll(299, 300) > tabDragEdgeScroll(270, 300));
});
