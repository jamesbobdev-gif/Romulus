// Home's quick answers: what the AI is handed (agent/home-ask.js) and which messages get one (renderer/js/home.js homeQuick).
const test = require('node:test');
const assert = require('node:assert');
const homeAsk = require('../agent/home-ask');
const { homeQuick, homeQuickFollows, homeQuickTalk, homeQuickTasks, HOME_CHAT_MS } = require('../renderer/js/home.js');

const NOW = new Date(2026, 10, 30, 15, 48); // Monday, Nov 30, 3:48 PM
const at = (d, h, m) => new Date(2026, 10, d, h, m || 0).toISOString();

test('questions about his own day get a quick answer', () => {
  ['what is next for my agenda today', 'what is my agenda for tommorow', 'whats due this week', 'am i free friday afternoon',
    'do I have class tomorrow', 'Romulus, what do I have tonight', 'when is my next meeting',
    'what is my to dos for teh week and place that i travel to indecember', 'where am I traveling in December', 'what am i doing in december', 'what are my to dos',
    'hmm when is my next class', 'um, what is due today', 'ok so what is on my agenda', 'romulus hmm when is my next class'].forEach((s) => assert.strictEqual(homeQuick(s), true, s));
});

test('look-ups, his own to-dos and jobs for the Agent do not', () => {
  ['what is on this weekend near me', 'is the library open on Sunday?', 'find 3 easy dinners for tonight', 'remind me to call mom tomorrow',
    'what is the cheapest flight to Denver', 'order paper towels today', 'call the dentist tomorrow at 9', ''].forEach((s) => assert.strictEqual(homeQuick(s), false, s));
});

test('the next message goes on with a quick chat, until it goes quiet or turns into a job', () => {
  const e = { said: 'what is my agenda today', at: 1000, quick: true, text: 'A lab at 2.', ansAt: 2000 };
  assert.strictEqual(homeQuickFollows('and the day after?', e, 3000), true);
  assert.strictEqual(homeQuickFollows('what about Wednesday', e, 3000), true);
  assert.strictEqual(homeQuickFollows('find me a tutor', e, 3000), false);
  assert.strictEqual(homeQuickFollows('buy milk', e, 3000), false);
  assert.strictEqual(homeQuickFollows('remind me to pack', e, 3000), false);
  assert.strictEqual(homeQuickFollows('and the day after?', e, 2000 + HOME_CHAT_MS + 1), false);
  assert.strictEqual(homeQuickFollows('and the day after?', Object.assign({}, e, { closed: true }), 3000), false);
  assert.strictEqual(homeQuickFollows('and the day after?', Object.assign({}, e, { failed: true }), 3000), false);
  assert.strictEqual(homeQuickFollows('and the day after?', { said: 'x', at: 1000, id: 't1' }, 3000), false);
});

test('homeQuickTalk: reads back past a task, which comes as its title and what came of it', () => {
  const tasks = [{ id: 't1', ws: 'agent', title: 'Find a plumber', status: 'needs-you', history: [{ who: 'claude', text: 'Two plumbers are free Friday.', at: 50 }] },
    { id: 't2', ws: 'personal', title: 'Call mom' }, { id: 't3', ws: 'agent', lane: 'local', title: 'Sort notes', note: 'Sorted.', done: true }];
  const thread = [{ said: 'a', quick: true, text: 'A' }, { said: 'find a plumber', id: 't1', at: 10 }, { said: '', from: 'romulus', text: 'Morning' },
    { said: 'b', quick: true, text: 'B' }, { said: 'oops', quick: true, text: 'Failed', failed: true }];
  assert.deepStrictEqual(homeQuickTalk(thread, tasks), [{ q: 'a', a: 'A' },
    { q: 'find a plumber', a: 'Made it a task: "Find a plumber" (waiting on you). Two plumbers are free Friday.' }, { q: 'b', a: 'B' }]);
  assert.deepStrictEqual(homeQuickTalk([{ said: 'call mom', id: 't2' }, { said: 'sort my notes', id: 't3' }], tasks),
    [{ q: 'call mom', a: 'Added it to your list: "Call mom".' }, { q: 'sort my notes', a: 'Made it a task: "Sort notes" (done). Sorted.', home: 1 }]);
  assert.deepStrictEqual(homeQuickTalk([{ said: 'gone', id: 'tx' }, { said: 'c', quick: true, text: 'C' }], tasks), [{ q: 'c', a: 'C' }]);
  assert.strictEqual(homeQuickTalk(thread.concat([{ said: 'x', quick: true, text: 'X' }, { said: 'y', quick: true, text: 'Y' }]), tasks).length, 4);
  assert.deepStrictEqual(homeQuickTalk(thread.concat({ said: 'd', quick: true, text: 'D', closed: true }), tasks), []);
});

