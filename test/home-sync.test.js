// The Home conversation joined between devices (renderer/js/home-sync.js).
const test = require('node:test');
const assert = require('node:assert');
const { homeSyncMerge, homeSyncStamp, homeSyncRead } = require('../renderer/js/home-sync.js');

const T = Date.UTC(2026, 10, 30, 12);
const said = (text, at, more) => Object.assign({ said: text, at }, more || {});

test('what was sent from each device is all there, oldest first', () => {
  const phone = [said('buy milk', T, { id: 'a' }), said('call the dentist', T + 60000, { id: 'c' })];
  const shared = [said('find a recipe', T + 30000, { id: 'b' })];
  const r = homeSyncMerge(phone, shared);
  assert.deepStrictEqual(r.list.map((e) => e.said), ['buy milk', 'find a recipe', 'call the dentist']);
  assert.deepStrictEqual(r.send, r.list);
  assert.strictEqual(r.changedLocal, true);
  assert.strictEqual(r.changedRemote, true);
  // the other device takes the result and nothing moves again
  const again = homeSyncMerge(r.list, r.send);
  assert.strictEqual(again.changedLocal, false);
  assert.strictEqual(again.changedRemote, false);
});

test('an empty device takes the shared thread and puts nothing up', () => {
  const shared = [said('buy milk', T, { id: 'a' })];
  const r = homeSyncMerge([], shared);
  assert.deepStrictEqual(r.list, shared);
  assert.strictEqual(r.changedLocal, true);
  assert.strictEqual(r.changedRemote, false);
});

test('a message changed later wins, whichever side it was changed on; a tie goes to the shared one', () => {
  const mine = [said('find a recipe', T, { id: 'b', closed: true, mod: T + 5000 })];
  const up = homeSyncMerge(mine, [said('find a recipe', T, { id: 'b' })]);
  assert.strictEqual(up.send[0].closed, true);
  assert.strictEqual(up.changedLocal, false);
  assert.strictEqual(up.changedRemote, true);
  const down = homeSyncMerge([said('find a recipe', T, { id: 'b' })], mine);
  assert.strictEqual(down.list[0].closed, true);
  assert.strictEqual(down.changedLocal, true);
  assert.strictEqual(down.changedRemote, false);
  const tie = homeSyncMerge([said('x', T, { id: 'b', react: { me: 'up' }, mod: T + 9 })], [said('x', T, { id: 'b', mod: T + 9 })]);
  assert.strictEqual(tie.list[0].react, undefined);
});

test('saving marks only the messages that changed, and never moves a mark back', () => {
  const was = [said('a', T, { id: 'a' }), said('b', T + 1, { id: 'b', mod: T + 90000 })];
  const next = [said('a', T, { id: 'a', closed: true }), said('b', T + 1, { id: 'b', mod: T + 90000 }), said('c', T + 2)];
  const out = homeSyncStamp(was, next, T + 5000);
  assert.strictEqual(out[0].mod, T + 5000);
  assert.strictEqual(out[1], next[1]);
  assert.strictEqual(out[2].mod, undefined); // new: its own time is its mark
  // this device's clock is behind the one that changed it last
  const behind = homeSyncStamp(was, [was[0], said('b', T + 1, { id: 'b', mod: T + 90000, closed: true })], T + 5000);
  assert.strictEqual(behind[1].mod, T + 90001);
});

test('a quick question waiting on its answer stays here; with the answer it goes', () => {
  const waiting = [said('what is due today', T, { quick: true })];
  const r = homeSyncMerge(waiting, []);
  assert.deepStrictEqual(r.list, waiting);
  assert.deepStrictEqual(r.send, []);
  assert.strictEqual(r.changedLocal, false);
  assert.strictEqual(r.changedRemote, false);
  const done = homeSyncMerge([said('what is due today', T, { quick: true, text: 'Nothing.', ansAt: T + 900, mod: T + 900 })], []);
  assert.strictEqual(done.send.length, 1);
  assert.strictEqual(done.changedRemote, true);
});

