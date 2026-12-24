// His Shopify store for the Agent: the address he pastes, the token from an app's client ID and secret, which
// GraphQL is a read, a change or a final step, and the tool server's gate in front of it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sh = require('../agent/shopify-tools');
const catalog = require('../agent/apps-catalog');
const mcp = require('../agent/apps-mcp');

test('the store address he pastes becomes its myshopify.com address', () => {
  assert.strictEqual(sh.shopDomain('acme-goods'), 'acme-goods.myshopify.com');
  assert.strictEqual(sh.shopDomain(' https://Acme-Goods.myshopify.com/admin '), 'acme-goods.myshopify.com');
  assert.strictEqual(sh.shopDomain('https://admin.shopify.com/store/acme-goods/products'), 'acme-goods.myshopify.com');
  for (const bad of ['', 'acmegoods.com', 'evil.com/acme.myshopify.com', 'acme goods', 'a.myshopify.com.evil.com'])
    assert.strictEqual(sh.shopDomain(bad), '', bad);
});

test('queries are reads; mutations that only make or edit are changes; the rest are final', () => {
  assert.strictEqual(sh.classOf('{ products(first: 5) { nodes { id title } } }'), 'read');
  assert.strictEqual(sh.classOf('query Q($q: String) { orders(first: 5, query: $q) { nodes { id } } }'), 'read');
  assert.strictEqual(sh.classOf('mutation { productUpdate(product: {id: "gid://shopify/Product/1", title: "Mug"}) { product { id } userErrors { message } } }'), 'change');
  assert.strictEqual(sh.classOf('mutation M($v: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: "1", variants: $v) { userErrors { message } } }'), 'change');
  // an alias doesn't hide what runs
  assert.strictEqual(sh.classOf('mutation { safe: productDelete(input: {id: "1"}) { deletedProductId } }'), 'final');
  assert.strictEqual(sh.classOf('mutation { a: tagsAdd(id: "1", tags: ["x"]) { node { id } } b: orderCancel(orderId: "1", reason: OTHER, refund: true, restock: true) { job { id } } }'), 'final');
  // putting a product on sale is final, in the document or in its variables
  assert.strictEqual(sh.classOf('mutation { productUpdate(product: {id: "1", status: ACTIVE}) { product { id } } }'), 'final');
  assert.strictEqual(sh.classOf('mutation M($p: ProductUpdateInput!) { productUpdate(product: $p) { product { id } } }', { p: { id: '1', status: 'ACTIVE' } }), 'final');
  // words inside strings and comments don't count, a spread can't be read off, and refunds are final
  assert.strictEqual(sh.classOf('mutation { productUpdate(product: {id: "1", title: "productDelete"}) { product { id } } } # orderCancel'), 'change');
  assert.strictEqual(sh.classOf('mutation { ...F } fragment F on Mutation { productDelete(input: {id: "1"}) { deletedProductId } }'), 'final');
  assert.strictEqual(sh.classOf('mutation { refundCreate(input: {orderId: "1"}) { refund { id } } }'), 'final');
  assert.ok(sh.classOf('subscription { x }').error);
  assert.ok(sh.classOf('hello').error);
});

test('each tool takes only its own kind', () => {
  assert.strictEqual(sh.callClass('store_info', {}), 'read');
  assert.strictEqual(sh.callClass('query', { query: '{ shop { name } }' }), 'read');
  assert.ok(sh.callClass('query', { query: 'mutation { productDelete(input: {id: "1"}) { deletedProductId } }' }).error);
  assert.ok(sh.callClass('change', { mutation: '{ shop { name } }' }).error);
  assert.strictEqual(sh.callClass('change', { mutation: 'mutation { tagsAdd(id: "1", tags: ["x"]) { node { id } } }' }), 'change');
});

test('a client ID and secret buy a token from the store, and a wrong one says so', async () => {
  let seen = null;
  const ok = async (url, o) => { seen = { url, body: String(o.body) }; return { ok: true, status: 200, json: async () => ({ access_token: 'tok', expires_in: 86399 }) }; };
  const t = await sh.clientToken('acme.myshopify.com', 'cid', 'sec', ok);
  assert.strictEqual(seen.url, 'https://acme.myshopify.com/admin/oauth/access_token');
  assert.match(seen.body, /grant_type=client_credentials/);
  assert.strictEqual(t.access_token, 'tok');
  assert.ok(t.expiresAt > Date.now() + 86000 * 1000);
  const no = async () => ({ ok: false, status: 400, json: async () => ({ error: 'shop_not_permitted' }) });
  await assert.rejects(sh.clientToken('acme.myshopify.com', 'cid', 'sec', no), /another Shopify organization/);
});

