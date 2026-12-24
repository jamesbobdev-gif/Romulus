const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* renderer/js/agent-results.js against a fake desktop bridge: the page globals it uses are stubbed here */
function load(tasks) {
  const cb = {};
  const on = (name) => (f) => { cb[name] = f; };
  const ctx = {
    window: { desktop: { onAgentResults: on('results'), onAgentWorking: on('working'), onAgentLive: on('live'), onAgentWaiting: on('waiting') } },
    state: { tasks }, liveText: {}, livePlan: {}, liveHeard: {}, fillPlan() {}, taskWs: (t) => t.ws,
    agentSay(t, who, text, extra) { t.history = t.history || []; t.history.push(Object.assign({ who, text, at: Date.now() }, extra || {})); },
    keepLastOrder(t, note) { t.kept = note; },
    touch() {}, appendPrefs() {}, setInterval() {}, setTimeout() {}, document: { querySelector: () => null },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../renderer/js/cart-keep.js'), 'utf8'), ctx); // loads before it in index.html
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../renderer/js/agent-results.js'), 'utf8'), ctx);
  return { cb, ctx };
}

test('what it wants to remember waits in the conversation for his Keep; nothing is saved by itself', () => {
  const t = { id: 'p', ws: 'agent', status: 'working', history: [] };
  const { cb, ctx } = load([t]);
  let appended = 0; ctx.appendPrefs = () => { appended++; };
  cb.results([{ id: 'p', status: 'done', note: 'Done.', pref: ['Shopping|Prefers 2% milk', 'Shopping|Walmart, not Instacart'] }]);
  const ask = t.history.find((h) => Array.isArray(h.prefs));
  assert.deepStrictEqual(ask.prefs, ['Shopping|Prefers 2% milk', 'Shopping|Walmart, not Instacart']);
  assert.strictEqual(ask.who, 'sys');
  assert.strictEqual(appended, 0);
  // an inbox run's answer leaves nothing to remember (agent/runner.js blanks pref), and an empty one asks nothing
  const t2 = { id: 'q', ws: 'agent', status: 'working', history: [] };
  const r2 = load([t2]);
  r2.cb.results([{ id: 'q', status: 'done', note: 'Done.', pref: null }]);
  assert.ok(!t2.history.some((h) => Array.isArray(h.prefs)));
});

test('a reply sent while the mini PC works: its answer is kept, and the reply goes next', () => {
  const t = { id: 'a', ws: 'agent', lane: 'local', status: 'queued', reply: 'you answer', history: [] };
  const { cb, ctx } = load([t]);
  cb.working({ ids: ['a'], lane: 'local' });
  assert.strictEqual(t.status, 'working');
  t.history.push({ who: 'you', text: 'yes', at: t.runFrom + 1 }); // what the reply box does mid-run now: status stays working
  ctx.liveText.a = 'Opening the quiz…';
  cb.results([{ id: 'a', lane: 'local', status: 'needs-you', note: 'Answered 10 questions. Reply yes to submit.', thoughts: 'Opening the quiz…\nAnswering Q1…' }]);
  const ans = t.history.find((h) => h.who === 'claude');
  assert.strictEqual(ans.text, 'Answered 10 questions. Reply yes to submit.');
  assert.strictEqual(ans.thoughts, 'Opening the quiz…\nAnswering Q1…');
  assert.strictEqual(t.status, 'queued');
  assert.strictEqual(t.reply, 'yes');
});

test('a device without the fix put it back in the queue mid-run: the answer still counts', () => {
  const t = { id: 'b', ws: 'agent', lane: 'local', status: 'queued', history: [] };
  const { cb } = load([t]);
  cb.working({ ids: ['b'], lane: 'local' });
  t.status = 'queued'; t.reply = 'submit'; // the old reply box
  cb.results([{ id: 'b', lane: 'local', status: 'needs-you', note: 'Ready.' }]);
  assert.ok(t.history.some((h) => h.who === 'claude' && h.text === 'Ready.'));
  assert.strictEqual(t.status, 'queued');
  assert.strictEqual(t.reply, 'submit');
});

test('no reply mid-run: the answer stands as usual, with what it did kept', () => {
  const t = { id: 'c', ws: 'agent', lane: 'local', status: 'queued', history: [] };
  const { cb, ctx } = load([t]);
  cb.working({ ids: ['c'], lane: 'local' });
  ctx.liveText.c = 'Searching…';
  cb.results([{ id: 'c', lane: 'local', status: 'done', note: 'Done.' }]);
  assert.strictEqual(t.status, 'done');
  assert.strictEqual(t.reply, null);
  assert.strictEqual(t.history.find((h) => h.who === 'claude').thoughts, 'Searching…');
});

test('an answer from the other lane is still ignored', () => {
  const t = { id: 'd', ws: 'agent', lane: 'claude', status: 'working', history: [] };
  const { cb } = load([t]);
  cb.results([{ id: 'd', lane: 'local', status: 'done', note: 'x' }]);
  assert.strictEqual(t.status, 'working');
});

test('switched to another AI mid-run (runFrom cleared): a late answer from the old one is ignored', () => {
  const t = { id: 'e', ws: 'agent', lane: 'claude', status: 'queued', history: [] };
  const { cb } = load([t]);
  cb.working(['e']);
  t.status = 'queued'; t.cloud = 'gemini'; delete t.runFrom; // what setLane does
  cb.results([{ id: 'e', status: 'done', note: 'late Claude answer' }]);
  assert.strictEqual(t.history.some((h) => h.who === 'claude'), false);
});

test('the pill is set by itself: to the AI being asked, then to whoever answered', () => {
  const t = { id: 'f', ws: 'agent', status: 'queued', history: [] };
  const { cb } = load([t]);
  cb.working({ ids: ['f'], lane: 'claude', reasons: { f: 'auto' } });
  assert.strictEqual(t.lane, 'claude');
  cb.working({ ids: ['f'], lane: 'claude', cloud: 'gemini' }); // the runner asking Gemini first
  assert.strictEqual(t.cloud, 'gemini');
  cb.working({ ids: ['f'], lane: 'claude', cloud: 'openrouter' }); // Gemini was out of usage
  assert.strictEqual(t.cloud, 'openrouter');
  cb.results([{ id: 'f', status: 'needs-you', note: 'Here you go.', via: 'openrouter' }]);
  assert.strictEqual(t.cloud, 'openrouter');
});

test('answered by Claude: not pinned to Claude (Save Claude for last); his pick on the pill stays', () => {
  const t = { id: 'g', ws: 'agent', lane: 'claude', cloud: 'gemini', status: 'queued', history: [] };
  const { cb } = load([t]);
  cb.working(['g']);
  cb.results([{ id: 'g', status: 'done', note: 'Done.' }]);
  assert.strictEqual(t.cloud, undefined);
  const p = { id: 'p', ws: 'agent', lane: 'claude', cloud: 'claude', status: 'queued', history: [] };
  const two = load([p]);
  two.cb.working({ ids: ['p'], lane: 'claude', cloud: 'claude' });
  two.cb.results([{ id: 'p', status: 'done', note: 'Done.', via: 'claude' }]);
  assert.strictEqual(p.cloud, 'claude');
});

test('a message Claude took mid-run counts as heard: no second run for it', () => {
  const t = { id: 'h', ws: 'agent', status: 'queued', history: [] };
  const { cb } = load([t]);
  cb.working(['h']);
  const at = t.runFrom + 5;
  t.history.push({ who: 'you', text: 'make it blue', at });
  cb.results([{ id: 'h', status: 'needs-you', note: 'Found a blue one.', heard: [at] }]);
  assert.strictEqual(t.status, 'needs-you');
  assert.strictEqual(t.reply, null);
  assert.strictEqual(t.history.find((h) => h.at === at).heard, true);
});

test('a mid-run message Claude never took still goes next', () => {
  const t = { id: 'g', ws: 'agent', status: 'queued', history: [] };
  const { cb } = load([t]);
  cb.working(['g']);
  t.history.push({ who: 'you', text: 'first', at: t.runFrom + 1 }, { who: 'you', text: 'and also this', at: t.runFrom + 2 });
  cb.results([{ id: 'g', status: 'needs-you', note: 'Done the first part.', heard: [t.runFrom + 1] }]);
  assert.strictEqual(t.status, 'queued');
  assert.strictEqual(t.reply, 'and also this');
});

test('the computer slept mid-run: the task goes back in the queue and says why, with no failure', () => {
  const t = { id: 's', ws: 'agent', status: 'queued', history: [] };
  const { cb, ctx } = load([t]);
  cb.working(['s']);
  ctx.liveText.s = 'Opening walmart.com';
  cb.waiting({ ids: ['s'], until: Date.now(), slept: true });
  assert.strictEqual(t.status, 'queued');
  assert.ok(!(t.waitUntil > Date.now()), 'not shown as out of usage');
  assert.strictEqual(t.runFrom, undefined);
  assert.strictEqual(ctx.liveText.s, undefined);
  assert.match(t.history.pop().text, /went to sleep/);
});

test('an order placed after his yes is kept, with the review that had its total', () => {
  const t = { id: 'o', ws: 'agent', status: 'queued', note: 'Total with tax: $25.40. Reply yes to place this order.', cart: [{ name: 'Owala bottle' }], history: [{ who: 'you', text: 'yes', at: 1 }] };
  const { cb } = load([t]);
  cb.working({ ids: ['o'] });
  cb.results([{ id: 'o', status: 'done', note: 'Placed: order 112-3, arrives Tue.' }]);
  assert.ok(t.kept && t.kept.includes('$25.40'));
  assert.strictEqual(t.cart, null);
});

test('a finished answer to a question about the cart keeps it: no order, his picks stay', () => {
  const t = { id: 'q', ws: 'agent', status: 'queued', note: 'Total $126.49. Reply yes to place this order.', cart: [{ name: 'Eggs', food: true }], cartOff: ['Eggs'],
    history: [{ who: 'you', text: 'how do I close the protein gap', at: 1 }] };
  const { cb } = load([t]);
  cb.working({ ids: ['q'] });
  cb.results([{ id: 'q', status: 'done', note: 'Add a sweet potato and an egg a day.' }]);
  assert.strictEqual(t.kept, undefined);
  assert.deepStrictEqual([t.cart.length, t.cartOff], [1, ['Eggs']]);
});

test('words it will post come with the answer, and go with the next one', () => {
  const t = { id: 'p', ws: 'agent', lane: 'local', status: 'working', history: [] };
  const { cb } = load([t]);
  cb.results([{ id: 'p', lane: 'local', status: 'needs-you', note: 'Drafted your post. Reply yes to post it.', draft: { text: 'Hi, I’m Alex.', where: 'HIST 1700' } }]);
  assert.deepStrictEqual([t.draft.text, t.draft.where], ['Hi, I’m Alex.', 'HIST 1700']);
  t.status = 'working'; // his yes put it back to work
  cb.results([{ id: 'p', lane: 'local', status: 'done', note: 'Posted.' }]);
  assert.strictEqual(t.draft, null);
});

test('a meal plan’s macros set his Food plan, and the conversation says so', () => {
  const t = { id: 'm', ws: 'agent', title: 'Plan my meals', status: 'working', history: [] };
  const { cb, ctx } = load([t]);
  let got = null; ctx.healthSetPlan = (m, source) => { got = { m, source }; return '2,100 kcal · 160 g protein a day'; };
  cb.results([{ id: 'm', status: 'done', note: 'The plan…', macros: { kcal: 2100, protein: 160, span: 'week' } }]);
  assert.deepStrictEqual(got, { m: { kcal: 2100, protein: 160, span: 'week' }, source: 'Plan my meals' });
  assert.ok(t.history.some((h) => h.who === 'sys' && /Food plan \(Health tab\): 2,100 kcal/.test(h.text)));
});

test('an answer without macros leaves the Food plan alone', () => {
  const t = { id: 'n', ws: 'agent', status: 'working', history: [] };
  const { cb, ctx } = load([t]);
  let called = 0; ctx.healthSetPlan = () => { called++; return ''; };
  cb.results([{ id: 'n', status: 'done', note: 'Done.' }]);
  assert.strictEqual(called, 0);
});

test('the cart check: an order he placed himself goes to the pantry and the cart goes; none found keeps it', () => {
  const t = { id: 'c', ws: 'agent', status: 'working', cartCheck: true, cartAt: 1, cartLooks: 1, note: 'Reply yes to place this order.',
    cart: [{ name: 'Eggs, 12 ct', food: true }], history: [] };
  const { cb, ctx } = load([t]);
  const seen = [];
  ctx.stockOrdered = (task, orders) => { seen.push(orders); return orders ? [{ store: 'Aldi (Instacart)', date: '2026-11-08', n: 1 }] : []; };
  ctx.orderedLine = (s) => 'Into your pantry: ' + s.n;
  cb.results([{ id: 'c', status: 'done', note: 'You ordered this yourself.', ordered: [{ store: 'Aldi (Instacart)', items: [{ name: 'Eggs, 12 ct' }] }] }]);
  assert.strictEqual(seen.length, 1);
  assert.strictEqual(t.cart, null);
  assert.strictEqual(t.cartCheck, undefined);
  assert.strictEqual(t.cartAt, undefined);
  assert.ok(t.history.some((h) => h.who === 'sys' && h.text === 'Into your pantry: 1'));
  // not ordered yet: the cart stays, and the next look is still counted from when it came
  const t2 = { id: 'd', ws: 'agent', status: 'working', cartCheck: true, cartAt: 1, cartLooks: 1, cart: [{ name: 'Milk' }], history: [] };
  const r2 = load([t2]);
  r2.ctx.stockOrdered = () => [];
  r2.cb.results([{ id: 'd', status: 'needs-you', note: 'Not ordered yet.', cart: null }]);
  assert.strictEqual(t2.cart.length, 1);
  assert.deepStrictEqual([t2.cartAt, t2.cartLooks, t2.cartCheck], [1, 1, undefined]);
});

test('an answer that leaves him picks or a draft is not finished, whatever the AI called it', () => {
  const t = { id: 'r', ws: 'agent', status: 'working', history: [] };
  const { cb } = load([t]);
  cb.results([{ id: 'r', status: 'done', note: 'Found six dessert recipes.', options: [{ label: 'Fruit crisp', url: 'https://example.com/crisp' }] }]);
  assert.strictEqual(t.status, 'needs-you');
  const d = { id: 'd', ws: 'agent', status: 'working', history: [] };
  load([d]).cb.results([{ id: 'd', status: 'done', note: 'Wrote it.', draft: { text: 'Hi there', where: 'Slack' } }]);
  assert.strictEqual(d.status, 'needs-you');
  const n = { id: 'n', ws: 'agent', status: 'working', history: [] };
  load([n]).cb.results([{ id: 'n', status: 'done', note: 'Your bill is paid through December.' }]);
  assert.strictEqual(n.status, 'done');
});

test('a repeat that is due is queued here; the local model\'s own computer steps in once it is a few minutes late', () => {
  const run = (worker, lateMs) => {
    const t = { id: 'r', ws: 'agent', status: 'done', done: true, repeat: { every: 'day', at: '08:00' }, nextRun: Date.now() - lateMs, history: [] };
    const { ctx } = load([t]);
    ctx.window.localWorkerHere = worker;
    ctx.nextRepeatAt = () => Date.now() + 86400000; ctx.repeatText = () => 'every day';
    ctx.runDueRepeats();
    return t;
  };
  assert.strictEqual(run(false, 1000).status, 'queued'); // his computer: on time
  assert.strictEqual(run(true, 1000).status, 'done'); // the mini PC: his computer gets the first go
  const t = run(true, 4 * 60 * 1000); // nobody did: the mini PC queues it
  assert.strictEqual(t.status, 'queued');
  assert.strictEqual(t.done, false);
  assert.ok(t.nextRun > Date.now());
});

test('a handoff from the local model clears its claim, its start time and its live log', () => {
  const t = { id: 'h', ws: 'agent', status: 'working', lane: 'local', claimedBy: 'relay@example-pc', claimedAt: 5, runFrom: 6, history: [] };
  const { cb, ctx } = load([t]);
  ctx.liveText.h = 'the local model was typing';
  cb.results([{ id: 'h', lane: 'local', handoff: 'not reachable' }]);
  assert.strictEqual(t.lane, 'claude');
  assert.strictEqual(t.lanePick, 'claude');
  assert.strictEqual(t.status, 'queued');
  assert.ok(!('claimedBy' in t) && !('claimedAt' in t) && !('runFrom' in t));
  assert.ok(!('h' in ctx.liveText));
});

test('a note it was asked to keep is filed in his Notes, and the conversation says where', () => {
  const t = { id: 'n', ws: 'agent', status: 'working', history: [] };
  const { cb, ctx } = load([t]);
  let n = 0, saved = 0; ctx.uid = () => 'id' + (++n); ctx.persist = () => { saved++; };
  const ideas = ctx.state.ideas = { inbox: { name: 'Unsorted', color: 'plain', order: -1, updatedAt: 0 },
    groups: [{ id: 'g1', name: 'Company valuation', color: 'yellow', order: 0, updatedAt: 1 }],
    cards: [{ id: 'c1', text: 'Reading list', group: '', order: 0, updatedAt: 1 }], tombstones: [] };
  cb.results([{ id: 'n', status: 'done', note: 'Found it.', notes: [{ under: 'company valuation', title: 'Investment X-Ray', text: 'Line one\nLine two' }] }]);
  const card = ideas.cards.find((c) => c.text === 'Investment X-Ray');
  assert.strictEqual(card.group, 'g1');
  assert.strictEqual(card.sections[0].body, 'Line one\nLine two');
  assert.ok(t.history.some((h) => h.who === 'sys' && h.text === 'Saved to your notes under Company valuation: Investment X-Ray'));
  assert.strictEqual(saved, 1);
  // the same note again (a second run) is kept once
  assert.strictEqual(ctx.fileAgentNote(ideas, { under: 'Company valuation', title: 'Investment X-Ray', text: 'Line one\nLine two' }, 5, ctx.uid).had, true);
  assert.strictEqual(ideas.cards.length, 2);
  // under one of his notes: it goes on the end of that note
  assert.strictEqual(ctx.fileAgentNote(ideas, { under: 'reading list', title: '$100M Offers', text: '' }, 6, ctx.uid).where, 'Reading list');
  assert.strictEqual(ideas.cards[0].sections[0].body, '$100M Offers');
  // a name he has nowhere: a new group; no name: Unsorted
  ctx.fileAgentNote(ideas, { under: 'Business', title: 'A', text: '' }, 7, ctx.uid);
  const g = ideas.groups.find((x) => x.name === 'Business');
  assert.ok(g && ideas.cards.some((c) => c.text === 'A' && c.group === g.id));
  ctx.fileAgentNote(ideas, { under: '', title: 'B', text: '' }, 8, ctx.uid);
  assert.ok(ideas.cards.some((c) => c.text === 'B' && c.group === '' && c.order === 1));
  // an answer with no notes touches nothing
  const t2 = { id: 'm', ws: 'agent', status: 'working', history: [] };
  const r2 = load([t2]); r2.ctx.state.ideas = { inbox: { order: -1 }, groups: [], cards: [], tombstones: [] };
  r2.cb.results([{ id: 'm', status: 'done', note: 'Added it to your notes.', notes: null }]);
  assert.strictEqual(r2.ctx.state.ideas.cards.length, 0);
});
