// The date popup: reading typed dates, times and stretches, and keeping a date value whole (renderer/js/date-pop.js)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { dpParseTime, dpParseDay, dpParseOne, dpParse, dpNormalize, dpSummary, dpMonthGrid, dpMerge, dpLabel } = require('../renderer/js/date-pop.js');
const { remindFit } = require('../renderer/js/task-reminders.js');

// the add box's reader of weekdays and "in 2 weeks" (task-actions.js is a page script, so the one function is lifted out of it)
const src = fs.readFileSync(path.join(__dirname, '../renderer/js/task-actions.js'), 'utf8');
const key = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const words = new Function('formatDate', src.slice(src.indexOf('function parseSpokenTask'), src.indexOf('/* Spoken commands')) + '\nreturn parseSpokenTask;')(key);

const NOW = new Date(2026, 11, 9, 10, 0); // Wed Dec 9 2026, 10am
const day = (t) => dpParseDay(t, NOW, words);
const all = (t) => dpParse(t, NOW, words);

test('times', () => {
  assert.strictEqual(dpParseTime('3pm'), '15:00');
  assert.strictEqual(dpParseTime('3:30 PM'), '15:30');
  assert.strictEqual(dpParseTime('9a'), '09:00');
  assert.strictEqual(dpParseTime('12am'), '00:00');
  assert.strictEqual(dpParseTime('15:30'), '15:30');
  assert.strictEqual(dpParseTime('330pm'), '15:30');
  assert.strictEqual(dpParseTime('3'), '15:00'); // a bare 1 to 7 is the afternoon
  assert.strictEqual(dpParseTime('8'), '08:00');
  assert.strictEqual(dpParseTime('07:15'), '07:15');
  assert.strictEqual(dpParseTime('noon'), '12:00');
  assert.strictEqual(dpParseTime('at 3'), '15:00');
  assert.strictEqual(dpParseTime('25'), null);
  assert.strictEqual(dpParseTime('13pm'), null);
  assert.strictEqual(dpParseTime('soon'), null);
});

test('one day, said many ways', () => {
  assert.strictEqual(day('today'), '2026-12-09');
  assert.strictEqual(day('tomorrow'), '2026-12-10');
  assert.strictEqual(day('yesterday'), '2026-12-08');
  assert.strictEqual(day('fri'), '2026-12-11');
  assert.strictEqual(day('friday'), '2026-12-11');
  assert.strictEqual(day('next friday'), '2026-12-11');
  assert.strictEqual(day('wed'), '2026-12-16'); // today's weekday is next week's
  assert.strictEqual(day('next week'), '2026-12-14');
  assert.strictEqual(day('weekend'), '2026-12-12');
  assert.strictEqual(day('in 2 weeks'), '2026-12-23');
  assert.strictEqual(day('in 3 days'), '2026-12-12');
  assert.strictEqual(day('in 2 months'), '2027-02-09');
  assert.strictEqual(day('next month'), '2027-01-09');
  assert.strictEqual(day('dec 25'), '2026-12-25');
  assert.strictEqual(day('December 25th'), '2026-12-25');
  assert.strictEqual(day('25 dec'), '2026-12-25');
  assert.strictEqual(day('dec 1'), '2027-12-01'); // gone by this year: the next one
  assert.strictEqual(day('Dec 1, 2026'), '2026-12-01'); // a year said is the year meant
  assert.strictEqual(day('12/25'), '2026-12-25');
  assert.strictEqual(day('1/5/27'), '2027-01-05');
  assert.strictEqual(day('2027-03-02'), '2027-03-02');
  assert.strictEqual(day('15'), '2026-12-15');
  assert.strictEqual(day('the 5th'), '2027-01-05');
  assert.strictEqual(day('feb 30'), null);
  assert.strictEqual(day('buy milk'), null);
  assert.strictEqual(day('friday dinner'), null); // the box is for dates: anything left over is not one
});

test('a month later keeps the day, or the last one the month has', () => {
  assert.strictEqual(dpParseDay('next month', new Date(2027, 0, 31), words), '2027-02-28');
});

