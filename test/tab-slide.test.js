// The sideways move between tabs (renderer/js/tab-slide.js): which tab it lands on, and when a move counts.
const test = require('node:test');
const assert = require('node:assert');
const { tabSlideNext, tabSlideSideways, tabSlideCommits, tabSlideWheel, tabSlideSettleMs } = require('../renderer/js/tab-slide.js');

test('the pages take longer to settle the further they have left to go, and never whip across', () => {
  assert.strictEqual(tabSlideSettleMs(0), 200);
  assert.strictEqual(tabSlideSettleMs(1), 380);
  assert.ok(tabSlideSettleMs(0.8) > tabSlideSettleMs(0.2));
  assert.strictEqual(tabSlideSettleMs(5), 380); // never more than the whole width
  assert.strictEqual(tabSlideSettleMs(-1), 200);
  assert.strictEqual(tabSlideSettleMs(undefined), 200);
});

test('a wheel goes sideways on a trackpad, or with Shift held on a plain mouse', () => {
  assert.strictEqual(tabSlideWheel(40, 5, false), 40);
  assert.strictEqual(tabSlideWheel(5, 100, false), 0); // an ordinary scroll
  assert.strictEqual(tabSlideWheel(0, 100, true), 100); // Shift, still reported as up and down
  assert.strictEqual(tabSlideWheel(-100, 0, true), -100); // Shift, already turned sideways
  assert.strictEqual(tabSlideWheel(0, 0, true), 0);
});

test('the next tab is the one beside it in the bar, and the ends do not wrap', () => {
  const ids = ['tabHome', 'tabList', 'tabAgent'];
  assert.strictEqual(tabSlideNext(ids, 'tabList', 1), 'tabAgent');
  assert.strictEqual(tabSlideNext(ids, 'tabList', -1), 'tabHome');
  assert.strictEqual(tabSlideNext(ids, 'tabAgent', 1), null);
  assert.strictEqual(tabSlideNext(ids, 'tabHome', -1), null);
  assert.strictEqual(tabSlideNext(ids, 'tabGone', 1), null);
});

test('a move is sideways only when it is clearly more across than up or down', () => {
  assert.strictEqual(tabSlideSideways(4, 3), null); // too small to tell
  assert.strictEqual(tabSlideSideways(30, 5), true);
  assert.strictEqual(tabSlideSideways(-30, 5), true);
  assert.strictEqual(tabSlideSideways(12, 40), false);
  assert.strictEqual(tabSlideSideways(20, 18), false); // a slanted scroll stays a scroll
});

test('letting go changes the tab after a long drag or a quick flick, not a slow nudge', () => {
  assert.strictEqual(tabSlideCommits(-120, 600, 400), true);
  assert.strictEqual(tabSlideCommits(40, 60, 400), true); // flick
  assert.strictEqual(tabSlideCommits(40, 600, 400), false);
  assert.strictEqual(tabSlideCommits(10, 10, 400), false);
});
