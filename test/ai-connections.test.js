const test = require('node:test');
const assert = require('node:assert');
const { runOrder, homeCloud, outOfUsage, couldntDo } = require('../agent/ai-connections');

const order = ['claude', 'gemini', 'openrouter'];
const ready = () => true;

test('a web run asks his whole order, in order', () => {
  assert.deepStrictEqual(runOrder({ order, ready }), ['claude', 'gemini', 'openrouter']);
});

test('an inbox run asks his whole order too, not Claude only', () => {
  assert.deepStrictEqual(runOrder({ order, mailRun: true, ready }), ['claude', 'gemini', 'openrouter']);
  assert.deepStrictEqual(runOrder({ order: ['gemini'], mailRun: true, ready }), ['gemini']);
});

test('a pinned task asks its AI first, then the rest of his order', () => {
  assert.deepStrictEqual(runOrder({ order, pinned: 'gemini', ready }), ['gemini', 'claude', 'openrouter']);
  // pinned to one that's switched off in the order: still first
  assert.deepStrictEqual(runOrder({ order, pinned: 'openai', ready }), ['openai', 'claude', 'gemini', 'openrouter']);
});

test('a pinned AI that isn’t set up is skipped, the others still try', () => {
  assert.deepStrictEqual(runOrder({ order, pinned: 'openai', ready: (id) => id !== 'openai' }), ['claude', 'gemini', 'openrouter']);
  assert.deepStrictEqual(runOrder({ order: [], pinned: 'openai', ready: () => false }), []);
});

test('his yes to an order stays on the AI that asked: any AI may place it', () => {
  const mine = ['gemini', 'openai', 'nvidia', 'claude'];
  assert.deepStrictEqual(runOrder({ order: mine, pinned: 'nvidia', ready }), ['nvidia', 'gemini', 'openai', 'claude']);
  assert.deepStrictEqual(runOrder({ order: mine, pinned: 'openai', ready: (id) => id !== 'claude' }), ['openai', 'gemini', 'nvidia', 'claude']);
});

test('a task stays on the AI that answered it last', () => {
  assert.strictEqual(homeCloud({ history: [] }), null);
  assert.strictEqual(homeCloud({ history: [{ who: 'claude', text: 'x' }] }), 'claude');
  assert.strictEqual(homeCloud({ history: [{ who: 'claude', text: 'x' }, { who: 'claude', via: 'gemini', text: 'y' }] }), 'gemini');
  assert.strictEqual(homeCloud({ history: [{ who: 'claude', via: 'openrouter', text: 'y' }] }), 'openrouter');
  assert.strictEqual(homeCloud({ history: [{ who: 'claude', lane: 'local', text: 'y' }] }), null);
});

test('Save Claude for last: Claude having answered doesn’t keep a task on Claude, his pick does', () => {
  assert.strictEqual(homeCloud({ history: [{ who: 'claude', text: 'x' }] }, true), null);
  assert.strictEqual(homeCloud({ history: [{ who: 'claude', via: 'gemini', text: 'y' }] }, true), 'gemini');
  assert.strictEqual(homeCloud({ cloud: 'claude', history: [{ who: 'claude', text: 'x' }] }, true), 'claude');
});

test('Save Claude for last: a task the others gave up on stays with Claude, who took it over', () => {
  const took = 'Your cart has 26 items.\n\n(ChatGPT couldn’t do this, so Claude took over.)';
  assert.strictEqual(homeCloud({ history: [{ who: 'claude', text: took }] }, true), 'claude');
  assert.strictEqual(homeCloud({ history: [{ who: 'claude', text: took }, { who: 'you', text: 'done, and update the cart' }] }, true), 'claude');
  // "Also tried" is the last AI's own couldn't-do answer, and a plain mention isn't a takeover
  assert.strictEqual(homeCloud({ history: [{ who: 'claude', text: 'No luck.\n\n(Also tried: ChatGPT, Gemini.)' }] }, true), null);
  assert.strictEqual(homeCloud({ history: [{ who: 'claude', text: 'ChatGPT couldn’t do this, so Claude took over. Here it is.' }] }, true), null);
  // his pick on the pill still wins
  assert.strictEqual(homeCloud({ cloud: 'openai', history: [{ who: 'claude', text: took }] }, true), 'openai');
});

