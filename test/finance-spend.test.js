const test = require('node:test');
const assert = require('node:assert');
const { spendCategory, spendMonth, spendPace, spendMonths, upcomingCharges, accountGroups, spendBudget } = require('../renderer/js/finance-spend');
const { kindOk } = require('../renderer/js/finance-sync');

const NOW = new Date(2026, 9, 18, 12).getTime();
const on = (y, m, d) => Math.floor(new Date(y, m, d, 12).getTime() / 1000);
let n = 0;
const tx = (desc, amount, posted, extra) => Object.assign({ id: 's' + (n++), description: desc, amount, posted }, extra || {});

const checking = { id: 'c', name: 'Everyday Checking', org: 'Example Bank', balance: 1500, transactions: [
  tx('Netflix', -15.49, on(2026, 7, 20)), tx('Netflix', -15.49, on(2026, 8, 20)),
  tx('Rent Co Property', -1200, on(2026, 8, 1)), tx('Rent Co Property', -1200, on(2026, 9, 1)),
  tx('Kroger #123', -60, on(2026, 8, 10)), tx('Kroger #456', -40, on(2026, 9, 5)), tx('Kroger #456', -25, on(2026, 9, 12)),
  tx('Corner Deli', -12, on(2026, 9, 6)), tx('Shell Oil 5521', -35, on(2026, 9, 7)),
  tx('Paycheck', 2000, on(2026, 9, 1)), tx('Transfer to Savings', -500, on(2026, 9, 2)),
  tx('Starbucks', -6, 0, { pending: true }),
] };
const savings = { id: 's', name: 'High Yield Savings', org: 'Example Bank', balance: 4000, transactions: [] };
const card = { id: 'k', name: 'Rewards Visa', org: 'Example Card', balance: -320, transactions: [] };
const broker = { id: 'b', name: 'Individual Brokerage', org: 'Example Invest', balance: 9000, transactions: [tx('Buy VTI', -500, on(2026, 9, 3))] };
const loan = { id: 'l', name: 'Student Loan', org: 'Example Servicer', balance: -8000, transactions: [] };
const accounts = [checking, savings, card, broker, loan];

test('a category from the payee, or the one he picked', () => {
  assert.strictEqual(spendCategory(tx('KROGER #123', -5, 1)), 'Groceries');
  assert.strictEqual(spendCategory(tx('Starbucks Store 99', -5, 1)), 'Dining & Drinks');
  assert.strictEqual(spendCategory(tx('Shell Oil 5521', -5, 1)), 'Auto & Transport');
  assert.strictEqual(spendCategory(tx('Netflix', -5, 1)), 'Entertainment & Rec.');
  assert.strictEqual(spendCategory(tx('Zzyx Qq', -5, 1)), 'Other');
  assert.strictEqual(spendCategory(tx('Zzyx Qq', -5, 1), { 'cat:zzyx qq': 'Pets' }), 'Pets');
  assert.strictEqual(spendCategory(tx('Zzyx Qq', -5, 1), { 'cat:zzyx qq': 'Not A Category' }), 'Other');
});

test('a month by category: transfers and buying shares are not spending', () => {
  const m = spendMonth(accounts, {}, '2026-10', NOW);
  assert.strictEqual(m.total, 1200 + 40 + 25 + 12 + 35 + 6);
  assert.strictEqual(m.cats[0].name, 'Bills & Utilities');
  const g = m.cats.find((c) => c.name === 'Groceries');
  assert.strictEqual(g.total, 65); assert.strictEqual(g.count, 2);
  assert.strictEqual(m.merchants[0].total, 1200);
  assert.strictEqual(m.largest[0].t.amount, -1200);
  assert.strictEqual(m.fixed, 1200);
  assert.ok(Math.abs(m.cats.reduce((s, c) => s + c.pct, 0) - 100) < 0.01);
  assert.strictEqual(spendMonth(accounts, {}, '2026-09', NOW).total, 1200 + 60 + 15.49);
});

test('this month day by day against last month', () => {
  const p = spendPace(accounts, {}, NOW);
  assert.strictEqual(p.today, 18);
  assert.strictEqual(p.days.length, 31);
  assert.strictEqual(p.days[0].now, 1200);
  assert.strictEqual(p.days[17].now, p.total);
  assert.strictEqual(p.days[18].now, null, 'tomorrow has no number yet');
  assert.strictEqual(p.lastSoFar, 1260, 'September through the 18th');
  assert.strictEqual(p.lastTotal, 1275.49);
  assert.strictEqual(p.days[30].last, null, 'September has 30 days');
});

test('the months there is something for', () => {
  assert.deepStrictEqual(spendMonths(accounts, NOW), ['2026-08', '2026-09', '2026-10']);
});

test('what is coming: a bill not charged yet this month, on its usual day', () => {
  const up = upcomingCharges(accounts, {}, NOW, 7);
  assert.deepStrictEqual(up.map((u) => u.name), ['Netflix']);
  assert.strictEqual(new Date(up[0].at).getDate(), 20);
  assert.strictEqual(up[0].amount, 15.49);
  const month = upcomingCharges(accounts, {}, NOW, 31);
  assert.deepStrictEqual(month.map((u) => u.name), ['Netflix', 'Rent Co Property']);
  assert.strictEqual(new Date(month[1].at).getMonth(), 10, 'rent came this month, so next month');
});

test('the month for the calendar: each bill on its day, paid or not', () => {
  const { recurringMonth } = require('../renderer/js/finance-spend');
  assert.deepStrictEqual(recurringMonth(accounts, {}, NOW).map((r) => [r.name, r.day, r.paid, r.amount]),
    [['Rent Co Property', 1, true, 1200], ['Netflix', 20, false, 15.49]]);
});

test('the accounts in groups, and net cash', () => {
  const g = accountGroups(accounts);
  assert.deepStrictEqual(g.groups.map((x) => [x.id, x.total]), [['checking', 1500], ['cards', 320], ['savings', 4000], ['invest', 9000], ['loans', 8000]]);
  assert.strictEqual(g.netCash, 1500 + 4000 - 320);
});

test('the budget and what a mark may be', () => {
  assert.strictEqual(spendBudget({ 'budget:month': '2500' }), 2500);
  assert.strictEqual(spendBudget({}), null);
  assert.ok(kindOk('budget:month', '2500') && !kindOk('budget:month', 'lots'));
  assert.ok(kindOk('cat:kroger', 'Dining & Drinks') && !kindOk('cat:kroger', '<b>'));
  assert.ok(kindOk('kroger', 'fixed') && !kindOk('kroger', 'Groceries'));
});