test('a waiting quick question does not push the oldest message out of the shared thread', () => {
  const full = []; for (let i = 0; i < 40; i++) full.push(said('m' + i, T + i * 1000, { id: 'i' + i }));
  const r = homeSyncMerge(full.concat([said('what is next', T + 50000, { quick: true })]), full);
  assert.strictEqual(r.list.length, 40);
  assert.strictEqual(r.list[0].said, 'm1');
  assert.strictEqual(r.send[0].said, 'm0');
  assert.strictEqual(r.changedRemote, false);
});

test('only the newest 40 are kept', () => {
  const a = [], b = [];
  for (let i = 0; i < 30; i++) { a.push(said('a' + i, T + i * 2000, { id: 'a' + i })); b.push(said('b' + i, T + i * 2000 + 1000, { id: 'b' + i })); }
  const r = homeSyncMerge(a, b);
  assert.strictEqual(r.list.length, 40);
  assert.strictEqual(r.list[39].said, 'b29');
  assert.strictEqual(r.list[0].said, 'a10');
});

test('a reply that came here twice (from the other device, and off the task history) is one message', () => {
  const sent = said('the cheaper one', T, { id: 'a', reply: true });         // as the phone sent it
  const adopted = said('the cheaper one', T + 4, { id: 'a', reply: true });  // as the computer read it off the task
  const r = homeSyncMerge([adopted], [sent]);
  assert.deepStrictEqual(r.list, [sent]);
  assert.strictEqual(r.changedRemote, false);
  // both devices land on the same one whichever way round it arrives
  assert.deepStrictEqual(homeSyncMerge([sent], [adopted]).list, [sent]);
  // the same words much later are a new message
  assert.strictEqual(homeSyncMerge([said('yes', T + 60000, { id: 'a', reply: true })], [said('yes', T, { id: 'a', reply: true })]).list.length, 2);
});

test('a card made from the task history gives way to the message that made the task', () => {
  const first = said('find a cheap flight to Denver', T, { id: 'a' });
  const card = said('Find a cheap flight to Denver', T + 59999, { id: 'a', from: 'task' });
  const reply = said('in March', T + 60000, { id: 'a', reply: true });
  const r = homeSyncMerge([card, reply], [first]);
  assert.deepStrictEqual(r.list, [first, reply]);
  // with no first message anywhere, the card stays
  assert.deepStrictEqual(homeSyncMerge([card, reply], []).list, [card, reply]);
});

test('what the record holds is read safely', () => {
  assert.deepStrictEqual(homeSyncRead(undefined), []);
  assert.deepStrictEqual(homeSyncRead({ v: 'not json' }), []);
  assert.deepStrictEqual(homeSyncRead({ v: '{"a":1}' }), []);
  assert.deepStrictEqual(homeSyncRead({ v: JSON.stringify([said('x', T)]) }), [said('x', T)]);
  // things that are not messages are left out of the thread
  assert.deepStrictEqual(homeSyncMerge([], [null, 'x', { said: 'no time' }, { at: T }, said('ok', T)]).list, [said('ok', T)]);
});

test('a question asked of a computer travels before it has its answer, and the answer comes back', () => {
  const asked = said('what is due today', T, { quick: true, ask: T });
  const up = homeSyncMerge([asked], []);
  assert.deepStrictEqual(up.send, [asked]);
  // the computer's answer is the later change: it wins on the phone
  const answered = Object.assign({}, asked, { text: 'An essay, at 11:59 PM.', ansAt: T + 4000, mod: T + 4000 });
  assert.deepStrictEqual(homeSyncMerge([asked], [answered]).list, [answered]);
  // one the computer passed on (a job for the Agent) travels too, so the phone stops waiting
  const passed = Object.assign({}, asked, { pass: 1, mod: T + 4000 });
  assert.deepStrictEqual(homeSyncMerge([passed], [asked]).send, [passed]);
});

test('Romulus bringing a task back ("still waiting on you") is kept, so Home does not add it again on every draw', () => {
  const made = said('do X', T, { id: 'a' }), other = said('other', T + 1000, { id: 'b' });
  const nudge = said('do X', T + 5000, { id: 'a', from: 'task', nudge: 'wait' });
  const history = said('do X', T + 6000, { id: 'a', from: 'task' });
  const r = homeSyncMerge([made, other, nudge, history], []);
  assert.ok(r.list.includes(nudge));
  assert.ok(!r.list.includes(history)); // a card made from the task's history still goes when the first message is here
});
