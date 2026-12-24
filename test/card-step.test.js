const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* renderer/js/card-step.js: the page globals it uses (state, taskWs, persist, voiceToast) are stubbed here */
function load(tasks, tombstones) {
  const ctx = { state: { tasks, tombstones: tombstones || [] }, taskWs: (t) => t.ws || 'personal', saved: 0, said: [], URL, hostOf: require('../renderer/js/util').hostOf };
  ctx.persist = () => { ctx.saved++; };
  ctx.voiceToast = (m) => { ctx.said.push(m); };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../renderer/js/card-step.js'), 'utf8') +
    '\nthis.api={cardStepWhat,cardStepSignIn,cardStepSite,cardStepId,cardStepTodo,cardStepSync,CARD_STEP_TOP};', ctx);
  return ctx;
}
const PIN_NOTE = 'Your cart is ready at checkout. Enter your EBT PIN and tap Place order. Open Walmart ↗ (the cart is also in the Walmart app on your phone).';

test('the notes the skills use for a card or PIN step are recognised, and ordinary notes are not', () => {
  const { api } = load([]);
  assert.strictEqual(api.cardStepWhat(PIN_NOTE), 'Enter your EBT PIN');
  assert.strictEqual(api.cardStepWhat('Ready at checkout — the site wants your card: tap Ticketmaster ↗, enter it and tap Pay.'), 'Enter your card');
  assert.strictEqual(api.cardStepWhat('Your order is ready at checkout. Target wants your card (or a code) confirmed: tap Target ↗, enter it and place the order.'), 'Enter your card');
  assert.strictEqual(api.cardStepWhat('Name and email filled — tap Fandango ↗ and pay $24.50.'), 'Enter your card and pay');
  assert.strictEqual(api.cardStepWhat('Add a card (or address) on Best Buy: tap ◉ Watch on this task, add it, then reply done.'), 'Add a card');
  assert.strictEqual(api.cardStepWhat('Checkout is ready. Type the security code for your saved Visa and place the order.'), 'Enter your card’s security code');
  assert.strictEqual(api.cardStepWhat('Enter your debit card PIN on the pop-up.'), 'Enter your PIN');
  // not his card step: an order waiting on a yes, a map pin, a rule it repeated, a plain answer
  assert.strictEqual(api.cardStepWhat('14 items, about $82.10, pickup Saturday 10 am, paid with the EBT card on file. Reply yes to place it.'), null);
  assert.strictEqual(api.cardStepWhat('Three theaters are showing it. Tap a pin to pick one.'), null);
  assert.strictEqual(api.cardStepWhat('Ordered: #2000123. It was paid with the card on file.'), null);
  assert.strictEqual(api.cardStepWhat(''), null);
});

test('the store comes from the note, or from the page it stopped on', () => {
  const { api } = load([]);
  assert.strictEqual(api.cardStepSite(PIN_NOTE, null), 'Walmart');
  assert.strictEqual(api.cardStepSite('Add a card on the store, then reply done.', 'https://www.bestbuy.com/checkout'), 'bestbuy.com');
  assert.strictEqual(api.cardStepSite('Enter your card.', null), '');
});

test('an Agent task stopped at the EBT PIN puts one to-do on his list, with no number in it', () => {
  const a = { id: 'a1', ws: 'agent', status: 'needs-you', title: 'Order   groceries', note: PIN_NOTE, page: 'https://www.walmart.com/checkout' };
  const ctx = load([a]);
  assert.strictEqual(ctx.api.cardStepSync(), true);
  const todo = ctx.state.tasks.find((t) => t.ws === 'personal');
  assert.strictEqual(todo.title, 'Enter your EBT PIN at Walmart to finish “Order groceries”');
  assert.ok(todo.notes.includes('https://www.walmart.com/checkout'));
  assert.strictEqual(todo.done, false);
  assert.strictEqual(ctx.saved, 1);
  assert.strictEqual(ctx.said.length, 1);
  // a second look (another sync, another device with the same answer) adds nothing
  assert.strictEqual(ctx.api.cardStepSync(), false);
  assert.strictEqual(ctx.state.tasks.length, 2);
});

test('checked off or deleted, it does not come back; a new stop gets a new one', () => {
  const a = { id: 'a1', ws: 'agent', status: 'needs-you', title: 'Order groceries', note: PIN_NOTE };
  const ctx = load([a]);
  ctx.api.cardStepSync();
  const todo = ctx.state.tasks[1];
  todo.done = true;
  assert.strictEqual(ctx.api.cardStepSync(), false);
  // deleted: its id is in the tombstones
  const gone = load([a], [{ id: todo.id, deletedAt: Date.now() }]);
  assert.strictEqual(gone.api.cardStepSync(), false);
  assert.strictEqual(gone.state.tasks.length, 1);
  // the Agent stops again later with a different note
  a.note = 'The order did not go through. Enter your EBT PIN again and tap Place order. Open Walmart ↗';
  assert.strictEqual(ctx.api.cardStepSync(), true);
  assert.strictEqual(ctx.state.tasks.filter((t) => t.ws === 'personal').length, 2);
});

