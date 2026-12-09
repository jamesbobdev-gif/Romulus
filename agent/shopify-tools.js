/* His Shopify store, for the Agent (the Apps page → Shopify). Not a company MCP server: these tools talk to the
   store's own GraphQL Admin API with a token, from inside agent/apps-mcp.js, under the same three rules
   (read always; changes when he let Shopify make changes or his yes started the run; final steps only after
   his yes).
   Signing in: Shopify no longer lets a store owner make a token in the admin. He makes an app at
   dev.shopify.com, picks what it may reach, installs it on his store, and pastes its client ID and secret
   here: those buy a 24-hour token (the client credentials grant), bought again before a run when it is
   about to run out. A token from an older admin-made app (shpat_...) still works as it is.
   What a change is: every write is a GraphQL mutation, and its top-level fields name what it does. Ones that
   only make or edit things in the store (CHANGE below) are changes; anything else, and anything that sets a
   product live (status ACTIVE), is a final step: cancelling, refunding, fulfilling (it emails the buyer),
   deleting, publishing, discounts, gift cards.
   Plain node, no packages: the runner copies it out next to apps-mcp.js. */

const VERSION = '2026-10'; // the latest stable Admin API on 2026-12-02; Shopify serves the oldest one it still has when this one retires
const RESULT_MAX = 40000;

/* ---------- the store's address ---------- */
// what he pastes ("acme", "acme.myshopify.com", "https://admin.shopify.com/store/acme/...") → "acme.myshopify.com" or ''
function shopDomain(raw) {
  let s = String(raw || '').trim().toLowerCase();
  const admin = s.match(/admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]*)/);
  if (admin) return admin[1] + '.myshopify.com';
  s = s.replace(/^https?:\/\//, '').replace(/[/?#].*$/, '');
  if (/^[a-z0-9][a-z0-9-]*$/.test(s)) return s + '.myshopify.com';
  return /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(s) ? s : '';
}

/* ---------- a token from the app's client ID and secret ---------- */
// → { access_token, expiresAt } or throws with what went wrong, in his words
async function clientToken(shop, clientId, clientSecret, f = fetch) {
  const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: String(clientId || ''), client_secret: String(clientSecret || '') });
  let r;
  try {
    r = await f('https://' + shop + '/admin/oauth/access_token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: body.toString(), signal: AbortSignal.timeout(20000) });
  } catch (e) { throw new Error('the store could not be reached'); }
  let j = null; try { j = await r.json(); } catch (e) {}
  if (!r.ok || !j || !j.access_token) {
    const why = String((j && (j.error_description || j.error)) || '');
    if (/shop_not_permitted/i.test(why)) throw new Error('that app belongs to another Shopify organization than the store: make the app in the same one');
    if (r.status === 400 || r.status === 401 || /invalid_client|invalid/i.test(why)) throw new Error('Shopify did not take that client ID and secret (is the app installed on this store?)');
    throw new Error('Shopify said no (' + r.status + ')');
  }
  return { access_token: j.access_token, expiresAt: Date.now() + (Number(j.expires_in) || 86399) * 1000 };
}

/* ---------- what a GraphQL document does ---------- */
// strings and comments out, so a word inside one isn't read as part of the query
// Read left to right the way Shopify reads it, one thing at a time: three passes (block strings, strings, comments)
// let a quote inside a comment open a "string" that hid a real mutation from the check.
function bare(doc) {
  const s = String(doc || '');
  let out = '', i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '#') { while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++; continue; }
    if (s.startsWith('"""', i)) {
      i += 3;
      while (i < s.length && !s.startsWith('"""', i)) i += s.startsWith('\\"""', i) ? 4 : 1;
      i += 3; out += '""'; continue;
    }
    if (c === '"') {
      i++;
      while (i < s.length && s[i] !== '"' && s[i] !== '\n' && s[i] !== '\r') i += s[i] === '\\' ? 2 : 1;
      if (s[i] === '"') i++;
      out += '""'; continue;
    }
    out += c; i++;
  }
  return out;
}
/* → { ops: ['query' | 'mutation' | 'subscription', ...], fields: [the mutations' top-level fields], spread: a
   fragment spread at the top of a mutation (what it runs can't be read off) } */
function operations(doc) {
  const s = bare(doc), ops = [], fields = [];
  let depth = 0, parens = 0, cur = null, spread = false, alias = false;
  const re = /\.\.\.|[A-Za-z_][A-Za-z0-9_]*|[{}():]/g;
  let m;
  while ((m = re.exec(s))) {
    const t = m[0];
    if (t === '(') { parens++; continue; }
    if (t === ')') { parens = Math.max(0, parens - 1); continue; }
    if (parens) continue;
    if (t === '{') { if (depth === 0 && !cur) { cur = 'query'; ops.push(cur); } depth++; continue; }
    if (t === '}') { depth = Math.max(0, depth - 1); if (depth === 0) cur = null; continue; }
    if (depth === 0) {
      if (!cur && /^(query|mutation|subscription|fragment)$/.test(t)) { cur = t; if (t !== 'fragment') ops.push(t); }
      continue;
    }
    if (depth !== 1 || cur !== 'mutation') continue;
    if (t === '...') { spread = true; continue; }
    if (t === ':') { alias = true; continue; }
    if (alias) { fields[fields.length - 1] = t; alias = false; continue; } // "name: productUpdate": the field is the second word
    fields.push(t);
  }
  return { ops, fields, spread };
}
// mutations that only make or edit things in his store; anything else is a final step
const CHANGE = new Set(['productCreate', 'productUpdate', 'productVariantsBulkCreate', 'productVariantsBulkUpdate', 'productOptionsCreate',
  'productCreateMedia', 'productUpdateMedia', 'productReorderMedia', 'fileCreate', 'stagedUploadsCreate',
  'inventoryAdjustQuantities', 'inventorySetQuantities', 'inventoryItemUpdate',
  'collectionCreate', 'collectionUpdate', 'collectionAddProducts', 'collectionAddProductsV2', 'collectionRemoveProducts', 'collectionReorderProducts',
  'tagsAdd', 'tagsRemove', 'metafieldsSet', 'orderUpdate', 'customerUpdate', 'draftOrderCreate', 'draftOrderUpdate']);
