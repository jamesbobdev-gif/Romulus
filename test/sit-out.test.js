const test = require('node:test');
const assert = require('node:assert');
const sitOut = require('../agent/sit-out');

const now = 1000000;
test('how long a failed try keeps its AI out', () => {
  assert.strictEqual(sitOut.holdFor({ text: '{"updates":[]}' }, { now }), 0, 'it answered');
  assert.strictEqual(sitOut.holdFor({ why: 'stopped' }, { now }), 0, 'he pressed Retry');
  assert.strictEqual(sitOut.holdFor({ why: 'unreachable (fetch failed)' }, { now, offline: true }), 0, 'this computer was offline');
  assert.strictEqual(sitOut.holdFor({ limit: true }, { now }), sitOut.LIMIT_MS);
  assert.strictEqual(sitOut.holdFor({ limit: true, resetAt: now + 5000 }, { now }), 5000, 'until it says it resets');
  assert.strictEqual(sitOut.holdFor({ resetAt: now + 48 * 3600 * 1000 }, { now }), sitOut.MAX_MS);
  assert.strictEqual(sitOut.holdFor({ auth: true, why: 'no API token in the key' }, { now }), sitOut.AUTH_MS);
  assert.strictEqual(sitOut.holdFor({ why: 'HTTP 504' }, { now }), sitOut.ERROR_MS);
});
test('an AI that failed is left out of the next runs, then asked again', () => {
  sitOut.clear();
  const order = ['openai', 'gemini', 'nvidia', 'claude'];
  assert.deepStrictEqual(sitOut.pick(order, { now }), order);
  sitOut.note('gemini', { limit: true }, { now });
  sitOut.note('nvidia', { why: 'HTTP 504' }, { now });
  assert.deepStrictEqual(sitOut.pick(order, { now: now + 60000 }), ['openai', 'claude']);
  assert.deepStrictEqual(sitOut.skipped(order, { now: now + 60000 }), ['gemini', 'nvidia']);
  assert.deepStrictEqual(sitOut.pick(order, { now: now + sitOut.ERROR_MS + 1 }), ['openai', 'nvidia', 'claude']);
  assert.deepStrictEqual(sitOut.pick(order, { now: now + sitOut.LIMIT_MS + 1 }), order);
});
test('the AI he put the task on is asked anyway, and a run always has someone to ask', () => {
  sitOut.clear();
  sitOut.note('gemini', { limit: true }, { now });
  assert.deepStrictEqual(sitOut.pick(['gemini', 'openai'], { keep: 'gemini', now }), ['gemini', 'openai']);
  sitOut.note('openai', { auth: true }, { now });
  assert.deepStrictEqual(sitOut.pick(['gemini', 'openai'], { now }), ['gemini', 'openai'], 'all out: all asked');
  sitOut.clear('gemini');
  assert.deepStrictEqual(sitOut.pick(['gemini', 'openai'], { now }), ['gemini']);
  sitOut.clear();
  assert.strictEqual(sitOut.until('openai', now), 0);
});
