// The copies of pages the tab slide brings in (renderer/js/tab-ghost.js): which ones are let go.
const test = require('node:test');
const assert = require('node:assert');
const { tabGhostDrop, TAB_GHOST_MAX, TAB_GHOST_MS } = require('../renderer/js/tab-ghost.js');

test('copies too old to trust are dropped, however few there are', () => {
  const now = 1000000;
  const pages = [{ key: 'tabList', at: now - 5 }, { key: 'tabAgent', at: now - TAB_GHOST_MS - 1 }];
  assert.deepStrictEqual(tabGhostDrop(pages, now, TAB_GHOST_MAX, TAB_GHOST_MS), ['tabAgent']);
});

test('over the number kept, the ones left longest ago go first', () => {
  const now = 1000000;
  const pages = [{ key: 'a', at: now - 40 }, { key: 'b', at: now - 10 }, { key: 'c', at: now - 30 }, { key: 'd', at: now - 20 }];
  assert.deepStrictEqual(tabGhostDrop(pages, now, 2, TAB_GHOST_MS), ['c', 'a']);
  assert.deepStrictEqual(tabGhostDrop(pages, now, 4, TAB_GHOST_MS), []);
});

test('nothing kept means nothing to drop', () => {
  assert.deepStrictEqual(tabGhostDrop([], 5, TAB_GHOST_MAX, TAB_GHOST_MS), []);
  assert.deepStrictEqual(tabGhostDrop(undefined, 5, TAB_GHOST_MAX, TAB_GHOST_MS), []);
});
