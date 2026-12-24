/* His yes, for any AI (agent/browser-proxy.js with TASKS_BROWSER_SPENT): ChatGPT's browser ("block" mode) gets
   the yes like Claude's, and once one AI's browser has placed the order, the next AI's browser in the same run
   (a fresh launcher) can't place it again. A module of its own: the launcher reads its settings when it loads. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tasks-guard-spent-'));
const spentFile = path.join(tmp, 'yes-spent');
delete process.env.TASKS_BROWSER_LOCK;
delete process.env.TASKS_BROWSER_HOSTS;
process.env.TASKS_BROWSER_MAIL = 'block'; // how ChatGPT, Gemini and the others get the browser
process.env.TASKS_BROWSER_APPROVED = '1';
process.env.TASKS_BROWSER_APPROVED_HOSTS = JSON.stringify(['amazon.com']);
process.env.TASKS_BROWSER_ACTIONS = path.join(tmp, 'actions.log');
process.env.TASKS_BROWSER_FILES = '[]';
process.env.TASKS_BROWSER_SPENT = spentFile;
const load = () => { delete require.cache[require.resolve('../agent/browser-proxy')]; return require('../agent/browser-proxy'); };

const call = (name, args) => ({ id: 1, params: { name, arguments: args } });
const CHECKOUT = 'https://www.amazon.com/gp/buy/spc/handlers/display.html';
const refs = '- button "Place your order" [ref=e6]';

test('ChatGPT\'s browser places the order after his yes', () => {
  const chatgpt = load();
  chatgpt.learnRefs(refs);
  assert.strictEqual(chatgpt.buyRefusal(call('browser_click', { target: 'e6', element: 'Place your order button' }), CHECKOUT), null);
  chatgpt.noteAction(call('browser_click', { target: 'e6', element: 'Place your order button' }), CHECKOUT);
  assert.ok(fs.existsSync(spentFile));
});

test('the next AI in the same run can\'t order again with the same yes', () => {
  const next = load();
  next.learnRefs(refs);
  assert.match(next.buyRefusal(call('browser_click', { target: 'e6' }), CHECKOUT), /fresh yes/);
  assert.match(next.buyRefusal(call('browser_press_key', { key: 'Enter' }), CHECKOUT), /fresh yes/);
});

test('an order click stays spent even when the tab stays on the same checkout page: it may have gone through', () => {
  fs.rmSync(spentFile, { force: true });
  const ai = load();
  ai.learnRefs(refs);
  const place = call('browser_click', { target: 'e6', element: 'Place your order button' });
  assert.strictEqual(ai.noteAction(place, CHECKOUT), true); // this click spends it
  assert.strictEqual(ai.unspendIfStayed, undefined); // nothing hands the yes back
  assert.ok(fs.existsSync(spentFile));
  assert.match(ai.buyRefusal(place, CHECKOUT), /fresh yes/); // a second press on the same page waits for a fresh yes
  assert.strictEqual(ai.noteAction(place, CHECKOUT), false); // already spent: not a new spend
});

test('a new run (the file removed) takes his new yes', () => {
  fs.rmSync(spentFile, { force: true });
  const fresh = load();
  fresh.learnRefs(refs);
  assert.strictEqual(fresh.buyRefusal(call('browser_click', { target: 'e6' }), CHECKOUT), null);
});

test('every private site is hidden from a run that may not read them, whatever words its page has', () => {
  const proxy = load();
  const page = (url) => JSON.stringify({ jsonrpc: '2.0', id: 9, result: { content: [{ type: 'text', text: '- Page URL: ' + url + '\n- heading "Team files" [ref=e1]' }] } }) + '\n';
  for (const u of ['https://contoso.sharepoint.com/sites/team', 'https://teams.microsoft.com/v2/', 'https://www.office.com/launch/word', 'https://drive.google.com/drive/my-drive'])
    assert.match(proxy.mailFilter(page(u)), /not available in this run/, u);
  assert.doesNotMatch(proxy.mailFilter(page('https://www.walmart.com/cart')), /not available in this run/);
});
