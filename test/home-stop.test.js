// Home: a message asking to stop something that repeats finds that task (renderer/js/home-stop.js).
const test = require('node:test');
const assert = require('node:assert');
const { homeStopWords, homeStopFind, homeStopApply } = require('../renderer/js/home-stop.js');

const tasks = [
  { id: 'a', ws: 'agent', title: 'look up internships for me and apply to one every day ask me my preferences', repeat: { every: 'day', at: '08:00' } },
  { id: 'b', ws: 'personal', title: 'Pay rent', recur: { every: 'month' } },
  { id: 'c', ws: 'agent', title: 'Check the news for me', repeat: { every: 'week' } },
  { id: 'd', ws: 'personal', title: 'Apply to the library job' }, // does not repeat
  { id: 'e', ws: 'personal', title: 'Water plants', recur: { every: 'week' }, done: true },
];

test('asks to stop find the repeating task they name', () => {
  ['I no longer want the daily internship thing going off', 'stop showing me the internships everyday',
    'Romulus, stop the internship search', 'cancel the daily internships', 'I don\'t want internships every day anymore'].forEach((s) => {
    const r = homeStopFind(s, tasks);
    assert.ok(r, s); assert.strictEqual(r.task.id, 'a', s); assert.strictEqual(r.every, 'day');
  });
  assert.strictEqual(homeStopFind('stop the rent reminder', tasks).task.id, 'b');
  assert.strictEqual(homeStopFind('no more news check please', tasks).task.id, 'c');
});

test('anything else is left alone', () => {
  ['find internships in Chicago', 'pay rent', 'stop', 'stop the library job', 'stop watering plants',
    'remind me to pay rent at the end of the month', 'why did the internship search stop?',
    'call mom and tell her I no longer want the internship'].forEach((s) => {
    assert.strictEqual(homeStopFind(s, tasks), null, s);
  });
  assert.strictEqual(homeStopWords('stop'), null);
});

test('homeStopApply turns the repeat off and keeps the task', () => {
  const a = { ws: 'agent', title: 'x', repeat: { every: 'day' }, nextRun: 5, repeatDue: true };
  homeStopApply(a);
  assert.deepStrictEqual([a.repeat, a.nextRun, a.repeatDue, a.title], [null, null, false, 'x']);
  const b = { ws: 'personal', title: 'y', recur: { every: 'week' } };
  homeStopApply(b);
  assert.strictEqual(b.recur, null);
});
