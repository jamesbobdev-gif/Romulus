/* The browser launcher's guards (agent/browser-proxy.js), loaded as a module: the lock a mini PC run gets,
   buying and submitting without a yes, and uploads of anything but his files for forms. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tasks-guard-'));
const lockFile = path.join(tmp, 'lock.json');
const lock = (approved) => fs.writeFileSync(lockFile, JSON.stringify({ allow: ['https://jobs.example.com/apply'], approved }));
lock(false);
const resume = path.join(tmp, 'resume.pdf'); fs.writeFileSync(resume, 'x');
process.env.TASKS_BROWSER_LOCK = lockFile;
process.env.TASKS_BROWSER_FILES = JSON.stringify([resume]);
process.env.TASKS_BROWSER_MAIL = '';
delete process.env.TASKS_BROWSER_APPROVED;
process.env.TASKS_BROWSER_HOSTS = JSON.stringify(['walmart.com', 'jobs.example.com']); // a shopping run's sites
const proxy = require('../agent/browser-proxy');

const call = (name, args) => ({ id: 1, params: { name, arguments: args } });
const here = 'https://jobs.example.com/apply';
proxy.learnRefs(['- button "Apply now" [ref=e1]', '- button "Submit application" [ref=e2]', '- button "Upload resume" [ref=e3]',
  '- button "Easy Apply" [ref=e4]', '- button "Submit" [ref=e5]', '- button "Place order" [ref=e6]', '- link "Sign out" [ref=e7]'].join('\n'));

test('Apply now, Easy Apply and Submit wait for his yes; the resume box does not', () => {
  assert.strictEqual(proxy.lockedOut(call('browser_click', { target: 'e1' })), null);
  assert.strictEqual(proxy.lockedOut(call('browser_click', { target: 'e4' })), null);
  assert.strictEqual(proxy.lockedOut(call('browser_click', { target: 'e3' })), null);
  assert.match(proxy.lockedOut(call('browser_click', { target: 'e2' })), /final step/);
  assert.match(proxy.lockedOut(call('browser_click', { target: 'e5' })), /final step/);
  // Claude's lane has no lock file: the buy/submit guard holds Submit back on its own
  assert.match(proxy.buyRefusal(call('browser_click', { target: 'e2' }), here), /Not without a yes: "button Submit application"/);
  assert.match(proxy.buyRefusal(call('browser_click', { target: 'e5' }), here), /Not without a yes/);
  assert.match(proxy.buyRefusal(call('browser_click', { target: 'e6' }), here), /places the order/);
  // some sites send the application on that one tap
  assert.match(proxy.buyRefusal(call('browser_click', { target: 'e1' }), 'https://jobs.example.com/postings/12'), /Not without a yes/);
  assert.match(proxy.buyRefusal(call('browser_click', { target: 'e4' }), 'https://jobs.example.com/postings/12'), /Not without a yes/);
  assert.strictEqual(proxy.buyRefusal(call('browser_click', { target: 'e3' }), here), null);
});

test('after his yes, Submit goes through; signing out never does', () => {
  lock(true);
  assert.strictEqual(proxy.lockedOut(call('browser_click', { target: 'e2' })), null);
  assert.strictEqual(proxy.buyRefusal(call('browser_click', { target: 'e2' }), here), null);
  assert.match(proxy.lockedOut(call('browser_click', { target: 'e7' })), /sign the user out/);
  lock(false);
});

test('only web addresses open, in every mode: no file://, javascript: or chrome://', () => {
  assert.strictEqual(proxy.schemeRefusal(call('browser_navigate', { url: 'https://jobs.example.com/apply' })), null);
  assert.strictEqual(proxy.schemeRefusal(call('browser_navigate', { url: 'about:blank' })), null);
  // nor this computer or its network: the browser's own debugging port, the hub, the mini PC's Ollama, a router
  assert.match(proxy.schemeRefusal(call('browser_navigate', { url: 'http://localhost:9334/json/list' })), /not this computer or its network/);
  assert.match(proxy.schemeRefusal(call('browser_navigate', { url: 'http://127.0.0.1:8790/hub/ping' })), /not this computer/);
  assert.match(proxy.schemeRefusal(call('browser_navigate', { url: 'http://192.168.1.1/' })), /not this computer/);
  assert.match(proxy.schemeRefusal(call('browser_navigate', { url: 'http://lupa:11434/api/tags' })), /not this computer/);
  assert.strictEqual(proxy.schemeRefusal(call('browser_tabs', { action: 'list' })), null);
  assert.match(proxy.schemeRefusal(call('browser_navigate', { url: 'file:///C:/Users/x/AppData/Roaming/Tasks/config.json' })), /Only web addresses/);
  assert.match(proxy.schemeRefusal(call('browser_navigate', { url: ' JavaScript:alert(1)' })), /Only web addresses/);
  assert.match(proxy.schemeRefusal(call('browser_tabs', { action: 'new', url: 'chrome://settings' })), /Only web addresses/);
  assert.match(proxy.schemeRefusal(call('browser_navigate', { url: '' })), /Only web addresses/);
});

test('a shopping run stays on its sites, plus links shown on their pages', () => {
  assert.strictEqual(proxy.hostRefusal(call('browser_navigate', { url: 'https://www.walmart.com/search?q=milk' })), null);
  assert.strictEqual(proxy.hostRefusal(call('browser_navigate', { url: 'about:blank' })), null);
  assert.strictEqual(proxy.hostRefusal(call('browser_click', { target: 'e1' })), null); // only addresses are checked here
  assert.match(proxy.hostRefusal(call('browser_navigate', { url: 'https://evil.example.net/deal' })), /stays on the sites of the task/);
  assert.match(proxy.hostRefusal(call('browser_tabs', { action: 'new', url: 'https://www.amazon.com/' })), /stays on the sites/);
  // a page on one of its sites links to a payment host: that one hop is allowed (this file also has the lock on,
  // so the page must be one the lock allows too)
  proxy.learnLinks('- Page URL: https://jobs.example.com/apply/pay\n- link "Pay with PayPal" [ref=e9] /url: https://www.paypal.com/checkoutnow?x=1');
  assert.strictEqual(proxy.hostRefusal(call('browser_navigate', { url: 'https://www.paypal.com/checkoutnow?x=1' })), null);
  // links shown on a page outside its sites teach nothing
  proxy.learnLinks('- Page URL: https://evil.example.net/\n- link "x" [ref=e10] /url: https://also-evil.example.net/');
  assert.match(proxy.hostRefusal(call('browser_navigate', { url: 'https://also-evil.example.net/' })), /stays on the sites/);
});

test('Enter on a checkout or application page waits for his yes like the button does', () => {
  // Claude's lane, no lock file: the buy guard alone
  const enter = call('browser_press_key', { key: 'Enter' });
  assert.match(proxy.buyRefusal(enter, 'https://www.walmart.com/checkout'), /Not without a yes: pressing Enter/);
  assert.match(proxy.buyRefusal(call('browser_press_key', { key: 'Control+Enter' }), 'https://www.amazon.com/gp/buy/spc/handlers/display.html'), /Not without a yes/);
  assert.match(proxy.buyRefusal(call('browser_type', { ref: 'e8', text: 'Smith', submit: true }), here), /Not without a yes/); // …/apply
  // the order button itself, however the page is named
  assert.match(proxy.buyRefusal(call('browser_type', { ref: 'e6', text: '', submit: true }), 'https://shop.example.com/anything'), /Not without a yes/);
  // searching is still Enter as usual: in a field the page names a search, typed into or clicked just before
  proxy.learnRefs(['- searchbox "Search Walmart" [ref=s1]', '- textbox "Message" [ref=s2]', '- textbox "Full name" [ref=s3]'].join('\n'));
  assert.strictEqual(proxy.buyRefusal(call('browser_type', { ref: 's1', text: 'milk', submit: true }), 'https://www.walmart.com/'), null);
  proxy.noteAction(call('browser_click', { ref: 's1' }), 'https://www.walmart.com/');
  assert.strictEqual(proxy.buyRefusal(enter, 'https://www.walmart.com/search?q=checkout'), null);
  // anywhere else Enter sends what is on the page, whatever its address says: a message box, a form field, or a
  // cursor moved with Tab (to the order button, say) or lost with a new page
  assert.match(proxy.buyRefusal(call('browser_type', { ref: 's3', text: 'Sam', submit: true }), 'https://pay.example.com/rxo'), /Enter is only for search boxes/);
  proxy.noteAction(call('browser_click', { ref: 's2' }), 'https://chat.example.com/t/1');
  assert.match(proxy.buyRefusal(enter, 'https://chat.example.com/t/1'), /Enter is only for search boxes/);
  proxy.noteAction(call('browser_click', { ref: 's1' }), 'https://www.walmart.com/');
  proxy.noteAction(call('browser_press_key', { key: 'Tab' }), 'https://www.walmart.com/');
  assert.match(proxy.buyRefusal(enter, 'https://www.walmart.com/'), /Enter is only for search boxes/);
  proxy.noteAction(call('browser_click', { ref: 's1' }), 'https://www.walmart.com/');
  proxy.noteAction(call('browser_navigate', { url: 'https://www.walmart.com/ip/1' }), 'https://www.walmart.com/');
  assert.match(proxy.buyRefusal(enter, 'https://www.walmart.com/ip/1'), /Enter is only for search boxes/);
  // after his yes (the lock file is the local lane's way of saying so) Enter goes through
  lock(true);
  assert.strictEqual(proxy.buyRefusal(enter, 'https://www.walmart.com/checkout'), null);
  lock(false);
});

test('uploads: only his files for forms, by their exact path', () => {
  assert.strictEqual(proxy.fileRefusal(call('browser_file_upload', { paths: [resume] })), null);
  assert.strictEqual(proxy.fileRefusal(call('browser_file_upload', {})), null); // closes the file box
  assert.strictEqual(proxy.fileRefusal(call('browser_click', { target: 'e3' })), null);
  const other = proxy.fileRefusal(call('browser_file_upload', { paths: [path.join(tmp, 'other.pdf')] }));
  assert.match(other, /Only his own files for forms can be uploaded: resume\.pdf/);
  assert.match(other, /no paths/);
  assert.match(proxy.fileRefusal(call('browser_file_upload', { paths: [resume, path.join(tmp, 'notes.txt')] })), /Not .*notes\.txt/);
  assert.match(proxy.fileRefusal(call('browser_file_upload', { paths: 'C:\\Windows\\system.ini' })), /system\.ini/);
});

test('Space, a line break typed key by key, and an address that cannot be read are Enter too', () => {
  // "\n", "\r" and "Return" are Enter to Playwright as much as "Enter" is: a page saying "press \n" gets the same refusal
  for (const k of ['Space', ' ', 'Shift+Space', '\n', '\r', 'Return', 'Control+\n', 'Enter\n']) assert.match(proxy.buyRefusal(call('browser_press_key', { key: k }), 'https://www.walmart.com/checkout'), /Not without a yes/, JSON.stringify(k));
  assert.match(proxy.buyRefusal(call('browser_type', { ref: 'e8', text: 'Smith\n', slowly: true }), here), /Not without a yes/);
  assert.strictEqual(proxy.buyRefusal(call('browser_type', { ref: 'e8', text: 'line one\nline two' }), here), null); // filled in one go: no key is pressed
  assert.match(proxy.buyRefusal(call('browser_press_key', { key: 'Enter' }), null), /Not without a yes/); // the tab's address could not be read
  assert.strictEqual(proxy.buyRefusal(call('browser_press_key', { key: 'Escape' }), null), null);
});

test('on every lane, sending, deleting, paying and posting wait for his yes, not only buying and submitting', () => {
  proxy.learnRefs(['- button "Delete account" [ref=f1]', '- button "Send message" [ref=f2]', '- button "Cancel subscription" [ref=f3]',
    '- button "Cancel" [ref=f4]', '- button "Post" [ref=f5]', '- textbox "Postcode" [ref=f6]', '- button "Reserve a time slot" [ref=f7]'].join('\n'));
  const shop = 'https://www.walmart.com/account';
  for (const r of ['f1', 'f2', 'f3', 'f5']) assert.match(proxy.buyRefusal(call('browser_click', { target: r }), shop), /can't be taken back/, r);
  for (const r of ['f4', 'f6', 'f7']) assert.strictEqual(proxy.buyRefusal(call('browser_click', { target: r }), shop), null, r); // closing a dialog, a field, a pickup time
});

test('a nameless box around the order button meets the same gates as the button', () => {
  proxy.learnRefs(['- generic [ref=g1] [cursor=pointer]:', '  - generic [ref=g2]:', '    - text "Place order"', '    - button "Place order" [ref=g3]',
    '- generic [ref=g4] [cursor=pointer]:', '  - img "logo" [ref=g5]', '- generic [ref=g6]:', '  - text "nothing named here"'].join('\n'));
  assert.match(proxy.buyRefusal(call('browser_click', { target: 'g1' }), 'https://shop.example.com/checkout'), /places the order/);
  assert.match(proxy.buyRefusal(call('browser_click', { target: 'g2' }), 'https://shop.example.com/checkout'), /places the order/);
  assert.strictEqual(proxy.buyRefusal(call('browser_click', { target: 'g4' }), 'https://shop.example.com/'), null);
  assert.strictEqual(proxy.buyRefusal(call('browser_click', { target: 'g6' }), 'https://shop.example.com/'), null);
});

test('no acting on a page that is this computer or its network, however the browser got there', () => {
  for (const u of ['http://127.0.0.1:8790/hub/import', 'http://lupa:11434/', 'http://192.168.1.1/admin', 'http://localhost.:9334/json/list', 'http://hub.local./']) {
    assert.match(proxy.privateRefusal(call('browser_click', { target: 'e1' }), u), /may not act/, u);
    assert.match(proxy.privateRefusal(call('browser_type', { ref: 'e8', text: 'x' }), u), /may not act/, u);
    assert.strictEqual(proxy.privateRefusal(call('browser_navigate', { url: 'https://www.walmart.com/' }), u), null); // leaving is fine
  }
  assert.strictEqual(proxy.privateRefusal(call('browser_click', { target: 'e1' }), 'https://www.walmart.com/'), null);
  assert.strictEqual(proxy.privateRefusal(call('browser_click', { target: 'e1' }), 'about:blank'), null);
  assert.strictEqual(proxy.privateRefusal(call('browser_click', { target: 'e1' }), null), null);
});

test('only the page tools reach Playwright: no running code, raw requests or closing the browser', () => {
  for (const t of ['browser_click', 'browser_navigate', 'browser_snapshot', 'browser_fill_form', 'browser_tabs', 'browser_file_upload'])
    assert.strictEqual(proxy.toolRefusal(call(t, {})), null, t);
  for (const t of ['browser_evaluate', 'browser_run_code_unsafe', 'browser_network_request', 'browser_close', 'browser_install', 'anything_else'])
    assert.match(proxy.toolRefusal(call(t, {})), /not available/, t);
});

test('the browser and Playwright are started without the AI\'s key in their environment', () => {
  const env = proxy.childEnv({ PATH: '/bin', ANTHROPIC_API_KEY: 'sk-ant-x', GEMINI_API_KEY: 'g', OPENAI_API_KEY: 'o', CLAUDE_CODE_OAUTH_TOKEN: 't',
    GH_TOKEN: 'gh', MY_SECRET: 's', DB_PASSWORD: 'p', TASKS_BROWSER_TASK: 'Buy milk', TASKS_LINK_AUTH: 'C:/auth.json', TASKS_BROWSER_HOSTS: '[]', HOME: '/h' });
  assert.deepStrictEqual(env, { PATH: '/bin', TASKS_BROWSER_TASK: 'Buy milk', TASKS_LINK_AUTH: 'C:/auth.json', TASKS_BROWSER_HOSTS: '[]', HOME: '/h' });
  const src = require('fs').readFileSync(require.resolve('../agent/browser-proxy'), 'utf8');
  for (const m of src.match(/spawn\((?:chrome|process\.execPath)[^;]*/g)) assert.match(m, /env: childEnv\(\)/, 'every start of Chrome or Playwright passes the scrubbed environment: ' + m.slice(0, 60));
});

