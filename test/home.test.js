// The Home tab's guess at who a message is for (renderer/js/home.js homeWho) and the one-line answer on a card.
const test = require('node:test');
const assert = require('node:assert');
const { homeWho, homeGroceryOrder, homePlain, homeHuman, homeFollows, homeAnswer, homeAdopt, homeSwipeTo, HOME_CHAT_MS } = require('../renderer/js/home.js');

test('things only he can do stay on his list', () => {
  ['call the dentist tomorrow at 9', 'Pay rent every month on the 1st', 'study for the biology quiz', 'buy milk',
    'book dentist appointment', 'write lab report', 'check the mail', 'email mom', ''].forEach((s) => {
    assert.strictEqual(homeWho(s), 'me', s);
  });
});

test('looking up, comparing, drafting and ordering go to the Agent', () => {
  ['find 3 easy dinners for tonight', 'Compare prices for AirPods Pro', 'draft an email to my landlord', 'order paper towels',
    'look up museum hours for Sunday', 'write me a reply to this', 'book a flight to Denver next month', 'buy a tent on amazon',
    'what is on this weekend near me', 'is the library open on Sunday?', 'cheapest flight to Denver', 'track my package'].forEach((s) => {
    assert.strictEqual(homeWho(s), 'agent', s);
  });
});

test('asking for a grocery order goes to the Agent, whatever the verb', () => {
  ['buy groceries', 'groceries', 'grocery order', 'i need groceries', 'get groceries', 'make a grocery order',
    'place my grocery order', 'i want to order groceries', 'can you place a grocery order for me with ebt', 'can i get groceries',
    'do my grocery order', 'can you do groceries for me', 'do a walmart order', 'Romulus, order groceries'].forEach((s) => {
    assert.strictEqual(homeGroceryOrder(s), true, s);
    assert.strictEqual(homeWho(s), 'agent', s);
  });
});

test('a question about groceries, a change to the list, or his own to-do is not an order', () => {
  ['when is my next grocery order', 'what’s on my grocery list', 'did my grocery order go through?', 'how much was my last grocery order',
    'add eggs to groceries', 'put milk on the grocery list', 'we’re out of milk for the groceries', 'remind me to buy groceries',
    'I need to pick up groceries after work', 'show my grocery list', 'buy milk', 'order paper towels'].forEach((s) => {
    assert.strictEqual(homeGroceryOrder(s), false, s);
  });
  assert.strictEqual(homeWho('remind me to buy groceries'), 'me');
});

test('saying not to order groceries, or to cancel or return an order, starts no order', () => {
  ['do not order groceries this week', 'don’t place the grocery order yet', 'dont order groceries', 'cancel my grocery order',
    'skip the grocery order this week', 'return the walmart order', 'stop the instacart order',
    'please don’t get any groceries', 'about the grocery order, cancel it'].forEach((s) => {
    assert.strictEqual(homeGroceryOrder(s), false, s);
  });
  // a "don't" or "skip" about one thing in the order leaves it an order
  ['order my groceries, don’t forget eggs', 'order groceries but not the expensive milk', 'order groceries and skip the soda',
    'place my grocery order, no need to stop at aldi'].forEach((s) => {
    assert.strictEqual(homeGroceryOrder(s), true, s);
  });
});

test('polite lead-ins are ignored, and "remind me" is always his', () => {
  assert.strictEqual(homeWho('can you find a vegetarian lasagna recipe'), 'agent');
  assert.strictEqual(homeWho('Romulus, please order paper towels'), 'agent');
  assert.strictEqual(homeWho('can you call the dentist'), 'me');
  assert.strictEqual(homeWho('remind me to find my passport'), 'me');
  assert.strictEqual(homeWho('I need to order a cake for Saturday'), 'me');
});

test('homeHuman: stock openers and sign-offs come off, real words stay', () => {
  assert.strictEqual(homeHuman('Sure! Here’s what I found: the cheapest is $212 on Frontier. I hope this helps!'), 'The cheapest is $212 on Frontier.');
  assert.strictEqual(homeHuman('Certainly, it opens at 9.\n\nLet me know if you have any other questions.'), 'It opens at 9.');
  assert.strictEqual(homeHuman('It opens at 9. Feel free to ask if you need more. Is there anything else I can help with?'), 'It opens at 9.');
  // a question that needs his answer is not filler
  const ask = 'Ready to order 2 for $18. Let me know if you want me to place it.';
  assert.strictEqual(homeHuman(ask), ask);
  assert.strictEqual(homeHuman('Sure thing, done.'), 'Sure thing, done.');
  assert.strictEqual(homeHuman('I hope this helps!'), 'I hope this helps!'); // nothing else to show
  assert.strictEqual(homeHuman(null), '');
});

test('homePlain: no markdown marks, cut at a word', () => {
  assert.strictEqual(homePlain('**Cheapest** is [Frontier](https://example.com) at `$212`'), 'Cheapest is Frontier at $212');
  const long = homePlain('word '.repeat(100), 40);
  assert.ok(long.length <= 40 && /…$/.test(long));
  assert.strictEqual(homePlain(null), '');
});

