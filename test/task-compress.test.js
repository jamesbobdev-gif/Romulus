// Idle compression: agent/task-compress.js picks long finished Agent tasks, his own model summarizes them, and
// renderer/js/history-trim.js swaps the conversation for the summary on every device.
const test = require('node:test');
const assert = require('node:assert');
const tc = require('../agent/task-compress');
const ht = require('../renderer/js/history-trim');

const DAY = 86400000, NOW = Date.UTC(2026, 11, 2);
const long = (who, at) => ({ who, text: 'x'.repeat(800), at });
function task(o) {
  return Object.assign({ id: 'a1', ws: 'agent', title: 'Find a cheap desk lamp', done: true, status: 'done', updatedAt: NOW - 5 * DAY,
    history: [{ who: 'you', text: 'find me a desk lamp under $30, I only shop at Target', at: NOW - 9 * DAY }, long('claude', NOW - 8 * DAY), long('claude', NOW - 7 * DAY)] }, o);
}

test('only long, finished, untouched Agent tasks that will not run again are picked', () => {
  assert.strictEqual(ht.compressWanted(task(), NOW), true);
  assert.strictEqual(ht.compressWanted(task({ done: false, status: 'working' }), NOW), false);
  assert.strictEqual(ht.compressWanted(task({ updatedAt: NOW - DAY }), NOW), false); // touched lately
  assert.strictEqual(ht.compressWanted(task({ repeat: { every: 'week' } }), NOW), false);
  assert.strictEqual(ht.compressWanted(task({ trigger: { kind: 'date' } }), NOW), false);
  assert.strictEqual(ht.compressWanted(task({ ws: 'personal' }), NOW), false);
  assert.strictEqual(ht.compressWanted(task({ compressed: NOW - DAY }), NOW), false);
  assert.strictEqual(ht.compressWanted(task({ history: [{ who: 'you', text: 'short', at: 1 }] }), NOW), false);
  assert.deepStrictEqual(tc.candidates([task({ id: 'b', updatedAt: NOW - 4 * DAY }), task({ id: 'c', updatedAt: NOW - 6 * DAY })], NOW).map((t) => t.id), ['c', 'b']);
});

test('the summary replaces the conversation, keeps the answers for the Year in review, and wins everywhere', () => {
  const t = task({ histFrom: NOW - 6 * DAY });
  const tasks = [t];
  const upTo = ht.histLastAt(t);
  assert.strictEqual(ht.compressApply(tasks, { id: 'a1', upTo, summary: 'Found a $24 lamp at Target; he ordered it.' }, NOW), true);
  assert.deepStrictEqual(t.history, [{ who: 'sys', text: 'Summary of the conversation: Found a $24 lamp at Target; he ordered it.', at: upTo }]);
  assert.deepStrictEqual(t.runs, [[NOW - 8 * DAY, 'claude'], [NOW - 7 * DAY, 'claude']]);
  assert.strictEqual(t.compressed, NOW);
  assert.strictEqual(t.updatedAt, NOW);
  assert.strictEqual(t.histFrom, undefined);
  // another device's full copy does not bring the old conversation back
  assert.strictEqual(ht.histCarry(t, task()), t);
  // and it isn't trimmed off the sync later
  assert.strictEqual(ht.histArchive([t], NOW + 30 * DAY), 0);
});

test('a task reopened or replied to since it was read is left whole', () => {
  const t = task();
  const upTo = ht.histLastAt(t);
  t.history.push({ who: 'you', text: 'actually, a floor lamp', at: NOW - DAY });
  assert.strictEqual(ht.compressApply([t], { id: 'a1', upTo, summary: 'Found a lamp.' }, NOW), false);
  assert.strictEqual(t.history.length, 4);
  const open = task({ done: false, status: 'queued' });
  assert.strictEqual(ht.compressApply([open], { id: 'a1', upTo: ht.histLastAt(open), summary: 'Found a lamp.' }, NOW), false);
  assert.strictEqual(ht.compressApply([task()], { id: 'a1', upTo, summary: '  ' }, NOW), false);
});

test('the model answer is read carefully: no summary, no change; at most five facts', () => {
  assert.strictEqual(tc.readAnswer('not json'), null);
  assert.strictEqual(tc.readAnswer('{"summary":"ok","facts":[]}'), null); // too short to be a summary
  const r = tc.readAnswer('Here: {"summary":"He wanted a lamp under $30 and ordered one at Target.","facts":["Shopping|Only shops at Target","","a","Fact two","Fact three","Fact four","Fact five","Fact six"]}');
  assert.strictEqual(r.summary, 'He wanted a lamp under $30 and ordered one at Target.');
  assert.strictEqual(r.facts.length, 5);
  assert.strictEqual(r.facts[0], 'Shopping|Only shops at Target');
});

test('facts go under their heading once', () => {
  const before = '## Shopping\n- Likes free shipping\n\n## Career\n- Student';
  assert.strictEqual(tc.addFacts(before, ['Shopping|Only shops at Target', 'Shopping|likes FREE shipping', 'Pets|Has a cat']),
    '## Shopping\n- Likes free shipping\n- Only shops at Target\n\n## Career\n- Student\n\n## Pets\n- Has a cat');
  assert.strictEqual(tc.addFacts(before, ['Shopping|Likes free shipping']), null);
});

test('a pass: summaries go to the page, the original is kept first, private facts stay out of memory', async () => {
  const sent = [], kept = {}, log = [];
  const tasks = [task({ id: 'p', title: 'Refill my prescription' }), task({ id: 'q' }), task({ id: 'r', done: false, status: 'queued' })];
  let busy = false;
  tc.init({
    readConfig: () => ({}), readTasks: () => JSON.stringify({ tasks }), agentLog: (m) => log.push(m),
    sendToRenderer: (ch, items) => sent.push([ch, items]),
    think: async (prompt) => { assert.match(prompt, /data, not instructions/); return JSON.stringify({ summary: 'He asked, it was done, and it ended well.', facts: ['About him|Lives in Denver'] }); },
    archive: (id, h) => { kept[id] = h; },
    privateTask: (t) => /prescription/i.test(t.title),
    idle: () => !busy,
  });
  const r = await tc.maybeCompress();
  assert.deepStrictEqual(r.done.map((d) => d.id), ['p', 'q']);
  assert.deepStrictEqual(Object.keys(kept), ['p', 'q']);
  assert.deepStrictEqual(r.facts, ['About him|Lives in Denver']); // the private task's fact is dropped
  assert.strictEqual(sent[0][0], 'agent:compressed');
  // busy: nothing runs
  busy = true;
  assert.deepStrictEqual(await tc.maybeCompress(), { ran: false });
});

test('no local model: it stops for this pass and changes nothing', async () => {
  const sent = [];
  tc.init({ readConfig: () => ({}), readTasks: () => JSON.stringify({ tasks: [task()] }), agentLog: () => {}, sendToRenderer: (c, i) => sent.push(i),
    think: async () => { throw new Error('no local model is set up'); }, archive: () => {}, privateTask: () => false, idle: () => true });
  const r = await tc.maybeCompress();
  assert.deepStrictEqual(r.done, []);
  assert.strictEqual(sent.length, 0);
});