test('when the Agent task moves on, its to-do is checked off; one whose task is not here is left alone', () => {
  const a = { id: 'a1', ws: 'agent', status: 'needs-you', title: 'Order groceries', note: PIN_NOTE };
  const orphan = { id: 'cardstep-zz-abc', ws: 'personal', title: 'Enter your card at Target', done: false };
  const ctx = load([a, orphan]);
  ctx.api.cardStepSync();
  const todo = ctx.state.tasks.find((t) => t.id.startsWith('cardstep-a1-'));
  a.status = 'queued'; // he replied
  assert.strictEqual(ctx.api.cardStepSync(), true);
  assert.strictEqual(todo.done, true);
  assert.ok(todo.doneAt);
  assert.strictEqual(orphan.done, false);
});

test('a parked or finished Agent task, or one on another list, makes no to-do', () => {
  const ctx = load([
    { id: 'p', ws: 'agent', status: 'needs-you', parked: true, note: PIN_NOTE },
    { id: 'd', ws: 'agent', status: 'done', note: PIN_NOTE },
    { id: 'x', ws: 'personal', status: 'needs-you', note: PIN_NOTE },
  ]);
  assert.strictEqual(ctx.api.cardStepSync(), false);
  assert.strictEqual(ctx.state.tasks.length, 3);
});

const SIGNIN_NOTE = 'Blackboard redirected me to the CSU sign-in. Open Claude\'s browser in Settings, log in to CSU Blackboard, then reply done. I can then check the syllabus and build your study schedule.';

test('a note asking him to sign in is recognised, with the site when it names one', () => {
  const { api } = load([]);
  assert.strictEqual(api.cardStepSignIn(SIGNIN_NOTE), 'CSU Blackboard');
  assert.strictEqual(api.cardStepSignIn('Handshake needs your school login. Sign in to Handshake in the browser and reply done.'), 'Handshake');
  assert.strictEqual(api.cardStepSignIn('You are signed out of Walmart, so I could not open the cart.'), 'Walmart');
  assert.strictEqual(api.cardStepSignIn('The page asks you to log in to continue.'), '');
  // not a sign-in for him
  assert.strictEqual(api.cardStepSignIn('I found the syllabus (no login needed). Which section are you in?'), null);
  assert.strictEqual(api.cardStepSignIn('You don\'t need to sign in for this one. Reply yes to send it.'), null);
  assert.strictEqual(api.cardStepSignIn('I signed in with the saved account and the cart is ready. Reply yes to place it.'), null);
  assert.strictEqual(api.cardStepSignIn(''), null);
});

test('an Agent task waiting on a sign-in puts a to-do at the top of his list, and checks it off after', () => {
  const a = { id: 'a1', ws: 'agent', status: 'needs-you', title: 'Study plan for ECN 201 final', note: SIGNIN_NOTE };
  const ctx = load([a]);
  assert.strictEqual(ctx.api.cardStepSync(), true);
  const todo = ctx.state.tasks.find((t) => t.ws === 'personal');
  assert.strictEqual(todo.title, 'Sign in to CSU Blackboard so the Agent can go on with “Study plan for ECN 201 final”');
  assert.strictEqual(todo.pin, ctx.api.CARD_STEP_TOP);
  assert.strictEqual(ctx.api.cardStepSync(), false);
  a.status = 'queued'; // he signed in and replied done
  assert.strictEqual(ctx.api.cardStepSync(), true);
  assert.strictEqual(todo.done, true);
});

test('a card or PIN step stays a card step, and the local model\'s own sign-in to-do is not doubled', () => {
  const ctx = load([
    { id: 'c', ws: 'agent', status: 'needs-you', title: 'Order groceries', note: 'Sign in was fine. ' + PIN_NOTE },
    { id: 'l', ws: 'agent', status: 'needs-you', lane: 'local', title: 'Ch 8 Quiz', note: 'Blackboard showed its login page.',
      stuck: { reason: 'The local model was signed out of Blackboard.', fix: 'Sign in to Blackboard in its browser, then reply “try again”. The sign-in to-do on your list checks itself off once it works.' } },
  ]);
  ctx.api.cardStepSync();
  const todos = ctx.state.tasks.filter((t) => t.ws === 'personal');
  assert.strictEqual(todos.length, 1);
  assert.ok(todos[0].title.startsWith('Enter your EBT PIN'));
  assert.strictEqual(todos[0].pin, undefined);
});