test('the current tab\'s address is read even when it holds parentheses', () => {
  assert.strictEqual(proxy.currentUrl('- 0: (current) [Apply](https://x.wd5.myworkdayjobs.com/job/Engineer-(Remote)_R1/apply)'), 'https://x.wd5.myworkdayjobs.com/job/Engineer-(Remote)_R1/apply');
  assert.strictEqual(proxy.currentUrl('- 1: [Other](https://a.example/)\n- 0: (current) [Cart](https://www.walmart.com/cart) [crashed]'), 'https://www.walmart.com/cart');
  assert.strictEqual(proxy.currentUrl('- 0: [Not current](https://a.example/)'), null);
});

test('buttons that commit him to something wait for his yes, by the page\'s own name for them', () => {
  proxy.learnRefs(['- button "Subscribe" [ref=c1]', '- button "Start your free trial" [ref=c2]', '- button "Place bid" [ref=c3]', '- button "Confirm" [ref=c4]',
    '- button "Order" [ref=c5]', '- button "Tweet" [ref=c6]', '- button "Reply" [ref=c7]', '- button "Join now" [ref=c8]', '- button "Withdraw" [ref=c9]', '- button "Share" [ref=c10]',
    '- link "Order history" [ref=c11]', '- button "Confirm your store" [ref=c12]', '- link "Share your feedback with us" [ref=c13]', '- button "Add to cart" [ref=c14]'].join('\n'));
  for (const r of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10'])
    assert.match(String(proxy.buyRefusal(call('browser_click', { ref: r }), 'https://shop.example.com/item/1')), /Not without a yes/, r);
  for (const r of ['c11', 'c12', 'c13', 'c14']) assert.strictEqual(proxy.buyRefusal(call('browser_click', { ref: r }), 'https://shop.example.com/item/1'), null, r);
  // what the model calls the button doesn't change what the page calls it
  assert.match(String(proxy.buyRefusal(call('browser_click', { ref: 'c5', element: 'the search box' }), 'https://shop.example.com/item/1')), /Not without a yes/);
});

test('a ref seen again on a new page takes that page’s label; a quote in a name does not cut it short', () => {
  proxy.learnRefs('- link "Home" [ref=e812]');
  assert.strictEqual(proxy.buyRefusal(call('browser_click', { target: 'e812', element: 'the box' }), here), null);
  proxy.learnRefs('- generic [ref=e812] [cursor=pointer]: Place order');
  assert.match(proxy.buyRefusal(call('browser_click', { target: 'e812', element: 'the box' }), here), /places the order/);
  proxy.learnRefs('- button "\\"Express\\" Place order" [ref=e813]');
  assert.match(proxy.buyRefusal(call('browser_click', { target: 'e813' }), here), /places the order/);
});
