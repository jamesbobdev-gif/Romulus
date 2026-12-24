/* "Keep email on my own computer" (config.json mailEvents.localOnly): Home's answers about his inbox keep to it too
   (main/home-ask.js), whatever Home answers is set to in Settings. */
const test = require('node:test');
const assert = require('node:assert');
const context = require('../agent/task-context');
context.agentRow = async () => '';
context.calendarForAgent = async () => null;
const gmailDates = require('../main/gmail-dates'), homeAsk = require('../main/home-ask');

let cfg = {};
const sent = [];
require('../agent/calendars').init({ readConfig: () => cfg, writeConfig() {}, openExternal() {}, clients: {} });
gmailDates.init({ readConfig: () => cfg, writeConfig() {}, agentLog() {} });
homeAsk.init({ agentLog() {}, readPicture: async (_t, _p, _n, _ok, opts) => { sent.push(!!(opts && opts.lane === 'local')); return { text: 'ok', via: 'test' }; } });
const ask = async (question) => { sent.length = 0; await homeAsk.handlers['home:ask'](null, { question, mode: 'cloud', sections: [], homeSections: [], history: [] }); return sent; };

test('a question about email goes to his own model only while the setting is on', async () => {
  cfg = {};
  assert.deepStrictEqual(await ask('any new email from school'), [false]);
  cfg = { mailEvents: { localOnly: true } };
  assert.deepStrictEqual(await ask('any new email from school'), [true]);
  assert.deepStrictEqual(await ask('what is on my list today'), [false]); // not about email: as before
});

test('Claude out of usage holds email checks only when Claude is the one AI there is to ask', () => {
  const usage = require('../agent/usage-limit'), ai = require('../agent/ai-connections');
  const real = [usage.blockedUntil, ai.cloudOrder];
  let order = ['claude'];
  usage.blockedUntil = () => Date.now() + 60000; ai.cloudOrder = () => order;
  try {
    cfg = {};
    assert.strictEqual(gmailDates.heldForClaude(), true);
    order = ['claude', 'gemini'];
    assert.strictEqual(gmailDates.heldForClaude(), false);
    order = ['claude'];
    cfg = { localModel: { url: 'http://localhost:11434', model: 'm' } };
    assert.strictEqual(gmailDates.heldForClaude(), false);
    cfg = { mailEvents: { localOnly: true } };
    assert.strictEqual(gmailDates.heldForClaude(), false);
    cfg = {}; usage.blockedUntil = () => 0;
    assert.strictEqual(gmailDates.heldForClaude(), false);
  } finally { [usage.blockedUntil, ai.cloudOrder] = real; }
});
