// the Apps page: the catalog, the browser sign-in, the tool server in front of the apps, and the page's list.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const catalog = require('../agent/apps-catalog');
const auth = require('../agent/apps-auth');
const mcp = require('../agent/apps-mcp');
const { appsShown, appsLine } = require('../renderer/js/apps');

/* ---------- the catalog ---------- */
test('every app has a short id of its own, an https address and words that name it', () => {
  const ids = new Set();
  for (const a of catalog.APPS) {
    assert.match(a.id, /^[a-z][a-z0-9]{1,15}$/, a.id);
    assert.ok(!ids.has(a.id), 'twice: ' + a.id); ids.add(a.id);
    assert.strictEqual(new URL(a.url).protocol, 'https:', a.id);
    assert.ok(a.name && a.group && a.about && a.match instanceof RegExp, a.id);
    assert.ok(a.match.test('put this in ' + a.name) || a.match.test(a.name) || a.match.test('my ' + a.name + ' board') || a.match.test(a.name + ' project'), 'its own name should match: ' + a.name);
  }
  assert.ok(catalog.APPS.length >= 38);
});

test('a task gets an app only when it names one that is connected', () => {
  const have = { notion: {}, todoist: {}, linear: {}, monday: {} };
  assert.deepStrictEqual(catalog.wanted({ title: 'Add the meeting notes to Notion' }, have), ['notion']);
  assert.deepStrictEqual(catalog.wanted({ title: 'What is due', reply: 'look in todoist' }, have), ['todoist']);
  assert.deepStrictEqual(catalog.wanted({ title: 'Add the meeting notes to Notion' }, { todoist: {} }), []);
  // everyday words that are also app names don't turn the web off
  assert.deepStrictEqual(catalog.wanted({ title: 'Study linear algebra before Monday' }, have), []);
  assert.deepStrictEqual(catalog.wanted({ title: 'Buy granola and close the garage' }, { granola: {}, close: {} }), []);
  assert.deepStrictEqual(catalog.wanted({ title: 'Find a flight to Denver' }, have), []);
});

test('an app only Zapier reaches counts as Zapier, once Zapier is connected', () => {
  assert.deepStrictEqual(catalog.wanted({ title: 'Post the update in Slack' }, { zapier: {} }), ['zapier']);
  assert.deepStrictEqual(catalog.wanted({ title: 'Post the update in Slack' }, { notion: {} }), []);
  assert.deepStrictEqual(catalog.wanted({ title: 'Save it to my Google Drive' }, { zapier: {}, notion: {} }), ['zapier']);
});

test('an app he added himself is named by the name he gave it', () => {
  const app = catalog.customApp('https://tools.example.com/mcp', 'Acme Desk');
  assert.match(app.id, /^x[0-9a-f]{8}$/);
  assert.deepStrictEqual(catalog.wanted({ title: 'open a ticket in acme desk' }, { [app.id]: { name: app.name } }), [app.id]);
  assert.strictEqual(catalog.customApp('https://tools.example.com/mcp', '').name, 'tools.example.com');
});

test('an added app has to be a real https address, not this computer or the home network', () => {
  for (const bad of ['http://tools.example.com/mcp', 'https://localhost/mcp', 'https://192.168.1.5/mcp', 'https://printer.local/x', 'https://user:pw@tools.example.com/', 'not a link', 'https://[::1]/mcp', 'https://intranet/mcp'])
    assert.ok(catalog.customApp(bad).error, bad);
  assert.ok(catalog.customApp('https://mcp.notion.com/mcp').error, 'one already listed');
});

/* ---------- what a tool does ---------- */
test('reading goes through, changes and final steps are told apart', () => {
  const notion = { id: 'notion', name: 'Notion' };
  const cls = (name, annotations, app) => mcp.classify({ name, annotations }, app || notion);
  assert.strictEqual(cls('notion-search'), 'read');
  assert.strictEqual(cls('notion-fetch'), 'read');
  assert.strictEqual(cls('get_page'), 'read');
  assert.strictEqual(cls('listIssues'), 'read');
  assert.strictEqual(cls('notion-create-pages'), 'change');
  assert.strictEqual(cls('update_task'), 'change');
  assert.strictEqual(cls('delete_task'), 'final');
  assert.strictEqual(cls('send_message'), 'final');
  assert.strictEqual(cls('create_refund'), 'final');
  assert.strictEqual(cls('execute_sql'), 'final');
  // what the app itself says about a tool comes first
  assert.strictEqual(cls('run_report', { readOnlyHint: true }), 'read');
  assert.strictEqual(cls('get_and_clear_inbox', { readOnlyHint: false }), 'change');
  assert.strictEqual(cls('tidy_page', { destructiveHint: true }), 'final');
  // an app marked final: every change waits
  assert.strictEqual(cls('create_customer', null, { id: 'stripe', name: 'Stripe', final: true }), 'final');
  assert.strictEqual(cls('list_customers', null, { id: 'stripe', name: 'Stripe', final: true }), 'read');
  assert.strictEqual(cls('execute_zapier_read_action', null, { id: 'zapier', name: 'Zapier', final: true }), 'read');
  assert.strictEqual(cls('execute_zapier_write_action', null, { id: 'zapier', name: 'Zapier', final: true }), 'final');
});