test('a day and a time together, either way round', () => {
  assert.deepStrictEqual(dpParseOne('fri 3pm', NOW, words), { due: '2026-12-11', dueTime: '15:00' });
  assert.deepStrictEqual(dpParseOne('3pm fri', NOW, words), { due: '2026-12-11', dueTime: '15:00' });
  assert.deepStrictEqual(dpParseOne('dec 12 at 3', NOW, words), { due: '2026-12-12', dueTime: '15:00' });
  assert.deepStrictEqual(dpParseOne('tomorrow 9:30', NOW, words), { due: '2026-12-10', dueTime: '09:30' });
  assert.deepStrictEqual(dpParseOne('3:30pm', NOW, words), { dueTime: '15:30' });
  assert.deepStrictEqual(dpParseOne('dec 25', NOW, words), { due: '2026-12-25' }); // the 25 is the day, not a time
  assert.deepStrictEqual(dpParseOne('15', NOW, words), { due: '2026-12-15' });
});

test('a stretch of days or hours', () => {
  assert.deepStrictEqual(all('mon to wed'), { due: '2026-12-14', dueEnd: '2026-12-16' });
  assert.deepStrictEqual(all('fri to mon'), { due: '2026-12-11', dueEnd: '2026-12-14' }); // the Monday after that Friday
  assert.deepStrictEqual(all('dec 12 - dec 15'), { due: '2026-12-12', dueEnd: '2026-12-15' });
  assert.deepStrictEqual(all('dec 12-15'), { due: '2026-12-12', dueEnd: '2026-12-15' });
  assert.deepStrictEqual(all('dec 30 to jan 2'), { due: '2026-12-30', dueEnd: '2027-01-02' });
  assert.deepStrictEqual(all('fri 3pm to 5pm'), { due: '2026-12-11', dueTime: '15:00', dueEnd: '2026-12-11', dueEndTime: '17:00' });
  assert.deepStrictEqual(all('3pm-5'), { dueTime: '15:00', dueEndTime: '17:00' });
  assert.deepStrictEqual(all('10am-2'), { dueTime: '10:00', dueEndTime: '14:00' });
  assert.deepStrictEqual(all('fri 3pm to sat 11am'), { due: '2026-12-11', dueTime: '15:00', dueEnd: '2026-12-12', dueEndTime: '11:00' });
  assert.deepStrictEqual(all('12/25'), { due: '2026-12-25' });
  assert.deepStrictEqual(all('2026-12-25'), { due: '2026-12-25' });
  assert.strictEqual(all('fri to nowhere'), null);
  assert.strictEqual(all(''), null);
});

test('a date value is kept whole', () => {
  const n = (v) => dpNormalize(v, remindFit);
  assert.deepStrictEqual(n({ dueTime: '15:00', remind: 'm5', recur: 'week' }), { due: null, dueTime: null, dueEnd: null, dueEndTime: null, remind: null, recur: '' });
  // an end before the start: they swap
  assert.deepStrictEqual(n({ due: '2026-12-15', dueEnd: '2026-12-12' }), { due: '2026-12-12', dueTime: null, dueEnd: '2026-12-15', dueEndTime: null, remind: null, recur: '' });
  // an end on the same day with no time is no end at all
  assert.strictEqual(n({ due: '2026-12-12', dueEnd: '2026-12-12' }).dueEnd, null);
  // an end time needs a start time, and comes after it
  assert.strictEqual(n({ due: '2026-12-12', dueEndTime: '17:00' }).dueEndTime, null);
  assert.deepStrictEqual(n({ due: '2026-12-12', dueTime: '15:00', dueEndTime: '14:00' }), { due: '2026-12-12', dueTime: '15:00', dueEnd: '2026-12-12', dueEndTime: '16:00', remind: null, recur: '' });
  // several days at a time: the end gets the same time when none is said
  assert.strictEqual(n({ due: '2026-12-12', dueTime: '15:00', dueEnd: '2026-12-14' }).dueEndTime, '15:00');
  // the reminder follows the time being added or taken off
  assert.strictEqual(n({ due: '2026-12-12', remind: 'm30' }).remind, 'd0');
  assert.strictEqual(n({ due: '2026-12-12', dueTime: '15:00', remind: 'd1' }).remind, 'm1440');
  assert.strictEqual(n({ due: '2026-12-12', dueTime: '15:00', remind: 'm30' }).remind, 'm30');
});

