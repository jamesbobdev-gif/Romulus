const test = require('node:test');
const assert = require('node:assert');
const { orderYesReply, cartOutcome, cartLeftAsItWas, cartCountText } = require('../renderer/js/cart-keep');

const cart = [{ name: 'Eggs', food: true }];
const ask = 'Total $126.49 at Giant Eagle. Reply **yes** to place this order.';

test('orderYesReply: a plain go-ahead only', () => {
  ['yes', 'Yes!', 'ok place it', 'go ahead', 'yep'].forEach((s) => assert.ok(orderYesReply(s), s));
  ['yes?', 'yes but swap the milk', 'add more protein', 'not yet', '', 'what about bananas'].forEach((s) => assert.ok(!orderYesReply(s), s));
});

test('a follow-up answer with no cart keeps the cart and is not an order', () => {
  const r = cartOutcome({ cart }, { status: 'done', cart: null }, ask, 'how do I close the protein gap');
  assert.deepStrictEqual(r, { placed: false, cart: 'keep' });
  // another AI finishing without a cart, with no yes asked for
  assert.deepStrictEqual(cartOutcome({ cart }, { status: 'done' }, 'Here are some ideas.', 'yes'), { placed: false, cart: 'keep' });
});

test('finished right after his yes to the order: placed, cart cleared', () => {
  assert.deepStrictEqual(cartOutcome({ cart }, { status: 'done', cart: null }, ask, 'yes'), { placed: true, cart: 'clear' });
});

test('marked what was bought: placed', () => {
  assert.deepStrictEqual(cartOutcome({ cart }, { status: 'done', list: { bought: ['Eggs'] } }, '', ''), { placed: true, cart: 'clear' });
});

test('a new cart replaces the old one', () => {
  assert.deepStrictEqual(cartOutcome({ cart }, { status: 'needs-you', cart: [{ name: 'Tuna' }] }, ask, 'add tuna'), { placed: false, cart: 'new' });
  assert.deepStrictEqual(cartOutcome({}, { status: 'needs-you', cart: [{ name: 'Tuna' }] }, '', 'get tuna'), { placed: false, cart: 'new' });
});

test('no cart before, none after: nothing to keep', () => {
  assert.deepStrictEqual(cartOutcome({}, { status: 'done' }, ask, 'yes'), { placed: false, cart: 'keep' });
});

test('a cart he asked to change that came back unchanged keeps his cards and what he took out', () => {
  const his = 'done, and update the cart, without: Gala Apples, 3 lb; Limes, 1 lb (leaving 11 items, about $40.49)';
  const picks = [{ name: 'Bananas' }];
  const same = 'Your reply names 15 items to remove. I couldn\'t sync those changes: Instacart still shows the original 26-item cart at $92.56.';
  assert.deepStrictEqual(cartOutcome({ cart }, { status: 'needs-you', note: same, cart: picks }, ask, his), { placed: false, cart: 'keep' });
  assert.deepStrictEqual(cartOutcome({ cart }, { status: 'needs-you', note: 'Instacart still has 26 items. I left the cart unchanged.', cart: picks }, ask, his), { placed: false, cart: 'keep' });
  assert.deepStrictEqual(cartOutcome({ cart }, { status: 'needs-you', note: 'I removed four, but the cart does not yet match your selection.', cart: picks }, ask, 'yes, place it without: Limes, 1 lb (leaving 10 items)'), { placed: false, cart: 'keep' });
  // the change was made: the cart it sends is the new one
  assert.deepStrictEqual(cartOutcome({ cart }, { status: 'needs-you', note: 'Took out the 2 items. I couldn’t find pink salmon, so I left it out. Reply yes to place this order.', cart: picks }, ask, his), { placed: false, cart: 'new' });
  // he didn't ask for a change, or there was no cart before: a cart is a cart
  assert.deepStrictEqual(cartOutcome({ cart }, { status: 'needs-you', note: same, cart: picks }, ask, 'add tuna'), { placed: false, cart: 'new' });
  assert.deepStrictEqual(cartOutcome({}, { status: 'needs-you', note: same, cart: picks }, ask, his), { placed: false, cart: 'new' });
  assert.strictEqual(cartLeftAsItWas(his, same), true);
});

test('the count at the end of his reply says what is left once items are taken out', () => {
  assert.strictEqual(cartCountText(11, 40.49, true), ' (leaving 11 items, about $40.49)');
  assert.strictEqual(cartCountText(26, 92.56, false), ' (26 items, about $92.56)');
  assert.strictEqual(cartCountText(1, 0, true), ' (leaving 1 item)');
});
