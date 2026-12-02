'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { detectKey } = require('../agent/ai-key-detect');

const X = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6';
test('each AI from its key shape', () => {
  const cases = [
    ['sk-ant-api03-' + X, 'claude', 'anthropicKey'],
    ['sk-or-v1-' + X, 'openrouter', 'openrouterKey'],
    ['sk-proj-' + X, 'openai', 'openaiKey'],
    ['sk-' + X, 'openai', 'openaiKey'],
    ['AIzaSy' + X, 'gemini', 'geminiKey'],
    ['xai-' + X, 'xai', 'xaiKey'],
    ['gsk_' + X, 'groq', 'groqKey'],
    ['nvapi-' + X, 'nvidia', 'nvidiaKey'],
  ];
  for (const [k, id, field] of cases) assert.deepStrictEqual(detectKey(k), { id, field, key: k }, k);
});

test('finds the key inside a snippet', () => {
  const k = 'sk-ant-api03-' + X;
  assert.strictEqual(detectKey('curl https://api.anthropic.com -H "x-api-key: ' + k + '"').key, k);
  assert.strictEqual(detectKey('OPENAI_API_KEY="sk-proj-' + X + '"').id, 'openai');
});

test('Cloudflare needs the account ID and the token', () => {
  const acct = '0123456789abcdef0123456789abcdef', tok = 'Ab'.repeat(20);
  assert.deepStrictEqual(detectKey(acct + ' ' + tok), { id: 'cloudflare', field: 'cloudflareKey', key: acct + ' ' + tok });
  assert.ok(detectKey(tok).error);
});

test('refuses what is not a key', () => {
  assert.ok(detectKey('').error);
  assert.ok(detectKey('hello there').error);
  assert.match(detectKey('sk-ant-oat01-' + X).error, /sign-in token/);
});