test('a name that starts like a read but says it acts is not a read', () => {
  const app = { id: 'shop', name: 'Shop' };
  const table = {
    read: ['get_order', 'list_orders', 'list_refunds', 'search_posts', 'get_message', 'list_comments', 'list_merge_requests', 'check_for_updates',
      'get_checkout_url', 'list_orders_and_refunds', 'find_invoices', 'show_schedule', 'lookup_email', 'count_transfers', 'getUpdates', 'read_page'],
    change: ['get_or_create_payment', 'find_or_create_customer', 'fetch_and_update_row', 'find_and_replace', 'mark_read', 'mark_as_read',
      'read_and_clear', 'get_and_set_status', 'lookup_or_upsert_contact', 'list_then_rename', 'check_and_enable_feature'],
    final: ['check_out_order', 'checkOutCart', 'checkout_cart', 'show_and_delete', 'list_and_delete_users', 'get_and_send_report', 'read_and_delete',
      'view_and_archive', 'fetch_then_publish', 'search_and_purge', 'validate_and_submit', 'preview_and_pay', 'find_and_cancel_booking',
      'post_message', 'buy_item', 'create_comment', 'add_comment', 'create_tweet', 'send_sms', 'create_checkout', 'subscribe_plan',
      'place_bid', 'forward_mail', 'notify_channel', 'withdraw_funds', 'terminate_instance', 'void_invoice', 'sell_shares', 'erase_disk'],
  };
  for (const [want, names] of Object.entries(table))
    for (const n of names) assert.strictEqual(mcp.classify({ name: n }, app), want, n);
  // the app's own "this only reads" is not taken against the name, nor against its own "this destroys"
  assert.strictEqual(mcp.classify({ name: 'delete_page', annotations: { readOnlyHint: true } }, app), 'final');
  assert.strictEqual(mcp.classify({ name: 'create_page', annotations: { readOnlyHint: true } }, app), 'change');
  assert.strictEqual(mcp.classify({ name: 'tidy', annotations: { readOnlyHint: true, destructiveHint: true } }, app), 'final');
  assert.strictEqual(mcp.classify({ name: 'export_report', annotations: { readOnlyHint: true } }, app), 'read');
});

test('only a read goes through without his yes or his leave, and a class nobody gave is not a read', () => {
  const was = process.env.APPS_FINAL; delete process.env.APPS_FINAL;
  try {
    assert.strictEqual(mcp.allowed('read', {}), true);
    assert.strictEqual(mcp.allowed('change', {}), false);
    assert.strictEqual(mcp.allowed('change', { changes: true }), true);
    for (const cls of ['final', undefined, null, '', 'Read', { error: 'x' }]) assert.strictEqual(mcp.allowed(cls, { changes: true }), false, String(cls));
  } finally { if (was !== undefined) process.env.APPS_FINAL = was; }
});

test('every built-in tool says what it does', () => {
  const tools = require('../agent/folder-tools').TOOLS.concat([require('../agent/folder-code').tool()], require('../agent/shopify-tools').TOOLS, require('../agent/spotify-tools').TOOLS);
  assert.ok(tools.length > 10);
  for (const t of tools) assert.ok(['read', 'change', 'final'].includes(t.cls), t.name + ': ' + t.cls);
  // a built-in call is classed by the one function call() asks
  assert.strictEqual(mcp.callClass({ app: { dir: '/x' }, name: 'remove_file', cls: 'final' }), 'final');
  assert.ok(mcp.callClass({ app: { spotify: true }, name: 'no_such_tool' }).error);
});

