const test = require('node:test');
const assert = require('node:assert');
const { nextRecurDue, recurCopyId, recurStreakNext, recurStreakText } = require('../renderer/js/recur');

test('ticked off on the day: the next one is one step on', () => {
  assert.strictEqual(nextRecurDue({ every: 'day' }, '2026-10-15', '2026-10-15'), '2026-10-16');
  assert.strictEqual(nextRecurDue({ every: 'week' }, '2026-10-15', '2026-10-15'), '2026-10-22');
  assert.strictEqual(nextRecurDue({ every: '2week' }, '2026-10-15', '2026-10-15'), '2026-10-29');
  assert.strictEqual(nextRecurDue({ every: 'year' }, '2026-10-15', '2026-10-15'), '2027-10-15');
});

test('ticked off early: counts from the due date, not today', () => {
  assert.strictEqual(nextRecurDue({ every: 'week' }, '2026-10-17', '2026-10-15'), '2026-10-24');
});

test('ticked off late: skips the dates already past, so it is never overdue on arrival', () => {
  assert.strictEqual(nextRecurDue({ every: 'day' }, '2026-10-01', '2026-10-15'), '2026-10-16');
  assert.strictEqual(nextRecurDue({ every: 'week' }, '2026-10-05', '2026-10-15'), '2026-10-19'); // stays on Mondays
});

test('weekdays skip the weekend', () => {
  assert.strictEqual(nextRecurDue({ every: 'weekday' }, '2026-10-16', '2026-10-16'), '2026-10-19'); // Fri → Mon
  assert.strictEqual(nextRecurDue({ every: 'weekday' }, '2026-10-17', '2026-10-17'), '2026-10-19'); // Sat → Mon
});

test('monthly keeps its day, using the last day of short months', () => {
  const r = { every: 'month', dom: 31 };
  assert.strictEqual(nextRecurDue(r, '2027-01-31', '2027-01-31'), '2027-02-28');
  assert.strictEqual(nextRecurDue(r, '2027-02-28', '2027-02-28'), '2027-03-31');
  assert.strictEqual(nextRecurDue({ every: 'month' }, '2026-10-15', '2026-10-15'), '2026-11-15');
  assert.strictEqual(nextRecurDue({ every: 'month', dom: 15 }, '2026-12-15', '2026-12-15'), '2027-01-15');
  assert.strictEqual(nextRecurDue({ every: 'year', dom: 29 }, '2028-02-29', '2028-02-29'), '2029-02-28');
});

test('undated counts from today; an unknown rule gives nothing', () => {
  assert.strictEqual(nextRecurDue({ every: 'day' }, null, '2026-10-15'), '2026-10-16');
  assert.strictEqual(nextRecurDue({ every: 'hourly' }, '2026-10-15', '2026-10-15'), null);
  assert.strictEqual(nextRecurDue(null, '2026-10-15', '2026-10-15'), null);
});

test('the copy id is the same on every device', () => {
  assert.strictEqual(recurCopyId({ every: 'day', series: 'abc' }, 'xyz', '2026-10-16'), 'r-abc-2026-10-16');
  assert.strictEqual(recurCopyId({ every: 'day' }, 'xyz', '2026-10-16'), 'r-xyz-2026-10-16');
});

test('a streak counts the ones ticked off on time and starts over after a late one', () => {
  assert.deepStrictEqual(recurStreakNext({ every: 'day' }, '2026-11-10', '2026-11-10'), { streak: 1, best: 1 });
  assert.deepStrictEqual(recurStreakNext({ every: 'day', streak: 4, best: 9 }, '2026-11-10', '2026-11-09'), { streak: 5, best: 9 }); // early counts
  assert.deepStrictEqual(recurStreakNext({ every: 'day', streak: 9, best: 9 }, '2026-11-10', '2026-11-10'), { streak: 10, best: 10 });
  assert.deepStrictEqual(recurStreakNext({ every: 'day', streak: 6, best: 6 }, '2026-11-10', '2026-11-11'), { streak: 0, best: 6 }); // a day late
  assert.strictEqual(recurStreakText({ streak: 1 }), '');
  assert.strictEqual(recurStreakText({ streak: 2 }), '2 in a row');
  assert.strictEqual(recurStreakText(null), '');
});

test('a late tick where the clocks go forward at midnight: the next date is after today', () => {
  const was = process.env.TZ;
  try {
    process.env.TZ = 'Africa/Cairo'; // 24 April 2026 has no 00:00 there
    assert.strictEqual(nextRecurDue({ every: 'day' }, '2026-04-23', '2026-04-27'), '2026-04-28');
    assert.strictEqual(nextRecurDue({ every: 'week' }, '2026-04-24', '2026-05-01'), '2026-05-08');
  } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});
