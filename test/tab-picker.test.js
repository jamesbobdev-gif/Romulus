const test = require('node:test');
const assert = require('node:assert');
const { tabOrderMerge, tabOrderMove, tabOrderPlace } = require('../renderer/js/tab-picker.js');

const ALL = ['home', 'list', 'agent', 'calendar', 'ideas'];

test('no saved order is the app\'s own order', () => {
  assert.deepStrictEqual(tabOrderMerge([], ALL), ALL);
  assert.deepStrictEqual(tabOrderMerge(null, ALL), ALL);
});

test('a saved order is kept, without tabs that are gone or listed twice', () => {
  assert.deepStrictEqual(tabOrderMerge(['ideas', 'gone', 'home', 'ideas', 'list', 'agent', 'calendar'], ALL), ['ideas', 'home', 'list', 'agent', 'calendar']);
});

test('a tab added since lands after the tab the app lists before it', () => {
  assert.deepStrictEqual(tabOrderMerge(['ideas', 'agent', 'home', 'list'], ALL), ['ideas', 'agent', 'calendar', 'home', 'list']);
  assert.deepStrictEqual(tabOrderMerge(['list', 'agent'], ['home', 'list', 'agent']), ['home', 'list', 'agent']);
});

test('a move steps over tabs that are switched off', () => {
  const showing = ['home', 'agent', 'ideas'];
  assert.deepStrictEqual(tabOrderMove(ALL, 'home', 1, showing), ['list', 'agent', 'home', 'calendar', 'ideas']);
  assert.deepStrictEqual(tabOrderMove(ALL, 'ideas', -1, showing), ['home', 'list', 'ideas', 'agent', 'calendar']);
});

test('the first tab cannot move earlier, nor the last later', () => {
  assert.deepStrictEqual(tabOrderMove(ALL, 'home', -1, ALL), ALL);
  assert.deepStrictEqual(tabOrderMove(ALL, 'ideas', 1, ALL), ALL);
  assert.deepStrictEqual(tabOrderMove(ALL, 'nope', 1, ALL), ALL);
});

test('a dragged order goes into the places the listed tabs had; a tab not listed stays put', () => {
  assert.deepStrictEqual(tabOrderPlace(ALL, ['ideas', 'home', 'agent', 'list']), ['ideas', 'home', 'agent', 'calendar', 'list']);
  assert.deepStrictEqual(tabOrderPlace(ALL, ALL), ALL);
});