test('homeFollows: the next message goes on with the Agent task the thread ends on', () => {
  const now = 1e12, entry = { said: 'find a tent', at: now - 60000, id: 'a' };
  const t = { id: 'a', ws: 'agent', status: 'needs-you', history: [{ who: 'claude', text: 'Three tents', at: now - 30000 }] };
  assert.strictEqual(homeFollows('which one is lightest', entry, t, now), true);
  assert.strictEqual(homeFollows('remind me to call the dentist', entry, t, now), false, 'a to-do of his own');
  assert.strictEqual(homeFollows('which one', Object.assign({ closed: true }, entry), t, now), false, 'New topic was pressed');
  assert.strictEqual(homeFollows('which one', entry, Object.assign({}, t, { done: true }), now), false, 'ticked off');
  assert.strictEqual(homeFollows('which one', entry, Object.assign({}, t, { ws: 'personal' }), now), false, 'his own task');
  assert.strictEqual(homeFollows('which one', entry, t, now + HOME_CHAT_MS), false, 'gone quiet');
  assert.strictEqual(homeFollows('which one', null, null, now), false);
});

test('homeFollows: the half hour counts from the Agent\'s last word, not notes from the app', () => {
  const now = 1e12, entry = { said: 'find a tent', at: now - 2 * HOME_CHAT_MS, id: 'a' };
  const t = { id: 'a', ws: 'agent', status: 'done', history: [{ who: 'claude', text: 'Here', at: now - 1000 }] };
  assert.strictEqual(homeFollows('and a sleeping bag', entry, t, now), true);
  t.history = [{ who: 'sys', text: 'Routed', at: now - 1000 }];
  assert.strictEqual(homeFollows('and a sleeping bag', entry, t, now), false);
});

test('homeAnswer: the first answer after the message; a first message falls back to the note', () => {
  const t = { id: 'a', ws: 'agent', status: 'needs-you', note: 'Second', history: [
    { who: 'claude', text: 'First', at: 100 }, { who: 'you', text: 'cheaper', at: 200 }, { who: 'claude', text: 'Second', at: 300 }] };
  assert.strictEqual(homeAnswer(t, { at: 50 }).text, 'First');
  assert.strictEqual(homeAnswer(t, { at: 200, reply: true }).text, 'Second');
  assert.strictEqual(homeAnswer(t, { at: 400, reply: true }), null, 'not answered yet');
  assert.strictEqual(homeAnswer(t, { at: 400 }).text, 'Second', 'a task he already had');
  assert.strictEqual(homeAnswer(Object.assign({}, t, { status: 'working' }), { at: 400 }), null);
  assert.strictEqual(homeAnswer({ id: 'b', ws: 'personal', note: 'x' }, { at: 1 }), null);
});

test('homeAdopt: a reply typed into a notification joins the thread, once', () => {
  const thread = [{ said: 'find a tent', at: 1000, id: 'a' }, { said: 'cheaper', at: 50000, id: 'a', reply: true }];
  const tasks = [{ id: 'a', ws: 'agent', title: 'find a tent', history: [
    { who: 'you', text: 'cheaper', at: 49990 }, { who: 'claude', text: 'This one', at: 60000 }, { who: 'you', text: 'yes, that one', at: 70000 }] }];
  const out = homeAdopt(thread, tasks, 500);
  assert.deepStrictEqual(out.map((e) => e.said), ['find a tent', 'cheaper', 'yes, that one']);
  assert.deepStrictEqual(out[2], { said: 'yes, that one', at: 70000, id: 'a', reply: true });
  assert.strictEqual(homeAdopt(out, tasks, 500), null, 'nothing new the second time');
});

test('homeAdopt: a task the thread never saw comes in with its card; old and other lists stay out', () => {
  const tasks = [{ id: 'b', ws: 'agent', title: 'order paper towels', history: [{ who: 'you', text: 'old one', at: 100 }, { who: 'sys', text: 'Routed', at: 900 }, { who: 'you', text: 'yes', at: 1000 }] },
    { id: 'c', ws: 'personal', title: 'mine', history: [{ who: 'you', text: 'x', at: 2000 }] }];
  const out = homeAdopt([], tasks, 500);
  assert.deepStrictEqual(out, [{ said: 'order paper towels', at: 999, id: 'b', from: 'task' }, { said: 'yes', at: 1000, id: 'b', reply: true }]);
  assert.strictEqual(homeAdopt([], tasks, 5000), null);
});

test('homeSwipeTo: left from the chat shows the lists, right comes back; scrolls and taps do nothing', () => {
  assert.strictEqual(homeSwipeTo(-120, 10, 'chat'), 'dash');
  assert.strictEqual(homeSwipeTo(120, -10, 'dash'), 'chat');
  assert.strictEqual(homeSwipeTo(120, 0, 'chat'), null);
  assert.strictEqual(homeSwipeTo(-120, 0, 'dash'), null);
  assert.strictEqual(homeSwipeTo(-30, 0, 'chat'), null);
  assert.strictEqual(homeSwipeTo(-100, 90, 'chat'), null);
});

