const test = require('node:test');
const assert = require('node:assert');
const { cpName, cpMissing, cpSet } = require('../renderer/js/cart-pictures');

test('cpName: the name to search is the item without its size or notes', () => {
  assert.strictEqual(cpName('Ground Turkey (93% lean), 19.2 oz'), 'Ground Turkey');
  assert.strictEqual(cpName('Park Street Deli Classic Hummus, 10 oz'), 'Park Street Deli Classic Hummus');
  assert.strictEqual(cpName(null), '');
});

test('cpMissing: a grocery cart saved without pictures, its cards and the other sizes on their menus', () => {
  const cart = [
    { name: 'Classic Hummus, 10 oz', food: true, options: [{ name: 'Organic Hummus, 8 oz' }, { name: 'Hummus Cups, 6 ct', image: 'https://x.com/cups.jpg' }] },
    { name: 'Black Beans, 15 oz', food: true, image: 'https://x.com/beans.jpg' }, // has one already
    { name: 'Paper Towels, 6 ct', food: false },                                    // not food: a grocery search would guess
    { name: 'Green Lentils, 16 oz' },
  ];
  assert.deepStrictEqual(cpMissing(cart), [
    { name: 'Classic Hummus', card: 'Classic Hummus, 10 oz', option: null },
    { name: 'Organic Hummus', card: 'Classic Hummus, 10 oz', option: 'Organic Hummus, 8 oz' },
    { name: 'Green Lentils', card: 'Green Lentils, 16 oz', option: null },
  ]);
  // a name already asked this session is not asked again
  assert.deepStrictEqual(cpMissing(cart, new Set(['classic hummus', 'organic hummus'])).map((m) => m.name), ['Green Lentils']);
  // not a grocery cart (nothing marked food or not): left alone
  assert.deepStrictEqual(cpMissing([{ name: 'USB cable' }]), []);
  assert.deepStrictEqual(cpMissing(null), []);
});

test('cpSet: the picture goes on the card or the option it was looked up for, https only, never over one it has', () => {
  const cart = [{ name: 'Hummus, 10 oz', options: [{ name: 'Organic Hummus, 8 oz' }] }, { name: 'Beans', image: 'https://x.com/b.jpg' }];
  assert.strictEqual(cpSet(cart, { card: 'Hummus, 10 oz', option: 'Organic Hummus, 8 oz' }, 'https://x.com/o.jpg'), true);
  assert.strictEqual(cart[0].options[0].image, 'https://x.com/o.jpg');
  assert.strictEqual(cart[0].image, undefined);
  assert.strictEqual(cpSet(cart, { card: 'Hummus, 10 oz', option: null }, 'https://x.com/h.jpg'), true);
  assert.strictEqual(cart[0].image, 'https://x.com/h.jpg');
  assert.strictEqual(cpSet(cart, { card: 'Beans', option: null }, 'https://x.com/other.jpg'), false);
  assert.strictEqual(cpSet(cart, { card: 'Gone', option: null }, 'https://x.com/g.jpg'), false);
  assert.strictEqual(cpSet([{ name: 'Rice' }], { card: 'Rice', option: null }, 'http://x.com/r.jpg'), false);
});