test('homeQuickTasks: open tasks and today\'s ticked ones, without the family list or suggestions', () => {
  const day = new Date(2026, 10, 30).getTime();
  const out = homeQuickTasks([
    { id: 'a', title: 'Essay', ws: 'school', due: '2026-11-30', dueTime: '23:59', history: [{ who: 'you', text: 'x' }] },
    { id: 'b', title: 'Old', done: true, doneAt: day - 5 },
    { id: 'c', title: 'Ticked', done: true, doneAt: day + 5 },
    { id: 'd', title: 'Milk', ws: 'family' },
    { id: 'e', title: 'Maybe', ws: 'agent', status: 'suggested' },
    { id: 'f', title: 'Look up', ws: 'agent', status: 'needs-you', note: '**Which** one?' },
  ], day);
  assert.deepStrictEqual(out.map((t) => t.id), ['a', 'c', 'f']);
  assert.deepStrictEqual(out[0], { id: 'a', title: 'Essay', ws: 'school', due: '2026-11-30', dueTime: '23:59' });
  assert.strictEqual(out[2].note, 'Which one?');
});

test('the prompt writes times out in his own clock and marks what is over or going on', () => {
  const text = homeAsk.prompt({ question: 'what is next for my agenda today', now: NOW, timeZone: 'America/Denver',
    events: [{ start: at(30, 9), end: at(30, 10), title: 'Physics lecture' }, { start: at(30, 14), end: at(30, 16, 15), title: 'Stata lab', where: 'Room 12' },
      { start: at(31 - 30, 0), end: at(1, 0), title: 'not this month' }, { start: new Date(2026, 11, 1, 10).toISOString(), end: new Date(2026, 11, 1, 11).toISOString(), title: 'Advising' },
      { start: new Date(2026, 10, 30).toISOString(), end: new Date(2026, 11, 1).toISOString(), title: 'Re-verify student status' }],
    tasks: [{ title: 'WGS 1510 Assignment Eleven', ws: 'agent', status: 'needs-you', due: '2026-11-30', dueTime: '23:59', note: 'Could not reach the mini PC.' },
      { title: 'Buy stamps', ws: 'personal', due: '2026-12-01' }, { title: 'Poster idea', ws: 'personal', created: new Date(2026, 10, 29, 12).getTime() },
      { title: 'Laundry', done: true }] });
  assert.match(text, /It is Monday, Nov 30, 2026, 3:48 PM \(America\/Denver\)\./);
  assert.match(text, /Monday, Nov 30 \(today\):/);
  assert.match(text, /- 9:00 AM to 10:00 AM: Physics lecture \[over\]/);
  assert.match(text, /- 2:00 PM to 4:15 PM: Stata lab \[going on now\] \(at Room 12\)/);
  assert.match(text, /- all day: Re-verify student status/);
  assert.match(text, /Tuesday, Dec 1:\n- 10:00 AM to 11:00 AM: Advising\n/);
  assert.match(text, /- WGS 1510 Assignment Eleven \| due Monday, Nov 30 at 11:59 PM \(today\) \| given to the Agent: needs him \| the Agent says: Could not reach the mini PC\./);
  assert.match(text, /- Buy stamps \| due Tuesday, Dec 1 \(tomorrow\)/);
  assert.match(text, /- Poster idea \| no date \| added yesterday/);
  assert.match(text, /## Ticked off today\n- Laundry/);
  assert.ok(text.indexOf('WGS 1510') < text.indexOf('Buy stamps') && text.indexOf('Buy stamps') < text.indexOf('Poster idea'), 'soonest first');
  assert.match(text, /## His question\nwhat is next for my agenda today$/);
});

test('no calendar connected is said, and the chat so far goes along', () => {
  const text = homeAsk.prompt({ question: 'and tomorrow?', now: NOW, tasks: [], events: null, history: [{ q: 'what is today', a: 'A lab.' }], held: 2 });
  assert.match(text, /No calendar is connected/);
  assert.match(text, /He asked: what is today\nYou answered: A lab\./);
  assert.match(text, /2 private tasks are not shown/);
});

test('private tasks are held back before anything is sent', () => {
  const r = homeAsk.sendable([{ id: 1, title: 'Essay' }, { id: 2, title: 'Doctor results' }, { id: 3, title: 'Bills', financeSeen: true }, null],
    (t) => !/doctor/i.test(t.title));
  assert.deepStrictEqual(r.tasks.map((t) => t.id), [1]);
  assert.strictEqual(r.held, 2);
});

test('the answer TASK hands the question to the Agent', () => {
  assert.deepStrictEqual(homeAsk.answer('TASK'), { task: true });
  assert.deepStrictEqual(homeAsk.answer(' **task.** '), { task: true });
  assert.deepStrictEqual(homeAsk.answer(''), { task: true });
  assert.deepStrictEqual(homeAsk.answer('Your lab ends at 4:15.'), { text: 'Your lab ends at 4:15.' });
});

test('the calendar reaches as far as the question does', () => {
  assert.strictEqual(homeAsk.daysAhead('what is next today', NOW), 7);
  assert.strictEqual(homeAsk.daysAhead('what is my to dos for teh week and place that i travel to indecember', NOW), 31);
  assert.strictEqual(homeAsk.daysAhead('am i free next week', NOW), 14);
  assert.strictEqual(homeAsk.daysAhead('what do I have next month', NOW), 31);
  assert.strictEqual(homeAsk.daysAhead('what is on in january', NOW), 62);
  assert.strictEqual(homeAsk.daysAhead('may I skip class', NOW), 7);
  assert.strictEqual(homeAsk.daysAhead(['and after that?', 'what is on in december'], NOW), 31);
  assert.strictEqual(homeAsk.daysAhead('what did I do in october', NOW), 92);
  const text = homeAsk.prompt({ question: 'trips in december', now: NOW, tasks: [], events: [], ahead: 31 });
  assert.match(text, /## His calendar \(yesterday through Thursday, Dec 31\)\nNothing on it in those days\./);
});

test('overdue and far dates read plainly', () => {
  assert.strictEqual(homeAsk.dueWords('2026-11-27', '', NOW), 'Friday, Nov 27 (3 days ago, overdue)');
  assert.strictEqual(homeAsk.dueWords('2026-12-04', '09:05', NOW), 'Friday, Dec 4 at 9:05 AM (in 4 days)');
  assert.strictEqual(homeAsk.dueWords('', '', NOW), '');
});

test('for Romulus cloud the lists ride as a task\'s notes: short rules, no question, and never past what the server keeps', () => {
  const few = homeAsk.notes({ question: 'what is due today', now: NOW, tasks: [{ title: 'Essay', due: '2026-11-30' }], events: [] });
  assert.match(few, /^This is a quick question about my own day\./);
  assert.match(few, /- Essay \| due Monday, Nov 30 \(today\)/);
  assert.doesNotMatch(few, /## His question|You are Romulus/);
  const many = [];
  for (let i = 0; i < 300; i++) many.push({ title: 'Task number ' + i + ' with a fairly long name to fill the page', due: '2026-12-' + String(1 + (i % 28)).padStart(2, '0') });
  many.push({ title: 'Due first', due: '2026-11-30' });
  const long = homeAsk.notes({ question: 'x', now: NOW, tasks: many, events: [] });
  assert.ok(long.length <= homeAsk.NOTES_MAX, String(long.length));
  assert.match(long, /- Due first \|/); // the soonest stay; the latest are the ones left off
});

test('the quick door on Romulus cloud takes longer notes, so fewer tasks are left off', () => {
  const many = [];
  for (let i = 0; i < 120; i++) many.push({ title: 'Task number ' + i + ' with a fairly long name to fill the page', due: '2026-12-' + String(1 + (i % 28)).padStart(2, '0') });
  const short = homeAsk.notes({ question: 'x', now: NOW, tasks: many, events: [] });
  const long = homeAsk.notes({ question: 'x', now: NOW, tasks: many, events: [] }, homeAsk.NOTES_QUICK);
  assert.ok(short.length <= homeAsk.NOTES_MAX && long.length <= homeAsk.NOTES_QUICK);
  assert.ok((long.match(/^- Task number/gm) || []).length > (short.match(/^- Task number/gm) || []).length);
  assert.strictEqual((long.match(/^- Task number/gm) || []).length, 120);
});

test('a plain question carries none of his lists', () => {
  const text = homeAsk.prompt({ question: 'how many ounces in a cup', now: NOW, plain: true, tasks: [{ title: 'Call the dentist', ws: 'personal' }],
    events: [{ start: at(30, 9), end: at(30, 10), title: 'Lab' }], history: [{ q: 'thanks', a: 'Anytime.' }] });
  assert.ok(text.startsWith(homeAsk.PLAIN));
  assert.match(text, /## His message\nhow many ounces in a cup$/);
  assert.match(text, /He asked: thanks/);
  assert.doesNotMatch(text, /dentist|Lab|calendar\n/);
  assert.doesNotMatch(homeAsk.notes({ question: 'x', now: NOW, plain: true, tasks: [{ title: 'Call the dentist' }] }), /dentist|TASK/);
});
