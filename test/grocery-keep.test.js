// Clear on the Agent tab keeps the grocery task holding his list and the newest one the 2-week order counts from
// (renderer/js/grocery-list.js groceryKeepOnClear). The page file has no exports, so it runs in a sandbox here.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load() {
  const ctx = {
    window: {}, document: { readyState: 'loading', addEventListener() {} }, state: { tasks: [] },
    taskWs: (t) => t.ws || 'personal', setTimeout() {}, setInterval() {}, console,
    dayKey: require('../renderer/js/util').dayKey, // util.js loads first on the page
  };
  vm.createContext(ctx);
  const src = fs.readFileSync(path.join(__dirname, '../renderer/js/grocery-list.js'), 'utf8');
  // top-level consts stay inside the script: the last expression hands them out
  const out = vm.runInContext(src + '\n;({ nextGroceryAt, groceryTask })', ctx);
  return Object.assign(ctx, out);
}
const task = (id, o) => Object.assign({ id, ws: 'agent', title: 'Groceries', done: true, created: 0 }, o);

test('the finished grocery task with his list, and the newest one, stay when the Agent tab is cleared', () => {
  const g = load();
  const tasks = [
    task('old', { created: 1, list: [{ name: 'Eggs' }] }),
    task('newer', { created: 2, list: [{ name: 'Eggs' }, { name: 'Milk' }] }),
    task('newest', { created: 3 }), // a later ask with no list yet: the 2 weeks count from it
    task('mail', { title: 'Answer the landlord', created: 4 }),
  ];
  assert.deepStrictEqual(Object.keys(g.groceryKeepOnClear(tasks)).sort(), ['newer', 'newest']);
});

test('one grocery task is both: only it stays; none at all keeps nothing', () => {
  const g = load();
  assert.deepStrictEqual(Object.keys(g.groceryKeepOnClear([task('only', { created: 5, list: [{ name: 'Rice' }] }), task('x', { title: 'Book a flight' })])), ['only']);
  assert.deepStrictEqual(Object.keys(g.groceryKeepOnClear([task('x', { title: 'Book a flight' })])), []);
});

test('with the list kept, the 2-week order still has a day to open', () => {
  const g = load();
  const all = [task('a', { created: 1000, list: [{ name: 'Eggs' }] }), task('b', { title: 'Book a flight', created: 2000 })];
  const keep = g.groceryKeepOnClear(all);
  g.state.tasks = all.filter((t) => keep[t.id]); // what Clear leaves
  assert.strictEqual(g.nextGroceryAt(), 1000 + 14 * 24 * 3600 * 1000);
  assert.strictEqual(g.groceryTask().id, 'a');
});