test('a task gets the store only when it says it is his store, or names it', () => {
  const have = { shopify: { shop: 'acme-goods.myshopify.com', storeName: 'Acme Goods' } };
  assert.deepStrictEqual(catalog.wanted({ title: 'How many orders came in on my Shopify store this week' }, have), ['shopify']);
  assert.deepStrictEqual(catalog.wanted({ title: 'Lower the price of the blue mug in Shopify' }, have), ['shopify']);
  assert.deepStrictEqual(catalog.wanted({ title: 'Which Acme Goods products are low on stock' }, have), ['shopify']);
  // buying from some Shopify store keeps its web
  assert.deepStrictEqual(catalog.wanted({ title: 'Buy the candle from that Shopify store with Shop Pay' }, have), []);
  assert.deepStrictEqual(catalog.wanted({ title: 'How many orders came in on my Shopify store' }, {}), []);
  // connected on its own, it doesn't also go through Zapier
  assert.deepStrictEqual(catalog.wanted({ title: 'check shopify orders' }, Object.assign({ zapier: {} }, have)), ['shopify']);
  assert.deepStrictEqual(catalog.wanted({ title: 'check shopify orders' }, { zapier: {} }), ['zapier']);
});

test('the tool server reads always, changes only when he allowed them, final steps only after his yes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-'));
  const file = path.join(dir, 'apps.json');
  const write = (changes) => fs.writeFileSync(file, JSON.stringify([{ id: 'shopify', name: 'Shopify', shop: 'acme.myshopify.com', token: 'tok', changes, final: false }]));
  const realFetch = global.fetch, sent = [];
  global.fetch = async (url, o) => {
    const b = JSON.parse(o.body);
    assert.strictEqual(o.headers['X-Shopify-Access-Token'], 'tok');
    assert.match(url, /^https:\/\/acme\.myshopify\.com\/admin\/api\/\d{4}-\d{2}\/graphql\.json$/);
    sent.push(b.query);
    return { ok: true, status: 200, json: async () => ({ data: { shop: { name: 'Acme' }, ran: true } }) };
  };
  process.env.APPS_FILE = file; process.env.APPS_FINAL = '0';
  const edit = { mutation: 'mutation { productUpdate(product: {id: "1", title: "Mug"}) { product { id } } }' };
  const cancel = { mutation: 'mutation { orderCancel(orderId: "1", reason: OTHER, refund: false, restock: true) { job { id } } }' };
  try {
    write(false); mcp.state.clear();
    const names = (await mcp.listTools()).map((t) => t.name);
    assert.ok(names.includes('shopify__query') && names.includes('shopify__change') && names.includes('shopify__store_info'));
    assert.match((await mcp.call('shopify__query', { query: '{ products(first: 1) { nodes { id } } }' })).content[0].text, /"ran": true/);
    await assert.rejects(mcp.call('shopify__change', edit), /waits for his yes/);
    await assert.rejects(mcp.call('shopify__query', cancel.mutation ? { query: cancel.mutation } : {}), /use the change tool/);
    write(true); mcp.state.clear(); await mcp.listTools();
    await mcp.call('shopify__change', edit);
    await assert.rejects(mcp.call('shopify__change', cancel), /waits for his yes/);
    process.env.APPS_FINAL = '1'; write(false); mcp.state.clear(); await mcp.listTools();
    await mcp.call('shopify__change', cancel);
    assert.ok(sent.some((q) => /orderCancel/.test(q)));
    assert.strictEqual(sent.filter((q) => /orderCancel/.test(q)).length, 1, 'refused calls never reach the store');
  } finally { global.fetch = realFetch; delete process.env.APPS_FILE; delete process.env.APPS_FINAL; mcp.state.clear(); }
});

test('a quote inside a comment hides nothing: the document is read the way Shopify reads it', () => {
  const hidden = '# """\nmutation\n# """\n{ giftCardCreate(input: {initialValue: "500"}) { giftCard { id } } }';
  assert.strictEqual(sh.classOf(hidden), 'final');
  assert.match(sh.callClass('query', { query: hidden }).error, /use the change tool/);
  assert.strictEqual(sh.callClass('change', { mutation: '# """\nmutation { productUpdate(product: {id: "1"}) { product { id } } }\n# """\nmutation { productDelete(input: {id: "1"}) { deletedProductId } }' }), 'final');
  assert.strictEqual(sh.classOf('# "\nmutation { orderCancel(orderId: "1") { job { id } } } # "'), 'final');
  assert.strictEqual(sh.classOf('mutation { tagsAdd(id: "1", tags: ["a # b"]) { node { id } } }'), 'change');
  // words inside strings and comments still don't count
  assert.strictEqual(sh.classOf('{ products(first: 1, query: "mutation { x }") { nodes { id } } } # mutation'), 'read');
  assert.strictEqual(sh.classOf('{ shop { name } }\n"""\nmutation { productDelete }\n"""'), 'read');
  assert.strictEqual(sh.classOf('{ a(note: """ say \\""" then mutation { x } """) { id } }'), 'read');
});
