// The command bar (renderer/js/command-bar.js): what matches what is typed, and which row comes first.
const test = require('node:test');
const assert = require('node:assert');
const { cmdScore, cmdResults, cmdTitle, cmdShort } = require('../renderer/js/command-bar.js');

const commands = [
  { label: 'Go to Home', hint: 'Tab' },
  { label: 'Go to Kitchen', hint: 'Tab' },
  { label: 'Settings', hint: 'Open', words: 'preferences options' },
  { label: 'AI connections', hint: 'Settings', words: 'claude chatgpt gemini key model' },
];
const tasks = [
  { id: 't1', title: 'Call the dentist', done: false, ws: 'personal' },
  { id: 't2', title: '#legion Find flights to Denver', done: false, ws: 'agent' },
  { id: 't3', title: 'Call the bank', done: true, ws: 'personal' },
];
const notes = [{ id: 'n1', text: 'Gift ideas for Sam' }];
const ctx = (more) => Object.assign({ commands, tasks, notes, agent: true, notesOn: true, who: 'me' }, more);

test('a closer match scores higher, and no match is 0', () => {
  assert.ok(cmdScore('settings', 'Settings') > cmdScore('set', 'Settings'));
  assert.ok(cmdScore('set', 'Settings') > cmdScore('dentist', 'Call the dentist'));
  assert.ok(cmdScore('dentist', 'Call the dentist') > cmdScore('entis', 'Call the dentist'));
  assert.ok(cmdScore('ai conn', 'AI connections') > 0);
  assert.strictEqual(cmdScore('zebra', 'Call the dentist'), 0);
  assert.strictEqual(cmdScore('', 'Settings'), 0);
});

test('nothing typed lists every command and no tasks', () => {
  const rows = cmdResults('', ctx());
  assert.deepStrictEqual(rows.map((r) => r.label), commands.map((c) => c.label));
  assert.ok(rows.every((r) => r.kind === 'cmd'));
});

test('a tab is found by its name, without "Go to"', () => {
  const rows = cmdResults('kit', ctx());
  assert.deepStrictEqual([rows[0].kind, rows[0].label], ['cmd', 'Go to Kitchen']);
});

test('a setting is found by other words for it, and opens before a new task is offered', () => {
  const rows = cmdResults('chatgpt', ctx());
  assert.strictEqual(rows[0].label, 'AI connections');
  assert.ok(rows.some((r) => r.kind === 'add'));
});

test('a task he has comes before making it again; a done one comes after an open one', () => {
  const rows = cmdResults('call', ctx());
  assert.deepStrictEqual(rows.slice(0, 2).map((r) => r.id), ['t1', 't3']);
  assert.strictEqual(rows[1].hint, 'Task, done');
  assert.strictEqual(rows[2].kind, 'add');
});

test('an Agent task shows without its #legion tag', () => {
  const r = cmdResults('flights', ctx())[0];
  assert.deepStrictEqual([r.kind, r.label, r.hint], ['task', 'Find flights to Denver', 'Agent task']);
  assert.strictEqual(cmdTitle({ title: 'Deep dive #research' }), 'Deep dive');
});

test('something new: his own first, or the Agent first when the words are the Agent\'s', () => {
  assert.deepStrictEqual(cmdResults('water the plants', ctx()).map((r) => r.kind), ['add', 'ask', 'keep']);
  assert.deepStrictEqual(cmdResults('compare phone plans', ctx({ who: 'agent' })).map((r) => r.kind), ['ask', 'add', 'keep']);
  const ask = cmdResults('compare phone plans', ctx({ who: 'agent' }))[0];
  assert.strictEqual(ask.text, 'compare phone plans');
});

test('no AI connected: nothing is offered to the Agent; Notes switched off: no note row and no notes searched', () => {
  assert.deepStrictEqual(cmdResults('compare phone plans', ctx({ agent: false, who: 'agent' })).map((r) => r.kind), ['add', 'keep']);
  assert.deepStrictEqual(cmdResults('gift', ctx({ notesOn: false, notes: [] })).map((r) => r.kind), ['add', 'ask']);
});

test('a note is found by its words', () => {
  const rows = cmdResults('gift', ctx());
  assert.deepStrictEqual([rows[0].kind, rows[0].id], ['note', 'n1']);
});

test('a weak match sits under the new-task rows', () => {
  const rows = cmdResults('entis', ctx());
  assert.strictEqual(rows[0].kind, 'add');
  assert.ok(rows.some((r) => r.id === 't1'));
});

test('long text is cut at a word in the row, and kept whole for the task', () => {
  const long = 'find me the cheapest flight from Denver to Boston the week after finals';
  const r = cmdResults(long, ctx({ who: 'agent' }))[0];
  assert.ok(r.label.length < long.length + 20 && r.label.includes('…'));
  assert.strictEqual(r.text, long);
  assert.strictEqual(cmdShort('a b', 10), 'a b');
});
