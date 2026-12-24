// Home: answer it now, give it to the Agent, or ask him (renderer/js/home-sense.js).
const test = require('node:test');
const assert = require('node:assert');
const { homeSense, homeSenseKey, homeSenseLearned, homeSenseKeep, homeSenseClock } = require('../renderer/js/home-sense.js');

const now = new Date(2026, 11, 2, 15, 4).getTime();
const pick = (s) => homeSense(s, now).pick;
const all = (list, want) => list.forEach((s) => assert.strictEqual(pick(s), want, s));

test('answered at once: things anyone could ask and the AI knows', () => {
  all(['explain compound interest', 'how many ounces in a cup', 'how do I boil an egg', 'what does ubiquitous mean',
    'why is the sky blue', 'who was Abraham Lincoln', 'translate good morning to Spanish', 'write a poem for my mom',
    'give me 5 dinner ideas', 'suggest some names for a cat', 'tell me a joke', 'who won the world cup in 1998',
    'can you explain how vaccines work', 'help me understand recursion', 'is a tomato a fruit?'], 'answer');
});

test('small talk', () => { all(['thanks', 'hey romulus', 'ok cool', 'good morning'], 'chat'); });

test('the Agent: done for him, or it changes, or it is on the web', () => {
  all(['cheapest flight to Denver', 'what is the weather tomorrow', 'find a plumber near me', 'recommend a laptop under $800',
    'look up the hours for Costco', 'compare prices for AirPods Pro', 'reply to my landlord’s email',
    'summarize https://example.com/article', 'let me know when the PS5 is back', 'research the best credit cards',
    'where can I buy a cheap couch', 'find flights to Miami'], 'agent');
});

test('asked: it could go either way', () => {
  all(['find a good pancake recipe', 'recommend a book like Dune', 'write an email to my landlord about the heater',
    'who won the game last night', 'plan a trip to Japan', 'what is the latest iPhone', 'summarize the French revolution',
    'what should I make for dinner today', 'what’s the best laptop for school'], 'unsure');
});

test('something to be done, or not a question: never answered here, left to homeWho', () => {
  all(['book a table for two on Friday', 'order more paper towels', 'track my package', 'check my email',
    'text mom happy birthday', 'pay rent every month on the 1st', 'call mom tomorrow at 5', 'remind me to buy milk', 'pay rent on the 1st', ''], '');
});

test('a long pasted text is answered, not looked up', () => {
  const text = 'summarize this: ' + 'The meeting covered the budget, the new hires, and the move to the new office. '.repeat(4);
  assert.strictEqual(pick(text), 'answer');
});

test('homeSenseKey: the kind of message', () => {
  assert.strictEqual(homeSenseKey('find a good pancake recipe'), 'find:pancake');
  assert.strictEqual(homeSenseKey('find me 3 easy recipes'), 'find me:recipe');
  assert.strictEqual(homeSenseKey('look up the best books'), 'look up:book');
  assert.strictEqual(homeSenseKey('write an email to my landlord'), 'write:email');
  assert.strictEqual(homeSense('recommend a book like Dune', now).key, 'recommend:book');
});

test('what he picked is kept, and only the newest 200 kinds', () => {
  let m = homeSenseKeep({}, 'find:pancake', 'answer');
  assert.strictEqual(homeSenseLearned(m, 'find:pancake'), 'answer');
  assert.strictEqual(homeSenseLearned(m, 'find:tent'), '');
  m = homeSenseKeep(m, 'find:pancake', 'agent');
  assert.strictEqual(homeSenseLearned(m, 'find:pancake'), 'agent');
  assert.deepStrictEqual(homeSenseKeep(m, '', 'answer'), m);
  for (let i = 0; i < 250; i++) m = homeSenseKeep(m, 'k:' + i, 'answer');
  assert.strictEqual(Object.keys(m).length, 200);
  assert.strictEqual(homeSenseLearned(m, 'k:249'), 'answer');
  assert.strictEqual(homeSenseLearned(m, 'k:0'), '');
});

test('homeSenseClock: the date and time with no AI', () => {
  assert.match(homeSenseClock('what is the date today?', now), /Wednesday, December 2, 2026/);
  assert.match(homeSenseClock('what day is it', now), /Wednesday/);
  assert.match(homeSenseClock('what time is it', now), /3:04/);
  assert.strictEqual(homeSenseClock('what is the date of the next eclipse', now), '');
  assert.strictEqual(homeSenseClock('what time is my meeting', now), '');
});