test('tool names carry the app in front and stay unlike each other when cut short', () => {
  const taken = new Set();
  assert.strictEqual(mcp.exposedName({ id: 'notion' }, 'notion-search', taken), 'notion__notion-search');
  const long = 'a'.repeat(80);
  const one = mcp.exposedName({ id: 'x' }, long, taken), two = mcp.exposedName({ id: 'x' }, long + 'b', taken);
  assert.ok(one.length <= 64 && two.length <= 64 && one !== two);
  assert.match(mcp.exposedName({ id: 'x' }, 'odd name/with.dots', taken), /^x__[A-Za-z0-9_-]+$/);
});

test('an answer that comes as a stream of events is read', () => {
  assert.deepStrictEqual(mcp.eventMessage('event: message\ndata: {"jsonrpc":"2.0","id":3,"result":{}}'), { jsonrpc: '2.0', id: 3, result: {} });
  assert.strictEqual(mcp.eventMessage(': keep-alive'), null);
  assert.strictEqual(mcp.eventMessage('data: not json'), null);
});

// a stand-in app server: three tools, answers tools/call as a stream, wants the token on every call
function fakeApp(calls) {
  const tools = [{ name: 'search', description: 'Find pages', inputSchema: { type: 'object', properties: { q: { type: 'string' } } } },
    { name: 'create_page', description: 'Make a page', inputSchema: { type: 'object', properties: {} } },
    { name: 'delete_page', description: 'Delete a page', inputSchema: { type: 'object', properties: {} } }];
  return http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      if (req.headers.authorization !== 'Bearer tok-1') { res.writeHead(401); return res.end(); }
      const m = JSON.parse(body);
      if (m.id == null) { res.writeHead(202); return res.end(); }
      if (m.method === 'initialize') { res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 's1' }); return res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-06-18', capabilities: {} } })); }
      assert.strictEqual(req.headers['mcp-session-id'], 's1');
      if (m.method === 'tools/list') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { tools } })); }
      if (!(m.params.arguments && m.params.arguments.q === 'in pieces')) calls.push(m.params.name);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      if (m.params.arguments && m.params.arguments.q === 'in pieces') { // a line end cut in two, on a stream the server keeps open
        res.write('event: message\r\ndata: ' + JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'did it in pieces' }] } }) + '\r\n\r');
        return setTimeout(() => res.write('\n'), 50);
      }
      res.write('event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\n\n');
      res.end('event: message\r\ndata: ' + JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'did ' + m.params.name }] } }) + '\r\n\r\n');
    });
  });
}
test('a run reads freely; changes follow his switch; deleting waits for his yes', async () => {
  const calls = [], server = fakeApp(calls);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'apps-')), 'apps.json');
  const write = (changes) => fs.writeFileSync(file, JSON.stringify([{ id: 'notion', name: 'Notion', url: 'http://127.0.0.1:' + server.address().port + '/mcp', token: 'tok-1', changes }]));
  process.env.APPS_FILE = file; process.env.APPS_FINAL = '0';
  try {
    write(false); mcp.state.clear();
    const tools = await mcp.listTools();
    assert.deepStrictEqual(tools.map((t) => t.name), ['list_apps', 'notion__search', 'notion__create_page', 'notion__delete_page']);
    assert.match(tools[1].description, /^Notion: Find pages$/);
    assert.match(tools[3].description, /Waits for his yes/);
    assert.strictEqual((await mcp.call('notion__search', { q: 'x' })).content[0].text, 'did search');
    const pieces = await Promise.race([mcp.call('notion__search', { q: 'in pieces' }), new Promise((r) => setTimeout(() => r(null), 3000))]);
    assert.strictEqual(pieces && pieces.content[0].text, 'did it in pieces');
    await assert.rejects(mcp.call('notion__create_page', {}), /waits for his yes/);
    await assert.rejects(mcp.call('notion__delete_page', {}), /waits for his yes/);
    await assert.rejects(mcp.call('notion__nope', {}), /no tool called/);
    // he let this app make changes: making goes through, deleting still waits
    write(true); await mcp.listTools();
    assert.strictEqual((await mcp.call('notion__create_page', {})).content[0].text, 'did create_page');
    await assert.rejects(mcp.call('notion__delete_page', {}), /waits for his yes/);
    // a run his yes started
    write(false); process.env.APPS_FINAL = '1'; await mcp.listTools();
    assert.strictEqual((await mcp.call('notion__delete_page', {})).content[0].text, 'did delete_page');
    assert.deepStrictEqual(calls, ['search', 'create_page', 'delete_page']);
    // a token the app no longer takes: the tool says to connect again, and nothing else is offered
    fs.writeFileSync(file, JSON.stringify([{ id: 'notion', name: 'Notion', url: 'http://127.0.0.1:' + server.address().port + '/mcp', token: 'old' }]));
    mcp.state.clear();
    assert.deepStrictEqual((await mcp.listTools()).map((t) => t.name), ['list_apps']);
    assert.match((await mcp.call('list_apps')).content[0].text, /sign-in has run out/);
  } finally { delete process.env.APPS_FILE; delete process.env.APPS_FINAL; mcp.state.clear(); server.close(); }
});

