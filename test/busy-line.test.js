const test = require('node:test');
const assert = require('node:assert');
const busy = require('../renderer/js/busy-line.js');

test('the card lists the AIs tried before the one on it now', () => {
  assert.strictEqual(busy.agentTriedText([]), '');
  assert.strictEqual(busy.agentTriedText(undefined), '');
  assert.strictEqual(busy.agentTriedText([{ name: 'Gemini', why: 'out of usage' }, { name: 'ChatGPT', why: 'couldn’t do it' }]),
    'Tried first: Gemini (out of usage), ChatGPT (couldn’t do it).');
  const many = Array.from({ length: 8 }, (_, i) => ({ name: 'AI' + i, why: 'no answer' }));
  assert.match(busy.agentTriedText(many), / and 2 more\.$/);
});
test('the clock counts from his last message, not from the last claim', () => {
  const now = 1_800_000_000_000;
  assert.strictEqual(busy.busyAskedAt({ created: now - 240000 }, now), now - 240000);
  assert.strictEqual(busy.busyAskedAt({ created: now - 900000, history: [{ who: 'you', at: now - 60000 }, { who: 'claude', at: now - 1000 }] }, now), now - 60000);
  assert.strictEqual(busy.busyAskedAt({ created: now - 3 * 3600000 }, now), 0, 'a Retry on an old task counts from the try');
  assert.strictEqual(busy.busyAskedAt({}, now), 0);
});
