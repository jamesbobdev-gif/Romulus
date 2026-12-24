// Home's instant calendar answers and the Calendar tab's quick add (renderer/js/cal-answer.js), and the grid's
// layout and join links (renderer/js/cal-data.js).
const test = require('node:test');
const assert = require('node:assert');
const { calAnswer, calAMissing, calAQuestion, calASpanOf, calATimeOf, calAFree, calWords, calANorm } = require('../renderer/js/cal-answer.js');
const { calDLayout, calDJoin, calDFromPhone, calDColor } = require('../renderer/js/cal-data.js');

const NOW = new Date(2026, 11, 2, 10, 30); // Wednesday, Dec 2, 10:30 AM
const at = (d, h, m) => new Date(2026, 11, d, h, m || 0).toISOString();
const EVENTS = [
  { title: 'Standup', start: at(2, 9), end: at(2, 9, 30) },
  { title: 'Design review', start: at(2, 10), end: at(2, 11), where: 'Room 4' },
  { title: 'CS 101 Lecture', start: at(3, 13), end: at(3, 14, 15) },
  { title: 'Dentist appointment', start: at(4, 15), end: at(4, 16) },
  { title: 'Soccer practice', start: at(5, 9), end: at(5, 11) },
  { title: 'Holiday', allDay: true, start: '2026-12-03', end: '2026-12-04' }
];
const TASKS = [{ id: '1', title: 'Essay', due: '2026-12-03', dueTime: '23:59' }, { id: 'cal-x', title: 'Pulled', due: '2026-12-03' }];
const ask = (q) => calAnswer(q, EVENTS, TASKS, NOW);

test('the time is found past another number', () => {
  assert.deepStrictEqual(calATimeOf('Dinner for 4 at 7pm'), { h: 19, m: 0 });
  assert.deepStrictEqual(calATimeOf('90 min call with Bob at 3pm'), { h: 15, m: 0 });
  assert.deepStrictEqual(calATimeOf('am I free for 2 hours at 3 today'), { h: 15, m: 0 });
  assert.strictEqual(calATimeOf('2 meetings and 3 calls'), null);
  const w = calWords('Review 2 drafts at 3pm', NOW);
  assert.deepStrictEqual([w.title, w.time], ['Review 2 drafts', { h: 15, m: 0 }]);
});

test('an answer says which calendar could not be read', () => {
  assert.strictEqual(calAMissing([]), '');
  assert.match(calAMissing(['work@example.com: Sign in again']), /couldn’t read work@example\.com just now/);
  assert.match(calAMissing(['a: x', 'b: y']), /2 of your calendars/);
});

test('what is next, and what is on now', () => {
  assert.match(ask('whats next'), /in \*\*Design review\*\* now, until 11 AM\. Next is \*\*CS 101 Lecture\*\* tomorrow at 1 PM/);
  assert.match(ask('when is my next class?'), /Next is \*\*CS 101 Lecture\*\* tomorrow, 1 – 2:15 PM/);
  assert.match(ask('when is my next dentist appointment'), /\*\*Dentist appointment\*\* Friday/);
});

test('a day: events still to come, all-day ones, and tasks due', () => {
  const today = ask('what is on my calendar today?');
  assert.match(today, /^Today: 1 thing still to come, 1 hour booked\./);
  assert.doesNotMatch(today, /Standup/);
  const tom = ask('what do I have tomorrow');
  assert.match(tom, /\*\*Holiday\*\* all day/);
  assert.match(tom, /\*\*CS 101 Lecture\*\* 1 – 2:15 PM/);
  assert.match(tom, /Due tomorrow:\n1\. \*\*Essay\*\* due 11:59 PM/);
  assert.doesNotMatch(tom, /Pulled/); // a calendar event that came in as a to-do is the event, not a task
  assert.match(ask('what does my week look like?'), /\*\*Friday\*\*\n- Dentist appointment 3 – 4 PM/);
  assert.match(ask('anything this weekend?'), /Soccer practice 9 – 11 AM/);
});