/* ---------- the sign-in ---------- */
const json = (o, status = 200, headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: { get: (k) => headers[k.toLowerCase()] || null }, json: async () => o });
// a stand-in for an app's server and its sign-in server
function fakeSignIn(seen = {}) {
  return async (url, opts = {}) => {
    const u = String(url);
    if (u === 'https://app.example.com/mcp') return json(null, 401, { 'www-authenticate': 'Bearer resource_metadata="https://app.example.com/.well-known/oauth-protected-resource/mcp"' });
    if (u === 'https://app.example.com/.well-known/oauth-protected-resource/mcp') return json({ resource: 'https://app.example.com/mcp', authorization_servers: ['https://login.example.com'], scopes_supported: ['read', 'write'] });
    if (u === 'https://login.example.com/.well-known/oauth-authorization-server') return json({ authorization_endpoint: 'https://login.example.com/authorize', token_endpoint: 'https://login.example.com/token',
      registration_endpoint: 'https://login.example.com/register', code_challenge_methods_supported: ['S256'], scopes_supported: ['read', 'write', 'offline_access'] });
    if (u === 'https://login.example.com/register') { seen.registered = JSON.parse(opts.body); seen.registrations = (seen.registrations || 0) + 1; return json({ client_id: 'client-1' }, 201); }
    if (u === 'https://login.example.com/token') {
      const p = new URLSearchParams(opts.body); seen.token = Object.fromEntries(p);
      if (p.get('grant_type') === 'refresh_token') return p.get('refresh_token') === 'r-1' ? json({ access_token: 'a-2', refresh_token: 'r-2', expires_in: 3600 }) : json({ error: 'invalid_grant' }, 400);
      return p.get('code') === 'the-code' && p.get('code_verifier') ? json({ access_token: 'a-1', refresh_token: 'r-1', expires_in: 3600 }) : json({ error: 'invalid_grant' }, 400);
    }
    return json(null, 404);
  };
}

test('where an app signs in is read from its own refusal', async () => {
  const d = await auth.discover('https://app.example.com/mcp', fakeSignIn());
  assert.deepStrictEqual(d, { resource: 'https://app.example.com/mcp', authorizationEndpoint: 'https://login.example.com/authorize', tokenEndpoint: 'https://login.example.com/token',
    registrationEndpoint: 'https://login.example.com/register', scope: 'read write offline_access' });
  await assert.rejects(auth.discover('http://app.example.com/mcp', fakeSignIn()), /https/);
  await assert.rejects(auth.discover('https://nothing.example.com/mcp', fakeSignIn()), /error \(404\)/);
  // a sign-in server that would take the code over plain http is refused
  const plain = async (url) => String(url).includes('oauth-authorization-server') ? json({ authorization_endpoint: 'https://login.example.com/a', token_endpoint: 'http://login.example.com/token' }) : fakeSignIn()(url);
  await assert.rejects(auth.discover('https://app.example.com/mcp', plain), /not https/);
});

test('the whole sign-in: register, the browser comes back with a code, the code becomes tokens', async () => {
  const seen = {};
  let opened;
  const openExternal = async (u) => {
    opened = new URL(u);
    // the "browser": signs in and comes back to the local address
    const back = new URL(opened.searchParams.get('redirect_uri'));
    back.searchParams.set('code', 'the-code'); back.searchParams.set('state', opened.searchParams.get('state'));
    const wrong = new URL(back); wrong.searchParams.set('state', 'someone-else');
    assert.strictEqual((await fetch(wrong)).status, 400, 'an answer for another sign-in is turned away');
    assert.strictEqual((await fetch(back)).status, 200);
  };
  const r = await auth.connect({ url: 'https://app.example.com/mcp', name: 'Example', openExternal, fetch: fakeSignIn(seen) });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(opened.origin + opened.pathname, 'https://login.example.com/authorize');
  assert.strictEqual(opened.searchParams.get('code_challenge_method'), 'S256');
  assert.strictEqual(opened.searchParams.get('resource'), 'https://app.example.com/mcp');
  assert.match(opened.searchParams.get('redirect_uri'), /^http:\/\/localhost:\d+\/callback$/);
  assert.deepStrictEqual(seen.registered.redirect_uris, [opened.searchParams.get('redirect_uri')]);
  assert.strictEqual(seen.token.client_id, 'client-1');
  assert.strictEqual(r.app.access_token, 'a-1');
  assert.strictEqual(r.app.refresh_token, 'r-1');
  assert.ok(r.app.expiresAt > Date.now() && r.app.tokenEndpoint === 'https://login.example.com/token' && r.app.clientId === 'client-1');
  // signing in again uses the same client when its port is free
  await new Promise((done) => setTimeout(done, 700)); // the first sign-in lets go of its port once its page has gone out
  const again = await auth.connect({ url: 'https://app.example.com/mcp', name: 'Example', saved: r.app, openExternal, fetch: fakeSignIn(seen) });
  assert.strictEqual(again.ok, true, again.error);
  assert.strictEqual(seen.registrations, 1);
  assert.strictEqual(again.app.redirectPort, r.app.redirectPort);
});

