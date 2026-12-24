// Home as one conversation Romulus also starts (renderer/js/home-flow.js).
const test = require('node:test');
const assert = require('node:assert');
const { homeRoute, homeQuiet, homeSignInLooks, homeNudges, homeBrief, homeBriefAdd, homeBriefDupe, HOME_ROUTE_MS, HOME_WAIT_MS } = require('../renderer/js/home-flow.js');

const now = new Date(2026, 11, 2, 15).getTime(); // his own clock: a UTC time is before 5 am in some zones, when no brief is written
const tent = () => ({ id: 'a', title: 'find a tent', ws: 'agent', status: 'done', history: [{ who: 'claude', text: 'Three tents', at: now - 60000 }] });
const thread = [{ said: 'find a tent', at: now - 120000, id: 'a' }];

test('homeRoute: a reply goes on the task the thread last talked about', () => {
  ['which one is lightest', 'the second one', 'make it under $200', 'yes', 'cheaper', 'what about REI'].forEach((s) => {
    assert.strictEqual((homeRoute(s, thread, [tent()], now) || {}).id, 'a', s);
  });
});

test('homeRoute: a new ask or a to-do of his own starts something new', () => {
  ['find 3 easy dinner recipes', 'compare prices for AirPods Pro', 'call mom tomorrow at 5', 'remind me to buy milk',
    'add eggs to my list', 'book a table for two on Friday'].forEach((s) => {
    assert.strictEqual(homeRoute(s, thread, [tent()], now), null, s);
  });
  assert.strictEqual((homeRoute('find a cheaper one', thread, [tent()], now) || {}).id, 'a', 'a new ask that points back is a reply');
});

test('homeRoute: no topics, but an old finished task does not take the next message', () => {
  const old = tent(); old.history[0].at = now - HOME_ROUTE_MS - 1;
  const oldThread = [{ said: 'find a tent', at: now - HOME_ROUTE_MS - 5000, id: 'a' }];
  assert.strictEqual(homeRoute('the second one', oldThread, [old], now), null);
  old.status = 'needs-you'; // still waiting on him: it takes the reply however old
  assert.strictEqual((homeRoute('the second one', oldThread, [old], now) || {}).id, 'a');
  assert.strictEqual(homeRoute('yes', thread.concat([{ at: now - 1000, from: 'romulus', brief: 'x', text: 'Morning.' }]), [tent()], now), null, 'the brief came after it');
  assert.strictEqual(homeRoute('yes', thread, [Object.assign(tent(), { done: true })], now), null, 'ticked off');
});

test('homeNudges: a finished task lost up the thread comes back at the bottom, once', () => {
  const t = tent(); t.history = [{ who: 'claude', text: 'Three tents', at: now - 1000 }];
  const busy = thread.concat([{ said: 'buy milk', at: now - 60000, id: 'm' }]);
  const out = homeNudges(busy, [t], 0, now);
  assert.ok(out);
  const last = out[out.length - 1];
  assert.deepStrictEqual([last.id, last.at, last.nudge, last.from], ['a', now - 1000, 'done', 'task']);
  assert.strictEqual(homeNudges(out, [t], 0, now), null, 'said already');
  assert.strictEqual(homeNudges(thread, [t], 0, now), null, 'the answer is at the bottom already');
  assert.strictEqual(homeNudges(busy, [t], now, now), null, 'from before this was first run');
});

test('homeNudges: a task from somewhere else that needs him comes in; one waiting a day is said once more', () => {
  const t = { id: 'b', title: 'renew the passport', ws: 'agent', status: 'needs-you', history: [{ who: 'claude', text: 'Reply yes to pay $130', at: now - HOME_WAIT_MS - 5000 }] };
  const out = homeNudges([{ said: 'hi', at: now - 60000, quick: true, text: 'Hey.' }], [t], 0, now); // he moved on after it asked
  const mine = out.filter((e) => e.id === 'b').map((e) => e.nudge);
  assert.deepStrictEqual(mine, ['needs', 'wait']);
  assert.strictEqual(homeNudges(out, [t], 0, now), null);
  assert.strictEqual(homeNudges([], [Object.assign({}, t, { parked: true, history: [{ who: 'claude', text: 'x', at: now - 2 * HOME_WAIT_MS }] })], 0, now)
    && null, null, 'set aside: no reminder');
});