test('homeReplyable: an Agent task that is not ticked off', () => {
  const { homeReplyable } = require('../renderer/js/home.js');
  assert.strictEqual(homeReplyable({ ws: 'agent', status: 'needs-you' }), true);
  assert.strictEqual(homeReplyable({ ws: 'agent', status: 'done' }), true);
  assert.strictEqual(homeReplyable({ ws: 'agent', done: true }), false);
  assert.strictEqual(homeReplyable({ ws: 'personal' }), false);
  assert.strictEqual(homeReplyable(null), false);
});

test('homeReplyPull: the message follows the finger to the right, stops, and replies once pulled far enough', () => {
  const { homeReplyPull, HOME_PULL_MAX } = require('../renderer/js/home.js');
  assert.deepStrictEqual(homeReplyPull(-40), { x: 0, go: false });
  assert.strictEqual(homeReplyPull(30).go, false);
  assert.strictEqual(homeReplyPull(70).go, true);
  assert.deepStrictEqual(homeReplyPull(400), { x: HOME_PULL_MAX, go: true });
});

test('homeLight: plain questions and small talk are answered in the chat, jobs and to-dos are not', () => {
  const { homeLight } = require('../renderer/js/home.js');
  ['thanks', 'ok', 'hi romulus', 'Thank you so much!', 'good morning'].forEach((s) => assert.strictEqual(homeLight(s), 'chat', s));
  ['how many ounces in a cup', 'what is the capital of France', 'explain compound interest', 'can you explain how a 401k works',
    'is a tomato a fruit?', 'how do i tie a tie'].forEach((s) => assert.strictEqual(homeLight(s), 'ask', s));
  ['what is the weather', 'what is the cheapest flight to Denver', 'find me a dentist', 'buy milk', 'call the dentist tomorrow at 9',
    'who won the game', 'remind me to say thanks', 'ok google it', 'compare prices for AirPods Pro', ''].forEach((s) => assert.strictEqual(homeLight(s), '', s));
});

test('homeSignIn: a sign-in to-do is one message from Romulus in the thread, once', () => {
  const { homeSignIn } = require('../renderer/js/home.js');
  const todo = { id: 'r1', title: 'Reconnect Gemini: its API key stopped working. Paste a new one in Settings → AI connections', ws: 'personal' };
  const out = homeSignIn([{ said: 'buy milk', at: 100, id: 'a' }], todo, 2000);
  assert.deepStrictEqual(out[1], { said: todo.title, at: 2000, id: 'r1', from: 'task', signin: true });
  assert.strictEqual(homeSignIn(out, todo, 3000), null, 'already said');
  assert.strictEqual(homeSignIn([], null, 1), null);
});

test('his own: the ask comes off the title, and "for work" files it under work', () => {
  const { homeMine } = require('../renderer/js/home.js');
  const cases = [
    ['add check missing ticket to my todos for work', 'check missing ticket', 'work'],
    ['add check missing ticket to my work list', 'check missing ticket', 'work'],
    ['put send the invoice on my to-do list', 'send the invoice', null],
    ['add call the bank to work', 'call the bank', 'work'],
    ['add file the report for work', 'file the report', 'work'],
    ['Romulus, add pick up dry cleaning to my list', 'pick up dry cleaning', null],
    ['remind me to call mom tomorrow', 'call mom tomorrow', null],
    ['buy shoes for work', 'buy shoes for work', null],
    ['add milk to the grocery list', 'add milk to the grocery list', null],
  ];
  for (const [said, title, ws] of cases) assert.deepStrictEqual(homeMine(said), { title, ws }, said);
});

test('plain arithmetic is worked out at once, with no AI', () => {
  const { homeMath } = require('../renderer/js/home.js');
  assert.strictEqual(homeMath('what is teh square root of 20'), 'The square root of 20 is about 4.4721.');
  assert.strictEqual(homeMath('square root of 144?'), 'The square root of 144 is 12.');
  assert.strictEqual(homeMath("what's 15% of 80"), '15% of 80 is 12.');
  assert.strictEqual(homeMath('12*7'), '12×7 is 84.');
  assert.strictEqual(homeMath('what is (2+3) x 4'), '(2+3) × 4 is 20.');
  assert.strictEqual(homeMath('what is 7 squared'), '7 squared is 49.');
  assert.strictEqual(homeMath('2 to the power of 10'), '2 to the power of 10 is 1,024.');
  assert.strictEqual(homeMath('how much is 100 divided by 8'), '100 / 8 is about 12.5.');
  assert.strictEqual(homeMath('1/3'), '1/3 is about 0.333333.');
  ['what is 5', 'buy 2 x 4 boards', 'call mom at 3-4', 'what is the capital of France', 'square root of -4', '5/0', 'what is 2+'].forEach((s) => {
    assert.strictEqual(homeMath(s), '', s);
  });
});
