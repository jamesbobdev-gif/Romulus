const test = require('node:test');
const assert = require('node:assert');
const { orderTotalFrom, orderStore, agentOrders, matchOrders } = require('../renderer/js/order-match');

const DAY = 86400000;
const AT = Date.UTC(2026, 9, 10);
const sec = (ms) => Math.floor(ms / 1000);

test('the total comes from what the Agent said', () => {
  assert.strictEqual(orderTotalFrom('Arrives Tue. Total with tax and shipping: $1,054.21, Visa ending 1234. Reply yes'), 1054.21);
  assert.strictEqual(orderTotalFrom('Order 112-33 placed, total $23.10'), 23.1);
  assert.strictEqual(orderTotalFrom('about $41 with delivery'), 41);
  assert.strictEqual(orderTotalFrom('Placed it.'), undefined);
});

test('the store comes from the item links, else the title', () => {
  assert.strictEqual(orderStore([{ url: 'https://www.amazon.com/dp/B0ABC' }], 'Water bottle'), 'amazon');
  assert.strictEqual(orderStore([{ url: 'https://www.walmart.com/ip/123' }], 'Groceries'), 'walmart');
  assert.strictEqual(orderStore([{ name: 'Eggs' }], 'Instacart order'), 'instacart');
  assert.strictEqual(orderStore([{ url: 'https://www.bestbuy.com/site/x' }], ''), 'bestbuy');
});

const tasks = [
  { id: 'a', ws: 'agent', title: 'Find me a water bottle', orders: [{ at: AT, total: 24.99, store: 'amazon', items: [{ name: 'Owala bottle', price: '$24.99' }] }] },
  { id: 'g', ws: 'agent', title: 'Groceries', lastOrder: { at: AT + DAY, items: [{ name: 'Eggs', price: '$3.12', url: 'https://www.walmart.com/ip/1' }, { name: 'Milk', price: '$2.50', url: 'https://www.walmart.com/ip/2' }] } },
  { id: 'p', title: 'Personal', orders: [{ at: AT, total: 5, items: [{ name: 'x' }] }] },
];

test('orders come from Agent tasks only, old lastOrder included', () => {
  const o = agentOrders(tasks);
  assert.deepStrictEqual(o.map((x) => x.task), ['g', 'a']);
  assert.strictEqual(o[0].store, 'walmart');
});

test('a charge matches the order it paid for', () => {
  const txs = [
    { id: 't1', posted: sec(AT + 3 * DAY), amount: -25.4, description: 'Amazon', bank: 'AMZN Mktp US*2K4' }, // shipped later, a little tax
    { id: 't2', posted: sec(AT + DAY), amount: -6.1, description: 'WAL-MART #1234' },
    { id: 't3', posted: sec(AT + 2 * DAY), amount: -24.99, description: 'Target' }, // wrong store
    { id: 't4', posted: sec(AT + 30 * DAY), amount: -24.99, description: 'Amazon' }, // too late
  ];
  const m = matchOrders(txs, agentOrders(tasks), AT + 40 * DAY);
  assert.strictEqual(m.t1.order.task, 'a');
  assert.strictEqual(m.t1.sure, true);
  assert.strictEqual(m.t2.order.task, 'g');
  assert.ok(!m.t3 && !m.t4);
});

test('one order, one charge; a smaller charge from the store is only a maybe', () => {
  const txs = [
    { id: 'x1', posted: sec(AT + DAY), amount: -10, description: 'Amazon.com' },
    { id: 'x2', posted: sec(AT + 2 * DAY), amount: -24.99, description: 'Amazon.com' },
    { id: 'x3', posted: sec(AT + DAY), amount: 24.99, description: 'Amazon refund' },
  ];
  const m = matchOrders(txs, agentOrders(tasks), AT + 5 * DAY);
  assert.strictEqual(m.x2.sure, true);
  assert.ok(!m.x1, 'the order already has its charge');
  assert.ok(!m.x3, 'money in is not a purchase');
  const alone = matchOrders([txs[0]], agentOrders(tasks), AT + 5 * DAY);
  assert.strictEqual(alone.x1.sure, false);
});