test('am I free at a time, and when am I free', () => {
  assert.strictEqual(ask('am I free at 3 on friday?'), 'No. You have **Dentist appointment** 3 – 4 PM.');
  assert.match(ask('am i free at 5pm tomorrow'), /^Yes, you’re free at 5 PM tomorrow\./);
  assert.match(ask('am i free at 12:30 tomorrow'), /free at 12:30 PM tomorrow, until \*\*CS 101 Lecture\*\* at 1 PM/);
  assert.match(ask('when am I free today'), /1\. 11 AM – 10 PM \(11 hours\)/);
  assert.match(ask('when am i free tomorrow'), /8 AM – 1 PM \(5 hours\)\n2\. 2:15 – 10 PM/);
});

test('finding one by name, the start of a day, counting', () => {
  assert.strictEqual(ask('when is my dentist appointment'), 'Friday, 3 – 4 PM: **Dentist appointment**.');
  assert.strictEqual(ask('when is soccer?'), 'Saturday, 9 – 11 AM: **Soccer practice**.');
  assert.strictEqual(ask('what time do i start tomorrow'), 'Tomorrow starts with **CS 101 Lecture** at 1 PM.');
  assert.match(ask('how many meetings this week'), /^4 meetings this week, 4h 30m in all\./);
});

test('what is not a plain calendar look-up is left to the AI', () => {
  ['what should I do today', 'whats due tomorrow', 'can you move my dentist appointment', 'what\'s on the menu friday', 'when is the game',
    'buy milk', 'remind me at 3 to call mom', 'why is my calendar empty', 'what is the weather tomorrow'].forEach((q) => assert.strictEqual(ask(q), null, q));
  assert.strictEqual(calAQuestion('buy milk'), false);
  assert.strictEqual(calAQuestion('what is next'), true);
  assert.strictEqual(calAnswer('whats next', null, [], NOW), null, 'no calendar connected');
  // a span the events held don't reach
  assert.strictEqual(calAnswer('what do I have next month', EVENTS, [], NOW, () => false), null);
});

test('days and times in words', () => {
  const k = (s) => { const r = calASpanOf(s, NOW); return r && [r.from.getMonth() + 1 + '/' + r.from.getDate(), r.to.getMonth() + 1 + '/' + r.to.getDate(), r.label]; };
  assert.deepStrictEqual(k('tomorrow'), ['12/3', '12/4', 'tomorrow']);
  assert.deepStrictEqual(k('on friday'), ['12/4', '12/5', 'Friday']);
  assert.deepStrictEqual(k('next wednesday'), ['12/9', '12/10', 'Wednesday, Dec 9']);
  assert.deepStrictEqual(k('this weekend'), ['12/5', '12/7', 'this weekend']);
  assert.deepStrictEqual(k('next week'), ['12/7', '12/14', 'next week']);
  assert.deepStrictEqual(k('dec 25'), ['12/25', '12/26', 'Friday, Dec 25']);
  assert.deepStrictEqual(k('1/5'), ['1/5', '1/6', 'Tuesday, Jan 5']);
  assert.strictEqual(k('what is up'), null);
  assert.deepStrictEqual(calATimeOf('at 3'), { h: 15, m: 0 });
  assert.deepStrictEqual(calATimeOf('3:30 am'), { h: 3, m: 30 });
  assert.deepStrictEqual(calATimeOf('at 9'), { h: 9, m: 0 });
  assert.deepStrictEqual(calATimeOf('noon'), { h: 12, m: 0 });
  assert.strictEqual(calATimeOf('2 meetings'), null);
  assert.strictEqual(calATimeOf('dec 25'), null);
});

test('quick add reads the day, time and length out of the title', () => {
  const a = calWords('Lunch with Sam tomorrow 1pm for 90 min', NOW);
  assert.deepStrictEqual([a.title, a.date.getDate(), a.time, a.minutes], ['Lunch with Sam', 3, { h: 13, m: 0 }, 90]);
  const b = calWords('Gym 6-7:30pm friday', NOW);
  assert.deepStrictEqual([b.title, b.date.getDate(), b.time, b.minutes], ['Gym', 4, { h: 18, m: 0 }, 90]);
  const c = calWords('Call mom', NOW, new Date(2026, 11, 9));
  assert.deepStrictEqual([c.title, c.date.getDate(), c.time], ['Call mom', 9, null]);
});

test('free stretches skip what is booked and what is past', () => {
  const ev = calANorm(EVENTS), from = new Date(2026, 11, 3), to = new Date(2026, 11, 4);
  const f = calAFree(ev, from, to, NOW).map((x) => [x[0].getHours() + ':' + x[0].getMinutes(), x[1].getHours() + ':' + x[1].getMinutes()]);
  assert.deepStrictEqual(f, [['8:0', '13:0'], ['14:15', '22:0']]);
});