test('a cart he asked to change that came back unchanged goes to the next AI', () => {
  const cart = [{ name: 'Bananas', price: '$0.97' }];
  const reply = 'done, and update the cart, without: Gala Apples, 3 lb; Limes, 1 lb (11 items, about $40.49)';
  const same = 'Your reply names 15 items to remove. I couldn\'t sync those changes: Instacart still shows the original 26-item cart at $92.56.';
  assert.strictEqual(couldntDo({ status: 'needs-you', note: same, cart }, reply), true);
  assert.strictEqual(couldntDo({ status: 'needs-you', note: 'I wasn’t able to remove the items, so the cart is as it was.', cart }, 'yes, place it without: Limes, 1 lb (10 items, about $38.00)'), true);
  assert.strictEqual(couldntDo({ status: 'needs-you', note: 'The cart still has all 26 items.', cart }, 'done, and update the cart, swap: A → B'), true);
  // the cart was changed: an item it couldn't find is a normal cart answer
  assert.strictEqual(couldntDo({ status: 'needs-you', note: 'Took out the 2 items. I couldn’t find pink salmon, so I left it out. Reply yes to place this order.', cart }, reply), false);
  // he didn't ask for a cart change, or no reply at all: a cart is an answer, as before
  assert.strictEqual(couldntDo({ status: 'needs-you', note: same, cart }, 'done, keep the cart as it is (26 items)'), false);
  assert.strictEqual(couldntDo({ status: 'needs-you', note: same, cart }), false);
  // asking him something is never a couldn't
  assert.strictEqual(couldntDo({ status: 'needs-you', note: same, cart, ask: [{ q: 'Which?' }] }, reply), false);
});

test('his pick on the pill beats whoever answered last, Claude included', () => {
  assert.strictEqual(homeCloud({ cloud: 'openai', history: [{ who: 'claude', via: 'gemini' }] }), 'openai');
  assert.strictEqual(homeCloud({ cloud: 'claude', history: [{ who: 'claude', via: 'gemini' }] }), 'claude');
});

test('only running out of usage moves a task on', () => {
  assert.strictEqual(outOfUsage({ limit: true }), true);
  assert.strictEqual(outOfUsage({ resetAt: 123 }), true);
  assert.strictEqual(outOfUsage({ auth: true }), false);
  assert.strictEqual(outOfUsage({ why: 'no usable answer' }), false);
});

test('an answer that couldn’t do the task goes to the next AI', () => {
  assert.strictEqual(couldntDo({ status: 'needs-you', note: 'I couldn’t verify any nearby showtimes for Tuesday.' }), true);
  assert.strictEqual(couldntDo({ status: 'needs-you', note: 'Nothing on Fandango.', cant: 'no showtimes listed' }), true);
  assert.strictEqual(couldntDo({ status: 'needs-you', note: "I can't open a browser here." }), true);
  assert.strictEqual(couldntDo({ status: 'needs-you', note: 'Searching for shampoos under $25 needs browser access to Amazon — handing over to Claude.' }), true);
  assert.strictEqual(couldntDo({ status: 'needs-you', note: 'Passing this on to Claude.' }), true);
});

test('"added to your notes" with no note sent is a couldn’t, also when it said done', () => {
  const said = 'Added the Investment X-Ray heuristic to your notes under company valuation.';
  assert.strictEqual(couldntDo({ status: 'done', note: said }), true);
  assert.strictEqual(couldntDo({ status: 'done', note: said, notes: null }), true);
  assert.strictEqual(couldntDo({ status: 'done', note: 'I’ve saved it in your notes.', notes: [] }), true);
  assert.strictEqual(couldntDo({ status: 'done', note: said, notes: { under: 'company valuation', title: 'Investment X-Ray', text: 'a' } }), false);
  assert.strictEqual(couldntDo({ status: 'done', note: said, notes: [{ title: 'Investment X-Ray' }] }), false);
  assert.strictEqual(couldntDo({ status: 'done', note: 'Found it. Want it added to a note?' }), false);
  assert.strictEqual(couldntDo({ status: 'done', note: 'Your notes say the multiple is 4x.' }), false);
});

test('asking him, offering picks, or done is not "couldn’t"', () => {
  assert.strictEqual(couldntDo({ status: 'done', note: 'I couldn’t find a cheaper one, so I kept this.' }), false);
  assert.strictEqual(couldntDo({ status: 'needs-you', note: 'Ready to buy — reply yes.' }), false);
  assert.strictEqual(couldntDo({ status: 'needs-you', note: 'I couldn’t find the 32 oz, here are others', options: [{ url: 'https://x' }] }), false);
  assert.strictEqual(couldntDo({ status: 'needs-you', note: 'Which theater?', ask: [{ q: 'Which?' }], cant: 'x' }), false);
  assert.strictEqual(couldntDo({ status: 'needs-you', note: 'Pick a time', showtimes: { days: [] } }), false);
});

test('cloud room: the pool is only low when every connected AI is', () => {
  const { cloudRoom } = require('../agent/ai-connections');
  const snap = { claude: { pct: 0.95, week: 0.2 }, gemini: { pct: 0.5 }, groq: { pct: 0.97 }, openrouter: { pct: null } };
  assert.deepStrictEqual(cloudRoom(['claude', 'gemini'], snap), { left: 0.5, tight: false, out: false, best: 'gemini' });
  const tight = cloudRoom(['claude', 'groq'], snap);
  assert.strictEqual(tight.tight, true); assert.strictEqual(tight.out, false); assert.strictEqual(tight.best, 'claude');
  assert.strictEqual(cloudRoom(['claude', 'openrouter'], snap).tight, false); // no limit to measure counts as plenty
  assert.strictEqual(cloudRoom(['claude'], { claude: { pct: 0.2, week: 0.1 } }, true).out, true); // Claude held for its limit
  assert.strictEqual(cloudRoom([], snap).tight, false);
});