test('a food store charge no order explains starts one look at that store', () => {
  const { storesToCheck } = require('../renderer/js/order-match');
  const now = AT + 10 * DAY;
  const txs = [
    { id: 'i1', amount: -41.5, posted: sec(now - DAY), description: 'INSTACART*ALDI' },
    { id: 'i2', amount: -12, posted: 0, description: 'Instacart' }, // pending: same store, one look
    { id: 'w1', amount: -20, posted: sec(now - 2 * DAY), description: 'WAL-MART #123' },
    { id: 'a1', amount: -30, posted: sec(now - DAY), description: 'AMAZON MKTPLACE' }, // not a food store
    { id: 'k1', amount: -15, posted: sec(now - 6 * DAY), description: 'KROGER' }, // too old
    { id: 't1', amount: 25, posted: sec(now - DAY), description: 'TARGET REFUND' }, // money in
  ];
  assert.deepStrictEqual(storesToCheck(txs, { w1: { sure: true } }, [], now), ['instacart']);
  assert.deepStrictEqual(storesToCheck(txs, {}, [], now), ['instacart', 'walmart']);
  // a look already going, or one since the charge, or one in the last 2 days: none again
  const open = [{ ws: 'agent', orderLook: 'instacart', created: now - 3 * DAY, done: false }];
  assert.deepStrictEqual(storesToCheck(txs, { w1: {} }, open, now), []);
  const after = [{ ws: 'agent', orderLook: 'instacart', created: now - 12 * 3600000, done: true }];
  assert.deepStrictEqual(storesToCheck(txs.slice(0, 1), {}, after, now), []);
  const before = [{ ws: 'agent', orderLook: 'instacart', created: now - 3 * DAY, done: true }];
  assert.deepStrictEqual(storesToCheck(txs.slice(0, 1), {}, before, now), ['instacart']);
});

test('a finished look (status done, not checked off) lets the next charge start one', () => {
  const { storesToCheck } = require('../renderer/js/order-match');
  const now = AT + 10 * DAY;
  const txs = [{ id: 'i1', amount: -41.5, posted: sec(now - DAY), description: 'INSTACART*ALDI' }];
  const finished = [{ ws: 'agent', orderLook: 'instacart', created: now - 3 * DAY, done: false, status: 'done' }];
  assert.deepStrictEqual(storesToCheck(txs, {}, finished, now), ['instacart']);
  // run again since the charge (lookAt): covered
  const rerun = [{ ...finished[0], lookAt: now - 12 * 3600000 }];
  assert.deepStrictEqual(storesToCheck(txs, {}, rerun, now), []);
});

test('once he uses Instacart, its orders get a look every 3 days', () => {
  const { regularLooks } = require('../renderer/js/order-match');
  const now = AT + 10 * DAY;
  assert.deepStrictEqual(regularLooks([], now), []);
  assert.deepStrictEqual(regularLooks([{ ws: 'personal', title: 'Instacart coupon' }], now), []);
  // an order from it, a task about it, or an earlier look all count
  assert.deepStrictEqual(regularLooks([{ ws: 'agent', title: 'Groceries', orders: [{ store: 'aldi (instacart)', at: now - 9 * DAY }] }], now), ['instacart']);
  assert.deepStrictEqual(regularLooks([{ ws: 'agent', title: 'Order eggs on Instacart' }], now), ['instacart']);
  assert.deepStrictEqual(regularLooks([{ ws: 'agent', title: 'Eggs', history: [{ who: 'me', text: 'got it on instacart' }] }], now), ['instacart']);
  // a line the app wrote itself doesn't
  assert.deepStrictEqual(regularLooks([{ ws: 'agent', title: 'Eggs', history: [{ who: 'sys', text: 'Instacart' }] }], now), []);
  const look = { ws: 'agent', title: 'Check my Instacart orders for the pantry', orderLook: 'instacart', done: false };
  // a look stays off the lists while it runs and once it's finished; only one that needs him shows
  const { quietLook } = require('../renderer/js/order-match.js');
  assert.ok(quietLook({ ...look, status: 'working' }) && quietLook({ ...look, status: 'done' }));
  assert.ok(!quietLook({ ...look, status: 'needs-you' }) && !quietLook({ ws: 'agent', title: 'Order eggs' }));
  assert.deepStrictEqual(regularLooks([{ ...look, created: now - 2 * DAY, status: 'done' }], now), []);
  assert.deepStrictEqual(regularLooks([{ ...look, created: now - 4 * DAY, status: 'done' }], now), ['instacart']);
  assert.deepStrictEqual(regularLooks([{ ...look, created: now - 9 * DAY, lookAt: now - DAY, status: 'done' }], now), []);
  assert.deepStrictEqual(regularLooks([{ ...look, created: now - 4 * DAY, status: 'working' }], now), []);
});