test('homeBrief: what is due, late and waiting, from his lists', () => {
  const d = new Date(now); const today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const tasks = [{ id: 'a1', title: 'Pay rent', due: today }, { title: 'Return books', due: '2020-01-01' },
    { title: 'Order tent', ws: 'agent', status: 'needs-you', history: [] }, { title: 'Done one', done: true, due: today }];
  const b = homeBrief(tasks, now);
  assert.match(b, /^(?:Morning|Afternoon|Evening)\. 1 thing due today, 1 needs you\./);
  assert.match(b, /\*\*Due today\*\*\n- \[Pay rent\]\(task:a1\)/, 'one a line, a link to the task');
  assert.match(b, /\*\*Late\*\*\n- Return books/); assert.match(b, /\*\*Waiting on you\*\*\n- Order tent/);
  const old = [{ said: '', at: now - 1000, from: 'romulus', brief: today, text: 'old shape' }];
  const re = homeBriefAdd(old, tasks, now);
  assert.strictEqual(re.length, 1); assert.notStrictEqual(re[0].text, 'old shape', 'the old one-line brief is written again');
  assert.ok(!/Done one/.test(b));
  assert.strictEqual(homeBrief([], now), '');
  const th = homeBriefAdd([], tasks, now);
  assert.strictEqual(th.length, 1); assert.strictEqual(th[0].from, 'romulus');
  assert.strictEqual(homeBriefAdd(th, tasks, now + 60000), null, 'once a day');
  const evening = th.map((e) => Object.assign({}, e, { text: e.text.replace(/^\w+\./, 'Evening.') }));
  assert.strictEqual(homeBriefAdd(evening, tasks, now + 60000), null, 'written where it was evening: left as it is');
  const ticked = homeBriefAdd(th, tasks.map((t) => (t.id === 'a1' ? Object.assign({}, t, { done: true }) : t)), now + 60000);
  assert.strictEqual(ticked.length, 1); assert.strictEqual(ticked[0].at, th[0].at, 'the same message, in its place');
  assert.ok(!/Pay rent/.test(ticked[0].text) && /Return books/.test(ticked[0].text), 'a to-do ticked off since leaves today\'s brief');
  assert.match(homeBriefAdd(th, tasks.map((t) => Object.assign({}, t, { done: true })), now + 60000)[0].text, /Nothing left/);
  assert.ok(homeBriefDupe(th.concat([Object.assign({}, th[0], { at: th[0].at + 5 })]), th[0]), 'two devices: the older one goes');
});

test('homeQuiet: a background look at his orders stays out of the thread and the brief; a sign-in it hit goes on top', () => {
  const now = new Date(2026, 11, 2, 9).getTime();
  const look = { id: 'L', ws: 'agent', status: 'done', title: 'Check my DoorDash orders for the pantry', orderLook: 'doordash', history: [{ who: 'claude', text: 'DoorDash asked for a sign-in', at: now - 1000 }] };
  assert.ok(homeQuiet(look) && homeQuiet({ ...look, status: 'needs-you' }) && !homeQuiet({ ws: 'agent', status: 'done' }));
  const busy = [{ said: 'x', at: now - 5000, id: 'other' }, { said: 'y', at: now - 500, id: 'other' }];
  assert.strictEqual(homeNudges(busy, [look], 0, now), null);
  assert.ok(!/DoorDash/.test(homeBrief([look], now)));
  assert.strictEqual(homeNudges(busy, [{ ...look, status: 'needs-you' }], 0, now), null);
  assert.deepStrictEqual(homeSignInLooks([{ ...look, note: 'DoorDash asked for a sign-in, so I couldn’t check' }, { ...look, id: 'N', status: 'needs-you', note: 'Log in to DoorDash' },
    { ...look, id: 'S', note: 'Skipped for now.' }, { ...look, id: 'F', note: 'Found 2 orders' }, { ...look, id: 'D', done: true, note: 'sign in' }]).map((t) => t.id), ['L', 'N']);
});

test('homeBrief: a to-do over several days is late only after its last day', () => {
  const key = (n) => { const d = new Date(now); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const on = homeBrief([{ title: 'Pack for the trip', due: key(-1), dueEnd: key(2) }, { title: 'Pay rent', due: key(0) }], now);
  assert.ok(!/Late/.test(on) && !/Pack for the trip/.test(on), 'still on: not late');
  assert.match(homeBrief([{ title: 'Pack for the trip', due: key(-3), dueEnd: key(-1) }], now), /\*\*Late\*\*\n- Pack for the trip/);
});
