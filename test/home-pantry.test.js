'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { homePantryAsk, homePantryList } = require('../renderer/js/home-pantry.js');

test('a plain "what food do I have" question is a pantry listing', () => {
  assert.strictEqual(homePantryAsk('what is the food that i have in my pantry'), 'all');
  assert.strictEqual(homePantryAsk("What's in my fridge?"), 'fridge');
  assert.strictEqual(homePantryAsk('show me my freezer'), 'freezer');
  assert.strictEqual(homePantryAsk('hey romulus, what food do I have'), 'all');
  assert.strictEqual(homePantryAsk('what is in the cupboards'), 'cupboard');
});

test('anything more than a listing goes on to the AI', () => {
  ['what can I cook with what is in my pantry', 'do I have eggs in the fridge', 'what in my fridge is about to expire',
    'what should I make for dinner', 'how many things are in my pantry', 'what food is healthy', 'add milk to my pantry']
    .forEach((q) => assert.strictEqual(homePantryAsk(q), '', q));
});

test('the list keeps the place asked about and says it in words', () => {
  const items = [{ id: 'a', name: 'Milk', qty: 1 }, { id: 'b', name: 'Rice' }, { id: 'c', name: 'Peas' }];
  const where = { a: 'fridge', b: 'cupboard', c: 'freezer' };
  const got = homePantryList(items, 'fridge', (i) => where[i.id], (i) => (i.qty == null ? '' : String(i.qty)));
  assert.deepStrictEqual(got.items, [{ id: 'a', name: 'Milk', amt: '1', where: 'fridge' }]);
  assert.strictEqual(got.text, 'You have 1 thing in your fridge:\nMilk (1)');
  assert.strictEqual(homePantryList(items, 'all', (i) => where[i.id]).items.length, 3);
  assert.match(homePantryList([], 'all').text, /empty/);
});
