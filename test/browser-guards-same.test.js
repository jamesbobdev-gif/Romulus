/* The three browsers' guards side by side: the computer's (agent/browser-proxy.js), the phone's
   (renderer/js/phone-browser.js) and the scheduled runs' (supabase/functions/cloud-agent/server-browser.mjs).
   The phone and the server hold copies, so a rule added to one has to reach the others. Two checks: every pattern
   each file declares is in the others too (or is listed here with why not), and the same buttons and fields get the
   same answer from all three. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
for (const k of ['LOCK', 'MAIL', 'APPROVED', 'APPROVED_HOSTS', 'SPENT']) delete process.env['TASKS_BROWSER_' + k];
const proxy = require('../agent/browser-proxy.js');
const pageRules = require('../agent/page-rules.js');
const phone = require('../renderer/js/phone-browser.js');
let server;
test.before(async () => { server = await import('../supabase/functions/cloud-agent/server-browser.mjs'); });

const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
// every pattern a file declares at its top level → {NAME: '/.../i'}
function patterns(src, prefix) {
  const out = {};
  for (const m of src.matchAll(/^(?:export )?const ([A-Z][A-Z0-9_]*) ?= ?(\/.+\/[a-z]*|new RegExp\(.+\));/gm)) if (m[1].startsWith(prefix)) out[m[1].slice(prefix.length)] = m[2];
  return out;
}
const COMPUTER = patterns(read('agent', 'browser-proxy.js') + '\n' + read('agent', 'page-rules.js'), '');
const PHONE = patterns(read('renderer', 'js', 'phone-browser.js'), 'PB_');
const SERVER = patterns(read('supabase', 'functions', 'cloud-agent', 'server-browser.mjs'), 'SB_');

// patterns only one side has, and why. A new pattern fails the test until it is copied over or written down here.
const COMPUTER_ONLY = {
  SECRET_ENV: 'what a program it starts may see', WEB_URL: 'the others test it inside their address check',
  FINAL: 'the local model\'s lock, which only a computer has', CLOUD_FINAL: 'called FINAL in the copies',
  PRIVATE_FINAL: 'his mail and files, which the others never open',
  ACT_WORD: 'an address that acts by being opened: the others hold ACT_LINK', ACT_PHRASE: 'the same', ACT_KEY: 'the same', ACT_FLAG: 'the same', ACT_TOKEN: 'the same', DO_KEY: 'the same', ABOUT: 'the same',
  CARD_NUMBER: 'his Link card', NOT_CARD_NUMBER: 'his Link card', EXPIRY: 'his Link card', CVC: 'his Link card', NOT_CVC: 'his Link card',
};
const PHONE_ONLY = {
  NEEDS: 'which tasks want a browser', YES_START: 'reading a yes', YES_WHOLE: 'reading a yes', HOLD: 'reading a yes',
  OTHER: 'reading a yes', YES_CANCEL: 'reading a yes',
};
const SERVER_ONLY = { SIGN_IN_PAGE: 'ending the run at a sign-in', PASSWORD_FIELD: 'ending the run at a sign-in' };
const COPIES_ONLY = ['FINAL', 'ACT_LINK']; // FINAL is the computer's CLOUD_FINAL; ACT_LINK: the computer's rule is actsByItself in agent/page-rules.js

test('every guard pattern is in all three files, or is written down as belonging to one', () => {
  assert.ok(Object.keys(COMPUTER).length > 15 && Object.keys(PHONE).length > 10 && Object.keys(SERVER).length > 10, 'the patterns were found');
  assert.strictEqual(PHONE.FINAL, COMPUTER.CLOUD_FINAL);
  for (const [name, re] of Object.entries(COMPUTER)) if (!COMPUTER_ONLY[name]) assert.strictEqual(PHONE[name], re, name + ' in agent/browser-proxy.js is not the same in phone-browser.js');
  for (const [name, re] of Object.entries(PHONE)) {
    if (PHONE_ONLY[name]) continue;
    assert.strictEqual(SERVER[name], re, 'PB_' + name + ' is not the same in server-browser.mjs');
    if (!COPIES_ONLY.includes(name)) assert.strictEqual(COMPUTER[name], re, 'PB_' + name + ' is not in agent/browser-proxy.js');
  }
  for (const name of Object.keys(SERVER)) if (!SERVER_ONLY[name]) assert.ok(PHONE[name], 'SB_' + name + ' is not in phone-browser.js');
  // a name written down above that no longer exists comes off the list
  for (const [list, has] of [[COMPUTER_ONLY, COMPUTER], [PHONE_ONLY, PHONE], [SERVER_ONLY, SERVER]]) for (const n of Object.keys(list)) assert.ok(has[n], n + ' is gone: take it off the list');
});

// what each of the three says about one step: refused or not
function ask(tool, args, role, name, here) {
  proxy.learnRefs('- ' + role + ' "' + name + '" [ref=e1]');
  const c = { here, label: name, names: [name], search: role === 'searchbox' };
  return {
    computer: !!proxy.buyRefusal({ id: 1, params: { name: tool, arguments: { ref: 'e1', ...args } } }, here),
    phone: !!phone.pbRefusal(tool, args, c), server: !!server.sbRefusal(tool, args, c),
  };
}
const all = (v) => ({ computer: v, phone: v, server: v });

test('the same button gets the same answer on the computer, the phone and the server', () => {
  const here = 'https://club.example.com/plans';
  for (const name of ['Subscribe', 'Subscribe now', 'Start free trial', 'Start your 7-day free trial', 'Claim my free trial', 'Place bid', 'Bid now', 'Join now', 'Repost', 'Withdraw',
    'Accept offer', 'Make an offer', 'Turn in', 'Turn in assignment', 'Schedule appointment', 'Schedule an appointment', 'Confirm your visit', 'Confirm', 'Accept', 'I agree', 'Join', 'Order', 'Share', 'Reply', 'Vote', 'RSVP', 'Place order', 'Submit', 'Send', 'Delete', 'Cancel my subscription'])
    assert.deepStrictEqual(ask('browser_click', {}, 'button', name, here), all(true), name);
  for (const name of ['Next', 'Continue', 'Add to cart', 'See plans', 'Accept cookies', 'Order history', 'Assignments to turn in', 'Appointments', 'Visit us', 'Share price today', 'Show replies', 'Search'])
    assert.deepStrictEqual(ask('browser_click', {}, 'button', name, here), all(false), name);
});

test('Buy and Reserve always wait; Remove and Apply wait where they are the last step', () => {
  const shop = 'https://shop.example.com', at = (name, page) => ask('browser_click', {}, 'button', name, page);
  for (const page of ['/item/12', '/cart', '/checkout']) for (const name of ['Buy', 'Buy it now', 'Reserve']) assert.deepStrictEqual(at(name, shop + page), all(true), name + ' on ' + page);
  // taking something out of the cart, or a coupon in it, changes nothing but the cart
  for (const page of ['/cart', '/gp/cart/view.html', '/checkout/cart/', '/basket']) for (const name of ['Remove', 'Apply']) assert.deepStrictEqual(at(name, shop + page), all(false), name + ' on ' + page);
  // anywhere else Remove can take away an address, a card or a person
  for (const page of ['/account/addresses', '/checkout', '/?back=/cart']) assert.deepStrictEqual(at('Remove', shop + page), all(true), 'Remove on ' + page);
  // Apply opens the form from a posting; on the form, or at a checkout, it sends
  assert.deepStrictEqual(at('Apply', 'https://jobs.example.com/postings/12'), all(false));
  for (const page of ['https://jobs.example.com/postings/12/apply', 'https://jobs.example.com/application/3', shop + '/checkout', shop + '/payment']) assert.deepStrictEqual(at('Apply', page), all(true), 'Apply on ' + page);
  for (const name of ['Buying guide', 'Apply filters', 'Reserved seats', 'Remove filter']) assert.deepStrictEqual(at(name, shop + '/item/12'), all(false), name);
  // a page whose address could not be read counts as the last step
  assert.ok(proxy.buyRefusal({ id: 1, params: { name: 'browser_click', arguments: { ref: 'e1' } } }, null) === null, 'the last name above is harmless anywhere');
  proxy.learnRefs('- button "Apply" [ref=e1]');
  assert.ok(proxy.buyRefusal({ id: 1, params: { name: 'browser_click', arguments: { ref: 'e1' } } }, null));
  assert.ok(phone.pbRefusal('browser_click', {}, { here: '', label: 'Apply', names: ['Apply'] }));
});

test('a page that lets an app in or changes the account gets the same answer from all three', () => {
  assert.deepStrictEqual(phone.PB_GRANT_HOSTS, pageRules.GRANT_HOSTS); assert.deepStrictEqual(server.SB_GRANT_HOSTS, pageRules.GRANT_HOSTS);
  const at = (name, page) => ask('browser_click', {}, 'button', name, page);
  for (const page of ['https://accounts.google.com/signin/oauth/consent', 'https://login.example.com/oauth2/v2.0/authorize?client_id=1', 'https://github.com/settings/keys', 'https://example.com/account/security', 'https://example.com/app#/settings/api-keys']) {
    for (const name of ['Continue', 'Next', 'OK', 'Add']) assert.deepStrictEqual(at(name, page), all(true), name + ' on ' + page);
    for (const name of ['Cancel', 'Back', 'Learn more', 'Search', 'Accept all cookies']) assert.deepStrictEqual(at(name, page), all(false), name + ' on ' + page);
  }
  assert.deepStrictEqual(at('Apply', 'https://example.com/account/settings'), all(true));
  assert.deepStrictEqual(at('Upload photo', 'https://example.com/account/settings'), all(false));
  assert.deepStrictEqual(at('', 'https://shop.example.com/checkout'), all(true));
  for (const page of ['/item/12', '/cart', '/checkout/cart']) assert.deepStrictEqual(at('', 'https://shop.example.com' + page), all(false), 'no name on ' + page);
  // a yes there covers one press on the phone too
  assert.strictEqual(phone.pbSpends('browser_click', {}, { here: 'https://github.com/settings/keys', label: 'Continue', names: ['Continue'] }), true);
  // links on those pages still open other pages
  for (const [name, waits] of [['Your profile', false], ['Continue', true]]) {
    const c = { here: 'https://github.com/settings/keys', label: name, names: [name], kind: 'a' };
    assert.strictEqual(!!phone.pbRefusal('browser_click', {}, c), waits); assert.strictEqual(!!server.sbRefusal('browser_click', {}, c), waits);
  }
});

test('Apply now, Easy Apply and the other one-tap applies wait on every page', () => {
  const at = (name, page) => ask('browser_click', {}, 'button', name, page), jobs = 'https://jobs.example.com';
  for (const page of ['/', '/postings/12', '/postings/12/apply', '/search?q=intern']) {
    for (const name of ['Apply now', 'Apply Now', 'Apply now to Example Co', 'Easy Apply', 'Easy Apply to Software Engineer at Example Co', 'Quick apply', 'Instant Apply', '1-Click Apply', 'One click apply', '1-tap apply',
      'Apply instantly', 'Apply in one click', 'Apply with LinkedIn', 'Apply with Indeed', 'Apply with your profile']) assert.deepStrictEqual(at(name, jobs + page), all(true), name + ' on ' + page);
  }
  // a listing that mentions it, a search filter, and the ways into a form that send nothing by themselves
  for (const name of ['Software Engineer Example Co Easy Apply', 'Easy Apply filter.', 'Easy Apply filter', 'How to apply', 'Apply filters', 'Apply on company site', 'Apply Manually', 'Autofill with Resume', 'Applying now open'])
    assert.deepStrictEqual(at(name, jobs + '/postings/12'), all(false), name);
  assert.deepStrictEqual(at('Apply now', 'https://shop.example.com/cart'), all(false)); // a coupon
});

test('a yes to Easy Apply does not also send the application', () => {
  const here = 'https://jobs.example.com/postings/12', c = (name) => ({ here, label: name, names: [name] });
  try {
    proxy.resetSpent();
    proxy.learnRefs('- button "Easy Apply" [ref=e1]');
    assert.strictEqual(proxy.noteAction({ id: 1, params: { name: 'browser_click', arguments: { ref: 'e1' } } }, here), true);
    assert.strictEqual(phone.pbSpends('browser_click', {}, c('Easy Apply')), true);
    assert.match(phone.pbRefusal('browser_click', {}, { ...c('Submit application'), yes: true, spent: true }), /fresh yes/);
  } finally { proxy.resetSpent(); }
});

test('taking an item out of the cart does not use up the yes to the order', () => {
  const c = (name, page) => ({ here: 'https://shop.example.com' + page, label: name, names: [name] });
  const press = (name, page) => { proxy.learnRefs('- button "' + name + '" [ref=e1]'); return proxy.noteAction({ id: 1, params: { name: 'browser_click', arguments: { ref: 'e1' } } }, 'https://shop.example.com' + page); };
  try {
    for (const [name, page, spends] of [['Remove', '/cart', false], ['Apply', '/cart', false], ['Remove', '/account/cards', true], ['Buy', '/item/12', true], ['Reserve', '/table', true]]) {
      proxy.resetSpent();
      assert.strictEqual(press(name, page), spends, name + ' on ' + page + ', computer');
      assert.strictEqual(phone.pbSpends('browser_click', {}, c(name, page)), spends, name + ' on ' + page + ', phone');
    }
  } finally { proxy.resetSpent(); }
});

test('Enter goes through in a search box and nowhere else, on all three', () => {
  const here = 'https://club.example.com/', typed = { text: 'x', submit: true };
  for (const name of ['Search', 'Find a store', 'ZIP code', 'City', 'Filter by brand', 'Quantity']) assert.deepStrictEqual(ask('browser_type', typed, 'textbox', name, here), all(false), name);
  assert.deepStrictEqual(ask('browser_type', typed, 'searchbox', '', here), all(false)); // a search box with no name
  for (const name of ['Email', 'First name', 'Your bid', 'Phone', 'Write a comment', 'Search or write a message', '']) assert.deepStrictEqual(ask('browser_type', typed, 'textbox', name, here), all(true), name);
  assert.deepStrictEqual(ask('browser_type', typed, 'textbox', 'Search', 'https://club.example.com/checkout'), all(true));
  assert.deepStrictEqual(ask('browser_type', { text: 'x' }, 'textbox', 'Email', here), all(false)); // typing alone is fine
});

test('a yes covers a subscription button once, on the phone', () => {
  const c = { here: 'https://club.example.com/plans', label: 'Confirm confirm-btn', names: ['Confirm'] };
  assert.match(phone.pbRefusal('browser_click', {}, c), /commits them to something/);
  assert.strictEqual(phone.pbRefusal('browser_click', {}, { ...c, yes: true, approved: true }), '');
  assert.strictEqual(phone.pbSpends('browser_click', {}, c), true);
  assert.match(phone.pbRefusal('browser_click', {}, { ...c, yes: true, spent: true }), /fresh yes/);
  assert.strictEqual(phone.pbSpends('browser_click', {}, { ...c, label: 'Next', names: ['Next'] }), false);
});

test('a button is known by each thing the page calls it, also when only its picture says so', () => {
  const vm = require('vm');
  const label = (attrs, words, picture, more) => {
    const el = { isConnected: true, tagName: 'BUTTON', innerText: words, textContent: words, ownerDocument: { getElementById: (id) => id === 'x' ? { textContent: 'Place bid' } : null, querySelector: () => null }, closest: () => null,
      getAttribute: (n) => attrs[n] === undefined ? null : attrs[n], querySelector: () => picture ? { getAttribute: (n) => n === 'alt' ? picture : null } : null, ...more };
    return JSON.parse(vm.runInNewContext(phone.pbCall(phone.pbPageLabel, { i: 0 }), { window: { __romEls: [el] }, location: { href: 'https://club.example.com/' } }));
  };
  const no = (at) => /^Not without a yes/.test(phone.pbRefusal('browser_click', {}, { here: at.url, ...at }));
  assert.deepStrictEqual(label({ name: 'confirm-btn' }, 'Confirm').names, ['Confirm']);
  assert.ok(no(label({ name: 'confirm-btn' }, 'Confirm')));
  assert.ok(no(label({ 'aria-label': 'Continue' }, 'Confirm'))); // the words on it count, whatever its label claims
  assert.ok(no(label({}, '', 'Place order')));
  assert.ok(no(label({ 'aria-labelledby': 'x' }, '')));
  assert.ok(!no(label({ name: 'confirm' }, 'Continue')));
  const field = label({ type: 'search' }, '', null, { tagName: 'INPUT', type: 'search' });
  assert.strictEqual(field.search, true);
  assert.strictEqual(phone.pbRefusal('browser_type', { submit: true }, { here: field.url, ...field }), '');
});
