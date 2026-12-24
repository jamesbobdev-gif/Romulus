// Reminders on a to-do: when one goes off, and which are owed now (renderer/js/task-reminders.js)
const test = require('node:test');
const assert = require('node:assert');
const { remindOptions, remindFit, remindAt, remindDue, remindBody } = require('../renderer/js/task-reminders.js');

const at = (y, m, d, h, min) => new Date(y, m - 1, d, h || 0, min || 0).getTime();

test('the choices depend on whether the day has a time', () => {
  assert.deepStrictEqual(remindOptions(false).map((o) => o[0]), ['', 'd0', 'd1', 'd2', 'd7']);
  assert.deepStrictEqual(remindOptions(true).map((o) => o[0]), ['', 'm0', 'm5', 'm10', 'm15', 'm30', 'm60', 'm120', 'm1440', 'm2880']);
});

test('when a reminder goes off', () => {
  assert.strictEqual(remindAt({ due: '2026-12-12', remind: 'd0' }), at(2026, 12, 12, 9));
  assert.strictEqual(remindAt({ due: '2026-12-12', remind: 'd1' }), at(2026, 12, 11, 9));
  assert.strictEqual(remindAt({ due: '2026-12-03', remind: 'd7' }), at(2026, 11, 26, 9));
  assert.strictEqual(remindAt({ due: '2026-12-12', dueTime: '15:00', remind: 'm0' }), at(2026, 12, 12, 15));
  assert.strictEqual(remindAt({ due: '2026-12-12', dueTime: '15:00', remind: 'm30' }), at(2026, 12, 12, 14, 30));
  assert.strictEqual(remindAt({ due: '2026-12-12', dueTime: '00:10', remind: 'm60' }), at(2026, 12, 11, 23, 10));
  assert.strictEqual(remindAt({ due: '2026-12-12', dueTime: '15:00', remind: 'm1440' }), at(2026, 12, 11, 15));
  assert.strictEqual(remindAt({ due: '2026-12-12', remind: 'm30' }), null); // minutes before a time it doesn't have
  assert.strictEqual(remindAt({ due: '2026-12-12' }), null);
  assert.strictEqual(remindAt({ remind: 'd0' }), null);
  assert.strictEqual(remindAt({ due: '2026-12-12', remind: 'soon' }), null);
});

test('a reminder keeps its meaning when a time is added or taken off', () => {
  assert.strictEqual(remindFit('d0', true), 'm0');
  assert.strictEqual(remindFit('d1', true), 'm1440');
  assert.strictEqual(remindFit('m15', false), 'd0');
  assert.strictEqual(remindFit('m1440', false), 'd1');
  assert.strictEqual(remindFit('m2880', false), 'd2');
  assert.strictEqual(remindFit('d7', false), 'd7');
  assert.strictEqual(remindFit('', true), null);
  assert.strictEqual(remindFit('x9', false), null);
});

test('which reminders are owed now', () => {
  const now = at(2026, 12, 12, 14, 31);
  const tasks = [
    { id: 'a', title: 'Call', due: '2026-12-12', dueTime: '15:00', remind: 'm30' }, // a minute ago
    { id: 'b', title: 'Later', due: '2026-12-12', dueTime: '18:00', remind: 'm30' }, // not yet
    { id: 'c', title: 'Done', done: true, due: '2026-12-12', dueTime: '15:00', remind: 'm30' },
    { id: 'd', title: 'Old', due: '2026-12-09', remind: 'd0' }, // more than a day ago: let it go
    { id: 'e', title: 'Agent', ws: 'agent', due: '2026-12-12', remind: 'd0' },
    { id: 'f', title: 'Morning', due: '2026-12-12', remind: 'd0' }, // 9:00 today, missed while the app was closed
    null
  ];
  assert.deepStrictEqual(remindDue(tasks, now, {}).map((t) => t.id), ['a', 'f']);
  // shown once; shown again only when its time changes
  assert.deepStrictEqual(remindDue(tasks, now, { a: at(2026, 12, 12, 14, 30) }).map((t) => t.id), ['f']);
  assert.deepStrictEqual(remindDue(tasks, now, { a: at(2026, 12, 12, 13, 0), f: at(2026, 12, 12, 9) }).map((t) => t.id), ['a']);
});

test('what the notification says', () => {
  const now = at(2026, 12, 12, 14, 30);
  assert.strictEqual(remindBody({ due: '2026-12-12', dueTime: '15:00' }, now), 'Due today at 3:00pm');
  assert.strictEqual(remindBody({ due: '2026-12-13' }, now), 'Due tomorrow');
  assert.match(remindBody({ due: '2026-12-19' }, now), /^Due sat, Dec 19$/i);
});
