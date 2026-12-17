const test = require('node:test');
const assert = require('node:assert');
const { cleanRequest, handle } = require('../minipc/lab-mcp');

test('lab MCP passes plain words only, so nothing reaches the mini PC as shell', () => {
  assert.strictEqual(cleanRequest('  logs   romulus.service 100 '), 'logs romulus.service 100');
  assert.strictEqual(cleanRequest('check'), 'check');
  assert.strictEqual(cleanRequest('status foo;id'), null);
  assert.strictEqual(cleanRequest('check && rm -rf ~'), null);
  assert.strictEqual(cleanRequest('logs $(id)'), null);
  assert.strictEqual(cleanRequest('x'.repeat(121)), null);
  assert.strictEqual(cleanRequest(undefined), '');
});

test('lab MCP refuses a request that starts with a dash, which ssh would read as its own option', async () => {
  assert.strictEqual(cleanRequest('-v check'), null);
  assert.strictEqual(cleanRequest(' -oLogLevel=DEBUG'), null);
  assert.strictEqual(cleanRequest('logs romulus.service -5'), 'logs romulus.service -5');
  const bad = await handle({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'lab', arguments: { request: '-v check' } } });
  assert.strictEqual(bad.isError, true);
  assert.match(bad.content[0].text, /^Not sent/);
});

test('lab MCP answers the protocol: one tool, and a refused request never runs ssh', async () => {
  const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.strictEqual(init.protocolVersion, '2025-06-18');
  assert.deepStrictEqual((await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).tools.map((t) => t.name), ['lab']);
  assert.strictEqual(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), undefined);
  const bad = await handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'lab', arguments: { request: 'check; reboot' } } });
  assert.strictEqual(bad.isError, true);
  assert.match(bad.content[0].text, /^Not sent/);
  await assert.rejects(handle({ jsonrpc: '2.0', id: 4, method: 'nope' }), /method not found/);
});
