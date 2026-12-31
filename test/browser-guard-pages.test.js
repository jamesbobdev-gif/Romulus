/* What waits for his yes because of the page or the address, not the button's words (agent/page-rules.js), when the launcher
   forgets what a page's buttons are called (agent/page-refs.js), and what ordinary browsing still does without asking. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
for (const k of ['LOCK', 'MAIL', 'APPROVED', 'APPROVED_HOSTS', 'SPENT', 'HOSTS', 'SHOP', 'TAB']) delete process.env['TASKS_BROWSER_' + k];
const PROXY = require.resolve('../agent/browser-proxy.js');
const proxy = require('../agent/browser-proxy.js');
const refs = proxy.pageRefs;
let id = 0;
const call = (name, args) => ({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args || {} } });
const snap = (lines, url) => { const c = call('browser_snapshot'); refs.sent(c); refs.answered({ id: c.id, result: { content: [{ type: 'text', text: '### Page\n- Page URL: ' + url + '\n### Snapshot\n```yaml\n' + lines.join('\n') + '\n```' }] } }); };
const verdict = (name, args, here, p = proxy) => p.pageRefs.refusal(call(name, args), here) || p.buyRefusal(call(name, args), here);
const press = (line, here) => { snap([].concat(line), here); return verdict('browser_click', { target: 'e1' }, here); };
const button = (name) => '- button "' + name + '" [ref=e1]';
const open = (url) => proxy.buyRefusal(call('browser_navigate', { url }), null);
const YES = /Not without a yes/;
test.beforeEach(() => { refs.forget(); proxy.resetSpent(); });

test('a page that lets an app into his account waits, whatever its button is called', () => {
  for (const here of ['https://accounts.google.com/signin/oauth/consent?authuser=0', 'https://accounts.google.com/v3/signin/challenge', 'https://github.com/login/oauth/authorize?client_id=x', 'https://github.com/login/%6Fauth/authorize',
    'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', 'https://www.facebook.com/v19.0/dialog/oauth', 'https://www.linkedin.com/oauth/v2/authorization', 'https://app.example.com/-/oauth_authorize', 'https://id.example.com/u/consent',
    'https://example.com/connect?scope=all&client_id=9', 'https://github.com/login/device'])
    for (const name of ['Allow', 'Continue', 'Next', 'Authorize example-app', 'OK', 'Got everything']) assert.match(String(press(button(name), here)), YES, name + ' on ' + here);
  const here = 'https://accounts.google.com/signin/oauth/consent';
  // the word inside the button, a tick box, a link that reads like the button
  assert.match(String(press(['- button "Continue":', '  - generic [ref=e1]: Continue'], here)), YES);
  assert.match(String(press('- checkbox "See your files" [ref=e1]', here)), YES);
  assert.match(String(press('- link "Continue" [ref=e1]', here)), YES);
  snap(['- checkbox "See your files" [ref=e1]'], here);
  assert.match(String(verdict('browser_fill_form', { fields: [{ target: 'e1', name: 'x', type: 'checkbox', value: 'true' }] }, here)), YES);
  for (const name of ['Cancel', 'Deny', 'Back', 'Learn more', 'No thanks']) assert.strictEqual(press(button(name), here), null, name);
  assert.strictEqual(press('- link "Privacy policy" [ref=e1]', here), null);
});

test('pages about signing in, keys and billing wait; other account pages do not', () => {
  for (const here of ['https://github.com/settings/keys', 'https://github.com/settings/ssh/new', 'https://github.com/settings/tokens/new', 'https://github.com/me/repo/settings/keys/new', 'https://example.com/account/security', 'https://example.com/settings/billing/plans',
    'https://example.com/account/change-password', 'https://myaccount.google.com/', 'https://example.com/-/user_settings/personal_access_tokens', 'https://example.com/app#/settings/api-keys'])
    for (const name of ['Continue', 'Add', 'Save', 'Turn on']) assert.match(String(press(button(name), here)), YES, name + ' on ' + here);
  for (const name of ['Apply', 'Save', 'Update', 'OK']) assert.match(String(press(button(name), 'https://example.com/account/settings')), YES, name);
  for (const [name, here] of [['Edit', 'https://github.com/settings/keys'], ['Upload photo', 'https://example.com/settings/profile'], ['Reorder', 'https://shop.example.com/account/orders'], ['Continue', 'https://shop.example.com/account/addresses/new'],
    ['Load more', 'https://news.example.com/security/'], ['Next', 'https://shop.example.com/browse/security-cameras'], ['Add to cart', 'https://shop.example.com/keys'], ['Continue', 'https://blog.example.com/what-is-oauth-explained']])
    assert.strictEqual(press(button(name), here), null, name + ' on ' + here);
});

test('a button with no name waits at a checkout and nowhere else', () => {
  const pay = 'https://shop.example.com/checkout', none = '- button [ref=e1]';
  assert.match(String(press(none, pay)), /has no name/);
  assert.match(String(press(['- button [ref=e9]:', '  - img [ref=e1]'], pay)), /has no name/);
  assert.match(String(press('- button "\ue90a" [ref=e1]', pay)), /has no name/); // an icon font's letter
  assert.match(String(press('- link [ref=e1] [cursor=pointer]', pay)), /has no name/);
  snap([none], pay); assert.match(String(proxy.buyRefusal(call('browser_click', { target: 'e1' }), null)), /has no name/); // the address could not be read
  for (const here of ['https://shop.example.com/', 'https://shop.example.com/item/1', 'https://shop.example.com/cart']) assert.strictEqual(press(none, here), null, here);
  for (const line of ['- button "+" [ref=e1]', '- textbox [ref=e1]', '- radio [ref=e1]', '- combobox [ref=e1]', button('Continue to shipping'), button('Edit'), ['- link [ref=e1]:', '  - /url: /item/1']]) assert.strictEqual(press(line, pay), null, String(line));
});

test('the last-step words that were missing wait on any page', () => {
  const here = 'https://example.com/things/1';
  for (const name of ['Allow', 'Approve', 'Grant', 'Finish', 'Upgrade', 'Install', 'Merge', 'Yes', 'Follow', 'Save changes', 'Add key', 'Authorize app', 'Allow access', 'Grant access', 'Add SSH key', 'Add deploy key', 'Generate token', 'Generate new token', 'Regenerate secret',
    'Create API key', 'Merge pull request', 'Squash and merge', 'Upgrade to Pro', 'Upgrade my plan', 'Change plan', 'Change password', 'Update email', 'Wire funds', 'Approve request']) assert.match(String(press(button(name), here)), YES, name);
  for (const name of ['Allowed sizes', 'Yes, show me more', 'Installation guide', 'Finishes', 'Wire shelving', 'Upgrade your kitchen', 'Key features', 'Followers', 'Change store', 'Merge sort explained', 'Authorized dealers'])
    assert.strictEqual(press(button(name), here), null, name);
});

test('an address that acts by being opened waits, typed or behind a link', () => {
  const acts = ['https://example.com/account/delete?confirm=1', 'https://github.com/settings/x/delete?confirm=1', 'https://example.com/unsubscribe?all=1', 'https://example.com/orders/12/cancel', 'https://example.com/cancel-subscription', 'https://example.com/deleteAccount',
    'https://example.com/a/%64elete', 'https://example.com/email/confirm/abc', 'https://example.com/x?action=delete&id=5', 'https://example.com/x?do=unsubscribe', 'https://example.com/x?delete=5', 'https://example.com/x?confirm=yes', 'https://example.com/x?confirmation_token=abc',
    'https://unsubscribe.example.com/u/1', 'https://example.com/one-click/12', 'https://example.com/support/tickets/9/delete', 'https://example.com/app#/account/delete'];
  for (const url of acts) {
    assert.match(String(open(url)), YES, url);
    assert.match(String(proxy.buyRefusal(call('browser_tabs', { action: 'new', url }), null)), YES, 'tab: ' + url);
    assert.match(String(press(['- link "Read more" [ref=e1]:', '  - /url: ' + url], 'https://blog.example.com/a')), YES, 'link: ' + url);
  }
  // the cart's own addresses are free; an address that only ends in a cart, or names one after its #, is not
  for (const url of ['https://news.example.com/account/delete#/cart', 'https://news.example.com/unsubscribe?u=1#/bag', 'https://news.example.com/prefs?unsubscribe=1#/cart/remove',
    'https://news.example.com/unsubscribe.php/cart', 'https://unsubscribe.example.com/u/1#/basket']) assert.match(String(open(url)), YES, url);
  for (const url of ['https://shop.example.com/#/cart/remove/3', 'https://shop.example.com/cart/items/4/delete', 'https://shop.example.com/bag?remove=7']) assert.strictEqual(open(url), null, url);
  // also for a picture in the link, and an address without its site
  assert.match(String(press(['- link "Read more" [ref=e9]:', '  - /url: /account/delete?confirm=1', '  - img "x" [ref=e1]'], 'https://example.com/')), YES);
});

test('ordinary addresses open without asking', () => {
  for (const url of ['https://www.google.com/search?q=cancel+my+subscription', 'https://example.com/search?q=delete%20account&page=2', 'https://example.com/how-to-cancel-a-flight', 'https://example.com/help/cancel-your-order', 'https://help.example.com/articles/delete-account', 'https://example.com/cancellation-policy',
    'https://example.com/blog/remove-stains', 'https://shop.example.com/cart/remove?id=4', 'https://shop.example.com/cart?action=remove', 'https://www.amazon.com/gp/buy/spc/handlers/display.html', 'https://shop.example.com/checkout?step=2', 'https://example.com/list?mode=grid&action=view',
    'https://example.com/confirmation/123', 'https://example.com/account/orders', 'https://shop.example.com/mug?action=buy', 'about:blank']) {
    assert.strictEqual(open(url), null, url);
    assert.strictEqual(press(['- link "Read more" [ref=e1]:', '  - /url: ' + url], 'https://example.com/'), null, 'link: ' + url);
  }
});

test('ordinary browsing asks for nothing', () => {
  const at = (name, here) => assert.strictEqual(press(button(name), here), null, name + ' on ' + here);
  for (const name of ['Search', 'Next', 'Next page', 'Previous', 'Load more', 'Continue reading', 'Show more', 'Filter', 'Apply filters', 'Sort by price', 'Brand: Acme', 'Clear all', 'Menu', 'Sign in', 'Got it', 'OK', 'Close', 'Close dialog', 'Dismiss', 'No thanks', 'Not now', 'Maybe later', 'X',
    'Accept all', 'Accept all cookies', 'Accept cookies', 'Reject all', 'Allow all cookies', 'Cookie settings', 'Save preferences', 'Add to cart', 'Add to bag', 'Add to list', 'Continue'])
    for (const here of ['https://shop.example.com/', 'https://shop.example.com/browse/mugs?page=2', 'https://news.example.com/2026/story']) at(name, here);
  for (const name of ['View cart', 'Checkout options', 'Update quantity', 'Continue shopping']) at(name, 'https://shop.example.com/cart');
  // a form, up to its last step
  const form = 'https://jobs.example.com/postings/12/apply';
  snap(['- textbox "First name" [ref=e1]', '- combobox "State" [ref=e2]', '- radio "Full time" [ref=e3]', '- checkbox "I can start in May" [ref=e4]', '- button "Next" [ref=e5]', '- button "Continue" [ref=e6]', '- button "Submit application" [ref=e7]'], form);
  assert.strictEqual(verdict('browser_type', { target: 'e1', text: 'Sam' }, form), null);
  assert.strictEqual(verdict('browser_select_option', { target: 'e2', values: ['Ohio'] }, form), null);
  assert.strictEqual(verdict('browser_fill_form', { fields: [{ target: 'e1', name: 'First name', type: 'textbox', value: 'Sam' }, { target: 'e3', name: 'Full time', type: 'radio', value: 'true' }, { target: 'e4', name: 'May', type: 'checkbox', value: 'true' }] }, form), null);
  for (const r of ['e1', 'e2', 'e3', 'e4', 'e5', 'e6']) assert.strictEqual(verdict('browser_click', { target: r }, form), null, r);
  assert.match(verdict('browser_click', { target: 'e7' }, form), YES);
});

test('what a button is called is forgotten after anything that can change the page', () => {
  const shop = 'https://shop.example.com/item/1', gone = /not a ref from the last snapshot/;
  const start = () => snap(['- link "Home" [ref=e5]', '- textbox "Name" [ref=e6]', '- searchbox "Search" [ref=e7]'], shop);
  const known = () => verdict('browser_click', { target: 'e5' }, shop);
  for (const [tool, args] of [['browser_click', { target: 'e5' }], ['browser_press_key', { key: 'Enter' }], ['browser_press_key', { key: '\n' }], ['browser_press_key', { key: 'Tab' }], ['browser_type', { target: 'e7', text: 'x', submit: true }], ['browser_type', { target: 'e7', text: 'x', slowly: true }],
    ['browser_select_option', { target: 'e6', values: ['a'] }], ['browser_hover', { target: 'e5' }], ['browser_drag', { startTarget: 'e5', endTarget: 'e6' }], ['browser_handle_dialog', { accept: false }], ['browser_file_upload', {}], ['browser_wait_for', { time: 1 }]]) {
    start(); refs.sent(call(tool, args)); assert.match(String(known()), gone, tool + ' ' + JSON.stringify(args));
  }
  // filling a form field by field goes on from one snapshot, and looking changes nothing
  for (const [tool, args] of [['browser_type', { target: 'e6', text: 'Sam' }], ['browser_fill_form', { fields: [{ target: 'e6', name: 'Name', type: 'textbox', value: 'Sam' }] }], ['browser_press_key', { key: 'a' }], ['browser_take_screenshot', {}], ['browser_tabs', { action: 'list' }]]) {
    start(); refs.sent(call(tool, args)); assert.strictEqual(known(), null, tool);
  }
  // the page moved on by itself
  start(); assert.match(String(verdict('browser_click', { target: 'e5' }, 'https://shop.example.com/checkout')), /page changed since the last snapshot/);
  start(); assert.strictEqual(verdict('browser_click', { target: 'e5' }, shop + '#reviews'), null);
});

test('one yes covers one such step, on the site it was about', () => {
  const load = (env) => { Object.assign(process.env, env); delete require.cache[PROXY]; const p = require(PROXY); for (const k of Object.keys(env)) delete process.env[k]; delete require.cache[PROXY]; return p; };
  const p = load({ TASKS_BROWSER_APPROVED: '1', TASKS_BROWSER_APPROVED_HOSTS: '["github.com"]' }), here = 'https://github.com/login/oauth/authorize';
  p.learnRefs(button('Continue'));
  const c = call('browser_click', { target: 'e1' });
  assert.match(String(p.buyRefusal(c, 'https://accounts.google.com/signin/oauth/consent')), /His yes was about github\.com/);
  assert.strictEqual(p.buyRefusal(c, here), null);
  assert.strictEqual(p.noteAction(c, here), true);
  assert.match(String(p.buyRefusal(c, here)), /fresh yes/);
  p.resetSpent();
  const go = call('browser_navigate', { url: 'https://github.com/x/unsubscribe' });
  assert.match(String(p.buyRefusal(call('browser_navigate', { url: 'https://example.com/unsubscribe' }), null)), YES);
  assert.strictEqual(p.buyRefusal(go, null), null);
  assert.strictEqual(p.noteAction(go, null), true);
  assert.match(String(p.buyRefusal(go, null)), /fresh yes/);
});

test('a very long address does not hold the launcher up', () => {
  const t = Date.now();
  for (const tail of ['a_'.repeat(3000) + '!', 'a-'.repeat(3000), '/settings'.repeat(800), '-a'.repeat(3000)]) { press(button('Next'), 'https://example.com/settings/' + tail); open('https://example.com/settings/' + tail); }
  assert.ok(Date.now() - t < 2000, 'took ' + (Date.now() - t) + ' ms');
});

/* The launcher itself, between an AI and a stand-in for Playwright: a click opens a checkout whose first button gets the ref the home link had */
test('through the running launcher: a click, then the same ref on the new page', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-pages-')), log = path.join(dir, 'log');
  const fake = path.join(dir, 'cli.js');
  fs.writeFileSync(fake, `const fs = require('fs'); let url = 'https://shop.example.com/', buf = '';
    const page = () => url.endsWith('checkout') ? '- button "Place order" [ref=e5]' : '- link "Home" [ref=e5]\\n- link "Bag" [ref=e9]';
    process.stdin.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
      const n = m.params.name, a = m.params.arguments; let text = '### Result\\nok';
      if (n === 'browser_tabs') text = '- 0: (current) [Shop](' + url + ')';
      else fs.appendFileSync(${JSON.stringify(log)}, n + ' ' + (a.target || '') + ' ' + url + '\\n');
      if (n === 'browser_click' && a.target === 'e9') url = 'https://shop.example.com/checkout';
      if (n === 'browser_snapshot') text = '### Page\\n- Page URL: ' + url + '\\n### Snapshot\\n\`\`\`yaml\\n' + page() + '\\n\`\`\`';
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text }] } }) + '\\n'); } });`);
  const up = http.createServer((q, r) => r.end('{}')); await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const p = spawn(process.execPath, [PROXY, fake, 'remote', 'unused', String(up.address().port)], { stdio: ['pipe', 'pipe', 'inherit'] });
  try {
    let buf = ''; const waiting = {};
    p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (waiting[m.id]) waiting[m.id](m.result); } });
    const ask = (name, args) => new Promise((resolve) => { const c = call(name, args); waiting[c.id] = (r) => resolve(r.content[0].text); p.stdin.write(JSON.stringify(c) + '\n'); });
    await ask('browser_snapshot');
    assert.match(await ask('browser_click', { target: 'e9' }), /ok/);
    assert.match(await ask('browser_click', { target: 'e5', element: 'Home' }), /not a ref from the last snapshot/);
    assert.match(await ask('browser_snapshot'), /Place order/);
    assert.match(await ask('browser_click', { target: 'e5', element: 'Home' }), /places the order/);
    assert.ok(!/browser_click e5/.test(fs.readFileSync(log, 'utf8')), 'Playwright never got the second click');
  } finally { p.kill(); up.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
