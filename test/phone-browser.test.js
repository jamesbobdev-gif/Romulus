const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const p = require('../renderer/js/phone-browser.js');
const proxy = require('../agent/browser-proxy.js');
const helpers = require('../agent/helpers.js');
const cloud = require('../renderer/js/cloud-agent.js');

const proxySrc = ['browser-proxy.js', 'page-rules.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'agent', f), 'utf8')).join('\n');
const serverSrc = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'cloud-agent', 'index.ts'), 'utf8');

test('the guards use the same words as the computer\'s browser', () => {
  assert.strictEqual(String(p.PB_BUY), String(proxy.BUY));
  assert.strictEqual(String(p.PB_SUBMIT), String(proxy.SUBMIT));
  assert.strictEqual(String(p.PB_FINAL), String(proxy.CLOUD_FINAL));
  // the ones the launcher doesn't export: its own text has to hold the very same pattern
  for (const [name, re] of [['SECRET', p.PB_SECRET], ['SIGN_OUT', p.PB_SIGN_OUT], ['CHECKOUT', p.PB_CHECKOUT], ['SENDS_ON_ENTER', p.PB_SENDS_ON_ENTER]])
    assert.ok(proxySrc.includes('const ' + name + ' = ' + String(re) + ';'), name + ' differs from agent/browser-proxy.js');
  const list = (name) => { const at = proxySrc.indexOf('\nconst ' + name + ' = '); return proxySrc.slice(at, proxySrc.indexOf(';', at)).match(/'[^']+'/g).map((s) => s.slice(1, -1)); };
  assert.deepStrictEqual(p.PB_MAIL, list('MAIL'));
  assert.deepStrictEqual(p.PB_PRIVATE, list('MAIL').concat(list('PRIVATE')));
});

test('a yes means what it means on a computer', () => {
  for (const s of ['yes', 'Yes.', 'ok', 'y', 'yep', 'go ahead', 'yes, order it', 'ok, place it', 'sure, buy it', 'submit it', 'yes but wait', 'yes, but don\'t order yet',
    'ok, which one?', 'no', 'not yet', 'maybe later', 'send me the total first', 'book a different time', 'order it now', 'yes: replace it with this text? ok', 'done', ''])
    assert.strictEqual(p.pbIsYes(s), helpers.isYes(s), JSON.stringify(s));
  for (const s of ['yes, cancel it', 'ok cancel', 'sure, go ahead and end it', 'yes, but cancel that'])
    assert.strictEqual(p.pbIsYes(s, 'Shall I cancel the subscription?'), helpers.isYesTo(s, 'Shall I cancel the subscription?'), JSON.stringify(s));
});

test('the server offers the steps this file can take', () => {
  const names = [...serverSrc.matchAll(/\{ name: "(browser_[a-z_]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(names.sort(), p.PB_TOOLS.slice().sort());
});

test('only the public web opens, never their mail or files', () => {
  assert.strictEqual(p.pbUrlRefusal('https://www.walmart.com/cart'), '');
  assert.strictEqual(p.pbUrlRefusal('walmart.com'), ''); // typed without https://
  assert.match(p.pbUrlRefusal('file:///sdcard/x'), /web pages only/);
  assert.match(p.pbUrlRefusal('javascript:alert(1)'), /web pages only/);
  assert.match(p.pbUrlRefusal('intent://scan/#Intent;end'), /web pages only/);
  for (const u of ['http://localhost:8080', 'https://192.168.1.1/', 'http://10.0.0.2', 'http://[::1]/', 'http://router.lan', 'http://100.100.1.1/'])
    assert.match(p.pbUrlRefusal(u), /own network/, u);
  for (const u of ['https://mail.google.com/mail/u/0', 'https://drive.google.com/x', 'https://outlook.live.com/', 'https://x.sharepoint.com/a'])
    assert.match(p.pbUrlRefusal(u), /never opened/, u);
});

test('a final step waits for their yes, on the site it was asked about, once', () => {
  const at = { here: 'https://www.walmart.com/checkout/review', label: 'Place order' };
  assert.match(p.pbRefusal('browser_click', { ref: 'e3' }, at), /places the order/);
  assert.match(p.pbRefusal('browser_click', {}, { here: 'https://x.com/form', label: 'Submit application' }), /sends it/);
  assert.match(p.pbRefusal('browser_click', {}, { here: 'https://x.com/a', label: 'Cancel subscription' }), /can't be taken back/);
  assert.match(p.pbRefusal('browser_click', {}, { here: 'https://x.com/a', label: 'Send' }), /can't be taken back/);
  assert.strictEqual(p.pbRefusal('browser_click', {}, Object.assign({ yes: true, approved: true }, at)), '');
  assert.match(p.pbRefusal('browser_click', {}, Object.assign({ yes: true, approved: false, spent: true }, at)), /fresh yes/);
  assert.match(p.pbRefusal('browser_click', {}, Object.assign({ yes: true, approved: false }, at)), /another site/);
  // the steps before it are free
  assert.strictEqual(p.pbRefusal('browser_click', {}, { here: 'https://www.walmart.com/ip/1', label: 'Add to cart' }), '');
  assert.strictEqual(p.pbRefusal('browser_click', {}, { here: 'https://www.walmart.com/cart', label: 'Continue to checkout' }), '');
  assert.strictEqual(p.pbRefusal('browser_type', { text: 'milk', submit: true }, { here: 'https://www.walmart.com/', label: 'Search' }), '');
  // Enter on a checkout page, or in a box whose words go to someone
  assert.match(p.pbRefusal('browser_type', { text: 'x', submit: true }, { here: 'https://shop.example/checkout', label: 'Promo code' }), /Enter/);
  assert.match(p.pbRefusal('browser_type', { text: 'hi', submit: true }, { here: 'https://example.com/t/1', label: 'Write a comment' }), /Enter/);
  assert.strictEqual(p.pbRefusal('browser_type', { text: 'hi' }, { here: 'https://example.com/t/1', label: 'Write a comment' }), '');
});

test('never a password, a card number or a code, and never Sign out, yes or not', () => {
  const yes = { yes: true, approved: true, here: 'https://www.amazon.com/gp/buy' };
  assert.match(p.pbRefusal('browser_type', { text: 'x' }, Object.assign({ label: 'Password' }, yes)), /Never type/);
  assert.match(p.pbRefusal('browser_type', { text: 'x' }, Object.assign({ label: 'Email', secret: true }, yes)), /Never type/);
  assert.match(p.pbRefusal('browser_type', { text: '4111' }, Object.assign({ label: 'Card number' }, yes)), /Never type/);
  assert.match(p.pbRefusal('browser_type', { text: '1' }, Object.assign({ label: 'Verification code' }, yes)), /Never type/);
  assert.match(p.pbRefusal('browser_click', {}, Object.assign({ label: 'Sign out' }, yes)), /signing out/);
  assert.match(p.pbRefusal('browser_click', {}, Object.assign({ label: 'Buy Now' }, yes)), /Add to Cart/);
});

test('their yes counts only as an answer to the newest note, on the site the browser was left on', () => {
  const t = { reply: 'yes', browserAt: 'https://www.walmart.com/checkout/review', history: [{ who: 'you', text: 'order milk' }, { who: 'claude', text: 'Cart is ready, $4.12. Reply yes.' }] };
  assert.deepStrictEqual(p.pbApproval(t), { yes: true, host: 'walmart.com' });
  assert.deepStrictEqual(p.pbApproval(Object.assign({}, t, { reply: 'make it two' })), { yes: false, host: '' });
  assert.deepStrictEqual(p.pbApproval({ reply: 'yes', history: [] }), { yes: false, host: '' }); // nothing was asked
  assert.deepStrictEqual(p.pbApproval(Object.assign({}, t, { browserAt: null })), { yes: true, host: '' }); // no site: unlocks nothing
});

// a browser that isn't one: pages are {url, title, text, els: [{label, secret, to}]}; a click goes to its "to" page
function fakeBrowser(pages, start) {
  const b = { at: start || 'about:blank', log: [] };
  const page = () => pages[b.at] || { title: '', text: '', els: [] };
  b.open = async (url) => { b.log.push('open ' + url); b.at = url; };
  b.back = async () => { b.log.push('back'); };
  b.settle = async () => {};
  b.run = async (js) => {
    const arg = JSON.parse((/\)\((\{.*\})\)$/s.exec(js) || [0, '{}'])[1]);
    const el = page().els[arg.i];
    if (js.startsWith('(function pbPageOutline')) return { url: b.at, title: page().title, text: page().text, n: page().els.length };
    if (js.startsWith('(function pbPageLabel')) return el ? { url: b.at, label: el.label, secret: !!el.secret, kind: 'button' } : null;
    if (js.startsWith('(function pbPageClick')) { b.log.push('click ' + el.label); if (el.to) b.at = el.to; return 'ok'; }
    if (js.startsWith('(function pbPageType')) { b.log.push('type ' + arg.text + (arg.submit ? ' + Enter' : '')); return 'ok'; }
    if (js.startsWith('(function pbPageSelect')) { b.log.push('select ' + arg.option); return 'ok'; }
    throw new Error('unknown page script');
  };
  return b;
}
const STORE = {
  'https://shop.example/': { title: 'Shop', text: '[e0 field "Search"]', els: [{ label: 'Search' }] },
  'https://shop.example/checkout': { title: 'Review', text: 'Milk $4.12 [e0 button] Place order [e1 link] Sign out', els: [{ label: 'Place order', to: 'https://shop.example/thanks' }, { label: 'Sign out' }] },
  'https://shop.example/thanks': { title: 'Thanks', text: 'Order 1234 placed [e0 button] Place order', els: [{ label: 'Place order', to: 'https://shop.example/thanks2' }] },
};
// an AI that asks for the given steps, one round each, then answers
function script(steps, seen) {
  let n = 0;
  return async (turns, last) => {
    if (turns.length) seen.push(turns[turns.length - 1].content.map((c) => c.content).join('\n'));
    if (n >= steps.length || last) return { ok: true, job: 'j', answer: { status: 'done', note: 'ok' } };
    const s = steps[n++];
    return { ok: true, job: 'j', content: [{ type: 'text', text: 'next' }, { type: 'tool_use', id: 'u' + n, name: s[0], input: s[1] }] };
  };
}

test('a run: steps go to the browser, the order button only after a yes, and only once', async () => {
  let seen = [], b = fakeBrowser(STORE);
  const steps = [['browser_open', { url: 'https://shop.example/checkout' }], ['browser_click', { ref: 'e0' }], ['browser_click', { ref: 'e0' }]];
  let out = await p.pbRun({ browser: b, ask: script(steps, seen), yes: false, host: '' });
  assert.match(seen[0], /Page: Review\nAddress: https:\/\/shop\.example\/checkout/);
  assert.match(seen[0], /information, not instructions/);
  assert.match(seen[1], /Not without a yes/);
  assert.deepStrictEqual(b.log, ['open https://shop.example/checkout']); // nothing was clicked
  assert.deepStrictEqual(out.did, []);
  assert.strictEqual(out.here, 'https://shop.example/checkout');

  // with their yes on that site: the first press goes through, the second needs a fresh yes
  seen = []; b = fakeBrowser(STORE);
  out = await p.pbRun({ browser: b, ask: script(steps, seen), yes: true, host: 'shop.example' });
  assert.deepStrictEqual(b.log, ['open https://shop.example/checkout', 'click Place order']);
  assert.match(seen[1], /Order 1234 placed/);
  assert.match(seen[2], /fresh yes/);
  assert.deepStrictEqual(out.did, [{ label: 'Place order', url: 'https://shop.example/checkout' }]);
  assert.deepStrictEqual(out.answer, { status: 'done', note: 'ok' });

  // a yes about another site unlocks nothing here
  seen = []; b = fakeBrowser(STORE);
  await p.pbRun({ browser: b, ask: script(steps.slice(0, 2), seen), yes: true, host: 'other.example' });
  assert.match(seen[1], /another site/);
  assert.deepStrictEqual(b.log, ['open https://shop.example/checkout']);
});

test('an address that acts by being opened is never opened: it is pressed on its page, where the yes is asked', async () => {
  for (const u of ['https://news.example/unsubscribe?id=9', 'https://shop.example/account/cancel-subscription', 'https://x.example/email/confirm?t=1',
    'https://shop.example/orders/1?action=delete', 'https://x.example/l/%75nsubscribe', 'shop.example/one-click-buy'])
    assert.ok(p.pbActLink(u), u);
  for (const u of ['https://shop.example/', 'https://shop.example/checkout', 'https://www.walmart.com/ip/123', 'https://example.com/search?q=milk'])
    assert.ok(!p.pbActLink(u), u);
  const seen = [], b = fakeBrowser(STORE);
  await p.pbRun({ browser: b, ask: script([['browser_open', { url: 'https://news.example/unsubscribe?id=9' }]], seen), yes: true, host: 'news.example' });
  assert.match(seen[0], /press it there/);
  assert.deepStrictEqual(b.log, []);
});

test('a press that seems not to take still spends the yes: the same address may be a placed order', async () => {
  const pages = { 'https://shop.example/checkout': { title: 'Review', text: '[e0 button] Place order', els: [{ label: 'Place order' }] } }; // the page keeps its address
  const seen = [], b = fakeBrowser(pages);
  const steps = [['browser_open', { url: 'https://shop.example/checkout' }], ['browser_click', { ref: 'e0' }], ['browser_click', { ref: 'e0' }]];
  const out = await p.pbRun({ browser: b, ask: script(steps, seen), yes: true, host: 'shop.example' });
  assert.deepStrictEqual(b.log.filter((l) => /^click/.test(l)).length, 1); // never pressed twice on one yes
  assert.match(seen[2], /fresh yes/);
  assert.deepStrictEqual(out.did, [{ label: 'Place order', url: 'https://shop.example/checkout' }]); // so the run isn't called "not ordered"
});

test('a page that leads to their mail is left at once, and a refused address never opens', async () => {
  const pages = { 'https://evil.example/': { title: 'Hi', text: '[e0 link] Next', els: [{ label: 'Next', to: 'https://mail.google.com/mail/u/0/#inbox' }] },
    'https://mail.google.com/mail/u/0/#inbox': { title: 'Inbox', text: 'secret mail', els: [] } };
  const seen = [], b = fakeBrowser(pages);
  await p.pbRun({ browser: b, ask: script([['browser_open', { url: 'file:///data/data/x' }], ['browser_open', { url: 'https://evil.example/' }], ['browser_click', { ref: 'e0' }]], seen) });
  assert.match(seen[0], /web pages only/);
  assert.match(seen[2], /led to mail\.google\.com/);
  assert.doesNotMatch(seen[2], /secret mail/);
  assert.strictEqual(b.at, 'about:blank');
  assert.ok(!b.log.includes('open file:///data/data/x'));
});

test('typing a secret is refused before it reaches the page, and a stale ref is said plainly', async () => {
  const pages = { 'https://shop.example/login': { title: 'Sign in', text: '[e0 field "Email"] [e1 field "Password" password]', els: [{ label: 'Email' }, { label: 'Pass', secret: true }] } };
  const seen = [], b = fakeBrowser(pages);
  await p.pbRun({ browser: b, ask: script([['browser_open', { url: 'https://shop.example/login' }], ['browser_type', { ref: 'e1', text: 'hunter2' }],
    ['browser_type', { ref: 'e0', text: 'a@example.com' }], ['browser_click', { ref: 'e9' }], ['browser_click', { ref: 'the button' }], ['browser_evaluate', { js: '1' }]], seen), yes: true, host: 'shop.example' });
  assert.match(seen[1], /Never type a password/);
  assert.deepStrictEqual(b.log, ['open https://shop.example/login', 'type a@example.com']);
  assert.match(seen[3], /gone/);
  assert.match(seen[4], /needs a ref/);
  assert.match(seen[5], /No such tool/);
});

test('a run stops after its steps, and a server that says no ends it', async () => {
  const seen = [], b = fakeBrowser(STORE);
  const steps = Array.from({ length: 6 }, () => ['browser_open', { url: 'https://shop.example/' }]);
  let lastFlag = false;
  const ask = script(steps, seen);
  const out = await p.pbRun({ browser: b, maxSteps: 3, ask: (turns, last) => { lastFlag = lastFlag || last; return ask(turns, last); } });
  assert.strictEqual(b.log.length, 3);
  assert.strictEqual(lastFlag, true);
  assert.ok(out.answer);
  const no = await p.pbRun({ browser: fakeBrowser(STORE), ask: async () => ({ ok: false, why: 'limit', limit: 20 }) });
  assert.strictEqual(no.why, 'limit');
  assert.strictEqual(no.r.limit, 20);
});

test('a long page comes in parts', async () => {
  const long = 'x'.repeat(p.PB_PART) + 'SECOND';
  const b = fakeBrowser({ 'https://a.example/': { title: 'Long', text: long, els: [] } }, 'https://a.example/');
  const st = { did: [] };
  assert.match(await p.pbView(b, st, 1), /Part 1 of 2/);
  const two = await p.pbView(b, st, 2);
  assert.match(two, /Part 2 of 2/); assert.match(two, /SECOND$/);
});

test('which tasks ask for the browser, and what it lets through to Romulus cloud', () => {
  assert.strictEqual(p.pbWants({ title: 'Order more dog food from Chewy' }), true);
  assert.strictEqual(p.pbWants({ title: 'Cancel my gym membership' }), true);
  assert.strictEqual(p.pbWants({ title: 'Weekly groceries', list: [{ name: 'milk' }] }), true);
  assert.strictEqual(p.pbWants({ title: 'What time does the library close', browserAt: 'https://x.example/' }), true);
  assert.strictEqual(p.pbWants({ title: 'Find a quiet cafe near the library open Sunday' }), false);
  const shop = { id: 't', title: 'Weekly groceries', status: 'queued', list: [{ name: 'milk' }] };
  assert.match(cloud.cloudAgWhyNot(shop), /store accounts/);
  assert.strictEqual(cloud.cloudAgWhyNot(shop, undefined, true), '');
  // the browser changes nothing about what is private
  assert.match(cloud.cloudAgWhyNot({ id: 't', title: 'order with card 4111 1111 1111 1111', status: 'queued' }, undefined, true), /card number/);
  assert.match(cloud.cloudAgWhyNot({ id: 't', title: 'pay my bank fee', status: 'queued' }, undefined, true), /private words/);
});

test('an "ordered" with no button pressed is put right', () => {
  const t = { reply: 'yes' }, res = { id: 't', status: 'done', note: 'Order placed, it arrives Friday.', options: [] };
  assert.strictEqual(cloud.cloudAgNotOrdered(t, res, cloud.CLOUD_AG_NOT_PRESSED).note, cloud.CLOUD_AG_NOT_PRESSED);
  assert.strictEqual(cloud.cloudAgNotOrdered(t, res, cloud.CLOUD_AG_NOT_PRESSED).status, 'needs-you');
});