test('Uber Eats: its orders, charges and regular looks, but not an Uber ride', () => {
  const { storesToCheck, regularLooks } = require('../renderer/js/order-match');
  assert.strictEqual(orderStore([{ url: 'https://www.ubereats.com/store/aldi/abc' }], 'Groceries'), 'ubereats');
  assert.strictEqual(orderStore([{ name: 'Eggs' }], 'Aldi on Uber Eats'), 'ubereats');
  const order = { key: 'u', at: AT, total: 38.2, store: 'ubereats', items: [{ name: 'Eggs' }] };
  const m = matchOrders([
    { id: 'e1', posted: sec(AT + DAY), amount: -38.2, description: 'UBER *EATS PENDING' },
    { id: 'r1', posted: sec(AT + DAY), amount: -38.2, description: 'UBER *TRIP' },
  ], [order], AT + 5 * DAY);
  assert.strictEqual(m.e1.sure, true);
  assert.ok(!m.r1, 'a ride is not an Uber Eats order');
  const now = AT + 10 * DAY;
  assert.deepStrictEqual(storesToCheck([{ id: 'e2', amount: -22, posted: sec(now - DAY), description: 'UBER* EATS' },
    { id: 'r2', amount: -15, posted: sec(now - DAY), description: 'UBER TRIP' }], {}, [], now), ['ubereats']);
  assert.deepStrictEqual(regularLooks([{ ws: 'agent', title: 'Eggs', history: [{ who: 'me', text: 'got it on Uber Eats' }] }], now), ['ubereats']);
  assert.deepStrictEqual(regularLooks([{ ws: 'agent', title: 'Groceries', orders: [{ store: 'ubereats', at: now - 9 * DAY }, { store: 'instacart', at: now - 9 * DAY }] }], now), ['instacart', 'ubereats']);
});

test('DoorDash, Shipt and Gopuff: the app wins over the store it delivered from', () => {
  const { storesToCheck, regularLooks } = require('../renderer/js/order-match');
  assert.strictEqual(orderStore([{ url: 'https://www.doordash.com/convenience/store/123' }], ''), 'doordash');
  assert.strictEqual(orderStore([{ url: 'https://www.shipt.com/shop/target' }], ''), 'shipt');
  assert.strictEqual(orderStore([{ url: 'https://www.gopuff.com/p/eggs' }], ''), 'gopuff');
  const now = AT + 10 * DAY;
  const txs = [
    { id: 'd1', amount: -30, posted: sec(now - DAY), description: 'DOORDASH*ALDI' },
    { id: 's1', amount: -45, posted: sec(now - DAY), description: 'SHIPT* TARGET' },
    { id: 'g1', amount: -12, posted: sec(now - DAY), description: 'GOPUFF' },
  ];
  assert.deepStrictEqual(storesToCheck(txs, {}, [], now), ['doordash', 'shipt', 'gopuff']);
  assert.deepStrictEqual(regularLooks([{ ws: 'agent', title: 'Order milk on DoorDash' }, { ws: 'agent', title: 'Shipt order' }], now), ['doordash', 'shipt']);
});
