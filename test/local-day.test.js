// A day kept as "YYYY-MM-DD" is the day on his own clock, not in UTC. This file runs as if in Los Angeles, where
// from 4 or 5 in the afternoon the UTC day is already tomorrow.
process.env.TZ = 'America/Los_Angeles';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const grocery = require('../agent/grocery');
const { dayKey } = require('../renderer/js/util');

const EVENING = Date.parse('2026-03-10T03:30:00Z'); // 8:30 pm on March 9 in Los Angeles

test('an order placed in the evening is dated that day', () => {
  assert.deepStrictEqual(grocery.knownOrders([{ ws: 'agent', orders: [{ store: 'walmart', id: '1', at: EVENING }] }]), [{ store: 'walmart', id: '1', date: '2026-03-09' }]);
  assert.strictEqual(grocery.lastOrderFor([{ id: 'a', ws: 'agent', title: 'Groceries', lastOrder: { at: EVENING, items: [{ name: 'Eggs' }] } }]).on, '2026-03-09');
});

test('something bought in the evening is marked bought that day', () => {
  class Evening extends Date { constructor(...a) { super(...(a.length ? a : [EVENING])); } }
  const ctx = { window: {}, document: { readyState: 'loading', addEventListener() {} }, state: { tasks: [] }, taskWs: (t) => t.ws, setTimeout() {}, setInterval() {}, dayKey, Date: Evening };
  vm.createContext(ctx);
  const src = fs.readFileSync(path.join(__dirname, '../renderer/js/grocery-list.js'), 'utf8');
  vm.runInContext(src, ctx);
  const t = { ws: 'agent', title: 'Groceries', list: [{ name: 'Eggs', every: 1 }] };
  ctx.applyListUpdate(t, { bought: ['Eggs'] });
  assert.strictEqual(t.list[0].last, '2026-03-09');
});