test('typing in the box: a time alone keeps the day, a new day moves the whole stretch', () => {
  assert.deepStrictEqual(dpMerge({ due: '2026-12-12' }, { dueTime: '15:00' }, NOW), { due: '2026-12-12', dueTime: '15:00' });
  assert.strictEqual(dpMerge({}, { dueTime: '15:00' }, NOW).due, '2026-12-09'); // still ahead today
  assert.strictEqual(dpMerge({}, { dueTime: '09:00' }, NOW).due, '2026-12-10'); // gone by: tomorrow
  assert.deepStrictEqual(dpMerge({ due: '2026-12-12', dueEnd: '2026-12-14' }, { due: '2026-12-20' }, NOW), { due: '2026-12-20', dueEnd: '2026-12-22' });
  assert.deepStrictEqual(dpMerge({ due: '2026-12-12', dueTime: '09:00' }, { dueTime: '15:00', dueEndTime: '17:00' }, NOW), { due: '2026-12-12', dueTime: '15:00', dueEnd: '2026-12-12', dueEndTime: '17:00' });
});

test('what a button says', () => {
  assert.strictEqual(dpSummary({ due: '2026-12-10', dueTime: '15:00' }, NOW), 'Tomorrow 3:00pm');
  assert.strictEqual(dpSummary({ due: '2026-12-09', dueTime: '15:00', dueEnd: '2026-12-09', dueEndTime: '17:00' }, NOW), 'Today 3:00pm–5:00pm');
  assert.strictEqual(dpSummary({ due: '2026-12-12', dueEnd: '2026-12-14' }, NOW), 'Sat → Mon');
  assert.strictEqual(dpLabel('2026-12-08', NOW), 'Yesterday');
  assert.match(dpLabel('2027-03-02', NOW), /Mar 2, 2027/);
  assert.strictEqual(dpSummary({}, NOW), '');
});

test('the month is six weeks from a Sunday', () => {
  const g = dpMonthGrid(2026, 11);
  assert.strictEqual(g.length, 42);
  assert.strictEqual(g[0], '2026-11-29');
  assert.strictEqual(g[2], '2026-12-01');
  assert.strictEqual(g[41], '2027-01-09');
});

test('a stretch typed across midnight ends the next morning', () => {
  assert.deepStrictEqual(all('fri 11pm to 1am'), { due: '2026-12-11', dueTime: '23:00', dueEnd: '2026-12-12', dueEndTime: '01:00' });
  assert.deepStrictEqual(all('fri 11pm to 1'), { due: '2026-12-11', dueTime: '23:00', dueEnd: '2026-12-12', dueEndTime: '01:00' });
  assert.deepStrictEqual(all('fri 3pm to 5'), { due: '2026-12-11', dueTime: '15:00', dueEnd: '2026-12-11', dueEndTime: '17:00' });
  // with no day said, the end follows the day the start lands on
  const n = dpNormalize(dpMerge({}, all('11pm to 1am'), NOW), remindFit);
  assert.deepStrictEqual([n.due, n.dueTime, n.dueEnd, n.dueEndTime], ['2026-12-09', '23:00', '2026-12-10', '01:00']);
});

test('"11pm to 1am" ends the next day also on a task that already had an end the same day', () => {
  const was = { due: '2026-12-25', dueTime: '15:00', dueEnd: '2026-12-25', dueEndTime: '17:00' };
  const v = dpMerge(was, { dueTime: '23:00', dueEndTime: '01:00' }, new Date(2026, 11, 24, 9));
  assert.deepStrictEqual([v.due, v.dueTime, v.dueEnd, v.dueEndTime], ['2026-12-25', '23:00', '2026-12-26', '01:00']);
  assert.strictEqual(dpMerge(was, { dueTime: '16:00', dueEndTime: '18:00' }, new Date(2026, 11, 24, 9)).dueEnd, '2026-12-25');
});