test('he says no in the browser: nothing is kept', async () => {
  const openExternal = async (u) => { const o = new URL(u), back = new URL(o.searchParams.get('redirect_uri')); back.searchParams.set('error', 'access_denied'); back.searchParams.set('state', o.searchParams.get('state')); await fetch(back); };
  const r = await auth.connect({ url: 'https://app.example.com/mcp', openExternal, fetch: fakeSignIn() });
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /chose not to allow/);
});

test('a sign-in is renewed before it runs out, and a dead one says to connect again', async () => {
  const s = { url: 'https://app.example.com/mcp', clientId: 'client-1', tokenEndpoint: 'https://login.example.com/token', access_token: 'a-1', refresh_token: 'r-1', expiresAt: Date.now() + 60 * 1000 };
  assert.strictEqual(auth.stale(s), true);
  assert.strictEqual(auth.stale(Object.assign({}, s, { expiresAt: Date.now() + 3600 * 1000 })), false);
  assert.strictEqual(auth.stale(Object.assign({}, s, { expiresAt: 0 })), false);
  const t = await auth.refresh(s, fakeSignIn());
  assert.strictEqual(t.access_token, 'a-2');
  assert.strictEqual(t.refresh_token, 'r-2', 'the new refresh token replaces the old');
  await assert.rejects(auth.refresh(Object.assign({}, s, { refresh_token: 'used-up' }), fakeSignIn()), (e) => e.gone === true);
  await assert.rejects(auth.refresh({ access_token: 'x' }, fakeSignIn()), (e) => e.gone === true);
});

/* ---------- the page's list ---------- */
test('connected apps come first, then each group; the search box narrows it', () => {
  const apps = [{ id: 'a', name: 'Notion', group: 'Notes', about: 'Pages' }, { id: 'b', name: 'Todoist', group: 'Tasks', about: 'Tasks', connected: true },
    { id: 'c', name: 'Dropbox', group: 'Notes', about: 'Files' }];
  assert.deepStrictEqual(appsShown(apps, '').map((r) => r.head || r.name), ['Connected', 'Todoist', 'Notes', 'Notion', 'Dropbox']);
  assert.deepStrictEqual(appsShown(apps, 'drop').map((r) => r.head || r.name), ['Notes', 'Dropbox']);
  assert.deepStrictEqual(appsShown(apps, 'zzz'), []);
  assert.deepStrictEqual(appsShown(apps, '', 'on').map((r) => r.head || r.name), ['Connected', 'Todoist']);
  assert.deepStrictEqual(appsShown(apps, '', 'off').map((r) => r.head || r.name), ['Notes', 'Notion', 'Dropbox']);
  const out = apps.concat([{ id: 'd', name: 'Canva', group: 'Design', about: 'Designs', problem: 'Its sign-in ran out. Connect it again.' }]);
  assert.deepStrictEqual(appsShown(out, '').map((r) => r.head || r.name), ['Needs attention', 'Canva', 'Connected', 'Todoist', 'Notes', 'Notion', 'Dropbox']);
});

test('each app says in plain words what the Agent may do in it', () => {
  assert.strictEqual(appsLine({ about: 'Pages' }), 'Pages');
  assert.match(appsLine({ connected: true }), /any change waits for your yes/);
  assert.match(appsLine({ connected: true, changes: true }), /make or edit things; deleting and sending wait/);
  assert.match(appsLine({ connected: true, final: true, changes: true }), /every change waits/);
  assert.match(appsLine({ problem: 'Its sign-in ran out. Connect it again.' }), /Connect it again/);
});
