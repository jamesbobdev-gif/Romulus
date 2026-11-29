/* The start-up loader keeps task fields it does not handle (renderer/js/task-fields.js), and every field it does
   handle is on the list, so a new one can't be read in init.js and quietly carried over as well. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { TASK_FIELDS_HANDLED, carryTaskFields } = require('../renderer/js/task-fields');

test('a field the loader does not handle is kept; one it handles is left to it', () => {
  const saved = { id: 'a', title: 'T', draft: { text: 'Hi all', where: 'HIST 1700' }, histFrom: 5, fromNewerVersion: [1, 2], stuck: { reason: 'old' }, routeAsk: true, gone: undefined };
  const out = carryTaskFields({ id: 'a', title: 'T' }, saved);
  assert.deepStrictEqual(out.draft, { text: 'Hi all', where: 'HIST 1700' });
  assert.strictEqual(out.histFrom, 5);
  assert.deepStrictEqual(out.fromNewerVersion, [1, 2]);
  assert.ok(!('stuck' in out) && !('routeAsk' in out), 'the loader chose to leave these out');
  assert.ok(!('gone' in out));
});

test('what the loader set is never overwritten, and odd keys are not carried', () => {
  const saved = JSON.parse('{"id":"a","title":"saved","__proto__":{"x":1},"constructor":"c"}');
  const out = carryTaskFields({ id: 'a', title: 'rebuilt' }, saved);
  assert.strictEqual(out.title, 'rebuilt');
  assert.strictEqual(out.x, undefined);
  assert.strictEqual(typeof out.constructor, 'function');
  assert.deepStrictEqual(carryTaskFields({ id: 'b' }, null), { id: 'b' });
});

test('every task field init.js reads is on the handled list', () => {
  const init = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'init.js'), 'utf8');
  const a = init.indexOf('state.tasks=data.tasks.map('), b = init.indexOf('state.tombstones=', a);
  assert.ok(a > 0 && b > a, 'the loader is where this test expects it');
  const read = [...new Set((init.slice(a, b).match(/\b(?:t|out)\.([A-Za-z_]\w*)/g) || []).map((s) => s.split('.')[1]))];
  const missing = read.filter((k) => !TASK_FIELDS_HANDLED.includes(k));
  assert.deepStrictEqual(missing, [], 'add these to TASK_FIELDS_HANDLED in renderer/js/task-fields.js');
  assert.ok(init.includes('carryTaskFields(out,t)'), 'the loader carries the rest over');
});