const GOES_LIVE = /\bACTIVE\b/; // a product's status ACTIVE puts it on sale
/* a document he'd have the store run → 'read' | 'change' | 'final' | { error } */
function classOf(doc, variables) {
  const o = operations(doc);
  if (!o.ops.length) return { error: 'That is not a GraphQL query or mutation.' };
  if (o.ops.includes('subscription')) return { error: 'Subscriptions are not taken here.' };
  if (!o.ops.includes('mutation')) return 'read';
  if (o.spread || !o.fields.length || !o.fields.every((f) => CHANGE.has(f))) return 'final';
  if (GOES_LIVE.test(bare(doc)) || GOES_LIVE.test(JSON.stringify(variables || {}))) return 'final';
  return 'change';
}

/* ---------- the tools ---------- */
const QUERY_HELP = 'GraphQL Admin API ' + VERSION + '. Lists are connections: products(first: 20, query: "title:*mug*") { nodes { id title status ' +
  'totalInventory variants(first: 20) { nodes { id sku price inventoryQuantity } } } }; orders(first: 20, reverse: true, query: "created_at:>2026-11-01") ' +
  '{ nodes { id name createdAt displayFinancialStatus displayFulfillmentStatus totalPriceSet { shopMoney { amount currencyCode } } } }. Ask for what you need, ' +
  'not everything: a large answer is cut off.';
const TOOLS = [
  { name: 'store_info', cls: 'read', description: 'His Shopify store: its name, address, currency, time zone, and what this app is allowed to reach.',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'query', cls: 'read', description: 'Read anything in his Shopify store (products, stock, orders, customers, collections) with a GraphQL query. ' + QUERY_HELP,
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'A GraphQL query (no mutations)' }, variables: { type: 'object' } }, required: ['query'] } },
  { name: 'change', cls: 'change', description: 'Change his Shopify store with a GraphQL mutation (GraphQL Admin API ' + VERSION + '). Making and editing products, ' +
    'variants, prices, stock, collections, tags, notes and draft orders is a change. Putting a product on sale (status ACTIVE), publishing, ' +
    'cancelling, refunding, fulfilling, deleting, discounts and gift cards are final steps. One mutation per call; read the item first so you ' +
    'change the right one, and check userErrors in the answer.',
    inputSchema: { type: 'object', properties: { mutation: { type: 'string', description: 'A GraphQL mutation' }, variables: { type: 'object' } }, required: ['mutation'] } },
];
// the class of one call: the change tool's is read off what it would run
function callClass(name, args) {
  const a = args || {};
  if (name === 'change') { const c = classOf(a.mutation, a.variables); return c === 'read' ? { error: 'That is a query: use the query tool for reading.' } : c; }
  if (name === 'query') { const c = classOf(a.query, a.variables); return c === 'read' || c.error ? c : { error: 'That is a mutation: use the change tool.' }; }
  return 'read';
}

async function graphql(app, query, variables, f = fetch) {
  let r;
  try {
    r = await f('https://' + app.shop + '/admin/api/' + VERSION + '/graphql.json', { method: 'POST', signal: AbortSignal.timeout(60000),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Shopify-Access-Token': app.token || '' },
      body: JSON.stringify(variables && typeof variables === 'object' ? { query, variables } : { query }) });
  } catch (e) { throw new Error('his Shopify store could not be reached'); }
  if (r.status === 401 || r.status === 403) throw new Error('Shopify turned the sign-in down: he can connect Shopify again in the Apps tab');
  if (r.status === 429) throw new Error('Shopify says too many requests at once: wait a little and ask for less');
  if (!r.ok) throw new Error('Shopify answered with an error (' + r.status + ')');
  return r.json();
}
const STORE_INFO = 'query { shop { name myshopifyDomain currencyCode ianaTimezone } currentAppInstallation { accessScopes { handle } } }';

// one call → an MCP tool result
async function call(app, name, args, f = fetch) {
  const a = args && typeof args === 'object' ? args : {};
  let j;
  if (name === 'store_info') j = await graphql(app, STORE_INFO, null, f);
  else if (name === 'query') j = await graphql(app, String(a.query || ''), a.variables, f);
  else if (name === 'change') j = await graphql(app, String(a.mutation || ''), a.variables, f);
  else throw new Error('There is no Shopify tool called ' + name + '.');
  let text = JSON.stringify(j, null, 1);
  if (text.length > RESULT_MAX) text = text.slice(0, RESULT_MAX) + '\n[… cut off here: ask for fewer things or fewer fields]';
  return { isError: !!(j && Array.isArray(j.errors) && j.errors.length && !j.data), content: [{ type: 'text', text }] };
}
// does this token work? → the store's name, or throws
async function check(app, f = fetch) {
  const j = await graphql(app, 'query { shop { name } }', null, f);
  const n = j && j.data && j.data.shop && j.data.shop.name;
  if (!n) throw new Error(String((j && j.errors && j.errors[0] && j.errors[0].message) || 'the store did not answer'));
  return n;
}

module.exports = { VERSION, shopDomain, clientToken, operations, classOf, callClass, TOOLS, call, check, graphql };