test('overlapping events sit side by side; ones after them get the full width again', () => {
  const d = (h, m) => new Date(2026, 11, 2, h, m || 0);
  const out = calDLayout([{ id: 'a', s: d(9), e: d(10) }, { id: 'b', s: d(9, 30), e: d(11) }, { id: 'c', s: d(10), e: d(10, 30) }, { id: 'z', s: d(12), e: d(13) }]);
  const by = {}; out.forEach((x) => { by[x.id] = [x.col, x.cols]; });
  assert.deepStrictEqual(by, { a: [0, 2], b: [1, 2], c: [0, 2], z: [0, 1] });
});

test('join links, phone events and colours', () => {
  assert.strictEqual(calDJoin({ link: 'https://meet.google.com/abc-defg-hij' }), 'https://meet.google.com/abc-defg-hij');
  assert.strictEqual(calDJoin({ notes: 'Join: https://us02web.zoom.us/j/123456?pwd=x. Thanks' }), 'https://us02web.zoom.us/j/123456?pwd=x.');
  assert.strictEqual(calDJoin({ where: 'Room 4', notes: 'see https://example.com' }), '');
  assert.strictEqual(calDJoin({ link: 'javascript:alert(1)' }), '');
  const p = calDFromPhone([{ start: new Date(2026, 11, 3).toISOString(), end: new Date(2026, 11, 4).toISOString(), title: 'Off' }, { start: at(3, 9), end: at(3, 10), title: 'Gym' }]);
  assert.deepStrictEqual([p[0].allDay, p[0].start, p[0].end, p[1].allDay], [true, '2026-12-03', '2026-12-04', false]);
  assert.strictEqual(calDColor({ color: '#123456' }, 0), '#123456');
  assert.strictEqual(calDColor({ color: 'red' }, 1), '#C0392B');
});

test('an event read for the Calendar tab: all-day ends, invitations, what can be changed', () => {
  const { viewEvent } = require('../agent/calendars.js');
  const g = { provider: 'google' }, ms = { provider: 'microsoft' }, dav = { provider: 'caldav' };
  const a = viewEvent('a|primary', { canWrite: true }, g, { id: 'e1', title: ' Off  day ', allDay: true, start: '2026-12-03', end: null });
  assert.deepStrictEqual([a.title, a.start, a.end, a.canEdit], ['Off day', '2026-12-03', '2026-12-04', true]);
  const b = viewEvent('a|x', { canWrite: true }, ms, { id: 'e2', title: '', start: new Date(Date.UTC(2026, 11, 3, 15)), end: new Date(Date.UTC(2026, 11, 3, 16)), invite: { from: 'x@y.com', answer: 'needsAction' } });
  assert.deepStrictEqual([b.title, b.start, b.canEdit], ['(no title)', '2026-12-03T15:00:00.000Z', false]);
  assert.strictEqual(viewEvent('d|c', { canWrite: true }, dav, { id: 'e3', title: 'T', start: new Date(), end: new Date() }).canEdit, false);
  assert.strictEqual(viewEvent('a|c', { canWrite: false }, g, { id: 'e4', title: 'T', start: new Date(), end: new Date() }).canEdit, false);
});

test('the day after tomorrow is two days on, in a question and in quick add', () => {
  assert.strictEqual(calASpanOf('what is on the day after tomorrow', NOW).from.getDate(), 4);
  assert.strictEqual(calASpanOf('what is on tomorrow', NOW).from.getDate(), 3);
  const w = calWords('Lunch the day after tomorrow 1pm', NOW);
  assert.deepStrictEqual([w.title, w.date.getDate(), w.time.h], ['Lunch', 4, 13]);
});

test('"how many" about something that is not on the calendar is left for the AI', () => {
  assert.strictEqual(ask('How many steps did I average this week?'), null);
  assert.strictEqual(ask('how many hours did I sleep this week?'), null);
  assert.match(ask('how many events this week'), /^\d+ events this week/);
  assert.match(ask('how many meetings on sunday'), /^None\./);
  assert.match(ask('how many soccer practices this week'), /^1 practice this week/);
});
